//! EN: CLI load of bridge snapshot Markdown for `snapshot --open-url` / `--open-file`.
//! JA: CLI が `snapshot --open-url` / `--open-file` のために bridge snapshot を読む。

use std::fs;
use std::path::{Path, PathBuf};

use bmxt_ui_settings::{
    bridge_bundle_dir, is_known_bridge_browser, is_snapshot_md_name, read_bridge_file,
    resolve_bridge_file, BRIDGE_BROWSERS, SNAPSHOT_MD_MAX_BYTES,
};

use crate::bridge_search::frontmatter_value;

const OPEN_CACHE_DIR_NAME: &str = "open-cache";
const SNAPSHOTS_DIR_NAME: &str = "snapshots";

pub struct CliSnapshotDocument {
    pub markdown: String,
    pub url: String,
    pub path: String,
}

fn is_safe_path(path: &str) -> bool {
    if path.is_empty() || path.len() > 192 {
        return false;
    }
    if path.starts_with('/') || path.contains('\\') || path.contains("..") {
        return false;
    }
    path.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' || c == '/')
}

fn split_bridge_path(path: &str) -> Option<(&str, &str)> {
    let rest = path.strip_prefix("bridge/")?;
    let (browser, rel) = rest.split_once('/')?;
    if BRIDGE_BROWSERS.contains(&browser) && !rel.is_empty() {
        Some((browser, rel))
    } else {
        None
    }
}

fn candidate_rels(path: &str) -> Vec<String> {
    let mut out = vec![path.to_string()];
    if !path.starts_with("snapshots/") && !path.contains('/') {
        out.push(format!("snapshots/{path}"));
    }
    out
}

fn read_one(config_dir: &Path, browser: &str, rel: &str) -> Option<String> {
    match read_bridge_file(config_dir, browser, rel) {
        Ok(Some(bytes)) => String::from_utf8(bytes).ok(),
        _ => None,
    }
}

fn existing_canonical_file(root: &Path, dest: &Path) -> Option<PathBuf> {
    if !dest.is_file() {
        return None;
    }
    let canonical_root = fs::canonicalize(root).ok()?;
    let canonical_dest = fs::canonicalize(dest).ok()?;
    if canonical_dest.starts_with(&canonical_root) {
        Some(canonical_dest)
    } else {
        None
    }
}

fn resolve_existing_bridge_file(config_dir: &Path, browser: &str, rel: &str) -> Option<PathBuf> {
    let dest = resolve_bridge_file(config_dir, browser, rel).ok()?;
    let name = dest.file_name().and_then(|value| value.to_str())?;
    if !is_snapshot_md_name(name) {
        return None;
    }
    let bundle = bridge_bundle_dir(config_dir, browser).ok()?;
    existing_canonical_file(&bundle, &dest)
}

/// EN: Snapshot Markdown file name for store `internal` (`note.md` or `snapshots/note.md`).
/// JA: store `internal` の snapshot Markdown ファイル名。
pub fn internal_snapshot_file_name(path: &str) -> Option<&str> {
    let name = path.strip_prefix("snapshots/").unwrap_or(path);
    if name.contains('/') {
        return None;
    }
    if is_snapshot_md_name(name) {
        Some(name)
    } else {
        None
    }
}

pub fn open_cache_snapshot_path(
    config_dir: &Path,
    browser: &str,
    file_name: &str,
) -> Result<PathBuf, String> {
    if !is_known_bridge_browser(browser) || !is_snapshot_md_name(file_name) {
        return Err("path_rejected".to_string());
    }
    Ok(config_dir
        .join(OPEN_CACHE_DIR_NAME)
        .join(browser)
        .join(SNAPSHOTS_DIR_NAME)
        .join(file_name))
}

pub fn write_open_cache_snapshot(
    config_dir: &Path,
    browser: &str,
    file_name: &str,
    bytes: &[u8],
) -> Result<PathBuf, String> {
    if bytes.len() > SNAPSHOT_MD_MAX_BYTES {
        return Err("too_large".to_string());
    }
    if bytes.is_empty() {
        return Err("invalid_chunk".to_string());
    }
    let dest = open_cache_snapshot_path(config_dir, browser, file_name)?;
    let Some(parent) = dest.parent() else {
        return Err("path_rejected".to_string());
    };
    fs::create_dir_all(parent).map_err(|err| err.to_string())?;
    let tmp = dest.with_extension("md.tmp");
    fs::write(&tmp, bytes).map_err(|err| err.to_string())?;
    fs::rename(&tmp, &dest).map_err(|err| err.to_string())?;
    match existing_canonical_file(parent, &dest) {
        Some(canonical) => Ok(canonical),
        None => Err("path_rejected".to_string()),
    }
}

pub fn resolve_open_cache_snapshot(
    config_dir: &Path,
    browser: &str,
    path: &str,
) -> Result<PathBuf, String> {
    let Some(file_name) = internal_snapshot_file_name(path) else {
        return Err("path_rejected".to_string());
    };
    let dest = open_cache_snapshot_path(config_dir, browser, file_name)?;
    let Some(parent) = dest.parent() else {
        return Err("path_rejected".to_string());
    };
    match existing_canonical_file(parent, &dest) {
        Some(canonical) => Ok(canonical),
        None => Err("not_found".to_string()),
    }
}

pub fn resolve_cli_bridge_snapshot_path(
    config_dir: &Path,
    store: &str,
    path: &str,
) -> Result<PathBuf, String> {
    if store == "internal" {
        return Err("internal".to_string());
    }
    if store != "bridge" || !is_safe_path(path) {
        return Err("bad_path".to_string());
    }
    if let Some((browser, rel)) = split_bridge_path(path) {
        for candidate in candidate_rels(rel) {
            if let Some(found) = resolve_existing_bridge_file(config_dir, browser, &candidate) {
                return Ok(found);
            }
        }
        return Err("not_found".to_string());
    }
    for browser in BRIDGE_BROWSERS {
        for candidate in candidate_rels(path) {
            if let Some(found) = resolve_existing_bridge_file(config_dir, browser, &candidate) {
                return Ok(found);
            }
        }
    }
    Err("not_found".to_string())
}

pub fn resolve_delegated_snapshot_path(
    config_dir: &Path,
    sender_browser: &str,
    store: &str,
    path: &str,
) -> Result<PathBuf, String> {
    if !is_safe_path(path) {
        return Err("path_rejected".to_string());
    }
    if store == "internal" {
        return resolve_open_cache_snapshot(config_dir, sender_browser, path);
    }
    if store == "bridge" {
        match resolve_cli_bridge_snapshot_path(config_dir, store, path) {
            Ok(found) => Ok(found),
            Err(reason) if reason == "bad_path" => Err("path_rejected".to_string()),
            Err(reason) => Err(reason),
        }
    } else {
        Err("path_rejected".to_string())
    }
}

pub fn xdg_open_path(path: &Path) -> Result<(), String> {
    std::process::Command::new("xdg-open")
        .arg(path)
        .spawn()
        .map(|_| ())
        .map_err(|err| err.to_string())
}

pub fn load_cli_bridge_snapshot(
    config_dir: &Path,
    store: &str,
    path: &str,
) -> Result<CliSnapshotDocument, String> {
    if store == "internal" {
        return Err("internal".to_string());
    }
    if store != "bridge" || !is_safe_path(path) {
        return Err("bad_path".to_string());
    }
    if let Some((browser, rel)) = split_bridge_path(path) {
        for candidate in candidate_rels(rel) {
            if let Some(markdown) = read_one(config_dir, browser, &candidate) {
                let url = frontmatter_value(&markdown, "url");
                return Ok(CliSnapshotDocument {
                    markdown,
                    url,
                    path: path.to_string(),
                });
            }
        }
        return Err("not_found".to_string());
    }
    for browser in BRIDGE_BROWSERS {
        for candidate in candidate_rels(path) {
            if let Some(markdown) = read_one(config_dir, browser, &candidate) {
                let url = frontmatter_value(&markdown, "url");
                return Ok(CliSnapshotDocument {
                    markdown,
                    url,
                    path: path.to_string(),
                });
            }
        }
    }
    Err("not_found".to_string())
}

#[cfg(test)]
mod tests {
    use super::*;
    use bmxt_ui_settings::write_bridge_file;

    #[test]
    fn open_cache_rejects_slash_names() {
        let dir = std::env::temp_dir().join(format!("bmxt-open-cache-{}", std::process::id()));
        let err = write_open_cache_snapshot(&dir, "firefox", "snapshots/note.md", b"# n\n")
            .expect_err("slash");
        assert_eq!(err, "path_rejected");
    }

    #[test]
    fn stages_and_resolves_open_cache() {
        let dir = std::env::temp_dir().join(format!(
            "bmxt-open-cache-ok-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp");
        let written =
            write_open_cache_snapshot(&dir, "firefox", "note.md", b"# Note\n").expect("write");
        let resolved = resolve_open_cache_snapshot(&dir, "firefox", "note.md").expect("resolve");
        assert_eq!(written, resolved);
        assert!(resolved.ends_with("note.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn resolves_other_browser_bridge_file() {
        let dir = std::env::temp_dir().join(format!(
            "bmxt-open-bridge-{}-{}",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_nanos())
                .unwrap_or(0)
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp");
        write_bridge_file(&dir, "chrome", "snapshots/note.md", b"# Note\n").expect("bridge");
        let resolved =
            resolve_cli_bridge_snapshot_path(&dir, "bridge", "bridge/chrome/snapshots/note.md")
                .expect("path");
        assert!(resolved.ends_with("note.md"));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_unsafe_snapshot_paths() {
        assert!(!is_safe_path(""));
        assert!(!is_safe_path("../note.md"));
        assert!(!is_safe_path("/note.md"));
        assert!(!is_safe_path("note\\md"));
        assert!(is_safe_path("snapshots/note.md"));
        assert_eq!(
            internal_snapshot_file_name("snapshots/note.md"),
            Some("note.md")
        );
        assert_eq!(internal_snapshot_file_name("snapshots/dir/note.md"), None);
        assert_eq!(split_bridge_path("bridge/safari/note.md"), None);
        assert_eq!(
            split_bridge_path("bridge/chrome/snapshots/note.md"),
            Some(("chrome", "snapshots/note.md"))
        );
    }
}
