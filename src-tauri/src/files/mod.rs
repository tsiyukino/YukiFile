//! Changing what is on the disk.
//!
//! Everything here takes absolute paths that somebody else already confined to
//! a library, and touches nothing but the disk: keeping `object_paths` in step
//! is the bridge's job, because only it holds both.
//!
//! Three rules run through the module. Nothing overwrites, so a collision is
//! an error naming the thing in the way. Nothing deletes, so what leaves goes
//! to the recycle bin and can come back. Nothing half-arrives, so a copy from
//! outside is staged first and moved into place once it is whole.

pub mod arrange;
pub mod desktop;
pub mod duplicates;
pub mod names;
pub mod steps;
pub mod transfer;

use std::fmt;
use std::io;

/// Why something on the disk could not be changed.
#[derive(Debug)]
pub enum FileError {
    /// A name this system would refuse, and which part of it.
    BadName { name: String, reason: &'static str },
    /// Something else already has that name.
    Exists(String),
    /// A folder cannot go inside itself.
    IntoItself(String),
    /// The bytes hold a link to a folder, which has no safe copy.
    HoldsLink(String),
    Io(io::Error),
}

impl fmt::Display for FileError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::BadName { name, reason } => write!(f, "{name:?} cannot be a name: {reason}"),
            Self::Exists(name) => write!(f, "{name:?} is already there"),
            Self::IntoItself(name) => write!(f, "{name:?} cannot go inside itself"),
            Self::HoldsLink(name) => write!(f, "{name:?} is a link to another folder"),
            Self::Io(error) => write!(f, "{error}"),
        }
    }
}

impl std::error::Error for FileError {}

impl From<io::Error> for FileError {
    fn from(error: io::Error) -> Self {
        Self::Io(error)
    }
}
