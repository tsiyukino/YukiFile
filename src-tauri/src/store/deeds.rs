//! What a person did, kept so that it can be undone.
//!
//! History says what a field used to hold. It cannot give back an object
//! somebody forgot, a term folded into another, or thirty links added to the
//! wrong name, and those are the changes people regret. A deed is everything
//! one command changed, whatever tables it touched, as one thing with one
//! undo.
//!
//! # Watched, not described
//!
//! No command says how to reverse itself. While one runs, temporary triggers
//! write down every row it adds, changes or removes, cascades included, and
//! what is kept is the difference between before and after. A command written
//! next year is undoable the day it is written, and none can forget a table.
//!
//! # Undoing refuses to guess
//!
//! A deed is reversed only while every row it left behind is still as it left
//! it. Anything changed since would be lost by putting the old row back, so
//! the answer then is [`DeedError::Changed`] and nothing moves. The reversal
//! is watched too: if removing an object would take along something added to it
//! later, that is the same refusal.
//!
//! Undoing is itself reversible. A deed is one difference that can be walked
//! either way, and `undone` says which side of it the library is on.

use std::collections::HashMap;

use rusqlite::types::Value as Sql;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::store::history;
use crate::store::id::{Clock, SystemClock};
use crate::store::path::FOUND;

/// How many deeds are kept. Past a few hundred nobody is undoing; they are
/// looking for a backup.
const KEPT: i64 = 400;

/// The most one deed may weigh, in bytes of its rows. A larger one is listed
/// and cannot be undone, rather than doubling the size of the library.
const HEAVIEST: usize = 32 * 1024 * 1024;

/// How long after the last one a deed may still join it, in milliseconds.
const JOINING: i64 = 10 * 60 * 1000;

/// A table a deed can change.
struct Tracked {
    name: &'static str,
    columns: &'static [&'static str],
    /// Which columns say which row it is.
    key: &'static [usize],
    /// Which have to be unchanged for an undo to go ahead. A size measured
    /// since says nothing about whether a person changed their mind.
    compared: &'static [usize],
    /// Other rows hang on these and go when they do, so one is changed where
    /// it stands and never removed and put back.
    held: bool,
}

/// Parents before what hangs on them. `settings`, `mounts` and `deeds` are
/// absent: how a library is set up is not something done to its objects.
const TRACKED: &[Tracked] = &[
    Tracked { name: "objects", columns: &["id", "primary_property"], key: &[0], compared: &[0, 1], held: true },
    Tracked { name: "terms", columns: &["vocab", "id", "label"], key: &[0, 1], compared: &[0, 1, 2], held: true },
    Tracked { name: "changesets", columns: &["id", "label", "created", "applied"], key: &[0], compared: &[0, 3], held: true },
    Tracked {
        name: "object_paths",
        columns: &["object_id", "path", "kind", "size", "mtime", "hash"],
        key: &[0, 1],
        compared: &[0, 1, 2],
        held: false,
    },
    Tracked { name: "object_properties", columns: &["object_id", "namespace", "instance"], key: &[0, 1, 2], compared: &[0, 1, 2], held: false },
    Tracked { name: "values_", columns: &["object_id", "field_path", "value"], key: &[0, 1], compared: &[0, 1, 2], held: false },
    Tracked { name: "aliases", columns: &["vocab", "surface", "term"], key: &[0, 1], compared: &[0, 1, 2], held: false },
    Tracked {
        name: "edges",
        columns: &["src", "kind", "dst_object", "dst_vocab", "dst_term"],
        key: &[0, 1, 2, 3, 4],
        compared: &[0, 1, 2, 3, 4],
        held: false,
    },
    Tracked {
        name: "changes",
        columns: &["id", "changeset", "object_id", "field_path", "old_value", "new_value", "reason", "accepted"],
        key: &[0],
        compared: &[0],
        held: false,
    },
    Tracked {
        name: HISTORY,
        columns: &["id", "object_id", "field_path", "old_value", "new_value", "ts", "batch"],
        key: &[0],
        compared: &[],
        held: false,
    },
];

/// The log of edits. Rows a deed added to it stay when the deed is undone: the
/// edit did happen, and undoing it is another. Rows a deed took away with an
/// object come back with it.
const HISTORY: &str = "history";

fn tracked(name: &str) -> Option<&'static Tracked> {
    TRACKED.iter().find(|table| table.name == name)
}

/// One row, before and after.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct Change {
    pub table: String,
    /// `None` when there was no such row.
    pub before: Option<Vec<Value>>,
    /// `None` when there is none any more.
    pub after: Option<Vec<Value>>,
}

impl Change {
    fn reversed(&self) -> Self {
        Self { table: self.table.clone(), before: self.after.clone(), after: self.before.clone() }
    }
    fn key(&self) -> Option<String> {
        let table = tracked(&self.table)?;
        self.before.as_ref().or(self.after.as_ref()).map(|row| key_of(table, row))
    }
}

fn key_of(table: &Tracked, row: &[Value]) -> String {
    let parts: Vec<&Value> = table.key.iter().filter_map(|&at| row.get(at)).collect();
    format!("{}{}", table.name, serde_json::to_string(&parts).unwrap_or_default())
}

/// Something that was done.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Deed {
    pub id: i64,
    /// Milliseconds since the Unix epoch.
    pub at: i64,
    /// The command that did it: `file.move`.
    pub kind: String,
    /// What to say about it, as the command put it.
    pub detail: Value,
    /// What it did to the disk, for whoever can reverse that.
    pub steps: Value,
    /// When it was undone, if it is.
    pub undone: Option<i64>,
    /// Whether what it changed is still known.
    pub reversible: bool,
}

/// Why a deed could not be walked back.
#[derive(Debug)]
pub enum DeedError {
    NoSuchDeed(i64),
    /// It was too large to keep.
    TooLarge(i64),
    /// What it touched has been changed since, by this deed when it is known.
    Changed { by: Option<i64> },
    Database(rusqlite::Error),
}

impl std::fmt::Display for DeedError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::NoSuchDeed(id) => write!(f, "nothing numbered {id} was done"),
            Self::TooLarge(id) => write!(f, "{id} changed too much to be kept"),
            Self::Changed { .. } => write!(f, "what it touched was changed since"),
            Self::Database(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for DeedError {}

impl From<rusqlite::Error> for DeedError {
    fn from(error: rusqlite::Error) -> Self {
        Self::Database(error)
    }
}

// --- watching ------------------------------------------------------------

/// Start writing down every change made on this connection. Belongs inside the
/// transaction being watched, so a rollback stops the watching too.
pub fn watch(connection: &Connection) -> rusqlite::Result<()> {
    connection.execute_batch(
        "DROP TABLE IF EXISTS temp.deed_log;
         CREATE TEMP TABLE deed_log (n INTEGER PRIMARY KEY, name TEXT NOT NULL, before TEXT, after TEXT);",
    )?;
    for table in TRACKED {
        let row = |of: &str| {
            let columns: Vec<String> = table.columns.iter().map(|column| format!("{of}.{column}")).collect();
            format!("json_array({})", columns.join(", "))
        };
        for (event, before, after) in [
            ("INSERT", "NULL".to_string(), row("NEW")),
            ("UPDATE", row("OLD"), row("NEW")),
            ("DELETE", row("OLD"), "NULL".to_string()),
        ] {
            connection.execute_batch(&format!(
                "CREATE TEMP TRIGGER deed_{name}_{event} AFTER {event} ON main.{name} BEGIN
                     INSERT INTO deed_log (name, before, after) VALUES ('{name}', {before}, {after});
                 END;",
                name = table.name,
            ))?;
        }
    }
    Ok(())
}

/// Stop, and say what the difference comes to.
pub fn watched(connection: &Connection) -> rusqlite::Result<Vec<Change>> {
    let log = {
        let mut statement = connection.prepare("SELECT name, before, after FROM temp.deed_log ORDER BY n")?;
        let read = |text: Option<String>| text.and_then(|text| serde_json::from_str(&text).ok());
        let rows = statement
            .query_map([], |row| Ok(Change { table: row.get(0)?, before: read(row.get(1)?), after: read(row.get(2)?) }))?
            .collect::<Result<Vec<_>, _>>()?;
        rows
    };
    for table in TRACKED {
        for event in ["INSERT", "UPDATE", "DELETE"] {
            connection.execute_batch(&format!("DROP TRIGGER IF EXISTS temp.deed_{}_{event}", table.name))?;
        }
    }
    connection.execute_batch("DROP TABLE IF EXISTS temp.deed_log")?;
    Ok(collapsed(log))
}

/// Many changes to one row as one, and none where it ended as it began.
fn collapsed(log: Vec<Change>) -> Vec<Change> {
    let mut held: Vec<Change> = Vec::new();
    let mut at: HashMap<String, usize> = HashMap::new();
    let mut take = |change: Change| {
        let Some(key) = change.key() else { return };
        match at.get(&key) {
            Some(&index) => held[index].after = change.after,
            None => {
                at.insert(key, held.len());
                held.push(change);
            }
        }
    };
    for change in log {
        // A row whose key changed is one row gone and another arrived.
        let moved = match (tracked(&change.table), &change.before, &change.after) {
            (Some(table), Some(before), Some(after)) => key_of(table, before) != key_of(table, after),
            _ => false,
        };
        if moved {
            take(Change { table: change.table.clone(), before: change.before, after: None });
            take(Change { table: change.table, before: None, after: change.after });
        } else {
            take(change);
        }
    }
    held.retain(|change| change.before != change.after);
    held
}

/// Whether anything here is a change to the library, and not only its log.
pub fn is_empty(changes: &[Change]) -> bool {
    changes.iter().all(|change| change.table == HISTORY)
}

// --- keeping -------------------------------------------------------------

/// What to write down about a deed besides its rows.
#[derive(Debug, Clone, Default)]
pub struct About {
    pub kind: String,
    pub detail: Value,
    pub steps: Vec<Value>,
    /// Deeds of one kind with the same word here, one soon after another, are
    /// one deed: fetching two hundred listings is one thing a person did.
    pub join: Option<String>,
}

/// Keep a deed. Returns its id.
pub fn record(connection: &Connection, about: About, changes: Vec<Change>) -> rusqlite::Result<i64> {
    record_at(connection, &SystemClock, about, changes)
}

pub fn record_at(connection: &Connection, clock: &impl Clock, about: About, changes: Vec<Change>) -> rusqlite::Result<i64> {
    let now = clock.now_millis() as i64;
    if let Some(last) = joinable(connection, &about, now)? {
        return join(connection, last, about, changes, now);
    }
    connection.execute(
        "INSERT INTO deeds (at, kind, detail, steps, rows, joins) VALUES (?1, ?2, ?3, ?4, ?5, ?6)",
        params![now, about.kind, about.detail.to_string(), Value::Array(about.steps).to_string(), kept(&changes), about.join],
    )?;
    let id = connection.last_insert_rowid();
    connection.execute("DELETE FROM deeds WHERE id <= ?1", params![id - KEPT])?;
    Ok(id)
}

fn kept(changes: &[Change]) -> Option<String> {
    serde_json::to_string(changes).ok().filter(|text| text.len() <= HEAVIEST)
}

/// The last deed, if this one belongs with it.
fn joinable(connection: &Connection, about: &About, now: i64) -> rusqlite::Result<Option<i64>> {
    let Some(join) = &about.join else { return Ok(None) };
    connection
        .query_row(
            "SELECT id FROM deeds
             WHERE id = (SELECT max(id) FROM deeds)
               AND kind = ?1 AND joins = ?2 AND undone IS NULL AND rows IS NOT NULL AND at >= ?3",
            params![about.kind, join, now - JOINING],
            |row| row.get(0),
        )
        .optional()
}

fn join(connection: &Connection, last: i64, about: About, changes: Vec<Change>, now: i64) -> rusqlite::Result<i64> {
    let (mut rows, Some(deed)) = (rows_of(connection, last)?.unwrap_or_default(), get(connection, last)?) else {
        return Ok(last);
    };
    rows.extend(changes);
    let mut steps = deed.steps;
    if let Value::Array(held) = &mut steps {
        held.extend(about.steps);
    }
    connection.execute(
        "UPDATE deeds SET at = ?2, detail = ?3, steps = ?4, rows = ?5 WHERE id = ?1",
        params![last, now, added(deed.detail, about.detail).to_string(), steps.to_string(), kept(&collapsed(rows))],
    )?;
    Ok(last)
}

/// Make everything done after `since` one deed, told as the last of `kind`
/// tells it. Whether there was anything to make one.
///
/// Bringing downloads in is a move, an entry for each and an unpacking, and
/// each of those is a command that keeps its own deed. To whoever pressed the
/// button it was one thing, so one undo takes it back. Left as they are when
/// one of them was undone since, or is too large to be walked back at all.
pub fn gather(connection: &Connection, since: i64, kind: &str) -> rusqlite::Result<bool> {
    let mut deeds = list(connection, None, KEPT as u32)?;
    deeds.retain(|deed| deed.id > since);
    deeds.reverse();
    let Some(told) = deeds.iter().rfind(|deed| deed.kind == kind) else { return Ok(false) };
    if deeds.len() < 2 || deeds.iter().any(|deed| deed.undone.is_some() || !deed.reversible) {
        return Ok(false);
    }

    let (mut rows, mut steps) = (Vec::new(), Vec::new());
    for deed in &deeds {
        rows.extend(rows_of(connection, deed.id)?.unwrap_or_default());
        steps.extend(deed.steps.as_array().cloned().unwrap_or_default());
    }
    let Some(rows) = kept(&collapsed(rows)) else { return Ok(false) };
    connection.execute(
        "UPDATE deeds SET steps = ?2, rows = ?3, joins = NULL WHERE id = ?1",
        params![told.id, Value::Array(steps).to_string(), rows],
    )?;
    connection.execute("DELETE FROM deeds WHERE id > ?1 AND id != ?2", params![since, told.id])?;
    Ok(true)
}

/// Two accounts of one kind of deed as one: numbers add up, and the newer word
/// stands for the rest.
fn added(mut one: Value, other: Value) -> Value {
    if let (Value::Object(held), Value::Object(more)) = (&mut one, other) {
        for (name, value) in more {
            let sum = held.get(&name).and_then(Value::as_i64).zip(value.as_i64()).map(|(a, b)| a + b);
            held.insert(name, sum.map_or(value, Value::from));
        }
    }
    one
}

const COLUMNS: &str = "id, at, kind, detail, steps, undone, rows IS NOT NULL";

fn read(row: &rusqlite::Row<'_>) -> rusqlite::Result<Deed> {
    let json = |text: String| serde_json::from_str(&text).unwrap_or(Value::Null);
    Ok(Deed {
        id: row.get(0)?,
        at: row.get(1)?,
        kind: row.get(2)?,
        detail: json(row.get(3)?),
        steps: json(row.get(4)?),
        undone: row.get(5)?,
        reversible: row.get(6)?,
    })
}

pub fn get(connection: &Connection, id: i64) -> rusqlite::Result<Option<Deed>> {
    connection.query_row(&format!("SELECT {COLUMNS} FROM deeds WHERE id = ?1"), params![id], read).optional()
}

/// What was done, newest first, starting below `before`.
pub fn list(connection: &Connection, before: Option<i64>, limit: u32) -> rusqlite::Result<Vec<Deed>> {
    let mut statement =
        connection.prepare(&format!("SELECT {COLUMNS} FROM deeds WHERE id < ?1 ORDER BY id DESC LIMIT ?2"))?;
    let deeds = statement.query_map(params![before.unwrap_or(i64::MAX), limit], read)?.collect();
    deeds
}

/// The rows a deed changed, or `None` when they were too many to keep.
pub fn rows_of(connection: &Connection, id: i64) -> rusqlite::Result<Option<Vec<Change>>> {
    let text: Option<String> =
        connection.query_row("SELECT rows FROM deeds WHERE id = ?1", params![id], |row| row.get(0)).optional()?.flatten();
    Ok(text.and_then(|text| serde_json::from_str(&text).ok()))
}

// --- walking back, and forward again -------------------------------------

/// Undo a deed, or do again one that was undone. Returns which it now is.
///
/// Belongs inside a transaction, which has to be rolled back on an error: a
/// refusal can come after rows have moved.
pub fn flip(connection: &Connection, id: i64) -> Result<Deed, DeedError> {
    let deed = get(connection, id)?.ok_or(DeedError::NoSuchDeed(id))?;
    let rows = rows_of(connection, id)?.ok_or(DeedError::TooLarge(id))?;
    let wanted: Vec<Change> = if deed.undone.is_none() { rows.iter().map(Change::reversed).collect() } else { rows };

    let changed = |connection: &Connection| -> Result<DeedError, DeedError> {
        Ok(DeedError::Changed { by: later(connection, &deed, &wanted)? })
    };
    for change in &wanted {
        if !stands(connection, change)? {
            return Err(changed(connection)?);
        }
    }

    // Two rows trading paths, or an object arriving after what hangs on it,
    // are only wrong half way through.
    connection.execute_batch("PRAGMA defer_foreign_keys = ON")?;
    watch(connection)?;
    match put(connection, &wanted) {
        Err(rusqlite::Error::SqliteFailure(error, _)) if error.code == rusqlite::ErrorCode::ConstraintViolation => {
            return Err(changed(connection)?);
        }
        outcome => outcome?,
    }
    let done = watched(connection)?;
    if done.iter().any(|change| !expected(change, &wanted)) {
        return Err(changed(connection)?);
    }

    log_edits(connection, &wanted)?;
    let undone = deed.undone.is_none().then(|| SystemClock.now_millis() as i64);
    connection.execute("UPDATE deeds SET undone = ?2 WHERE id = ?1", params![id, undone])?;
    Ok(Deed { undone, ..deed })
}

/// Whether the row a change starts from is the one there now.
fn stands(connection: &Connection, change: &Change) -> rusqlite::Result<bool> {
    let Some(table) = tracked(&change.table).filter(|table| table.name != HISTORY) else { return Ok(true) };
    let Some(row) = change.before.as_ref().or(change.after.as_ref()) else { return Ok(true) };
    let now = current(connection, table, row)?;
    Ok(match (&change.before, now) {
        (None, None) => true,
        (Some(before), Some(now)) => table.compared.iter().all(|&at| before.get(at) == now.get(at)),
        _ => false,
    })
}

fn where_key(table: &Tracked) -> String {
    let parts: Vec<String> =
        table.key.iter().enumerate().map(|(n, &at)| format!("{} IS ?{}", table.columns[at], n + 1)).collect();
    parts.join(" AND ")
}

fn key_params(table: &Tracked, row: &[Value]) -> Vec<Sql> {
    table.key.iter().map(|&at| sql(row.get(at))).collect()
}

fn current(connection: &Connection, table: &Tracked, row: &[Value]) -> rusqlite::Result<Option<Vec<Value>>> {
    let text: Option<String> = connection
        .prepare_cached(&format!("SELECT json_array({}) FROM {} WHERE {}", table.columns.join(", "), table.name, where_key(table)))?
        .query_row(params_from_iter(key_params(table, row)), |row| row.get(0))
        .optional()?;
    Ok(text.and_then(|text| serde_json::from_str(&text).ok()))
}

fn sql(value: Option<&Value>) -> Sql {
    match value {
        Some(Value::Number(number)) => number.as_i64().map_or(Sql::Null, Sql::Integer),
        Some(Value::String(text)) => Sql::Text(text.clone()),
        _ => Sql::Null,
    }
}

/// Bring every row to its `after`.
///
/// What leaves goes first, children before parents, and what arrives comes
/// parents first, so no two rows want one path at the same time.
fn put(connection: &Connection, wanted: &[Change]) -> rusqlite::Result<()> {
    let of = |table: &'static Tracked| wanted.iter().filter(move |change| change.table == table.name);
    for table in TRACKED.iter().rev().filter(|table| table.name != HISTORY) {
        for change in of(table) {
            match (&change.before, &change.after) {
                (Some(_), Some(after)) if table.held => update(connection, table, after)?,
                (Some(before), _) => {
                    connection
                        .prepare_cached(&format!("DELETE FROM {} WHERE {}", table.name, where_key(table)))?
                        .execute(params_from_iter(key_params(table, before)))?;
                }
                _ => {}
            }
        }
    }
    for table in TRACKED {
        for change in of(table) {
            match (&change.before, &change.after) {
                (Some(_), Some(_)) if table.held => {}
                (_, Some(after)) => insert(connection, table, after)?,
                _ => {}
            }
        }
    }
    Ok(())
}

fn insert(connection: &Connection, table: &Tracked, row: &[Value]) -> rusqlite::Result<()> {
    let places: Vec<String> = (1..=table.columns.len()).map(|n| format!("?{n}")).collect();
    // A line of the log that is there already was never taken away.
    let or = if table.name == HISTORY { "OR IGNORE " } else { "" };
    connection
        .prepare_cached(&format!("INSERT {or}INTO {} ({}) VALUES ({})", table.name, table.columns.join(", "), places.join(", ")))?
        .execute(params_from_iter((0..table.columns.len()).map(|at| sql(row.get(at)))))?;
    Ok(())
}

fn update(connection: &Connection, table: &Tracked, row: &[Value]) -> rusqlite::Result<()> {
    let set: Vec<String> = table
        .columns
        .iter()
        .enumerate()
        .filter(|(at, _)| !table.key.contains(at))
        .map(|(at, column)| format!("{column} = ?{}", table.key.len() + at + 1))
        .collect();
    let mut values = key_params(table, row);
    values.extend((0..table.columns.len()).map(|at| sql(row.get(at))));
    let mut statement = connection.prepare_cached(&format!("UPDATE {} SET {} WHERE {}", table.name, set.join(", "), where_key(table)))?;
    // A key column's own place in the list is bound and never read.
    for (n, value) in values.iter().enumerate().take(statement.parameter_count()) {
        statement.raw_bind_parameter(n + 1, value)?;
    }
    statement.raw_execute()?;
    Ok(())
}

/// Whether a change was asked for, or is one nobody would miss: the log, and
/// pictures the application found by itself and can find again.
fn expected(change: &Change, wanted: &[Change]) -> bool {
    let of_itself = |row: &Option<Vec<Value>>| {
        row.as_ref().and_then(|row| row.get(1)).and_then(Value::as_str).is_some_and(|path| path.starts_with(&format!("{FOUND}#")))
    };
    change.table == HISTORY
        || (change.table == "values_" && change.after.is_none() && of_itself(&change.before))
        || wanted.iter().any(|asked| asked.table == change.table && asked.key() == change.key() && asked.after.is_some() == change.after.is_some())
}

/// The newest deed after this one that touched the same rows.
fn later(connection: &Connection, deed: &Deed, wanted: &[Change]) -> rusqlite::Result<Option<i64>> {
    let mine: std::collections::HashSet<String> = wanted.iter().filter_map(Change::key).collect();
    let objects: std::collections::HashSet<String> = wanted.iter().flat_map(objects_of).collect();
    let mut statement = connection.prepare("SELECT id FROM deeds WHERE id > ?1 AND undone IS NULL ORDER BY id DESC")?;
    let ids = statement.query_map(params![deed.id], |row| row.get::<_, i64>(0))?.collect::<Result<Vec<_>, _>>()?;
    for exact in [true, false] {
        for &id in &ids {
            let rows = rows_of(connection, id)?.unwrap_or_default();
            let touches = rows.iter().any(|row| {
                if exact { row.key().is_some_and(|key| mine.contains(&key)) } else { objects_of(row).iter().any(|object| objects.contains(object)) }
            });
            if touches {
                return Ok(Some(id));
            }
        }
    }
    Ok(None)
}

fn objects_of(change: &Change) -> Vec<String> {
    let Some(table) = tracked(&change.table) else { return Vec::new() };
    let row = change.before.as_ref().or(change.after.as_ref());
    ["object_id", "src", "dst_object"]
        .iter()
        .filter_map(|column| table.columns.iter().position(|held| held == column))
        .filter_map(|at| row.and_then(|row| row.get(at)).filter(|value| value.is_number()).map(Value::to_string))
        .collect()
}

/// Write the values that changed hands into the history, as any edit is.
fn log_edits(connection: &Connection, wanted: &[Change]) -> rusqlite::Result<()> {
    let batch = history::begin();
    for change in wanted.iter().filter(|change| change.table == "values_") {
        let text = |row: &Option<Vec<Value>>, at: usize| row.as_ref().and_then(|row| row.get(at)).cloned();
        let row = if change.before.is_some() { &change.before } else { &change.after };
        let (Some(object), Some(Value::String(field))) = (text(row, 0).and_then(|id| id.as_i64()), text(row, 1)) else { continue };
        let there: bool = connection.query_row("SELECT EXISTS (SELECT 1 FROM objects WHERE id = ?1)", params![object], |row| row.get(0))?;
        if there && !field.starts_with('@') {
            let (old, new) = (text(&change.before, 2), text(&change.after, 2));
            history::record(connection, object, &field, old.as_ref().and_then(Value::as_str), new.as_ref().and_then(Value::as_str), Some(batch))?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::scan::walk::Kind;
    use crate::store::edges::{self, Target};
    use crate::store::values::Values;
    use crate::store::{paths, schema, vocab};

    fn library() -> Connection {
        schema::open_in_memory().expect("open")
    }

    /// Everything the library says, for comparing before with after.
    fn said(connection: &Connection) -> Vec<(String, String)> {
        TRACKED
            .iter()
            .filter(|table| table.name != HISTORY)
            .flat_map(|table| {
                let mut statement = connection
                    .prepare(&format!("SELECT json_array({}) FROM {} ORDER BY 1", table.columns.join(", "), table.name))
                    .expect("prepare");
                let rows: Vec<String> =
                    statement.query_map([], |row| row.get(0)).expect("query").collect::<Result<_, _>>().expect("rows");
                rows.into_iter().map(|row| (table.name.to_string(), row)).collect::<Vec<_>>()
            })
            .collect()
    }

    #[test]
    fn every_table_is_watched_whole_or_left_out_on_purpose() {
        // The order of sources and settings are how the library is read and
        // not what is in it, and a deed is not a thing to undo a deed of.
        const LEFT_OUT: [&str; 3] = ["mounts", "settings", "deeds"];
        let connection = library();
        let strings = |query: &str| -> Vec<String> {
            let mut statement = connection.prepare(query).expect("prepare");
            let rows = statement.query_map([], |row| row.get(0)).expect("query");
            rows.collect::<Result<_, _>>().expect("rows")
        };
        for table in strings("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'") {
            if LEFT_OUT.contains(&table.as_str()) {
                continue;
            }
            let watched = tracked(&table).unwrap_or_else(|| panic!("nothing watches {table}"));
            let mut columns = strings(&format!("SELECT name FROM pragma_table_info('{table}')"));
            columns.sort_unstable();
            let mut held = watched.columns.to_vec();
            held.sort_unstable();
            assert_eq!(columns, held, "{table}");
        }
    }

    fn act(connection: &mut Connection, kind: &str, work: impl FnOnce(&Connection)) -> i64 {
        let transaction = connection.transaction().expect("begin");
        watch(&transaction).expect("watch");
        work(&transaction);
        let changes = watched(&transaction).expect("watched");
        let about = About { kind: kind.into(), detail: serde_json::json!({ "count": 1 }), ..About::default() };
        let id = record(&transaction, about, changes).expect("record");
        transaction.commit().expect("commit");
        id
    }

    fn turn(connection: &mut Connection, id: i64) -> Result<Deed, DeedError> {
        let transaction = connection.transaction()?;
        let deed = flip(&transaction, id)?;
        transaction.commit()?;
        Ok(deed)
    }

    fn outfit(connection: &Connection, path: &str) -> i64 {
        let mut values = Values::new();
        let object = values.create_object(connection).expect("object");
        paths::record(connection, object, path, Kind::File, Some(3), Some(4), Some("h")).expect("path");
        values.set(connection, object, "title", path).expect("title");
        object
    }

    #[test]
    fn forgetting_an_object_gives_back_all_of_it() {
        let mut connection = library();
        vocab::put_term(&connection, "tag", "blue", "Blue").expect("term");
        let shelf = outfit(&connection, "Shelf");
        let dress = outfit(&connection, "Shelf/dress.zip");
        edges::add(&connection, shelf, "contains", &Target::Object(dress)).expect("edge");
        edges::add(&connection, dress, "tagged", &Target::Term { vocab: "tag".into(), id: "blue".into() }).expect("edge");
        history::record(&connection, dress, "title", None, Some("dress"), None).expect("history");
        let before = said(&connection);

        let id = act(&mut connection, "object.forget", |c| {
            crate::store::values::forget_object(c, dress).expect("forget");
        });
        assert_eq!(history::len(&connection).expect("len"), 0);
        let after = said(&connection);
        assert_ne!(before, after);

        assert!(turn(&mut connection, id).expect("undo").undone.is_some());
        assert_eq!(said(&connection), before);
        assert!(history::len(&connection).expect("len") >= 1, "its history did not come back");

        assert!(turn(&mut connection, id).expect("redo").undone.is_none());
        assert_eq!(said(&connection), after);
    }

    #[test]
    fn two_objects_that_traded_places_can_trade_back() {
        let mut connection = library();
        outfit(&connection, "a");
        outfit(&connection, "b");
        let before = said(&connection);
        let id = act(&mut connection, "files.arrange", |c| {
            for (from, to) in [("a", "hop"), ("b", "a"), ("hop", "b")] {
                paths::move_path(c, from, to).expect("move");
            }
        });
        turn(&mut connection, id).expect("undo");
        assert_eq!(said(&connection), before);
    }

    #[test]
    fn a_term_renamed_keeps_what_points_at_it_both_ways() {
        let mut connection = library();
        vocab::put_term(&connection, "tag", "blue", "Blue").expect("term");
        vocab::put_alias(&connection, "tag", "Blue", "blue").expect("alias");
        let dress = outfit(&connection, "dress");
        edges::add(&connection, dress, "tagged", &Target::Term { vocab: "tag".into(), id: "blue".into() }).expect("edge");
        let before = said(&connection);
        let id = act(&mut connection, "term.rename", |c| {
            vocab::put_term(c, "tag", "blue", "Navy").expect("rename");
            vocab::put_alias(c, "tag", "Navy", "blue").expect("alias");
        });
        turn(&mut connection, id).expect("undo");
        assert_eq!(said(&connection), before);
    }

    #[test]
    fn what_was_changed_since_is_not_put_back_over() {
        let mut connection = library();
        let dress = outfit(&connection, "dress");
        let set = |c: &Connection, value: &str| {
            Values::new().overwrite(c, dress, "title", value).expect("set");
        };
        let first = act(&mut connection, "object.value.set", |c| set(c, "one"));
        let second = act(&mut connection, "object.value.set", |c| set(c, "two"));

        let refused = turn(&mut connection, first);
        assert!(matches!(refused, Err(DeedError::Changed { by: Some(id) }) if id == second), "{refused:?}");
        let title = Values::new().get(&connection, dress, "title").expect("get");
        assert_eq!(title.as_deref(), Some("two"));

        turn(&mut connection, second).expect("undo the later one");
        turn(&mut connection, first).expect("then the earlier");
    }

    #[test]
    fn undoing_a_new_object_never_takes_later_work_with_it() {
        let mut connection = library();
        let mut made = 0;
        let id = act(&mut connection, "object.create", |c| made = outfit(c, "dress"));

        Values::new().set(&connection, made, "note", "worn once").expect("note");
        let refused = turn(&mut connection, id);
        assert!(matches!(refused, Err(DeedError::Changed { .. })), "{refused:?}");
        assert!(said(&connection).iter().any(|(_, row)| row.contains("worn once")));

        // A cover the application found is one it can find again.
        Values::new().overwrite(&connection, made, "note", "").expect("clear");
        Values::new().set(&connection, made, "found#1/cover", "covers/x.png").expect("cover");
        turn(&mut connection, id).expect("undo");
        assert!(said(&connection).is_empty());
    }

    #[test]
    fn measuring_a_file_again_does_not_stand_in_the_way() {
        let mut connection = library();
        outfit(&connection, "a");
        let id = act(&mut connection, "file.rename", |c| paths::move_path(c, "a", "b").expect("move"));
        paths::touch(&connection, "b", Some(9), Some(9)).expect("touch");
        turn(&mut connection, id).expect("undo");
        assert!(paths::object_at(&connection, "a").expect("at").is_some());
    }

    #[test]
    fn one_after_another_the_same_kind_is_one_deed() {
        let mut connection = library();
        let dress = outfit(&connection, "dress");
        let before = said(&connection);
        let fetch = |connection: &mut Connection, field: &str, value: &str| {
            let transaction = connection.transaction().expect("begin");
            watch(&transaction).expect("watch");
            Values::new().overwrite(&transaction, dress, field, value).expect("set");
            let changes = watched(&transaction).expect("watched");
            let about = About {
                kind: "import.propose".into(),
                detail: serde_json::json!({ "written": 1, "label": value }),
                steps: Vec::new(),
                join: Some("booth".into()),
            };
            let id = record(&transaction, about, changes).expect("record");
            transaction.commit().expect("commit");
            id
        };
        let one = fetch(&mut connection, "booth#1/price", "100");
        let two = fetch(&mut connection, "booth#1/price", "200");
        assert_eq!(one, two);
        let deed = get(&connection, one).expect("get").expect("deed");
        assert_eq!(deed.detail, serde_json::json!({ "written": 2, "label": "200" }));

        turn(&mut connection, one).expect("undo");
        assert_eq!(said(&connection), before);
        assert_ne!(fetch(&mut connection, "booth#1/price", "300"), one, "it joined one that was undone");
    }

    #[test]
    fn a_change_that_comes_to_nothing_is_nothing() {
        let mut connection = library();
        let dress = outfit(&connection, "dress");
        let transaction = connection.transaction().expect("begin");
        watch(&transaction).expect("watch");
        for value in ["one", "dress"] {
            Values::new().overwrite(&transaction, dress, "title", value).expect("set");
        }
        assert!(is_empty(&watched(&transaction).expect("watched")));
    }

    #[test]
    fn only_so_many_are_kept() {
        let connection = library();
        for _ in 0..KEPT + 5 {
            record(&connection, About { kind: "x".into(), ..About::default() }, Vec::new()).expect("record");
        }
        let all = list(&connection, None, 1000).expect("list");
        assert_eq!(all.len() as i64, KEPT);
        assert_eq!(list(&connection, Some(all[2].id), 2).expect("page"), all[3..5]);
    }
}
