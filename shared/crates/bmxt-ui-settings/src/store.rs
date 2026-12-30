//! EN: Load / save `settings.json` under the BMXtCLI bundle directory.
//! JA: BMXtCLI バンドル配下の `settings.json` 読み書き。

use std::fs;
use std::path::{Path, PathBuf};

use bmxt_core::log_level::normalize_log_level;
use thiserror::Error;

use crate::normalize::{default_ui_settings, normalize_ui_settings};
use crate::types::{SettingsFileV2, UiSettings};

#[derive(Debug, Error)]
pub enum StoreError {
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
    #[error("unsupported settings version: {0}")]
    UnsupportedVersion(u32),
}

pub fn settings_from_file(file: SettingsFileV2) -> Result<UiSettings, StoreError> {
    if file.version != 1 && file.version != 2 {
        return Err(StoreError::UnsupportedVersion(file.version));
    }
    // EN: Retired host_ui_mode / extra_keys_mode are accepted on parse and ignored.
    let _retired_host_ui_mode = file.host_ui_mode.as_deref();
    let _retired_extra_keys_mode = file.extra_keys_mode.as_ref();
    let mut settings = normalize_ui_settings(
        Some(file.locale.as_str()),
        file.ime_candidate_help,
        file.prompt_fire,
        file.sync_enabled,
        file.sync_auto_reconnect,
        file.search_legend_mode.as_deref(),
        file.appearance.as_ref(),
    );
    let stored = file.log_level.as_ref().and_then(serde_json::Value::as_str);
    settings.log_level = normalize_log_level(stored);
    Ok(settings)
}

pub fn settings_to_file(settings: &UiSettings) -> SettingsFileV2 {
    SettingsFileV2 {
        version: 2,
        exported_at: chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true),
        locale: settings.locale.clone(),
        host_ui_mode: None,
        extra_keys_mode: None,
        ime_candidate_help: Some(settings.ime_candidate_help),
        prompt_fire: Some(settings.prompt_fire),
        sync_enabled: Some(settings.sync_enabled),
        sync_auto_reconnect: Some(settings.sync_auto_reconnect),
        search_legend_mode: Some(settings.search_legend_mode.clone()),
        log_level: Some(serde_json::Value::from(settings.log_level.token())),
        appearance: Some(settings.appearance.clone()),
    }
}

/// EN: Load settings.json when present; `None` if the file does not exist yet.
pub fn load_if_present(settings_path: &Path) -> Result<Option<UiSettings>, StoreError> {
    if !settings_path.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(settings_path)?;
    let file: SettingsFileV2 = serde_json::from_str(&raw)?;
    Ok(Some(settings_from_file(file)?))
}

/// EN: Load settings.json; missing file → defaults (does not create the file).
pub fn load_or_default(settings_path: &Path) -> Result<UiSettings, StoreError> {
    Ok(load_if_present(settings_path)?.unwrap_or_else(default_ui_settings))
}

pub fn save_ui_settings(settings_path: &Path, settings: &UiSettings) -> Result<(), StoreError> {
    if let Some(parent) = settings_path.parent() {
        fs::create_dir_all(parent)?;
    }
    let file = settings_to_file(settings);
    let raw = serde_json::to_string_pretty(&file)?;
    let tmp: PathBuf = settings_path.with_extension("json.tmp");
    fs::write(&tmp, raw)?;
    fs::rename(&tmp, settings_path)?;
    Ok(())
}

/// EN: Plain-list lines for `setting -list` (scalar fields; no save/cancel rows).
pub fn format_setting_list_lines(settings: &UiSettings) -> Vec<String> {
    let edit_picker = if settings.appearance.edit_picker {
        "on"
    } else {
        "off"
    };
    let ime = if settings.ime_candidate_help {
        "on"
    } else {
        "off"
    };
    let prompt_fire = if settings.prompt_fire { "on" } else { "off" };
    let sync = if settings.sync_enabled { "on" } else { "off" };
    let sync_auto_reconnect = if settings.sync_auto_reconnect {
        "on"
    } else {
        "off"
    };
    vec![
        format!("locale\t{}", settings.locale),
        format!("edit-picker\t{edit_picker}"),
        format!("ime-candidate-help\t{ime}"),
        format!("prompt-fire\t{prompt_fire}"),
        format!("sync\t{sync}"),
        format!("sync-auto-reconnect\t{sync_auto_reconnect}"),
        format!("search-legend\t{}", settings.search_legend_mode),
        format!("log-level\t{}", settings.log_level.token()),
    ]
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::normalize::default_ui_settings;
    use crate::set_args::{apply_setting_set_patch, setting_set_patch_from_args};

    #[test]
    fn round_trip_save_load() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut settings = default_ui_settings();
        let patch = setting_set_patch_from_args("locale", "en").unwrap();
        apply_setting_set_patch(&mut settings, &patch);
        save_ui_settings(&path, &settings).unwrap();
        let loaded = load_or_default(&path).unwrap();
        assert_eq!(loaded.locale, "en");
    }

    #[test]
    fn log_level_round_trips_and_falls_back() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let mut settings = default_ui_settings();
        let patch = setting_set_patch_from_args("log-level", "debug").unwrap();
        apply_setting_set_patch(&mut settings, &patch);
        save_ui_settings(&path, &settings).unwrap();
        let loaded = load_or_default(&path).unwrap();
        assert_eq!(loaded, settings);
        assert!(format_setting_list_lines(&loaded).contains(&"log-level	debug".to_string()));
        for bad in ["3", "\"loud\"", "null"] {
            let raw = format!(r#"{{"version":2,"exportedAt":"","locale":"en","logLevel":{bad}}}"#);
            std::fs::write(&path, raw).unwrap();
            let loaded = load_or_default(&path).unwrap();
            assert_eq!(loaded.log_level.token(), "info", "{bad}");
        }
    }

    #[test]
    fn leftover_host_ui_and_extra_keys_are_ignored_on_load() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        let raw = r#"{
  "version": 2,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "locale": "en",
  "hostUiMode": "mobile",
  "extraKeysMode": "on"
}"#;
        std::fs::write(&path, raw).unwrap();
        let loaded = load_or_default(&path).unwrap();
        assert_eq!(loaded.locale, "en");
        let saved = settings_to_file(&loaded);
        assert!(saved.host_ui_mode.is_none());
        assert!(saved.extra_keys_mode.is_none());
        let lines = format_setting_list_lines(&loaded);
        assert!(
            lines.iter().all(|l| !l.starts_with("host-ui\t")),
            "expected no host-ui line in {lines:?}"
        );
    }

    #[test]
    fn missing_file_returns_defaults() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("missing.json");
        let loaded = load_or_default(&path).unwrap();
        assert_eq!(loaded.locale, "ja");
        assert!(!loaded.prompt_fire);
    }

    #[test]
    fn omitted_prompt_fire_field_stays_off() {
        let dir = tempfile::tempdir().unwrap();
        let path = dir.path().join("settings.json");
        // EN: Legacy / partial JSON without promptFire must not enable FX.
        let raw = r#"{
  "version": 2,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "locale": "ja"
}"#;
        std::fs::write(&path, raw).unwrap();
        let loaded = load_or_default(&path).unwrap();
        assert!(!loaded.prompt_fire);
        let lines = format_setting_list_lines(&loaded);
        assert!(
            lines.iter().any(|l| l == "prompt-fire\toff"),
            "expected prompt-fire off in {lines:?}"
        );
    }
}
