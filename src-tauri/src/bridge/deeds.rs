//! Doing something a person asked for, so that it can be undone.
//!
//! [`Library::act`] is the door every command that changes the library goes
//! through. The rows it changes are watched by `store::deeds`; what it does to
//! the disk it says itself, through [`Note::perform`], since a trigger sees no
//! files. The two are kept as one deed.
//!
//! # The disk, then the commit
//!
//! Rows change inside a transaction, files move while it is open, and the
//! commit comes last. If anything refuses on the way, the rows were never
//! written and the files are walked back, so a deed happened whole or did not
//! happen. Only a crash between the last file and the commit leaves the two
//! apart, and that is a move the next rescan works out.
//!
//! # What is not a deed
//!
//! Settings, a cover the application found by itself, deciding an entry under
//! review: none is something done to the library that a person would look for
//! under "undo". They write through `with_connection_mut` as before.

use rusqlite::{Connection, Transaction};
use serde_json::{Map, Value};

use crate::bridge::{BridgeError, Library};
use crate::files::steps::{self, Step};
use crate::store::edges::Target;
use crate::store::deeds::{self, About, Deed, DeedError};
use crate::store::{schema, values, vocab};

/// What a command says about itself while it runs.
pub struct Note<'a> {
    library: &'a Library,
    detail: Map<String, Value>,
    done: Vec<Step>,
    join: Option<String>,
    silent: bool,
}

impl Note<'_> {
    /// Something to tell the person about it later: a name, a number.
    pub fn say(&mut self, what: &str, value: impl Into<Value>) -> &mut Self {
        self.detail.insert(what.to_string(), value.into());
        self
    }

    /// The name of the object it was done to.
    pub fn about(&mut self, connection: &Connection, object: i64) -> Result<&mut Self, BridgeError> {
        if let Some(name) = name_of(connection, object)? {
            self.say("name", name);
        }
        // An id is 62 bits and the page's numbers hold 53.
        Ok(self.say("object", object.to_string()))
    }

    /// The kind of link it made or took away, and what to.
    pub fn link(&mut self, connection: &Connection, kind: &str, target: &Target) -> Result<&mut Self, BridgeError> {
        if let Target::Term { vocab, .. } = target {
            self.say("vocab", vocab.as_str());
        }
        let name = target_name(connection, target)?;
        Ok(self.say("kind", kind).say("target", name))
    }

    /// Change the disk, to be walked back if a later part refuses.
    pub fn perform(&mut self, step: Step) -> Result<(), BridgeError> {
        self.perform_all(vec![step])
    }

    /// Several changes to the disk, none of which happens if one cannot.
    pub fn perform_all(&mut self, steps: Vec<Step>) -> Result<(), BridgeError> {
        steps::perform_all(self.library.root(), &steps, self.library.bin())?;
        self.done.extend(steps);
        Ok(())
    }

    /// Say what was already done to the disk by other means.
    pub fn did(&mut self, step: Step) {
        self.done.push(step);
    }

    /// Let it be one with the last deed of its kind that said the same word.
    pub fn join(&mut self, with: &str) {
        self.join = Some(with.to_string());
    }

    /// It came to nothing worth listing.
    pub fn nothing(&mut self) {
        self.silent = true;
    }
}

impl Library {
    /// Run a command as one deed: all of it or none, and kept for undoing.
    ///
    /// `kind` is the command's own name. A run that changed nothing is not
    /// kept.
    pub fn act<T>(
        &self,
        kind: &str,
        work: impl FnOnce(&Transaction<'_>, &mut Note<'_>) -> Result<T, BridgeError>,
    ) -> Result<T, BridgeError> {
        let mut note = Note { library: self, detail: Map::new(), done: Vec::new(), join: None, silent: false };
        let outcome = self.with_connection_mut(|connection| {
            schema::in_transaction(connection, |transaction| {
                deeds::watch(transaction)?;
                let outcome = work(transaction, &mut note)?;
                let changes = deeds::watched(transaction)?;
                if !note.silent && (!deeds::is_empty(&changes) || !note.done.is_empty()) {
                    let about = About {
                        kind: kind.to_string(),
                        detail: Value::Object(std::mem::take(&mut note.detail)),
                        steps: note.done.iter().filter_map(|step| serde_json::to_value(step).ok()).collect(),
                        join: note.join.take(),
                    };
                    deeds::record(transaction, about, changes)?;
                }
                Ok(outcome)
            })
        });
        if outcome.is_err() {
            steps::take_back(self.root(), &note.done, self.bin());
        }
        outcome
    }
}

/// What a person calls what a link points at: a term's label, an object's name.
fn target_name(connection: &Connection, target: &Target) -> Result<String, BridgeError> {
    Ok(match target {
        Target::Object(id) => name_of(connection, *id)?.unwrap_or_default(),
        Target::Term { vocab, id } => {
            vocab::term(connection, vocab, id)?.map_or_else(|| id.clone(), |term| term.label)
        }
    })
}

/// What a person calls an object: its title, else the file's name.
fn name_of(connection: &Connection, object: i64) -> Result<Option<String>, BridgeError> {
    let store = values::Values::new();
    let rows = store.rows(connection, object).map_err(|error| BridgeError::Storage(error.to_string()))?;
    let order: Vec<String> =
        values::mount_order(connection)?.iter().map(|mount| format!("{}#{}", mount.namespace, mount.instance)).collect();
    Ok(match crate::bridge::commands::card_field(&rows, "title", &order) {
        Some(title) => Some(title),
        None => crate::store::paths::of_object(connection, object)?
            .first()
            .and_then(|path| path.rsplit('/').next())
            .map(str::to_string),
    })
}

/// Something that was done, as the page lists it.
#[derive(Debug, Clone, PartialEq, serde::Serialize)]
pub struct DeedView {
    pub id: i64,
    /// Milliseconds since the Unix epoch.
    pub at: i64,
    /// The command: `file.move`.
    pub kind: String,
    /// What the command said about itself.
    pub detail: Value,
    /// When it was undone, if it is.
    pub undone: Option<i64>,
    /// Whether it can still be undone, or done again.
    pub reversible: bool,
}

impl From<Deed> for DeedView {
    fn from(deed: Deed) -> Self {
        let Deed { id, at, kind, detail, undone, reversible, .. } = deed;
        Self { id, at, kind, detail, undone, reversible }
    }
}

/// What was done, newest first.
pub fn deed_list_in(library: &Library, before: Option<i64>, limit: u32) -> Result<Vec<DeedView>, BridgeError> {
    library.with_connection(|connection| {
        Ok(deeds::list(connection, before, limit.clamp(1, 200))?.into_iter().map(DeedView::from).collect())
    })
}

/// Make what was done after `since` one thing to undo, told as `kind`.
pub fn deed_gather_in(library: &Library, since: i64, kind: &str) -> Result<bool, BridgeError> {
    library.with_connection_mut(|connection| {
        schema::in_transaction(connection, |transaction| Ok(deeds::gather(transaction, since, kind)?))
    })
}

/// Undo a deed, or do again one that was undone.
///
/// The rows first, since they are what can refuse without anything having
/// moved; the files while the transaction is still open; then the commit.
pub fn deed_flip_in(library: &Library, id: i64) -> Result<DeedView, BridgeError> {
    let mut steps: Vec<Step> = Vec::new();
    let outcome = library.with_connection_mut(|connection| {
        schema::in_transaction(connection, |transaction| {
            let deed = deeds::flip(transaction, id)?;
            let kept: Vec<Step> = serde_json::from_value(deed.steps.clone())
                .map_err(|error| BridgeError::Storage(format!("deed {id}: {error}")))?;
            let wanted = if deed.undone.is_some() { kept.iter().rev().map(Step::reversed).collect() } else { kept };
            steps::perform_all(library.root(), &wanted, library.bin())?;
            steps = wanted;
            Ok(DeedView::from(deed))
        })
    });
    if outcome.is_err() {
        steps::take_back(library.root(), &steps, library.bin());
    }
    outcome
}

impl From<DeedError> for BridgeError {
    fn from(error: DeedError) -> Self {
        match error {
            DeedError::NoSuchDeed(id) => Self::NotFound(format!("deed {id}")),
            DeedError::TooLarge(id) => Self::BadRequest(format!("deed {id} changed too much to be kept")),
            DeedError::Changed { by } => Self::ChangedSince(by),
            DeedError::Database(error) => Self::from(error),
        }
    }
}

/// What was done to the library, newest first.
#[tauri::command]
pub fn deed_list(
    library: tauri::State<'_, Library>,
    before: Option<i64>,
    limit: u32,
) -> Result<Vec<DeedView>, BridgeError> {
    deed_list_in(&library, before, limit)
}

/// Make several things done one after another one thing to undo.
#[tauri::command]
pub fn deed_gather(library: tauri::State<'_, Library>, since: i64, kind: String) -> Result<bool, BridgeError> {
    deed_gather_in(&library, since, &kind)
}

/// Undo something, or do it again.
#[tauri::command]
pub async fn deed_flip(library: tauri::State<'_, Library>, id: i64) -> Result<DeedView, BridgeError> {
    deed_flip_in(&library, id)
}
