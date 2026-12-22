//! Handing a file to the rest of the computer.
//!
//! The only module that starts another program. Each function is one call into
//! the system with the path written the way the system's own shell writes it:
//! the `\\?\` form `canonicalize` returns is one Explorer cannot parse.

use std::io;
use std::path::Path;

use crate::libraries::plain;

/// Open with whatever the person's system opens this kind of file with.
pub fn open(path: &Path) -> io::Result<()> {
    opener::open(plain(path)).map_err(io::Error::other)
}

/// Show it in the system's file manager, selected.
pub fn reveal(path: &Path) -> io::Result<()> {
    opener::reveal(plain(path)).map_err(io::Error::other)
}

/// Send it to the recycle bin.
pub fn recycle(path: &Path) -> io::Result<()> {
    trash::delete(plain(path)).map_err(io::Error::other)
}
