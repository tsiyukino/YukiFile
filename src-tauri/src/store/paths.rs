//! Where objects sit on disk.
//!
//! An object has zero, one or several locations. A path belongs to exactly one
//! object — object-to-path is one-to-many, path-to-object stays one-to-one,
//! because a scan that finds a file has to know which object it belongs to and
//! move detection needs one answer rather than several.
//!
//! # This is the scanner's half of the store
//!
//! `values.rs` holds what an object *is*; this holds where it *lives*. They are
//! separate because the scanner rewrites locations on every pass and never
//! touches values, while an import rewrites values and never touches
//! locations. Two concerns that change on different schedules.
//!
//! Locations live in a typed table rather than under `fs#1/path` in `values_`
//! because they need a real unique constraint on the path and real integers for
//! sizes — which is the test `2026-09-02_core-properties.md` sets for a core
//! property, and `fs` is the only one that passes it today.

use rusqlite::{params, Connection};

use crate::scan::reconcile::Known;
use crate::scan::walk::Kind;

/// Record a location for an object.
///
/// Replaces the row if that path is already recorded for this object, so a
/// rescan that finds the same file with a new size updates it rather than
/// failing. A path claimed by a *different* object is an error, not an
/// overwrite: two objects claiming one file is the state the one-path-one-object
/// rule exists to prevent, and quietly reassigning it would hide a real
/// problem.
pub fn record(
    connection: &Connection,
    object: i64,
    path: &str,
    kind: Kind,
    size: Option<u64>,
    mtime: Option<i64>,
    hash: Option<&str>,
) -> rusqlite::Result<()> {
    connection.execute(
        "INSERT INTO object_paths (object_id, path, kind, size, mtime, hash)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6)
         ON CONFLICT (object_id, path) DO UPDATE SET
             kind = excluded.kind,
             size = excluded.size,
             mtime = excluded.mtime,
             hash = excluded.hash",
        params![object, path, kind_name(kind), size.map(|s| s as i64), mtime, hash],
    )?;
    Ok(())
}

/// Record a location a document claims, without forgetting what was observed.
///
/// An import names paths; it does not measure them. Re-recording a known
/// location through [`record`] would set its size, time and hash to nothing,
/// and a scanning plugin imports every product on every run, so each scan
/// wiped the hashes a rescan proves moves with. A document that leaves a path
/// out of its folders has not said it is a file either -- that is only the
/// default -- so an existing row keeps its kind, and only a positive claim
/// that it is a folder changes it.
pub fn claim(connection: &Connection, object: i64, path: &str, kind: Kind) -> rusqlite::Result<()> {
    connection.execute(
        "INSERT INTO object_paths (object_id, path, kind) VALUES (?1, ?2, ?3)
         ON CONFLICT (object_id, path) DO UPDATE SET kind = excluded.kind
         WHERE excluded.kind = 'folder'",
        params![object, path, kind_name(kind)],
    )?;
    Ok(())
}

/// Move a path from wherever it was to a new spelling.
///
/// The object keeps its identity, which is the whole point of detecting a move
/// rather than reporting a delete and an add: everything hung on that object —
/// values, edges, history — stays hung on it.
pub fn move_path(connection: &Connection, from: &str, to: &str) -> rusqlite::Result<()> {
    connection.execute(
        "UPDATE object_paths SET path = ?2 WHERE path = ?1",
        params![from, to],
    )?;
    Ok(())
}

/// Move a path and everything recorded beneath it.
///
/// Renaming a folder renames every file in it as far as the disk is concerned,
/// and an object made from one of those files would otherwise be reported
/// missing at the next look. Compared by prefix rather than with LIKE, because
/// a folder called `50%_off` is an ordinary name and a pattern.
pub fn move_tree(connection: &Connection, from: &str, to: &str) -> rusqlite::Result<usize> {
    connection.execute(
        "UPDATE object_paths SET path = ?2 || substr(path, length(?1) + 1)
         WHERE path = ?1 OR substr(path, 1, length(?1) + 1) = ?1 || '/'",
        params![from, to],
    )
}

/// Forget a path and everything beneath it, and say whose they were.
pub fn forget_tree(connection: &Connection, path: &str) -> rusqlite::Result<Vec<i64>> {
    let mut statement = connection.prepare(
        "DELETE FROM object_paths
         WHERE path = ?1 OR substr(path, 1, length(?1) + 1) = ?1 || '/'
         RETURNING object_id",
    )?;
    let mut holders: Vec<i64> = statement.query_map(params![path], |row| row.get(0))?.collect::<Result<_, _>>()?;
    holders.sort_unstable();
    holders.dedup();
    Ok(holders)
}

/// Refresh what is known about a location without changing which object owns it.
///
/// The hash is cleared rather than kept: size or mtime changing means the bytes
/// may have changed too, and a stale hash is worse than none because move
/// detection would trust it.
pub fn touch(
    connection: &Connection,
    path: &str,
    size: Option<u64>,
    mtime: Option<i64>,
) -> rusqlite::Result<()> {
    connection.execute(
        "UPDATE object_paths SET size = ?2, mtime = ?3, hash = NULL WHERE path = ?1",
        params![path, size.map(|s| s as i64), mtime],
    )?;
    Ok(())
}

/// Forget a location.
///
/// The object survives with one fewer location, possibly none. An object with
/// no location is a grouping, which is a legitimate thing to be — so this does
/// not delete the object, and nothing here decides that an object with nothing
/// left is worth removing.
pub fn forget(connection: &Connection, path: &str) -> rusqlite::Result<()> {
    connection.execute("DELETE FROM object_paths WHERE path = ?1", params![path])?;
    Ok(())
}

/// Objects with no location that hold no others either, oldest first.
pub fn placeless(connection: &Connection) -> rusqlite::Result<Vec<i64>> {
    let mut statement = connection.prepare(
        "SELECT id FROM objects
         WHERE id NOT IN (SELECT object_id FROM object_paths)
           AND id NOT IN (SELECT src FROM edges WHERE kind = 'contains')
         ORDER BY id",
    )?;
    let ids = statement.query_map([], |row| row.get(0))?.collect();
    ids
}

/// Every location the library knows, as reconcile wants them.
pub fn known(connection: &Connection) -> rusqlite::Result<Vec<Known>> {
    let mut statement = connection.prepare(
        "SELECT object_id, path, kind, size, mtime, hash FROM object_paths ORDER BY path",
    )?;

    let rows = statement.query_map([], |row| {
        let kind: String = row.get(2)?;
        Ok(Known {
            object: row.get(0)?,
            path: row.get(1)?,
            kind: if kind == "folder" { Kind::Folder } else { Kind::File },
            size: row.get::<_, Option<i64>>(3)?.map(|s| s as u64),
            mtime: row.get(4)?,
            hash: row.get(5)?,
        })
    })?;

    rows.collect()
}

/// One object's locations, with what is known about each.
///
/// Separate from [`of_object`], which returns paths alone: the object page
/// shows a size beside each path, and asking for the whole library's rows to
/// find one object's would not scale past the library it was written on.
pub fn located(connection: &Connection, object: i64) -> rusqlite::Result<Vec<Known>> {
    let mut statement = connection.prepare(
        "SELECT object_id, path, kind, size, mtime, hash FROM object_paths
         WHERE object_id = ?1 ORDER BY path",
    )?;

    let rows = statement.query_map(params![object], |row| {
        let kind: String = row.get(2)?;
        Ok(Known {
            object: row.get(0)?,
            path: row.get(1)?,
            kind: if kind == "folder" { Kind::Folder } else { Kind::File },
            size: row.get::<_, Option<i64>>(3)?.map(|s| s as u64),
            mtime: row.get(4)?,
            hash: row.get(5)?,
        })
    })?;

    rows.collect()
}

/// The first location of each object in a page, in one query.
///
/// A list shows a name per row, and most objects have no title — the name is
/// their filename. Reading that per row is one query per row; a library of 441
/// makes 441 round trips through the connection lock for a screenful of text.
///
/// Only the first path per object. An object spanning a folder and the zip
/// beside it needs both on its own page and neither in a list, where one name
/// per row is the whole point.
pub fn first_of_each(
    connection: &Connection,
    objects: &[i64],
) -> rusqlite::Result<std::collections::HashMap<i64, (String, String)>> {
    if objects.is_empty() {
        return Ok(std::collections::HashMap::new());
    }

    // Built rather than bound: rusqlite has no array parameter, and the ids
    // are i64 read out of this same database rather than anything a caller
    // typed, so there is nothing here a string could smuggle.
    let list = objects
        .iter()
        .map(|id| id.to_string())
        .collect::<Vec<_>>()
        .join(",");

    let sql = format!(
        "SELECT object_id, path, kind FROM object_paths
         WHERE object_id IN ({list}) ORDER BY object_id, path"
    );

    let mut statement = connection.prepare(&sql)?;
    let mut found = std::collections::HashMap::new();

    let rows = statement.query_map([], |row| {
        Ok((row.get::<_, i64>(0)?, row.get::<_, String>(1)?, row.get::<_, String>(2)?))
    })?;

    for row in rows {
        let (object, path, kind) = row?;
        // ORDER BY path means the first row for an object is the one kept.
        found.entry(object).or_insert((path, kind));
    }

    Ok(found)
}

/// Which object holds a path, if any.
pub fn object_at(connection: &Connection, path: &str) -> rusqlite::Result<Option<i64>> {
    connection
        .query_row(
            "SELECT object_id FROM object_paths WHERE path = ?1",
            params![path],
            |row| row.get(0),
        )
        .map(Some)
        .or_else(|error| match error {
            rusqlite::Error::QueryReturnedNoRows => Ok(None),
            other => Err(other),
        })
}

/// Every path one object sits at.
pub fn of_object(connection: &Connection, object: i64) -> rusqlite::Result<Vec<String>> {
    let mut statement = connection
        .prepare("SELECT path FROM object_paths WHERE object_id = ?1 ORDER BY path")?;
    let rows = statement.query_map(params![object], |row| row.get(0))?;
    rows.collect()
}

/// How the schema spells a kind.
fn kind_name(kind: Kind) -> &'static str {
    match kind {
        Kind::Folder => "folder",
        Kind::File => "file",
    }
}

/// Every location in the library, grouped by object, each object's sorted by
/// path as [`located`] sorts one object's.
pub fn all_located(
    connection: &Connection,
) -> rusqlite::Result<std::collections::HashMap<i64, Vec<Known>>> {
    let mut statement = connection.prepare(
        "SELECT object_id, path, kind, size, mtime, hash FROM object_paths
         ORDER BY object_id, path",
    )?;
    let rows = statement.query_map([], |row| {
        let kind: String = row.get(2)?;
        Ok(Known {
            object: row.get(0)?,
            path: row.get(1)?,
            kind: if kind == "folder" { Kind::Folder } else { Kind::File },
            size: row.get::<_, Option<i64>>(3)?.map(|s| s as u64),
            mtime: row.get(4)?,
            hash: row.get(5)?,
        })
    })?;
    let mut grouped: std::collections::HashMap<i64, Vec<Known>> = std::collections::HashMap::new();
    for row in rows {
        let known = row?;
        grouped.entry(known.object).or_default().push(known);
    }
    Ok(grouped)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::store::schema;
    use crate::store::values::Values;

    fn library() -> (Connection, i64) {
        let mut connection = Connection::open_in_memory().expect("open");
        schema::migrate(&mut connection).expect("migrate");
        connection.pragma_update(None, "foreign_keys", true).expect("fk");
        let mut values = Values::new();
        let object = values.create_object(&connection).expect("object");
        (connection, object)
    }

    #[test]
    fn a_location_is_recorded_and_read_back() {
        let (connection, object) = library();

        record(&connection, object, "a.zip", Kind::File, Some(42), Some(7), None)
            .expect("record");

        let all = known(&connection).expect("known");
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].path, "a.zip");
        assert_eq!(all[0].size, Some(42));
        assert_eq!(all[0].object, object);
    }

    #[test]
    fn one_object_may_sit_at_several_paths() {
        // 43 products in a large library are an extracted folder plus the zip
        // it came from. The old scan smuggled the second one into an
        // `archives` array because the model had no room for it.
        let (connection, object) = library();

        record(&connection, object, "Outfit", Kind::Folder, None, None, None).expect("a");
        record(&connection, object, "Outfit.zip", Kind::File, Some(9), None, None)
            .expect("b");

        assert_eq!(of_object(&connection, object).expect("paths").len(), 2);
    }

    #[test]
    fn a_path_belongs_to_one_object() {
        // Two objects claiming one file is the state the rule exists to
        // prevent. Reassigning quietly would hide it.
        let (connection, first) = library();
        let mut values = Values::new();
        let second = values.create_object(&connection).expect("second");

        record(&connection, first, "a.zip", Kind::File, None, None, None).expect("first");
        let clash = record(&connection, second, "a.zip", Kind::File, None, None, None);

        assert!(clash.is_err(), "a second object claimed a path already held");
    }

    #[test]
    fn recording_the_same_path_again_updates_it() {
        // A rescan finds the same file with a new size. That is an update, not
        // a conflict -- otherwise every second scan would fail.
        let (connection, object) = library();

        record(&connection, object, "a.zip", Kind::File, Some(1), None, None).expect("a");
        record(&connection, object, "a.zip", Kind::File, Some(2), None, None).expect("b");

        let all = known(&connection).expect("known");
        assert_eq!(all.len(), 1);
        assert_eq!(all[0].size, Some(2));
    }

    #[test]
    fn a_move_keeps_the_object() {
        // The whole reason move detection exists: values, edges and history
        // stay hung on the object rather than being lost to a delete and an
        // add.
        let (connection, object) = library();
        record(&connection, object, "old/a.zip", Kind::File, None, None, None).expect("r");

        move_path(&connection, "old/a.zip", "new/a.zip").expect("move");

        assert_eq!(object_at(&connection, "new/a.zip").expect("at"), Some(object));
        assert_eq!(object_at(&connection, "old/a.zip").expect("at"), None);
    }

    #[test]
    fn touching_clears_the_hash() {
        // Size changed, so the bytes may have too. A stale hash is worse than
        // none: move detection would trust it.
        let (connection, object) = library();
        record(&connection, object, "a.zip", Kind::File, Some(1), Some(1), Some("abc"))
            .expect("record");

        touch(&connection, "a.zip", Some(2), Some(2)).expect("touch");

        assert_eq!(known(&connection).expect("known")[0].hash, None);
    }

    #[test]
    fn forgetting_a_path_leaves_the_object() {
        // An object with no location is a grouping, which is a legitimate
        // thing to be. Deleting it here would be this module deciding
        // something that is not its decision.
        let (connection, object) = library();
        record(&connection, object, "a.zip", Kind::File, None, None, None).expect("r");

        forget(&connection, "a.zip").expect("forget");

        assert!(known(&connection).expect("known").is_empty());
        let still_there: i64 = connection
            .query_row("SELECT count(*) FROM objects WHERE id = ?1", params![object], |r| {
                r.get(0)
            })
            .expect("count");
        assert_eq!(still_there, 1, "the object was deleted with its last path");
    }

    #[test]
    fn deleting_an_object_takes_its_paths() {
        // The other direction, which the schema handles with a cascade. Rows
        // pointing at an object that is gone would break every later scan.
        let (connection, object) = library();
        record(&connection, object, "a.zip", Kind::File, None, None, None).expect("r");

        connection
            .execute("DELETE FROM objects WHERE id = ?1", params![object])
            .expect("delete");

        assert!(known(&connection).expect("known").is_empty());
    }

    #[test]
    fn a_folder_keeps_its_kind() {
        let (connection, object) = library();
        record(&connection, object, "Outfit", Kind::Folder, None, None, None).expect("r");

        assert_eq!(known(&connection).expect("known")[0].kind, Kind::Folder);
    }

    #[test]
    fn nothing_recorded_is_an_empty_answer() {
        let (connection, _) = library();

        assert!(known(&connection).expect("known").is_empty());
        assert_eq!(object_at(&connection, "nowhere").expect("at"), None);
    }
}
