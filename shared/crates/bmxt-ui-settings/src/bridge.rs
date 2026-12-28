//! EN: Jail and atomic writes for extension settings/snapshot mirrors under `bridge/<browser>/`.
//! JA: `bridge/<browser>/` 配下の拡張設定 · snapshot ミラー用 jail と原子的書き込み。

use std::fs;
use std::path::{Component, Path, PathBuf};

use thiserror::Error;

pub const BRIDGE_DIR_NAME: &str = "bridge";
pub const BRIDGE_BUNDLE_DIR_NAME: &str = "bmxt-ui-settings";
pub const BRIDGE_BROWSERS: &[&str] = &["chrome", "brave", "firefox"];

pub const SETTINGS_JSON_MAX_BYTES: usize = 600_000;
pub const IMAGE_MAX_BYTES: usize = 4 * 1024 * 1024;
pub const SNAPSHOT_MD_MAX_BYTES: usize = bmxt_core::snapshot_spec::SNAPSHOT_FILE_MAX_BYTES;
pub const SNAPSHOT_WATCH_CACHE_MAX_BYTES: usize =
    bmxt_core::snapshot_spec::SNAPSHOT_CACHE_FILE_MAX_BYTES;
pub const INDEX_JSON_MAX_BYTES: usize = bmxt_core::snapshot_spec::SNAPSHOT_INDEX_MAX_BYTES;
pub const LIST_MAX_FILES: usize = 520;
pub const SNAPSHOT_CACHE_DIR_PREFIX: &str = "snapshots/cache/";
pub const SNAPSHOT_RULES_DIR_PREFIX: &str = "snapshots/rules/";
pub const SNAPSHOT_RULE_MAX_BYTES: usize = bmxt_core::snapshot_spec::SNAPSHOT_RULE_FILE_MAX_BYTES;

#[derive(Debug, Error, PartialEq, Eq)]
pub enum BridgePathError {
    #[error("unknown browser")]
    UnknownBrowser,
    #[error("path rejected")]
    PathRejected,
    #[error("file too large")]
    TooLarge,
    #[error("io: {0}")]
    Io(String),
}

impl From<std::io::Error> for BridgePathError {
    fn from(value: std::io::Error) -> Self {
        BridgePathError::Io(value.to_string())
    }
}

pub fn is_known_bridge_browser(browser: &str) -> bool {
    BRIDGE_BROWSERS.contains(&browser)
}

pub fn bridge_bundle_dir(config_dir: &Path, browser: &str) -> Result<PathBuf, BridgePathError> {
    if !is_known_bridge_browser(browser) {
        return Err(BridgePathError::UnknownBrowser);
    }
    Ok(config_dir
        .join(BRIDGE_DIR_NAME)
        .join(browser)
        .join(BRIDGE_BUNDLE_DIR_NAME))
}

fn is_bundle_image_name(name: &str) -> bool {
    const BASES: &[&str] = &["background-image", "picker-background-image"];
    const EXTS: &[&str] = &["png", "jpg", "jpeg", "webp"];
    for base in BASES {
        for ext in EXTS {
            if name == format!("{base}.{ext}") {
                return true;
            }
        }
    }
    false
}

pub fn is_snapshot_md_name(name: &str) -> bool {
    if name.len() < 4 || name.len() > bmxt_core::snapshot_spec::SNAPSHOT_FILE_NAME_MAX_BYTES {
        return false;
    }
    if !name.ends_with(".md") {
        return false;
    }
    let stem = &name[..name.len() - 3];
    if stem.is_empty() {
        return false;
    }
    stem.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-')
}

/// EN: Closed relative path allowlist. Rejects `..`, absolute paths, and unknown files.
pub fn is_allowed_bridge_rel_path(rel_path: &str) -> bool {
    if rel_path.is_empty() || rel_path.len() > 192 {
        return false;
    }
    if rel_path.contains('\\') || rel_path.contains('\0') {
        return false;
    }
    if rel_path.starts_with('/') || rel_path.contains("..") {
        return false;
    }
    let path = Path::new(rel_path);
    if path.is_absolute() {
        return false;
    }
    for component in path.components() {
        match component {
            Component::Normal(_) => {}
            _ => return false,
        }
    }
    if rel_path == "settings.json" {
        return true;
    }
    if is_bundle_image_name(rel_path) {
        return true;
    }
    if rel_path == "snapshots/index.json" {
        return true;
    }
    if let Some(name) = rel_path.strip_prefix(SNAPSHOT_RULES_DIR_PREFIX) {
        return bmxt_core::snapshot_rule::snapshot_rule_id_from_file_name(name).is_some();
    }
    if let Some(name) = rel_path.strip_prefix(SNAPSHOT_CACHE_DIR_PREFIX) {
        if name.contains('/') {
            return false;
        }
        return is_snapshot_md_name(name);
    }
    if let Some(name) = rel_path.strip_prefix("snapshots/") {
        if name.contains('/') {
            return false;
        }
        return is_snapshot_md_name(name);
    }
    false
}

pub fn is_snapshot_cache_rel_path(rel_path: &str) -> bool {
    rel_path.starts_with(SNAPSHOT_CACHE_DIR_PREFIX) && is_allowed_bridge_rel_path(rel_path)
}

pub fn max_bytes_for_rel_path(rel_path: &str) -> Option<usize> {
    if !is_allowed_bridge_rel_path(rel_path) {
        return None;
    }
    if rel_path == "settings.json" {
        return Some(SETTINGS_JSON_MAX_BYTES);
    }
    if is_bundle_image_name(rel_path) {
        return Some(IMAGE_MAX_BYTES);
    }
    if rel_path == "snapshots/index.json" {
        return Some(INDEX_JSON_MAX_BYTES);
    }
    if rel_path.starts_with(SNAPSHOT_RULES_DIR_PREFIX) {
        return Some(SNAPSHOT_RULE_MAX_BYTES);
    }
    if is_snapshot_cache_rel_path(rel_path) {
        return Some(SNAPSHOT_WATCH_CACHE_MAX_BYTES);
    }
    Some(SNAPSHOT_MD_MAX_BYTES)
}

pub fn resolve_bridge_file(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
) -> Result<PathBuf, BridgePathError> {
    if !is_allowed_bridge_rel_path(rel_path) {
        return Err(BridgePathError::PathRejected);
    }
    let bundle = bridge_bundle_dir(config_dir, browser)?;
    let joined = bundle.join(rel_path);
    if !joined.starts_with(&bundle) {
        return Err(BridgePathError::PathRejected);
    }
    Ok(joined)
}

pub fn delete_bridge_file(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
) -> Result<(), BridgePathError> {
    let dest = resolve_bridge_file(config_dir, browser, rel_path)?;
    if dest.is_file() {
        fs::remove_file(dest)?;
    }
    Ok(())
}

pub fn write_bridge_file(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
    bytes: &[u8],
) -> Result<(), BridgePathError> {
    let max = max_bytes_for_rel_path(rel_path).ok_or(BridgePathError::PathRejected)?;
    if bytes.len() > max {
        return Err(BridgePathError::TooLarge);
    }
    let dest = resolve_bridge_file(config_dir, browser, rel_path)?;
    if let Some(parent) = dest.parent() {
        fs::create_dir_all(parent)?;
    }
    let tmp = dest.with_extension(format!(
        "{}.tmp",
        dest.extension()
            .and_then(|ext| ext.to_str())
            .unwrap_or("bin")
    ));
    fs::write(&tmp, bytes)?;
    fs::rename(&tmp, &dest)?;
    Ok(())
}

pub fn read_bridge_file(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
) -> Result<Option<Vec<u8>>, BridgePathError> {
    let max = max_bytes_for_rel_path(rel_path).ok_or(BridgePathError::PathRejected)?;
    let dest = resolve_bridge_file(config_dir, browser, rel_path)?;
    if !dest.is_file() {
        return Ok(None);
    }
    let bytes = fs::read(&dest)?;
    if bytes.len() > max {
        return Err(BridgePathError::TooLarge);
    }
    Ok(Some(bytes))
}

pub fn list_bridge_files(config_dir: &Path, browser: &str) -> Result<Vec<String>, BridgePathError> {
    let bundle = bridge_bundle_dir(config_dir, browser)?;
    if !bundle.is_dir() {
        return Ok(Vec::new());
    }
    let mut out = Vec::new();
    let mut candidates = vec![
        "settings.json".to_string(),
        "background-image.png".to_string(),
        "background-image.jpg".to_string(),
        "background-image.jpeg".to_string(),
        "background-image.webp".to_string(),
        "picker-background-image.png".to_string(),
        "picker-background-image.jpg".to_string(),
        "picker-background-image.jpeg".to_string(),
        "picker-background-image.webp".to_string(),
        "snapshots/index.json".to_string(),
    ];
    let snapshots = bundle.join("snapshots");
    let rules = snapshots.join(bmxt_core::snapshot_spec::SNAPSHOT_RULES_DIR);
    if rules.is_dir() {
        for entry in fs::read_dir(&rules)? {
            let entry = entry?;
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if bmxt_core::snapshot_rule::snapshot_rule_id_from_file_name(name).is_some() {
                candidates.push(format!("{SNAPSHOT_RULES_DIR_PREFIX}{name}"));
            }
        }
    }
    if snapshots.is_dir() {
        for entry in fs::read_dir(&snapshots)? {
            let entry = entry?;
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if is_snapshot_md_name(name) {
                candidates.push(format!("snapshots/{name}"));
            }
        }
    }
    let cache = snapshots.join("cache");
    if cache.is_dir() {
        for entry in fs::read_dir(&cache)? {
            let entry = entry?;
            let name = entry.file_name();
            let Some(name) = name.to_str() else {
                continue;
            };
            if is_snapshot_md_name(name) {
                candidates.push(format!("snapshots/cache/{name}"));
            }
        }
    }
    for rel in candidates {
        let path = bundle.join(&rel);
        if path.is_file() {
            out.push(rel);
        }
        if out.len() >= LIST_MAX_FILES {
            break;
        }
    }
    out.sort();
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn rejects_unknown_browser_and_escape_paths() {
        assert!(!is_known_bridge_browser("edge"));
        assert!(!is_allowed_bridge_rel_path("../settings.json"));
        assert!(!is_allowed_bridge_rel_path("/tmp/settings.json"));
        assert!(!is_allowed_bridge_rel_path("snapshots/../settings.json"));
        assert!(!is_allowed_bridge_rel_path("notes.txt"));
        assert!(is_allowed_bridge_rel_path("settings.json"));
        assert!(is_allowed_bridge_rel_path("snapshots/2026-01-01-page.md"));
        assert!(is_allowed_bridge_rel_path(
            "snapshots/cache/watchcache-v1-body-abcd1234-20261228000000000.md"
        ));
        assert!(!is_allowed_bridge_rel_path(
            "snapshots/cache/../settings.json"
        ));
        assert!(!is_allowed_bridge_rel_path("snapshots/other/note.md"));
        assert!(is_allowed_bridge_rel_path(
            "snapshots/rules/example-com-1a2b3c4d.json"
        ));
        assert!(!is_allowed_bridge_rel_path("snapshots/rules/note.md"));
        assert_eq!(
            max_bytes_for_rel_path("snapshots/rules/example-com-1a2b3c4d.json"),
            Some(SNAPSHOT_RULE_MAX_BYTES)
        );
    }

    #[test]
    fn writes_and_lists_inside_browser_subdir() {
        let dir = tempdir().expect("tempdir");
        write_bridge_file(dir.path(), "firefox", "settings.json", b"{\"version\":2}")
            .expect("write");
        write_bridge_file(
            dir.path(),
            "firefox",
            "snapshots/index.json",
            b"{\"version\":1,\"entries\":[]}",
        )
        .expect("index");
        let listed = list_bridge_files(dir.path(), "firefox").expect("list");
        assert!(listed.contains(&"settings.json".to_string()));
        assert!(listed.contains(&"snapshots/index.json".to_string()));
        let chrome = list_bridge_files(dir.path(), "chrome").expect("chrome list");
        assert!(chrome.is_empty());
        let read = read_bridge_file(dir.path(), "firefox", "settings.json")
            .expect("read")
            .expect("present");
        assert_eq!(read, b"{\"version\":2}");
    }
}
