//! EN: Normalize partial / legacy settings (match extension TS semantics).
//! JA: 部分・レガシー設定の正規化（拡張 TS と意味を揃える）。

use bmxt_core::log_level::LogLevel;

use crate::types::{AppearanceLayerFile, SearchLegendMode, UiAppearanceFile, UiLocale, UiSettings};

pub const DEFAULT_UI_LOCALE: &str = "ja";
pub const DEFAULT_IME_CANDIDATE_HELP: bool = true;
pub const DEFAULT_PROMPT_FIRE: bool = false;
pub const DEFAULT_SYNC_ENABLED: bool = true;
pub const DEFAULT_SYNC_AUTO_RECONNECT: bool = true;
pub const DEFAULT_SEARCH_LEGEND_MODE: &str = "text";

pub fn default_sync_enabled() -> bool {
    DEFAULT_SYNC_ENABLED
}

pub fn default_sync_auto_reconnect() -> bool {
    DEFAULT_SYNC_AUTO_RECONNECT
}

pub fn parse_ui_locale(raw: Option<&str>) -> UiLocale {
    match raw {
        Some("en") => "en".to_string(),
        _ => DEFAULT_UI_LOCALE.to_string(),
    }
}

pub fn normalize_search_legend_mode(raw: Option<&str>) -> SearchLegendMode {
    match raw {
        Some("text") | Some("emoji") | Some("text_emoji") => raw.unwrap().to_string(),
        _ => DEFAULT_SEARCH_LEGEND_MODE.to_string(),
    }
}

fn normalize_layer(raw: Option<&AppearanceLayerFile>) -> AppearanceLayerFile {
    match raw {
        Some(layer) => AppearanceLayerFile {
            fg: layer.fg.clone(),
            bg_color: layer.bg_color.clone(),
            font_size: layer.font_size.clone(),
            font_family: layer.font_family.clone(),
            bg_image_file: layer.bg_image_file.clone(),
        },
        None => AppearanceLayerFile::default(),
    }
}

fn normalize_appearance(raw: Option<&UiAppearanceFile>) -> UiAppearanceFile {
    match raw {
        Some(a) => UiAppearanceFile {
            layer: normalize_layer(Some(&a.layer)),
            search_hit_highlight_bg: a.search_hit_highlight_bg.clone(),
            search_jump_highlight_bg: a.search_jump_highlight_bg.clone(),
            sync_link_bg: a.sync_link_bg.clone(),
            sync_link_fg: a.sync_link_fg.clone(),
            edit_picker: a.edit_picker,
            picker: normalize_layer(Some(&a.picker)),
        },
        None => UiAppearanceFile::default(),
    }
}

pub fn default_ui_settings() -> UiSettings {
    UiSettings {
        locale: DEFAULT_UI_LOCALE.to_string(),
        appearance: UiAppearanceFile::default(),
        ime_candidate_help: DEFAULT_IME_CANDIDATE_HELP,
        prompt_fire: DEFAULT_PROMPT_FIRE,
        sync_enabled: DEFAULT_SYNC_ENABLED,
        sync_auto_reconnect: DEFAULT_SYNC_AUTO_RECONNECT,
        search_legend_mode: DEFAULT_SEARCH_LEGEND_MODE.to_string(),
        log_level: LogLevel::default(),
    }
}

/// EN: Build committed settings from optional fields / file partials.
///     Retired `host_ui_mode` / `extra_keys_mode` values are ignored.
pub fn normalize_ui_settings(
    locale: Option<&str>,
    ime_candidate_help: Option<bool>,
    prompt_fire: Option<bool>,
    sync_enabled: Option<bool>,
    sync_auto_reconnect: Option<bool>,
    search_legend_mode: Option<&str>,
    appearance: Option<&UiAppearanceFile>,
) -> UiSettings {
    UiSettings {
        locale: parse_ui_locale(locale),
        appearance: normalize_appearance(appearance),
        ime_candidate_help: ime_candidate_help.unwrap_or(DEFAULT_IME_CANDIDATE_HELP),
        prompt_fire: prompt_fire.unwrap_or(DEFAULT_PROMPT_FIRE),
        // EN: Missing fields normalize to on (explicit false only turns off).
        sync_enabled: sync_enabled.unwrap_or(DEFAULT_SYNC_ENABLED),
        sync_auto_reconnect: sync_auto_reconnect.unwrap_or(DEFAULT_SYNC_AUTO_RECONNECT),
        search_legend_mode: normalize_search_legend_mode(search_legend_mode),
        // EN: `settings_from_file` fills in the stored level.
        log_level: LogLevel::default(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    #[allow(clippy::assertions_on_constants)]
    fn prompt_fire_defaults_off() {
        assert!(!DEFAULT_PROMPT_FIRE);
        assert!(!default_ui_settings().prompt_fire);
        let normalized = normalize_ui_settings(None, None, None, None, None, None, None);
        assert!(!normalized.prompt_fire);
    }

    #[test]
    #[allow(clippy::assertions_on_constants)]
    fn sync_gates_default_on() {
        assert!(DEFAULT_SYNC_ENABLED);
        assert!(DEFAULT_SYNC_AUTO_RECONNECT);
        let normalized = normalize_ui_settings(None, None, None, None, None, None, None);
        assert!(normalized.sync_enabled);
        assert!(normalized.sync_auto_reconnect);
        let off = normalize_ui_settings(None, None, None, Some(false), Some(false), None, None);
        assert!(!off.sync_enabled);
        assert!(!off.sync_auto_reconnect);
    }

    #[test]
    fn locale_defaults_to_ja() {
        assert_eq!(parse_ui_locale(None), "ja");
        assert_eq!(parse_ui_locale(Some("en")), "en");
        assert_eq!(parse_ui_locale(Some("fr")), "ja");
    }
}
