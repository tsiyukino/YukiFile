//! Putting many things where a person's pattern says they belong.
//!
//! The page works out where everything goes and shows it; this does it. The
//! pattern itself never arrives here, only its answers, so that a rename of
//! forty files by number and a library filed by shop are one command, and so
//! that what is done is exactly what was shown.

use crate::bridge::files::{counted, entry, move_rows};
use crate::bridge::{BridgeError, Library};
use crate::files::arrange::{self, Relocation};
use crate::files::steps::Step;
use crate::store::{filing, paths};

/// What arranging did.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
pub struct ArrangeView {
    /// Where each thing is now, in the order asked for.
    pub paths: Vec<String>,
    pub moved: usize,
    /// Folders left empty and taken away.
    pub cleared: usize,
}

/// Move many things, each to its own new path, or none of them.
///
/// Folders on the way are made. With `prune`, folders the things came out of
/// go too when nothing is left in them and no object stands for them.
pub fn file_arrange_in(library: &Library, moves: &[Relocation], prune: bool) -> Result<ArrangeView, BridgeError> {
    for one in moves {
        entry(library, &one.from)?;
        crate::bridge::files::not_ours(&one.to)?;
    }
    let moving: Vec<Relocation> = moves.iter().filter(|one| one.from != one.to).cloned().collect();
    arrange::check(library.root(), &moving)?;

    library.act("file.arrange", |transaction, note| {
        let from: Vec<String> = moving.iter().map(|one| one.from.clone()).collect();
        counted(note, &from);

        // Whose folder each was in has to be asked now: the folder may be
        // moving as well, and then nobody is at its old place to ask after.
        let held = moving
            .iter()
            .map(|one| Ok((paths::object_at(transaction, &one.from)?, filing::holder(transaction, &one.from)?)))
            .collect::<rusqlite::Result<Vec<_>>>()?;

        let ended = arrange::carry_out(library.root(), &moving, |step| {
            note.perform(step.clone())?;
            match step {
                Step::Moved { from, to } => move_rows(transaction, &from, &to),
                _ => Ok(()),
            }
        })?;
        for ((object, holder), to) in held.into_iter().zip(&ended) {
            if let Some(object) = object {
                filing::hand_over(transaction, object, holder, filing::holder(transaction, to)?)?;
            }
        }

        let cleared = if prune {
            arrange::emptied(
                library.root(),
                &moving,
                |folder| Ok(paths::object_at(transaction, folder)?.is_some()),
                |step| note.perform(step),
            )?
        } else {
            0
        };
        note.say("cleared", cleared);

        let mut places = ended.into_iter();
        let paths = moves
            .iter()
            .map(|one| if one.from == one.to { one.to.clone() } else { places.next().unwrap_or_default() })
            .collect();
        Ok(ArrangeView { paths, moved: moving.len(), cleared })
    })
}

/// Move many things, each to its own new path.
#[tauri::command]
pub async fn file_arrange(
    library: tauri::State<'_, Library>,
    moves: Vec<Relocation>,
    prune: bool,
) -> Result<ArrangeView, BridgeError> {
    file_arrange_in(&library, &moves, prune)
}
