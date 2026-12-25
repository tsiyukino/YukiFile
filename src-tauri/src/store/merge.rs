//! Making one object of two.
//!
//! A product scanned as a folder and again as the archive it came from is two
//! objects and one thing. What is known about either has to survive: places,
//! properties, links, values.
//!
//! # Whose values win
//!
//! The object that stays keeps everything it has. A bare field it lacks is
//! filled from the other. A plugin's region is taken whole or not at all: two
//! shop listings interleaved field by field would describe a product neither
//! shop sells.

use std::collections::HashSet;

use rusqlite::{params, Connection};

use crate::store::edges::{self, Target};
use crate::store::path::ValuePath;
use crate::store::values;

/// Let `into` be everything `from` was, and let `from` go.
pub fn absorb(connection: &Connection, into: i64, from: i64) -> rusqlite::Result<()> {
    if into == from {
        return Ok(());
    }
    connection.execute("UPDATE object_paths SET object_id = ?1 WHERE object_id = ?2", params![into, from])?;
    connection.execute(
        "INSERT OR IGNORE INTO object_properties (object_id, namespace, instance)
         SELECT ?1, namespace, instance FROM object_properties WHERE object_id = ?2",
        params![into, from],
    )?;

    let regions: HashSet<String> = fields_of(connection, into)?.iter().filter_map(|(field, _)| region_of(field)).collect();
    for (field, value) in fields_of(connection, from)? {
        if region_of(&field).is_some_and(|region| regions.contains(&region)) {
            continue;
        }
        connection.execute(
            "INSERT OR IGNORE INTO values_ (object_id, field_path, value) VALUES (?1, ?2, ?3)",
            params![into, field, value],
        )?;
    }

    for edge in edges::from(connection, from, None)? {
        if edge.target != Target::Object(into) {
            edges::add(connection, into, &edge.kind, &edge.target)?;
        }
    }
    for edge in edges::to_object(connection, from, None)? {
        if edge.src != into {
            edges::add(connection, edge.src, &edge.kind, &Target::Object(into))?;
        }
    }
    values::forget_object(connection, from)?;
    Ok(())
}

fn fields_of(connection: &Connection, object: i64) -> rusqlite::Result<Vec<(String, String)>> {
    let mut statement = connection.prepare("SELECT field_path, value FROM values_ WHERE object_id = ?1")?;
    let rows = statement.query_map(params![object], |row| Ok((row.get(0)?, row.get(1)?)))?.collect();
    rows
}

/// `booth#1` of `booth#1/title`. A bare field is in none.
fn region_of(field: &str) -> Option<String> {
    let path = ValuePath::parse(field).ok()?;
    path.namespace.map(|namespace| format!("{namespace}#{}", path.instance.unwrap_or(1)))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::walk::Kind;
    use crate::store::values::Values;
    use crate::store::{paths, schema, vocab};

    fn library() -> (Connection, Values) {
        let mut connection = Connection::open_in_memory().expect("open");
        schema::migrate(&mut connection).expect("migrate");
        connection.pragma_update(None, "foreign_keys", true).expect("foreign keys");
        (connection, Values::new())
    }

    #[test]
    fn what_either_knew_the_one_that_stays_knows() {
        let (connection, mut values) = library();
        let [folder, zip, shelf] = [(); 3].map(|()| values.create_object(&connection).expect("object"));
        paths::record(&connection, folder, "Dress", Kind::Folder, None, None, None).expect("path");
        paths::record(&connection, zip, "Dress.zip", Kind::File, Some(9), None, None).expect("path");
        for (object, field, value) in [
            (folder, "title", "Dress"),
            (folder, "note", "mine"),
            (zip, "title", "dress_v2"),
            (zip, "price", "2000"),
            (zip, "booth#1/title", "Night Dress"),
        ] {
            values.set(&connection, object, field, value).expect("value");
        }
        vocab::put_term(&connection, "avatar", "karin", "Karin").expect("term");
        let karin = Target::Term { vocab: "avatar".into(), id: "karin".into() };
        edges::add(&connection, zip, "supports", &karin).expect("edge");
        edges::add(&connection, shelf, "contains", &Target::Object(zip)).expect("edge");
        edges::add(&connection, folder, "requires", &Target::Object(zip)).expect("edge");

        absorb(&connection, folder, zip).expect("absorb");

        assert_eq!(paths::of_object(&connection, folder).expect("paths"), ["Dress", "Dress.zip"]);
        let mut fields = fields_of(&connection, folder).expect("fields");
        fields.sort();
        let fields: Vec<(&str, &str)> = fields.iter().map(|(field, value)| (field.as_str(), value.as_str())).collect();
        assert_eq!(fields, [("booth#1/title", "Night Dress"), ("note", "mine"), ("price", "2000"), ("title", "Dress")]);
        assert_eq!(edges::from(&connection, folder, Some("supports")).expect("edges").len(), 1);
        assert_eq!(edges::to_object(&connection, folder, Some("contains")).expect("edges")[0].src, shelf);
        // What was between the two is within the one, and means nothing there.
        let within = edges::from(&connection, folder, Some("requires")).expect("edges");
        assert!(within.is_empty(), "{within:?}");
        assert!(paths::of_object(&connection, zip).expect("paths").is_empty());
    }

    #[test]
    fn two_listings_are_not_mixed() {
        let (connection, mut values) = library();
        let [one, two] = [(); 2].map(|()| values.create_object(&connection).expect("object"));
        values.set(&connection, one, "booth#1/title", "Dress").expect("value");
        values.set(&connection, two, "booth#1/title", "Hat").expect("value");
        values.set(&connection, two, "booth#1/price", "500").expect("value");

        absorb(&connection, one, two).expect("absorb");

        assert_eq!(fields_of(&connection, one).expect("fields"), [("booth#1/title".to_string(), "Dress".to_string())]);
    }
}
