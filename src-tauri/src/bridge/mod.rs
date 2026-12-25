//! Where the allowlist becomes callable code.
//!
//! `plugin::commands::ALLOWED` names what a plugin may ask for. This module is
//! the other half: each row there has exactly one function here, registered
//! with Tauri.
//!
//! # Why the annotations live here and nowhere else
//!
//! `tests/boundary.rs` refuses `#[tauri::command]` anywhere in the core. The
//! rule exists because an annotation scattered through forty files makes "what
//! can a plugin do?" a question with no single answer.
//!
//! Wiring commands has to write that annotation somewhere, so the rule became
//! narrower and stricter at the same time: annotations are confined to this
//! directory, and the set of them must *equal* the allowlist. A command
//! implemented but not listed fails the boundary test. A command listed but
//! not implemented fails it too. Neither half can drift from the other without
//! a test going red, which is more than the original rule caught — it only
//! watched for a second door, and could not tell whether the first one was
//! ever built.
//!
//! # The bridge knows the core; the core does not know the bridge
//!
//! Everything here converts: core errors into [`error::BridgeError`], store
//! rows into [`views`] types. None of the core's types carry serde derives for
//! the bridge's benefit, because the shape a plugin is told is not the shape
//! the schema holds, and the two have separate reasons to change.

pub mod arrange;
pub mod backups;
pub mod bulk;
pub mod changes;
pub mod covers;
pub mod commands;
pub mod deeds;
pub mod inbox;
pub mod look;
pub mod objects;
pub mod plugins;
pub mod query;
pub mod rescan;
pub mod settings;
pub mod tidy;
pub mod unity;
pub mod unpack;
pub mod terms;
pub mod transfer;
pub mod error;
pub mod files;
pub mod libraries;
pub mod library;
pub mod network;
pub mod views;

pub use error::BridgeError;
pub use library::Library;

/// The Tauri command name for a row of the allowlist.
///
/// `object.get` is invoked as `object_get`. The mapping is mechanical so that
/// a command cannot be listed under one name and implemented under another —
/// a lookup table would be a third place to keep in step.
pub fn handler_name(listed: &str) -> String {
    listed.replace('.', "_")
}

/// Register every command with a Tauri builder.
///
/// One call site, so the registered set and the allowlist are compared in one
/// place rather than trusted to stay aligned across a dozen `invoke_handler`
/// calls.
#[macro_export]
macro_rules! register_commands {
    ($builder:expr) => {
        $builder.invoke_handler(tauri::generate_handler![
            $crate::bridge::commands::object_get,
            $crate::bridge::commands::object_list,
            $crate::bridge::commands::object_flat,
            $crate::bridge::commands::object_ids,
            $crate::bridge::commands::object_summaries,
            $crate::bridge::query::object_query,
            $crate::bridge::query::object_facets,
            $crate::bridge::commands::plugin_list,
            $crate::bridge::commands::mount_order,
            $crate::bridge::commands::object_edges,
            $crate::bridge::commands::term_resolve,
            $crate::bridge::commands::term_list,
            $crate::bridge::commands::term_vocabularies,
            $crate::bridge::commands::term_objects,
            $crate::bridge::commands::archive_list,
            $crate::bridge::commands::unitypackage_list,
            $crate::bridge::commands::fs_walk,
            $crate::bridge::commands::path_list,
            $crate::bridge::commands::file_url,
            $crate::bridge::unity::unity_projects,
            $crate::bridge::unity::unity_imported,
            $crate::bridge::look::archive_member_url,
            $crate::bridge::look::unitypackage_previews,
            $crate::bridge::objects::object_create,
            $crate::bridge::objects::object_forget,
            $crate::bridge::objects::object_value_set,
            $crate::bridge::objects::object_property_add,
            $crate::bridge::objects::object_property_remove,
            $crate::bridge::objects::object_edge_add,
            $crate::bridge::objects::object_edge_remove,
            $crate::bridge::objects::object_path_add,
            $crate::bridge::objects::object_path_remove,
            $crate::bridge::objects::object_path_move,
            $crate::bridge::deeds::deed_list,
            $crate::bridge::deeds::deed_flip,
            $crate::bridge::deeds::deed_gather,
            $crate::bridge::inbox::inbox_list,
            $crate::bridge::inbox::inbox_held,
            $crate::bridge::backups::backup_list,
            $crate::bridge::backups::backup_take,
            $crate::bridge::backups::backup_restore,
            $crate::bridge::backups::backup_remove,
            $crate::bridge::backups::backup_recovered,
            $crate::bridge::files::file_open,
            $crate::bridge::files::file_reveal,
            $crate::bridge::files::file_rename,
            $crate::bridge::files::file_move,
            $crate::bridge::files::folder_create,
            $crate::bridge::arrange::file_arrange,
            $crate::bridge::files::file_bring,
            $crate::bridge::files::file_recycle,
            $crate::bridge::files::file_duplicates,
            $crate::bridge::unpack::archive_unpack,
            $crate::bridge::unpack::archive_unpacked,
            $crate::bridge::tidy::folder_empty,
            $crate::bridge::tidy::folder_clear,
            $crate::bridge::tidy::object_placeless,
            $crate::bridge::tidy::objects_forget,
            $crate::bridge::tidy::objects_merge,
            $crate::bridge::terms::term_details,
            $crate::bridge::terms::term_create,
            $crate::bridge::terms::term_rename,
            $crate::bridge::terms::term_alias_add,
            $crate::bridge::terms::term_alias_remove,
            $crate::bridge::terms::term_merge,
            $crate::bridge::terms::term_forget,
            $crate::bridge::plugins::plugin_install,
            $crate::bridge::plugins::plugin_remove,
            $crate::bridge::plugins::plugin_folder_open,
            $crate::bridge::plugins::app_restart,
            $crate::bridge::bulk::objects_field_set,
            $crate::bridge::bulk::objects_edge_add,
            $crate::bridge::bulk::objects_edge_remove,
            $crate::bridge::rescan::library_reconcile,
            $crate::bridge::covers::cover_set,
            $crate::bridge::network::http_get,
            $crate::bridge::network::cover_fetch,
            $crate::bridge::settings::setting_get,
            $crate::bridge::settings::setting_all,
            $crate::bridge::settings::setting_set,
            $crate::bridge::settings::library_info,
            $crate::bridge::libraries::library_recent,
            $crate::bridge::libraries::library_recent_remove,
            $crate::bridge::libraries::library_switch,
            $crate::bridge::settings::plugins_enable,
            $crate::bridge::settings::mount_order_set,
            $crate::bridge::transfer::library_export_file,
            $crate::bridge::transfer::library_import_file,
            $crate::bridge::commands::hash_of,
            $crate::bridge::commands::history_of,
            $crate::bridge::commands::import_propose,
            $crate::bridge::changes::changes_pending,
            $crate::bridge::changes::changes_entries,
            $crate::bridge::changes::changes_accept,
            $crate::bridge::changes::changes_accept_additions,
            $crate::bridge::changes::changes_accept_all,
            $crate::bridge::changes::changes_apply,
        ])
    };
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_listed_name_becomes_its_handler_name() {
        assert_eq!(handler_name("object.get"), "object_get");
        assert_eq!(handler_name("import.propose"), "import_propose");
    }

    #[test]
    fn a_name_with_no_dot_is_unchanged() {
        assert_eq!(handler_name("hash"), "hash");
    }
}
