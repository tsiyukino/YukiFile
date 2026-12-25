//! Keeping what a folder is said to hold in step with where things are.
//!
//! A scan records that the folder `Hair/` contains what lies in it, as an edge
//! between the two objects. Moving a file changes where it lies, and an edge
//! left behind would go on showing it in a folder it is no longer in.
//!
//! Only containment that mirrors the disk is touched: an edge from the object
//! at the folder something left. A collection a person made by hand has no
//! folder, or another one, and keeps what they put in it.

use rusqlite::Connection;

use super::edges::{self, Target};
use super::paths;

/// The kind of edge that says one object holds another.
pub const CONTAINS: &str = "contains";

/// Say again which folder's object holds what now sits at `to`, having sat at
/// `from`. Call it once the locations have moved, all of them: when a folder
/// and its files move together, each looks for the other at its new place.
pub fn refile(connection: &Connection, from: &str, to: &str) -> rusqlite::Result<()> {
    if folder_of(from) == folder_of(to) {
        return Ok(());
    }
    match paths::object_at(connection, to)? {
        Some(moved) => hand_over(connection, moved, holder(connection, from)?, holder(connection, to)?),
        None => Ok(()),
    }
}

/// The object whose folder a path is in.
pub fn holder(connection: &Connection, path: &str) -> rusqlite::Result<Option<i64>> {
    folder_of(path).map_or(Ok(None), |folder| paths::object_at(connection, folder))
}

/// Let one object go and have another hold it.
pub fn hand_over(connection: &Connection, moved: i64, from: Option<i64>, to: Option<i64>) -> rusqlite::Result<()> {
    if from == to {
        return Ok(());
    }
    if let Some(from) = from {
        edges::remove(connection, from, CONTAINS, &Target::Object(moved))?;
    }
    match to {
        // An object spanning a folder and what is in it does not hold itself.
        Some(to) if to != moved => edges::add(connection, to, CONTAINS, &Target::Object(moved)),
        _ => Ok(()),
    }
}

/// The folder a path is in. The library itself is none, being no object.
fn folder_of(path: &str) -> Option<&str> {
    path.rsplit_once('/').map(|(folder, _)| folder)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::walk::Kind;
    use crate::store::schema;
    use crate::store::values::Values;

    /// `Hair/` holding `Hair/braid`, and an empty `Hats/`.
    fn library() -> (Connection, [i64; 3]) {
        let mut connection = Connection::open_in_memory().expect("open");
        schema::migrate(&mut connection).expect("migrate");
        let mut values = Values::new();
        let placed = ["Hair", "Hair/braid", "Hats"].map(|path| {
            let object = values.create_object(&connection).expect("object");
            paths::record(&connection, object, path, Kind::Folder, None, None, None).expect("path");
            object
        });
        edges::add(&connection, placed[0], CONTAINS, &Target::Object(placed[1])).expect("edge");
        (connection, placed)
    }

    fn holders(connection: &Connection, object: i64) -> Vec<i64> {
        edges::to_object(connection, object, Some(CONTAINS)).expect("read").iter().map(|edge| edge.src).collect()
    }

    fn moved(connection: &Connection, from: &str, to: &str) {
        paths::move_tree(connection, from, to).expect("move");
        refile(connection, from, to).expect("refile");
    }

    #[test]
    fn a_move_to_another_folder_changes_the_holder() {
        let (connection, [_, braid, hats]) = library();
        moved(&connection, "Hair/braid", "Hats/braid");
        assert_eq!(holders(&connection, braid), [hats]);
    }

    #[test]
    fn a_rename_in_place_changes_nothing() {
        let (connection, [hair, braid, _]) = library();
        moved(&connection, "Hair/braid", "Hair/plait");
        assert_eq!(holders(&connection, braid), [hair]);
    }

    #[test]
    fn to_the_top_and_back() {
        let (connection, [hair, braid, _]) = library();
        moved(&connection, "Hair/braid", "braid");
        assert!(holders(&connection, braid).is_empty());
        moved(&connection, "braid", "Hair/braid");
        assert_eq!(holders(&connection, braid), [hair]);
    }

    #[test]
    fn a_folder_nobody_recorded_holds_nothing() {
        let (connection, [_, braid, _]) = library();
        moved(&connection, "Hair/braid", "New/braid");
        assert!(holders(&connection, braid).is_empty());
    }

    #[test]
    fn a_collection_made_by_hand_keeps_what_it_was_given() {
        let (connection, [_, braid, hats]) = library();
        let by_hand = Values::new().create_object(&connection).expect("object");
        edges::add(&connection, by_hand, CONTAINS, &Target::Object(braid)).expect("edge");
        moved(&connection, "Hair/braid", "Hats/braid");
        let mut held = holders(&connection, braid);
        held.sort_unstable();
        let mut wanted = vec![by_hand, hats];
        wanted.sort_unstable();
        assert_eq!(held, wanted);
    }

    #[test]
    fn a_folder_and_what_it_holds_moving_one_by_one_stay_together() {
        let (connection, [hair, braid, _]) = library();
        let moves = [("Hair/braid", "Wigs/braid"), ("Hair", "Wigs")];
        for (from, to) in moves {
            paths::move_path(&connection, from, to).expect("move");
        }
        for (from, to) in moves {
            refile(&connection, from, to).expect("refile");
        }
        assert_eq!(holders(&connection, braid), [hair]);
    }
}
