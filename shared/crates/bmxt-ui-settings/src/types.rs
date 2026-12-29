//! EN: On-disk / in-memory UI settings shapes (export v2 compatible).
//! JA: ディスク／メモリ上の UI 設定形（export v2 互換）。

use bmxt_core::log_level::LogLevel;
use serde::{Deserialize, Serialize};

pub type UiLocale = String;
pub type SearchLegendMode = String;

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppearanceLayerFile {
    #[serde(default)]
    pub fg: Option<String>,
    #[serde(default)]
    pub bg_color: Option<String>,
    #[serde(default)]
    pub font_size: Option<String>,
    #[serde(default)]
    pub font_family: Option<String>,
    #[serde(default)]
    pub bg_image_file: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiAppearanceFile {
    #[serde(flatten)]
    pub layer: AppearanceLayerFile,
    #[serde(default)]
    pub search_hit_highlight_bg: Option<String>,
    #[serde(default)]
    pub search_jump_highlight_bg: Option<String>,
    #[serde(default)]
    pub sync_link_bg: Option<String>,
    #[serde(default)]
    pub sync_link_fg: Option<String>,
    #[serde(default)]
    pub edit_picker: bool,
    #[serde(default)]
    pub picker: AppearanceLayerFile,
}

/// EN: Committed / draft settings (host-agnostic).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UiSettings {
    pub locale: UiLocale,
    pub appearance: UiAppearanceFile,
    pub ime_candidate_help: bool,
    #[serde(default)]
    pub prompt_fire: bool,
    /// EN: Family sync master (`setting -set sync`). JSON key `sync`.
    #[serde(rename = "sync", default = "crate::normalize::default_sync_enabled")]
    pub sync_enabled: bool,
    /// EN: Background door reconnect (`setting -set sync-auto-reconnect`).
    #[serde(default = "crate::normalize::default_sync_auto_reconnect")]
    pub sync_auto_reconnect: bool,
    pub search_legend_mode: SearchLegendMode,
    /// EN: Activity log threshold of the browser prompt (`setting -set log-level`, todo §50).
    #[serde(default)]
    pub log_level: LogLevel,
}

/// EN: On-disk `settings.json` v2 (same layout as extension export).
#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsFileV2 {
    pub version: u32,
    pub exported_at: String,
    pub locale: UiLocale,
    /// EN: Retired host-ui field. Accepted on read; omitted on write.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host_ui_mode: Option<String>,
    /// EN: Retired extra-keys field. Accepted on read; omitted on write.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub extra_keys_mode: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ime_candidate_help: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub prompt_fire: Option<bool>,
    #[serde(rename = "sync", default, skip_serializing_if = "Option::is_none")]
    pub sync_enabled: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sync_auto_reconnect: Option<bool>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub search_legend_mode: Option<SearchLegendMode>,
    /// EN: Kept raw so that an unknown value falls back to the default.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub log_level: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub appearance: Option<UiAppearanceFile>,
}
