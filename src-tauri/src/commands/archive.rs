//! Listing what an archive holds, without unpacking it.
//!
//! Reading an archive is a command a plugin calls, not a step in a scan. The
//! core has no reason to open every zip it walks past, and doing so would put
//! the cost of a 35 GB library's archives into a scan that only needed to know
//! the files exist.
//!
//! Listing is not extracting. A zip's central directory holds every entry's
//! name and size, so answering "what is in here" costs a seek and a few
//! kilobytes rather than the gigabyte the archive weighs. That difference is
//! what makes a third of a large library visible: 103 archives were never
//! unpacked, 54 of them holding unitypackages, and a scanner that only sees
//! loose files is blind to all of it.
//!
//! What an archive's contents *mean* is not decided here. A plugin reading
//! this list may conclude things about it; this module reports names and
//! sizes.

use std::fs::File;
use std::io::{self, Read};
use std::path::Path;

use crate::files::names;

/// One entry inside an archive.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Member {
    /// The name as the archive stores it, with `/` separators.
    pub path: String,
    /// Uncompressed size. Zero for a directory entry.
    pub size: u64,
    pub compressed_size: u64,
    pub is_dir: bool,
    /// The checksum of its bytes, as the archive keeps it.
    pub crc: u32,
    /// True when the stored name escapes the archive root — `../` segments,
    /// an absolute path, or a Windows drive letter.
    ///
    /// Nothing is extracted here, so this cannot overwrite a file today. It is
    /// reported because the name still reaches a database and a screen, and a
    /// caller that later grows an extract command needs the flag to already be
    /// in the data rather than discovering it needs one.
    pub escapes_root: bool,
}

/// What an archive holds.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Listing {
    pub members: Vec<Member>,
}

impl Listing {
    /// Total uncompressed size of everything inside.
    pub fn unpacked_size(&self) -> u64 {
        self.members.iter().map(|member| member.size).sum()
    }

    /// Members whose stored name escapes the archive root.
    pub fn escaping(&self) -> impl Iterator<Item = &Member> {
        self.members.iter().filter(|member| member.escapes_root)
    }

    /// Files only, without the directory entries some writers include.
    pub fn files(&self) -> impl Iterator<Item = &Member> {
        self.members.iter().filter(|member| !member.is_dir)
    }
}

/// Why an archive could not be listed.
#[derive(Debug)]
pub enum ArchiveError {
    /// The file could not be opened.
    Unreadable(io::Error),
    /// The file is not a zip, or is damaged.
    ///
    /// A large library has one RAR that could not be opened at all. That is
    /// a fact to record about the object, not a scan failure.
    NotAnArchive(String),
    /// It is locked with a password.
    Locked,
}

impl std::fmt::Display for ArchiveError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unreadable(error) => write!(f, "cannot open: {error}"),
            Self::NotAnArchive(reason) => write!(f, "not a readable archive: {reason}"),
            Self::Locked => write!(f, "locked with a password"),
        }
    }
}

impl std::error::Error for ArchiveError {}

/// List an archive's contents without unpacking it.
pub fn list(path: &Path) -> Result<Listing, ArchiveError> {
    let mut archive = opened(path)?;
    let decoder = NameDecoder::for_archive(&mut archive);
    let mut members = Vec::with_capacity(archive.len());

    for index in 0..archive.len() {
        // A damaged entry in the middle does not lose the ones around it: a
        // partly readable archive still tells the user more than nothing.
        let Ok(entry) = archive.by_index_raw(index) else {
            continue;
        };
        let stored = decoder.decode(entry.name_raw());

        members.push(Member {
            escapes_root: escapes_root(&stored),
            path: normalise(&stored),
            size: entry.size(),
            compressed_size: entry.compressed_size(),
            is_dir: entry.is_dir(),
            crc: entry.crc32(),
        });
    }

    members.sort_by(|left, right| left.path.cmp(&right.path));
    Ok(Listing { members })
}

/// The bytes of one member, by its stored name, up to a limit.
///
/// The one place the core reads inside a zip. It exists for covers: a promo
/// image in a never-unpacked archive is the cover a person wants, and the
/// bytes go from here into `cover::store` without passing through a plugin.
/// The limit is what keeps a 4 GB member from being read into memory
/// because somebody clicked the wrong row.
pub fn read_member(path: &Path, member: &str, limit: u64) -> Result<Vec<u8>, ArchiveError> {
    let mut archive = opened(path)?;
    let entry = member_of(&mut archive, member)?;
    if entry.size() > limit {
        return Err(ArchiveError::NotAnArchive(format!(
            "{member:?} is {} bytes, over the {limit} byte limit",
            entry.size()
        )));
    }
    let mut bytes = Vec::with_capacity(entry.size() as usize);
    entry
        .take(limit)
        .read_to_end(&mut bytes)
        .map_err(ArchiveError::Unreadable)?;
    Ok(bytes)
}

/// How large one member is once unpacked, by the archive's word.
pub fn size_of(path: &Path, member: &str) -> Result<u64, ArchiveError> {
    let mut archive = opened(path)?;
    let index = index_of(&mut archive, member)
        .ok_or_else(|| ArchiveError::NotAnArchive(format!("no member {member:?}")))?;
    let size = archive.by_index_raw(index).map_err(refused)?.size();
    Ok(size)
}

/// Write one member out to a file.
///
/// For opening something that is still inside its archive. Streamed, because
/// the packages people open this way run to a gigabyte, and written beside the
/// target first, so a copy that was interrupted is never opened as if whole. A
/// target of the right size is left alone: opening the same thing twice should
/// not unpack it twice.
pub fn extract_member(path: &Path, member: &str, target: &Path) -> Result<(), ArchiveError> {
    let mut archive = opened(path)?;
    let mut entry = member_of(&mut archive, member)?;
    if target.metadata().is_ok_and(|held| held.len() == entry.size()) {
        return Ok(());
    }
    let partial = target.with_extension("partial");
    let mut out = File::create(&partial).map_err(ArchiveError::Unreadable)?;
    io::copy(&mut entry, &mut out).map_err(ArchiveError::Unreadable)?;
    drop(out);
    std::fs::rename(&partial, target).map_err(ArchiveError::Unreadable)
}

/// Unpack a whole archive into a folder, up to a total size if there is one.
///
/// An archive with a name that leaves its folder is refused outright rather
/// than unpacked without it: nobody writes one by accident. A name the disk
/// would refuse is not: a shop writing on a Mac may call a file `Dress: v2?`, and
/// that is unpacked under the nearest name that works. What a Mac adds for
/// itself is left out.
pub fn extract_all(path: &Path, into: &Path, limit: Option<u64>) -> Result<(), ArchiveError> {
    let mut archive = opened(path)?;
    let decoder = NameDecoder::for_archive(&mut archive);
    let too_large = || ArchiveError::NotAnArchive("it unpacks to more than there is room for".to_string());
    let mut left = limit;

    for index in 0..archive.len() {
        let mut entry = archive.by_index(index).map_err(refused)?;
        let stored = decoder.decode(entry.name_raw());
        if escapes_root(&stored) {
            return Err(ArchiveError::NotAnArchive(format!("{stored:?} would land outside it")));
        }
        let member = normalise(&stored);
        if is_clutter(&member) || entry.is_symlink() {
            continue;
        }
        let parts: Vec<String> = member.split('/').filter(|part| !part.is_empty()).map(names::nearest).collect();
        let Some((name, folders)) = parts.split_last() else { continue };
        let folder = into.join(folders.join("/"));
        if entry.is_dir() {
            std::fs::create_dir_all(folder.join(name)).map_err(ArchiveError::Unreadable)?;
            continue;
        }
        std::fs::create_dir_all(&folder).map_err(ArchiveError::Unreadable)?;
        // `a.txt` and `A.txt` are two members and, on Windows, one file.
        let target = folder.join(names::free_in(&folder, name));
        let mut out = File::create_new(target).map_err(ArchiveError::Unreadable)?;
        // Counted as it is written: what an archive says of its own size is
        // the archive's word.
        let written = match left {
            Some(left) => io::copy(&mut entry.by_ref().take(left + 1), &mut out),
            None => io::copy(&mut entry, &mut out),
        }
        .map_err(damaged)?;
        if let Some(room) = &mut left {
            *room = room.checked_sub(written).ok_or_else(too_large)?;
        }
    }
    Ok(())
}

/// Folders and files a Mac puts into every archive it makes.
pub fn is_clutter(member: &str) -> bool {
    member.split('/').next() == Some("__MACOSX") || member.rsplit('/').next() == Some(".DS_Store")
}

/// Bytes that stop making sense part way are the archive's fault, not the
/// disk's.
fn damaged(error: io::Error) -> ArchiveError {
    match error.kind() {
        io::ErrorKind::InvalidData | io::ErrorKind::InvalidInput | io::ErrorKind::UnexpectedEof => {
            ArchiveError::NotAnArchive(format!("it is damaged: {error}"))
        }
        _ => ArchiveError::Unreadable(error),
    }
}

fn refused(error: zip::result::ZipError) -> ArchiveError {
    match error {
        zip::result::ZipError::UnsupportedArchive(why) if why == zip::result::ZipError::PASSWORD_REQUIRED => {
            ArchiveError::Locked
        }
        error => ArchiveError::NotAnArchive(error.to_string()),
    }
}

type Zip = zip::ZipArchive<File>;

/// Open an archive.
fn opened(path: &Path) -> Result<Zip, ArchiveError> {
    let file = File::open(path).map_err(ArchiveError::Unreadable)?;
    zip::ZipArchive::new(file).map_err(|error| ArchiveError::NotAnArchive(error.to_string()))
}

/// One member, by the name `list` gave it.
fn member_of<'a>(archive: &'a mut Zip, member: &str) -> Result<zip::read::ZipFile<'a, File>, ArchiveError> {
    let index = index_of(archive, member)
        .ok_or_else(|| ArchiveError::NotAnArchive(format!("no member {member:?}")))?;
    archive.by_index(index).map_err(refused)
}

/// Where a member sits, by the name `list` gave it.
pub fn index_of(archive: &mut Zip, member: &str) -> Option<usize> {
    let decoder = NameDecoder::for_archive(archive);
    (0..archive.len()).find(|&index| {
        archive
            .by_index_raw(index)
            .is_ok_and(|entry| normalise(&decoder.decode(entry.name_raw())) == member)
    })
}

/// How the names in one archive are spelled.
///
/// A zip says whether a name is UTF-8 and, when it is not, says nothing more:
/// the bytes are in whatever the writer's Windows was set to. Japanese shops
/// ship Shift_JIS names to this day, and reading those as the specification's
/// fallback turns a folder of outfits into a page of box-drawing characters.
/// Guessed once from every name together, since one short name is not enough
/// to tell Shift_JIS from GBK.
struct NameDecoder(&'static encoding_rs::Encoding);

impl NameDecoder {
    fn for_archive(archive: &mut Zip) -> Self {
        let mut detector = chardetng::EncodingDetector::new(chardetng::Iso2022JpDetection::Deny);
        for index in 0..archive.len() {
            if let Ok(entry) = archive.by_index_raw(index) {
                let raw = entry.name_raw();
                if std::str::from_utf8(raw).is_err() {
                    detector.feed(raw, false);
                    detector.feed(b"\n", false);
                }
            }
        }
        detector.feed(b"", true);
        Self(detector.guess(None, chardetng::Utf8Detection::Deny))
    }

    fn decode(&self, raw: &[u8]) -> String {
        match std::str::from_utf8(raw) {
            Ok(name) => name.to_string(),
            Err(_) => self.0.decode_without_bom_handling(raw).0.into_owned(),
        }
    }
}

/// Whether a stored name would land outside the archive root if extracted.
///
/// Three shapes: a `..` segment, a leading `/`, and a Windows drive letter.
/// The check runs on the stored name before normalisation, since normalising
/// first would be the bug.
fn escapes_root(stored: &str) -> bool {
    let unified = stored.replace('\\', "/");

    unified.starts_with('/')
        || unified.split('/').any(|segment| segment == "..")
        || unified.chars().nth(1) == Some(':')
}

/// The stored name with `\` separators unified to `/`.
///
/// Zip requires `/`, but writers on Windows have produced `\` for decades, and
/// a name that mixes them reads as one long segment otherwise.
fn normalise(stored: &str) -> String {
    stored.replace('\\', "/")
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Write;
    use std::path::PathBuf;

    /// A file that deletes itself.
    struct TempFile(PathBuf);

    impl TempFile {
        fn new(label: &str) -> Self {
            let unique = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .expect("clock")
                .as_nanos();
            Self(std::env::temp_dir().join(format!("yukifile-{label}-{unique}.zip")))
        }

        fn path(&self) -> &Path {
            &self.0
        }
    }

    impl Drop for TempFile {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.0);
        }
    }

    /// Build a zip holding the given entries.
    fn zip_with(label: &str, entries: &[(&str, &[u8])]) -> TempFile {
        let file = TempFile::new(label);
        let handle = File::create(file.path()).expect("create");
        let mut writer = zip::ZipWriter::new(handle);
        let options: zip::write::FileOptions<'_, ()> = zip::write::FileOptions::default();

        for (name, contents) in entries {
            writer.start_file(*name, options).expect("start entry");
            writer.write_all(contents).expect("write entry");
        }
        writer.finish().expect("finish");
        file
    }

    fn names(listing: &Listing) -> Vec<&str> {
        listing.members.iter().map(|member| member.path.as_str()).collect()
    }

    // --- listing ----------------------------------------------------------

    #[test]
    fn an_archive_lists_what_it_holds() {
        let file = zip_with("basic", &[("readme.txt", b"hello"), ("body.fbx", b"mesh data")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(names(&listing), ["body.fbx", "readme.txt"]);
    }

    #[test]
    fn a_member_reports_its_unpacked_size() {
        let file = zip_with("sizes", &[("a.txt", b"12345")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(listing.members[0].size, 5);
        assert_eq!(listing.unpacked_size(), 5);
    }

    #[test]
    fn listing_does_not_unpack() {
        // The whole reason this is cheap. A listing of a large archive costs
        // the central directory, not the payload.
        let big = vec![b'x'; 2_000_000];
        let file = zip_with("large", &[("payload.bin", &big)]);

        let listing = list(file.path()).expect("list");
        assert_eq!(listing.unpacked_size(), 2_000_000);

        // Nothing was written next to the archive.
        let beside = file.path().with_extension("");
        assert!(!beside.exists(), "listing left something behind");
    }

    #[test]
    fn an_empty_archive_lists_nothing() {
        let file = zip_with("empty", &[]);
        assert!(list(file.path()).expect("list").members.is_empty());
    }

    #[test]
    fn the_order_is_the_same_every_run() {
        let file = zip_with("stable", &[("z.txt", b""), ("a.txt", b""), ("m/n.txt", b"")]);

        let first = list(file.path()).expect("first");
        let second = list(file.path()).expect("second");
        assert_eq!(names(&first), names(&second));
    }

    // --- the shape that matters -------------------------------------------

    #[test]
    fn a_zip_holding_a_unitypackage_reports_it() {
        // 103 archives in a large library were never unpacked, 54 of them
        // holding unitypackages. A scanner that only sees loose files is
        // blind to a third of the library.
        let file = zip_with(
            "vrc",
            &[
                ("Amber Parlor Maid/outfit.unitypackage", b"\x1f\x8b gzip"),
                ("Amber Parlor Maid/readme.txt", b"thanks"),
            ],
        );

        let listing = list(file.path()).expect("list");
        assert!(names(&listing).contains(&"Amber Parlor Maid/outfit.unitypackage"));
    }

    #[test]
    fn nested_paths_keep_their_shape() {
        let file = zip_with("nested", &[("Assets/[umbel-farm]/puffy-bob/body.fbx", b"x")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(names(&listing), ["Assets/[umbel-farm]/puffy-bob/body.fbx"]);
    }

    #[test]
    fn non_ascii_member_names_survive() {
        let file = zip_with("unicode", &[("朝霧と夕凪/body.fbx", b"x"), ("説明書.txt", b"y")]);
        let listing = list(file.path()).expect("list");

        assert!(names(&listing).iter().any(|n| n.contains("朝霧と夕凪")));
        assert!(names(&listing).contains(&"説明書.txt"));
    }

    #[test]
    fn files_can_be_separated_from_directory_entries() {
        let file = zip_with("dirs", &[("folder/", b""), ("folder/a.txt", b"x")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(listing.files().count(), 1);
        assert_eq!(listing.members.len(), 2);
    }

    // --- escaping members -------------------------------------------------

    #[test]
    fn a_member_climbing_out_is_flagged() {
        // Nothing is extracted here, so this cannot overwrite anything today.
        // The name still reaches a database and a screen, and an extract
        // command added later needs the flag already in the data.
        let file = zip_with("climb", &[("../../etc/passwd", b"x"), ("normal.txt", b"y")]);
        let listing = list(file.path()).expect("list");

        let escaping: Vec<&str> = listing.escaping().map(|m| m.path.as_str()).collect();
        assert_eq!(escaping, ["../../etc/passwd"]);
    }

    #[test]
    fn an_absolute_member_is_flagged() {
        let file = zip_with("absolute", &[("/etc/passwd", b"x")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(listing.escaping().count(), 1);
    }

    #[test]
    fn a_windows_drive_letter_is_flagged() {
        let file = zip_with("drive", &[("C:/Windows/System32/evil.dll", b"x")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(listing.escaping().count(), 1);
    }

    #[test]
    fn a_dotdot_inside_a_name_is_not_an_escape() {
        // `..cache` and `a..b` are ordinary names. Only a whole `..` segment
        // climbs out, which is why the check splits on separators rather than
        // searching for the substring.
        let file = zip_with("innocent", &[("..cache/a.txt", b"x"), ("a..b/c.txt", b"y")]);
        let listing = list(file.path()).expect("list");

        assert_eq!(listing.escaping().count(), 0, "an ordinary name was flagged");
    }

    #[test]
    fn an_ordinary_archive_flags_nothing() {
        let file = zip_with("clean", &[("a/b/c.txt", b"x"), ("readme.md", b"y")]);
        assert_eq!(list(file.path()).expect("list").escaping().count(), 0);
    }

    // --- trouble ----------------------------------------------------------

    #[test]
    fn a_missing_file_is_unreadable() {
        let missing = std::env::temp_dir().join("yukifile-nothing-here.zip");
        assert!(matches!(list(&missing), Err(ArchiveError::Unreadable(_))));
    }

    #[test]
    fn a_file_that_is_not_an_archive_says_so() {
        // A large library has one RAR that could not be opened at all. That
        // is a fact about the object, not a scan failure.
        let file = TempFile::new("notazip");
        std::fs::write(file.path(), b"this is not a zip file").expect("write");

        assert!(matches!(list(file.path()), Err(ArchiveError::NotAnArchive(_))));
    }

    #[test]
    fn an_error_carries_something_a_person_can_read() {
        let missing = std::env::temp_dir().join("yukifile-nothing-here.zip");
        let message = list(&missing).unwrap_err().to_string();

        assert!(message.contains("cannot open"), "got: {message}");
    }

    /// A stored (uncompressed) zip whose names are raw bytes, which the writer
    /// this crate uses will not produce: it only writes UTF-8.
    fn zip_named(names: &[&[u8]]) -> Vec<u8> {
        let mut out = Vec::new();
        let mut directory = Vec::new();
        for name in names {
            let offset = out.len() as u32;
            let length = (name.len() as u16).to_le_bytes();
            out.extend([0x50, 0x4b, 3, 4, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            out.extend([0u8; 12]);
            out.extend(length);
            out.extend([0, 0]);
            out.extend(*name);
            directory.extend([0x50, 0x4b, 1, 2, 10, 0, 10, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
            directory.extend([0u8; 12]);
            directory.extend(length);
            directory.extend([0u8; 12]);
            directory.extend(offset.to_le_bytes());
            directory.extend(*name);
        }
        let start = out.len() as u32;
        out.extend(&directory);
        out.extend([0x50, 0x4b, 5, 6, 0, 0, 0, 0]);
        out.extend((names.len() as u16).to_le_bytes());
        out.extend((names.len() as u16).to_le_bytes());
        out.extend((directory.len() as u32).to_le_bytes());
        out.extend(start.to_le_bytes());
        out.extend([0, 0]);
        out
    }

    #[test]
    fn names_in_shift_jis_are_read_as_japanese() {
        let names = ["衣装/ワンピース.png", "衣装/読んでください.txt", "衣装/説明書.txt"];
        let raw: Vec<Vec<u8>> = names.iter().map(|n| encoding_rs::SHIFT_JIS.encode(n).0.into_owned()).collect();
        let raw: Vec<&[u8]> = raw.iter().map(Vec::as_slice).collect();
        let file = TempFile::new("sjis");
        std::fs::write(file.path(), zip_named(&raw)).expect("write");

        let listing = list(file.path()).expect("list");
        let mut found: Vec<&str> = listing.members.iter().map(|m| m.path.as_str()).collect();
        found.sort_unstable();
        let mut wanted = names.to_vec();
        wanted.sort_unstable();
        assert_eq!(found, wanted);

        // And the name a listing gave is the one that finds the member again.
        assert!(read_member(file.path(), "衣装/説明書.txt", 10).is_ok());
    }

    #[test]
    fn a_member_is_written_out_whole_and_only_once() {
        let file = zip_with("extract", &[("a/one.txt", b"hello")]);
        let target = std::env::temp_dir().join(format!("yukifile-extracted-{}.txt", std::process::id()));

        extract_member(file.path(), "a/one.txt", &target).expect("extract");
        assert_eq!(std::fs::read(&target).expect("read"), b"hello");

        std::fs::write(&target, b"HELLO").expect("write");
        extract_member(file.path(), "a/one.txt", &target).expect("again");
        assert_eq!(std::fs::read(&target).expect("read"), b"HELLO", "a copy already there was unpacked again");
        std::fs::remove_file(&target).expect("clean");
    }
}
