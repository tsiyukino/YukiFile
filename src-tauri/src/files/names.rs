//! What may be a file name.
//!
//! Checked before the disk is asked, because Windows answers several of these
//! by quietly doing something else: a trailing dot is dropped, `a:b` opens an
//! alternate stream, and `con` is the console. The same rules apply on every
//! system, so a library made on one can be carried to another.

use std::path::Path;

use crate::files::FileError;

const RESERVED: &[&str] = &[
    "con", "prn", "aux", "nul", "com1", "com2", "com3", "com4", "com5", "com6", "com7", "com8",
    "com9", "lpt1", "lpt2", "lpt3", "lpt4", "lpt5", "lpt6", "lpt7", "lpt8", "lpt9",
];

/// Bytes in the longest name NTFS, APFS and ext4 all accept, near enough.
const LONGEST: usize = 255;

/// Refuse a name the disk would refuse or would change.
pub fn check(name: &str) -> Result<(), FileError> {
    let refuse = |reason| Err(FileError::BadName { name: name.to_string(), reason });

    if name.trim().is_empty() {
        return refuse("it is empty");
    }
    if name.chars().any(|c| c.is_control() || r#"<>:"/\|?*"#.contains(c)) {
        return refuse(r#"it holds one of < > : " / \ | ? *"#);
    }
    if name.ends_with(['.', ' ']) || name.starts_with(' ') {
        return refuse("it starts or ends with a space, or ends with a dot");
    }
    if name.chars().count() > LONGEST {
        return refuse("it is too long");
    }
    let stem = name.split('.').next().unwrap_or(name).to_lowercase();
    if RESERVED.contains(&stem.as_str()) {
        return refuse("the system keeps that name for itself");
    }
    Ok(())
}

/// The nearest name the disk will take, for one that came from elsewhere.
///
/// What Windows refuses becomes the wide character that looks the same, so a
/// shop's `A/B: v2?` still reads as it was written. The page does the same
/// when it makes a name out of a title (`arrange.ts`).
pub fn nearest(name: &str) -> String {
    let wide = |c: char| match c {
        '<' => '＜',
        '>' => '＞',
        ':' => '：',
        '"' => '＂',
        '/' => '／',
        '\\' => '＼',
        '|' => '｜',
        '?' => '？',
        '*' => '＊',
        c if c.is_control() => '_',
        c => c,
    };
    let kept: String = name.chars().map(wide).take(LONGEST).collect();
    let kept = kept.trim_start_matches(' ').trim_end_matches(['.', ' ']);
    if kept.is_empty() {
        return "_".to_string();
    }
    if check(kept).is_err() { format!("_{kept}") } else { kept.to_string() }
}

/// A name in a folder, spelled the way the disk spells it.
///
/// Windows opens `dress` where the folder is called `Dress`, and the library
/// knows it by the second only. Asked for a name nothing has, says it back.
pub fn as_spelled(folder: &Path, name: &str) -> String {
    let there: Vec<String> = std::fs::read_dir(folder)
        .map(|entries| entries.flatten().filter_map(|entry| entry.file_name().into_string().ok()).collect())
        .unwrap_or_default();
    if there.iter().any(|one| one == name) {
        return name.to_string();
    }
    let wanted = name.to_lowercase();
    there.into_iter().find(|one| one.to_lowercase() == wanted).unwrap_or_else(|| name.to_string())
}

/// A name nothing in the folder has, by counting up from the one asked for.
///
/// `pack.zip` becomes `pack (2).zip`, the way the file manager people already
/// use does it. Only for things arriving from outside: a rename onto a taken
/// name is a mistake to report, not one to work around.
pub fn free_in(folder: &Path, name: &str) -> String {
    if folder.join(name).symlink_metadata().is_err() {
        return name.to_string();
    }
    let (stem, extension) = match name.rsplit_once('.') {
        Some((stem, extension)) if !stem.is_empty() => (stem, format!(".{extension}")),
        _ => (name, String::new()),
    };
    (2u32..)
        .map(|n| format!("{stem} ({n}){extension}"))
        .find(|candidate| folder.join(candidate).symlink_metadata().is_err())
        .unwrap_or_else(|| name.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ordinary_names_pass_in_any_script() {
        for name in ["Dress.zip", "ドレス v1.2", "裙子 (2)", ".hidden", "a.b.c"] {
            assert!(check(name).is_ok(), "{name:?}");
        }
    }

    #[test]
    fn names_the_disk_would_change_are_refused() {
        for name in ["", "  ", "a/b", r"a\b", "a:b", "what?", "dot.", "space ", " lead", "con", "NUL.txt"] {
            assert!(matches!(check(name), Err(FileError::BadName { .. })), "{name:?}");
        }
        assert!(check(&"x".repeat(300)).is_err());
    }

    #[test]
    fn a_name_from_elsewhere_becomes_one_the_disk_takes() {
        for (from, to) in [("a:b?", "a：b？"), ("con.txt", "_con.txt"), (" x. ", "x"), ("...", "_"), ("ドレス", "ドレス")] {
            assert_eq!(nearest(from), to);
            assert!(check(&nearest(from)).is_ok());
        }
        assert!(check(&nearest(&"x".repeat(400))).is_ok());
    }

    #[test]
    fn a_name_is_said_the_way_the_disk_spells_it() {
        let dir = std::env::temp_dir().join(format!("yukifile-spelled-{}", std::process::id()));
        std::fs::create_dir_all(dir.join("Dress")).expect("mkdir");
        assert_eq!(as_spelled(&dir, "Dress"), "Dress");
        assert_eq!(as_spelled(&dir, "dress"), "Dress");
        assert_eq!(as_spelled(&dir, "hat"), "hat");
        assert_eq!(as_spelled(&dir.join("nowhere"), "hat"), "hat");
        std::fs::remove_dir_all(&dir).expect("clean");
    }

    #[test]
    fn a_taken_name_counts_up_before_the_extension() {
        let dir = std::env::temp_dir().join(format!("yukifile-names-{}", std::process::id()));
        std::fs::create_dir_all(&dir).expect("mkdir");
        assert_eq!(free_in(&dir, "pack.zip"), "pack.zip");
        std::fs::write(dir.join("pack.zip"), b"x").expect("write");
        std::fs::write(dir.join("pack (2).zip"), b"x").expect("write");
        assert_eq!(free_in(&dir, "pack.zip"), "pack (3).zip");
        std::fs::create_dir_all(dir.join("Folder")).expect("mkdir");
        assert_eq!(free_in(&dir, "Folder"), "Folder (2)");
        std::fs::remove_dir_all(&dir).expect("clean");
    }
}
