//! A person tending a vocabulary.
//!
//! Terms used to arrive only by import. That is enough for a list of avatars
//! a plugin keeps, and not for the words somebody sorts their own library by,
//! which they make up as they go and then regret the spelling of.

use crate::bridge::views::TermView;
use crate::bridge::{BridgeError, Library};
use crate::store::vocab::{self, Term};
use crate::store::edges;

/// A term with what its page shows about it.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct TermDetailView {
    pub id: String,
    pub label: String,
    /// Other spellings, folded, without the ones that repeat the id or label.
    pub aliases: Vec<String>,
    /// How many edges point here.
    pub uses: i64,
}

fn existing(connection: &rusqlite::Connection, vocab: &str, id: &str) -> Result<Term, BridgeError> {
    vocab::term(connection, vocab, id)?
        .ok_or_else(|| BridgeError::NotFound(format!("{vocab}:{id}")))
}

fn spelled(text: &str) -> Result<&str, BridgeError> {
    let text = text.trim();
    if text.is_empty() {
        return Err(BridgeError::BadRequest("a name is needed".to_string()));
    }
    Ok(text)
}

/// Every term in one vocabulary, with its spellings and how often it is used.
pub fn term_details_in(library: &Library, vocab: &str) -> Result<Vec<TermDetailView>, BridgeError> {
    library.with_connection(|connection| {
        let mut details = Vec::new();
        for term in vocab::terms(connection, vocab)? {
            let shown = [term.id.to_lowercase(), term.label.to_lowercase()];
            let mut aliases = vocab::aliases(connection, vocab, &term.id)?;
            aliases.retain(|alias| !shown.contains(alias));
            let uses = edges::count_to_term(connection, vocab, &term.id)?;
            details.push(TermDetailView { id: term.id, label: term.label, aliases, uses });
        }
        Ok(details)
    })
}

/// Add a term by its name, or find the one that already has that name.
///
/// Finding rather than refusing: somebody typing a tag they used last year
/// means that tag, whether or not they remember it.
pub fn term_create_in(library: &Library, vocab: &str, label: &str) -> Result<TermView, BridgeError> {
    let label = spelled(label)?;
    if vocab.is_empty() || vocab.contains(|c: char| c.is_whitespace() || c == ':') {
        return Err(BridgeError::BadRequest(format!("{vocab:?} is not a vocabulary")));
    }
    library.act("term.create", |transaction, note| {
        note.say("vocab", vocab).say("name", label);
        let id = match vocab::resolve(transaction, vocab, label)? {
            Some(id) => id,
            None => {
                let id = vocab::id_for(label);
                if vocab::term(transaction, vocab, &id)?.is_none() {
                    vocab::put_term(transaction, vocab, &id, label)?;
                }
                vocab::put_alias(transaction, vocab, label, &id)?;
                id
            }
        };
        Ok(TermView::from(&existing(transaction, vocab, &id)?))
    })
}

/// Change what a term is called. The old name stays a spelling of it.
pub fn term_rename_in(library: &Library, vocab: &str, id: &str, label: &str) -> Result<(), BridgeError> {
    let label = spelled(label)?;
    library.act("term.rename", |transaction, note| {
        let term = existing(transaction, vocab, id)?;
        note.say("vocab", vocab).say("name", term.label.as_str()).say("to", label);
        not_another(transaction, vocab, id, label)?;
        vocab::put_alias(transaction, vocab, &term.label, id)?;
        vocab::put_alias(transaction, vocab, label, id)?;
        vocab::put_term(transaction, vocab, id, label)?;
        Ok(())
    })
}

/// Refuse a spelling that already means a different term.
fn not_another(connection: &rusqlite::Connection, vocab: &str, id: &str, surface: &str) -> Result<(), BridgeError> {
    match vocab::resolve(connection, vocab, surface)? {
        Some(holder) if holder != id => {
            let other = existing(connection, vocab, &holder)?;
            Err(BridgeError::BadRequest(format!(
                "{surface:?} already means {:?}; merge the two instead",
                other.label
            )))
        }
        _ => Ok(()),
    }
}

/// Add another spelling.
pub fn term_alias_add_in(library: &Library, vocab: &str, id: &str, surface: &str) -> Result<(), BridgeError> {
    let surface = spelled(surface)?;
    library.act("term.alias.add", |transaction, note| {
        let term = existing(transaction, vocab, id)?;
        note.say("vocab", vocab).say("name", term.label).say("to", surface);
        not_another(transaction, vocab, id, surface)?;
        vocab::put_alias(transaction, vocab, surface, id)?;
        Ok(())
    })
}

/// Take a spelling away.
pub fn term_alias_remove_in(library: &Library, vocab: &str, surface: &str) -> Result<(), BridgeError> {
    library.act("term.alias.remove", |transaction, note| {
        note.say("vocab", vocab).say("name", surface);
        Ok(vocab::remove_alias(transaction, vocab, surface)?)
    })
}

/// Fold one term into another.
pub fn term_merge_in(library: &Library, vocab: &str, from: &str, into: &str) -> Result<(), BridgeError> {
    if from == into {
        return Err(BridgeError::BadRequest("a term cannot be merged into itself".to_string()));
    }
    library.act("term.merge", |transaction, note| {
        let from = existing(transaction, vocab, from)?;
        let target = existing(transaction, vocab, into)?;
        note.say("vocab", vocab).say("name", from.label.as_str()).say("to", target.label);
        Ok(vocab::merge(transaction, vocab, &from, into)?)
    })
}

/// Remove a term, its spellings, and every edge that pointed at it.
pub fn term_forget_in(library: &Library, vocab: &str, id: &str) -> Result<(), BridgeError> {
    library.act("term.forget", |transaction, note| {
        let term = existing(transaction, vocab, id)?;
        note.say("vocab", vocab).say("name", term.label);
        Ok(vocab::remove_term(transaction, vocab, id)?)
    })
}

/// Every term in one vocabulary, with its spellings and use.
#[tauri::command]
pub fn term_details(library: tauri::State<'_, Library>, vocab: String) -> Result<Vec<TermDetailView>, BridgeError> {
    term_details_in(&library, &vocab)
}

/// Add a term by its name.
#[tauri::command]
pub fn term_create(library: tauri::State<'_, Library>, vocab: String, label: String) -> Result<TermView, BridgeError> {
    term_create_in(&library, &vocab, &label)
}

/// Change what a term is called.
#[tauri::command]
pub fn term_rename(
    library: tauri::State<'_, Library>,
    vocab: String,
    id: String,
    label: String,
) -> Result<(), BridgeError> {
    term_rename_in(&library, &vocab, &id, &label)
}

/// Add another spelling.
#[tauri::command]
pub fn term_alias_add(
    library: tauri::State<'_, Library>,
    vocab: String,
    id: String,
    surface: String,
) -> Result<(), BridgeError> {
    term_alias_add_in(&library, &vocab, &id, &surface)
}

/// Take a spelling away.
#[tauri::command]
pub fn term_alias_remove(
    library: tauri::State<'_, Library>,
    vocab: String,
    surface: String,
) -> Result<(), BridgeError> {
    term_alias_remove_in(&library, &vocab, &surface)
}

/// Fold one term into another.
#[tauri::command]
pub fn term_merge(
    library: tauri::State<'_, Library>,
    vocab: String,
    from: String,
    into: String,
) -> Result<(), BridgeError> {
    term_merge_in(&library, &vocab, &from, &into)
}

/// Remove a term and what pointed at it.
#[tauri::command]
pub fn term_forget(library: tauri::State<'_, Library>, vocab: String, id: String) -> Result<(), BridgeError> {
    term_forget_in(&library, &vocab, &id)
}
