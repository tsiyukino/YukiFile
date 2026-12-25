//! Copies of the library's database, and going back to one.
//!
//! What a person tells a library -- what a folder is, which avatar it fits,
//! what it cost -- exists nowhere but in one file. The files on disk can be
//! scanned again; that cannot. So a copy is made of it: once a day when the
//! library is opened, before a new version of the application changes its
//! shape, and before going back to an earlier copy, which is itself something
//! a person may want back.
//!
//! # A copy is a whole database
//!
//! `VACUUM INTO` writes one consistent file whatever is going on at the time,
//! and leaves out the space deleted rows held. Copying the file with the
//! operating system would do neither. Each is a library database in its own
//! right: put in place of `library.db` by hand, it opens.
//!
//! # When it was made is in its name
//!
//! `2026-04-01_09-30-00_daily.db`, in UTC. The date a file system keeps is the
//! date the file arrived, so a library copied to a new drive would have every
//! backup made that afternoon. The name also says why it was made.
//!
//! # A damaged database is set aside, never written over
//!
//! A database that will not open would otherwise be a window that never
//! appears. [`open`] moves it aside under a name that says what it is, puts
//! the newest copy that is whole in its place, and says so.

use std::fs;
use std::path::{Path, PathBuf};

use rusqlite::{backup, params, Connection, ErrorCode, OpenFlags};

use crate::store::schema;

/// The folder copies are kept in, beside the database.
pub const DIR: &str = "backups";

/// A day, less the few hours by which somebody opens it earlier than
/// yesterday.
const DAY: i64 = 20 * 60 * 60;

/// How many of the copies made without being asked for are kept: the newest
/// this many, and one for each month before those.
const RECENT: usize = 10;
const MONTHS: usize = 12;

const SUFFIX: &str = ".db";

/// Why a copy was made.
#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Why {
    /// The first opening of a day.
    Daily,
    /// A newer application was about to change the database's shape.
    Update,
    /// A person was going back to an earlier copy.
    Restore,
    /// A person asked. Never thinned out.
    Asked,
}

impl Why {
    const ALL: [Why; 4] = [Why::Daily, Why::Update, Why::Restore, Why::Asked];

    fn word(self) -> &'static str {
        match self {
            Why::Daily => "daily",
            Why::Update => "update",
            Why::Restore => "restore",
            Why::Asked => "asked",
        }
    }
}

/// One copy.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Copy {
    /// Its file name, which is what everything here calls it by.
    pub name: String,
    /// When it was made, in seconds since 1970.
    pub at: i64,
    pub why: Why,
    pub size: u64,
}

/// Why a copy could not be made or gone back to.
#[derive(Debug)]
pub enum BackupError {
    Io(std::io::Error),
    Database(rusqlite::Error),
    /// No copy has that name.
    Missing(String),
    /// The copy is not a whole library.
    Damaged(String),
    /// The copy was written by a newer application than this one.
    Newer(String),
}

impl std::fmt::Display for BackupError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Io(error) => write!(f, "{error}"),
            Self::Database(error) => write!(f, "{error}"),
            Self::Missing(name) => write!(f, "no backup is called {name:?}"),
            Self::Damaged(name) => write!(f, "{name:?} is damaged"),
            Self::Newer(name) => write!(f, "{name:?} was written by a newer Yukifile"),
        }
    }
}

impl std::error::Error for BackupError {}

impl From<std::io::Error> for BackupError {
    fn from(error: std::io::Error) -> Self {
        Self::Io(error)
    }
}

impl From<rusqlite::Error> for BackupError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Database(error)
    }
}

/// Every copy in a folder, newest first. A file that is not named like one is
/// somebody else's and is passed over.
pub fn list(dir: &Path) -> Result<Vec<Copy>, BackupError> {
    let entries = match fs::read_dir(dir) {
        Ok(entries) => entries,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => return Ok(Vec::new()),
        Err(error) => return Err(error.into()),
    };
    let clock = Connection::open_in_memory()?;
    let mut found = Vec::new();
    for entry in entries {
        let entry = entry?;
        let Some(name) = entry.file_name().to_str().map(str::to_string) else { continue };
        let Some((at, why)) = read_name(&clock, &name)? else { continue };
        found.push(Copy { name, at, why, size: entry.metadata()?.len() });
    }
    found.sort_by(|a, b| (b.at, &b.name).cmp(&(a.at, &a.name)));
    Ok(found)
}

/// Copy the database as it is now, and thin out the old ones.
pub fn take(connection: &Connection, dir: &Path, why: Why) -> Result<Copy, BackupError> {
    let copy = take_at(connection, dir, why, now(connection)?)?;
    thin(dir)?;
    Ok(copy)
}

fn take_at(connection: &Connection, dir: &Path, why: Why, at: i64) -> Result<Copy, BackupError> {
    fs::create_dir_all(dir)?;
    // Two in one second are two copies: the later takes the next free second
    // rather than the earlier one's name.
    let (at, name) = (at..)
        .map(|at| Ok::<_, rusqlite::Error>((at, name_of(connection, at, why)?)))
        .find(|named| named.as_ref().map_or(true, |(_, name)| !dir.join(name).exists()))
        .expect("the seconds do not run out")?;

    // Written under another name first, so that a copy cut short by a full
    // disk is never mistaken for one.
    let path = dir.join(&name);
    let writing = path.with_extension("writing");
    let _ = fs::remove_file(&writing);
    if let Err(error) = connection.execute("VACUUM INTO ?1", params![writing.to_string_lossy()]) {
        let _ = fs::remove_file(&writing);
        return Err(error.into());
    }
    fs::rename(&writing, &path)?;
    Ok(Copy { name, at, why, size: fs::metadata(&path)?.len() })
}

/// Throw a copy away.
pub fn remove(dir: &Path, name: &str) -> Result<(), BackupError> {
    fs::remove_file(find(dir, name)?).map_err(BackupError::from)
}

/// How many things a copy knows of, which is what tells one from another.
pub fn count(dir: &Path, name: &str) -> Result<i64, BackupError> {
    let copy = open_copy(&find(dir, name)?)?;
    Ok(copy.query_row("SELECT count(*) FROM objects", [], |row| row.get(0))?)
}

/// Make the library what it was when a copy was made.
///
/// What it is now is copied first, and that copy is what comes back. The
/// connection stays open throughout: everything holding it sees the other
/// library at its next question. Files on disk are not touched.
pub fn restore(connection: &mut Connection, dir: &Path, name: &str) -> Result<Copy, BackupError> {
    let path = find(dir, name)?;
    let source = whole(&path, name)?;
    let kept = take_at(connection, dir, Why::Restore, now(connection)?)?;
    backup::Backup::new(&source, connection)?.run_to_completion(1024, std::time::Duration::ZERO, None)?;
    schema::migrate(connection)?;
    // Not before: the copy being read may be one that thinning drops, and a
    // file in use cannot be dropped everywhere. The library is back whether
    // or not this works, and the next copy tries again.
    drop(source);
    let _ = thin(dir);
    Ok(kept)
}

/// A library opened, and what had to be done to open it.
pub struct Opened {
    pub connection: Connection,
    /// The copy it was brought back from, when the database was damaged.
    pub recovered: Option<Copy>,
}

/// Open a library's database, copying it when it is time to.
///
/// `path` is the database; copies go into [`DIR`] beside it. A copy that
/// cannot be made is told to `complain` and stops nothing: a library on a
/// full disk still has to open.
pub fn open(path: &Path, mut complain: impl FnMut(BackupError)) -> Result<Opened, BackupError> {
    let dir = path.with_file_name(DIR);
    if !path.exists() {
        return Ok(Opened { connection: schema::open(path)?, recovered: None });
    }

    match sound(path) {
        Ok(Some(before)) => {
            if let Err(error) = due(&before, path, &dir).and_then(|why| match why {
                Some(why) => take(&before, &dir, why).map(Some),
                None => Ok(None),
            }) {
                complain(error);
            }
            drop(before);
            Ok(Opened { connection: schema::open(path)?, recovered: None })
        }
        Ok(None) => {
            let copy = recover(path, &dir)?;
            Ok(Opened { connection: schema::open(path)?, recovered: Some(copy) })
        }
        Err(error) => Err(error),
    }
}

/// Which copy is due before this library is used, if any.
fn due(connection: &Connection, path: &Path, dir: &Path) -> Result<Option<Why>, BackupError> {
    let version: i64 = connection.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if version == 0 {
        // Nothing has been written to it yet.
        return Ok(None);
    }
    if version < schema::latest_version() {
        return Ok(Some(Why::Update));
    }
    let Some(last) = list(dir)?.into_iter().map(|copy| copy.at).max() else {
        return Ok(Some(Why::Daily));
    };
    let now = now(connection)?;
    // A library nobody changed since is already copied. Its date is asked of
    // the file system, whose clock is this one's: a drive that disagrees costs
    // a copy too many or puts one off until the next change.
    let changed = fs::metadata(path)?
        .modified()
        .ok()
        .and_then(|at| at.duration_since(std::time::UNIX_EPOCH).ok())
        .is_none_or(|at| at.as_secs() as i64 > last);
    Ok((changed && now - last >= DAY).then_some(Why::Daily))
}

/// The database if it is whole, or nothing if it is damaged. Any other reason
/// it will not open -- a drive gone, a file held by something else -- is an
/// error, since nothing here would mend it.
fn sound(path: &Path) -> Result<Option<Connection>, BackupError> {
    let checked = Connection::open(path).and_then(|connection| {
        let verdict: String = connection.query_row("PRAGMA quick_check(1)", [], |row| row.get(0))?;
        Ok((verdict == "ok").then_some(connection))
    });
    match checked {
        Ok(answer) => Ok(answer),
        Err(error) if is_damage(&error) => Ok(None),
        Err(error) => Err(error.into()),
    }
}

fn is_damage(error: &rusqlite::Error) -> bool {
    matches!(error.sqlite_error_code(), Some(ErrorCode::DatabaseCorrupt | ErrorCode::NotADatabase))
}

/// Put the newest whole copy where a damaged database was.
fn recover(path: &Path, dir: &Path) -> Result<Copy, BackupError> {
    let damaged = || BackupError::Damaged(file_name(path));
    let copy = list(dir)?
        .into_iter()
        .find(|copy| whole(&dir.join(&copy.name), &copy.name).is_ok())
        .ok_or_else(damaged)?;
    let aside = (1..)
        .map(|n| path.with_file_name(format!("library-damaged-{n}.db")))
        .find(|aside| !aside.exists())
        .expect("the numbers do not run out");
    fs::rename(path, aside)?;
    // A journal left beside it belongs to the damaged one, and SQLite would
    // play it back into the copy.
    let _ = fs::remove_file(path.with_file_name(format!("{}-journal", file_name(path))));
    fs::copy(dir.join(&copy.name), path)?;
    Ok(copy)
}

/// A copy, opened to be read, if it is a whole library this application knows.
fn whole(path: &Path, name: &str) -> Result<Connection, BackupError> {
    let damaged = || BackupError::Damaged(name.to_string());
    let copy = open_copy(path)?;
    let verdict: String = copy.query_row("PRAGMA quick_check(1)", [], |row| row.get(0)).map_err(|_| damaged())?;
    let version: i64 = copy.pragma_query_value(None, "user_version", |row| row.get(0))?;
    if verdict != "ok" || version == 0 {
        return Err(damaged());
    }
    if version > schema::latest_version() {
        return Err(BackupError::Newer(name.to_string()));
    }
    Ok(copy)
}

fn open_copy(path: &Path) -> Result<Connection, BackupError> {
    Ok(Connection::open_with_flags(path, OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX)?)
}

/// Where a copy is. Its name is compared with the ones there are, so a name
/// is never a path to anything else.
fn find(dir: &Path, name: &str) -> Result<PathBuf, BackupError> {
    list(dir)?
        .into_iter()
        .find(|copy| copy.name == name)
        .map(|copy| dir.join(copy.name))
        .ok_or_else(|| BackupError::Missing(name.to_string()))
}

/// Drop the copies nobody asked for beyond the newest few and one a month.
fn thin(dir: &Path) -> Result<(), BackupError> {
    let made: Vec<Copy> = list(dir)?.into_iter().filter(|copy| copy.why != Why::Asked).collect();
    let mut months: Vec<&str> = Vec::new();
    for copy in made.iter().skip(RECENT) {
        let month = &copy.name[..7];
        if months.len() < MONTHS && !months.contains(&month) {
            months.push(month);
        } else {
            fs::remove_file(dir.join(&copy.name))?;
        }
    }
    Ok(())
}

fn now(clock: &Connection) -> rusqlite::Result<i64> {
    clock.query_row("SELECT unixepoch()", [], |row| row.get(0))
}

fn name_of(clock: &Connection, at: i64, why: Why) -> rusqlite::Result<String> {
    let date: String =
        clock.query_row("SELECT strftime('%Y-%m-%d_%H-%M-%S', ?1, 'unixepoch')", [at], |row| row.get(0))?;
    Ok(format!("{date}_{}{SUFFIX}", why.word()))
}

/// When and why, from a name [`name_of`] made, or nothing for any other.
fn read_name(clock: &Connection, name: &str) -> rusqlite::Result<Option<(i64, Why)>> {
    let Some(stem) = name.strip_suffix(SUFFIX).filter(|stem| stem.is_ascii() && stem.len() > 20) else {
        return Ok(None);
    };
    let (date, word) = (&stem[..19], &stem[20..]);
    let Some(why) = Why::ALL.into_iter().find(|why| why.word() == word) else { return Ok(None) };
    let spelled = format!("{} {}", &date[..10], date[11..].replace('-', ":"));
    let at: Option<i64> = clock.query_row("SELECT unixepoch(?1)", [spelled], |row| row.get(0))?;
    match at {
        Some(at) if name_of(clock, at, why)? == name => Ok(Some((at, why))),
        _ => Ok(None),
    }
}

fn file_name(path: &Path) -> String {
    path.file_name().map(|name| name.to_string_lossy().into_owned()).unwrap_or_default()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A folder of its own for one test, gone when the test is.
    struct Folder(PathBuf);

    impl Folder {
        fn new(name: &str) -> Self {
            let path = std::env::temp_dir().join(format!("yukifile-backup-{}-{name}", std::process::id()));
            let _ = fs::remove_dir_all(&path);
            fs::create_dir_all(&path).unwrap();
            Self(path)
        }

        fn database(&self) -> PathBuf {
            self.0.join("library.db")
        }

        fn copies(&self) -> PathBuf {
            self.0.join(DIR)
        }

        fn open(&self) -> Opened {
            open(&self.database(), |error| panic!("no copy could be made: {error}")).unwrap()
        }
    }

    impl Drop for Folder {
        fn drop(&mut self) {
            let _ = fs::remove_dir_all(&self.0);
        }
    }

    fn add(connection: &Connection, id: i64) {
        connection.execute("INSERT INTO objects (id) VALUES (?1)", [id]).unwrap();
    }

    fn objects(connection: &Connection) -> Vec<i64> {
        let mut asked = connection.prepare("SELECT id FROM objects ORDER BY id").unwrap();
        let ids = asked.query_map([], |row| row.get(0)).unwrap();
        ids.collect::<Result<_, _>>().unwrap()
    }

    const APRIL: i64 = 1_775_035_800; // 2026-04-01 09:30:00

    #[test]
    fn a_copy_says_when_and_why_in_its_name() {
        let folder = Folder::new("named");
        let library = schema::open_in_memory().unwrap();
        let copy = take_at(&library, &folder.0, Why::Asked, APRIL).unwrap();
        assert_eq!(copy.name, "2026-04-01_09-30-00_asked.db");
        assert_eq!(list(&folder.0).unwrap(), [copy]);
    }

    #[test]
    fn two_copies_in_one_second_are_both_kept() {
        let folder = Folder::new("twice");
        let library = schema::open_in_memory().unwrap();
        take_at(&library, &folder.0, Why::Asked, APRIL).unwrap();
        take_at(&library, &folder.0, Why::Asked, APRIL).unwrap();
        assert_eq!(list(&folder.0).unwrap().iter().map(|copy| copy.at).collect::<Vec<_>>(), [APRIL + 1, APRIL]);
    }

    #[test]
    fn a_file_that_is_not_a_copy_is_passed_over() {
        let folder = Folder::new("strangers");
        for name in ["notes.txt", "2026-04-01_09-30-00_why.db", "2026-13-41_09-30-00_daily.db", "库.db", "x.db"] {
            fs::write(folder.0.join(name), "").unwrap();
        }
        assert_eq!(list(&folder.0).unwrap(), []);
    }

    #[test]
    fn going_back_brings_back_what_was_and_keeps_what_is() {
        let folder = Folder::new("back");
        let mut library = schema::open_in_memory().unwrap();
        add(&library, 1);
        let earlier = take(&library, &folder.0, Why::Asked).unwrap();
        add(&library, 2);

        let kept = restore(&mut library, &folder.0, &earlier.name).unwrap();
        assert_eq!(objects(&library), [1]);
        assert_eq!(count(&folder.0, &kept.name).unwrap(), 2);

        restore(&mut library, &folder.0, &kept.name).unwrap();
        assert_eq!(objects(&library), [1, 2]);
    }

    #[test]
    fn going_back_leaves_foreign_keys_on() {
        let folder = Folder::new("keys");
        let mut library = schema::open_in_memory().unwrap();
        let copy = take(&library, &folder.0, Why::Asked).unwrap();
        restore(&mut library, &folder.0, &copy.name).unwrap();
        let on: bool = library.pragma_query_value(None, "foreign_keys", |row| row.get(0)).unwrap();
        assert!(on);
    }

    #[test]
    fn a_damaged_copy_is_refused_and_changes_nothing() {
        let folder = Folder::new("refused");
        let mut library = schema::open_in_memory().unwrap();
        add(&library, 1);
        let copy = take(&library, &folder.0, Why::Asked).unwrap();
        fs::write(folder.0.join(&copy.name), "not a database at all, only words, and enough of them").unwrap();
        assert!(matches!(restore(&mut library, &folder.0, &copy.name), Err(BackupError::Damaged(_))));
        assert_eq!(objects(&library), [1]);
    }

    #[test]
    fn a_name_is_never_a_way_to_another_file() {
        let folder = Folder::new("names");
        fs::write(folder.0.join("precious.txt"), "keep").unwrap();
        for name in ["precious.txt", "../precious.txt", ""] {
            assert!(matches!(remove(&folder.0, name), Err(BackupError::Missing(_))));
        }
        assert!(folder.0.join("precious.txt").exists());
    }

    #[test]
    fn a_new_library_is_not_copied_and_a_used_one_is_once_a_day() {
        let folder = Folder::new("daily");
        add(&folder.open().connection, 1);
        assert_eq!(list(&folder.copies()).unwrap(), []);

        add(&folder.open().connection, 2);
        let copies = list(&folder.copies()).unwrap();
        assert_eq!(copies.iter().map(|copy| copy.why).collect::<Vec<_>>(), [Why::Daily]);
        assert_eq!(count(&folder.copies(), &copies[0].name).unwrap(), 1);

        folder.open();
        assert_eq!(list(&folder.copies()).unwrap().len(), 1);
    }

    #[test]
    fn an_older_library_is_copied_before_it_is_changed() {
        let folder = Folder::new("older");
        {
            let library = folder.open().connection;
            library.pragma_update(None, "user_version", schema::latest_version() - 1).unwrap();
        }
        // The last migration is already in it, so opening fails; what matters
        // is that the copy was made before that was tried.
        let _ = open(&folder.database(), |error| panic!("{error}"));
        assert_eq!(list(&folder.copies()).unwrap()[0].why, Why::Update);
    }

    #[test]
    fn a_damaged_library_opens_from_its_newest_whole_copy() {
        let folder = Folder::new("damaged");
        {
            let library = folder.open().connection;
            add(&library, 1);
            take_at(&library, &folder.copies(), Why::Daily, APRIL).unwrap();
            add(&library, 2);
            take_at(&library, &folder.copies(), Why::Daily, APRIL + 100).unwrap();
        }
        fs::write(folder.copies().join("2026-04-01_09-31-40_daily.db"), "damaged as well, and longer than a header").unwrap();
        fs::write(folder.database(), "this was a database until the power went out, and is not one now").unwrap();

        let opened = folder.open();
        assert_eq!(objects(&opened.connection), [1]);
        assert_eq!(opened.recovered.map(|copy| copy.at), Some(APRIL));
        assert!(folder.0.join("library-damaged-1.db").exists());
    }

    #[test]
    fn a_damaged_library_with_no_copy_is_left_where_it_is() {
        let folder = Folder::new("hopeless");
        fs::write(folder.database(), "this was a database until the power went out, and is not one now").unwrap();
        assert!(matches!(open(&folder.database(), |_| ()), Err(BackupError::Damaged(_))));
        assert!(folder.database().exists());
    }

    #[test]
    fn the_newest_few_stay_and_then_one_a_month_and_all_that_were_asked_for() {
        let folder = Folder::new("thinned");
        let library = schema::open_in_memory().unwrap();
        // One every five days for a year, back from April.
        for n in 0..73 {
            take_at(&library, &folder.0, Why::Daily, APRIL - n * 5 * 86_400).unwrap();
        }
        take_at(&library, &folder.0, Why::Asked, APRIL - 363 * 86_400).unwrap();
        thin(&folder.0).unwrap();

        let left = list(&folder.0).unwrap();
        assert_eq!(left.iter().filter(|copy| copy.why == Why::Asked).count(), 1);
        let made: Vec<&str> = left.iter().filter(|copy| copy.why == Why::Daily).map(|copy| &copy.name[..7]).collect();
        assert_eq!(made.len(), RECENT + 11);
        assert_eq!(made[RECENT..].iter().collect::<std::collections::BTreeSet<_>>().len(), 11);
    }
}
