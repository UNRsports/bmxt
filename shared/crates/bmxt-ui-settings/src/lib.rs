//! EN: Portable UI settings (`settings.json` v2) for BMXtCLI and shared contract.
//! JA: BMXtCLI 向けポータブル UI 設定（`settings.json` v2）と共有契約。

mod bridge;
mod bridge_index;
mod normalize;
mod paths;
mod set_args;
mod store;
mod types;

pub use bridge::{
    bridge_bundle_dir, delete_bridge_file, is_allowed_bridge_rel_path, is_known_bridge_browser,
    is_snapshot_md_name, list_bridge_files, max_bytes_for_rel_path, read_bridge_file,
    resolve_bridge_file, write_bridge_file, BridgePathError, BRIDGE_BROWSERS,
    BRIDGE_BUNDLE_DIR_NAME, BRIDGE_DIR_NAME, LIST_MAX_FILES, SNAPSHOT_MD_MAX_BYTES,
};
pub use bridge_index::{
    check_bridge_overwrite, index_entry_from_frontmatter, read_bridge_head,
    record_snapshot_in_index, repair_snapshot_index, SnapshotIndexEntry, SNAPSHOT_INDEX_REL_PATH,
};
pub use normalize::{
    default_ui_settings, normalize_search_legend_mode, normalize_ui_settings, parse_ui_locale,
    DEFAULT_IME_CANDIDATE_HELP, DEFAULT_PROMPT_FIRE, DEFAULT_SEARCH_LEGEND_MODE,
    DEFAULT_SYNC_AUTO_RECONNECT, DEFAULT_SYNC_ENABLED, DEFAULT_UI_LOCALE,
};
pub use paths::{
    cli_ui_settings_bundle_dir_name, cli_ui_settings_dir, cli_ui_settings_path,
    resolve_cli_ui_settings_dir, BMXT_CLI_UI_SETTINGS_DIR_ENV, BMXT_CLI_UI_SETTINGS_DIR_NAME,
};
pub use set_args::{
    apply_setting_set_patch, setting_set_patch_from_args, setting_set_value_candidates,
    SettingSetPatch, SETTING_SET_KEY_TOKENS,
};
pub use store::{
    format_setting_list_lines, load_if_present, load_or_default, save_ui_settings,
    settings_from_file, settings_to_file, StoreError,
};
pub use types::{
    AppearanceLayerFile, SearchLegendMode, SettingsFileV2, UiAppearanceFile, UiLocale, UiSettings,
};
