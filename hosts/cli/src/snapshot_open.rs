//! EN: CLI load of bridge snapshot Markdown for `snapshot --open-url` / `--open-file`.
//! JA: CLI が `snapshot --open-url` / `--open-file` のために bridge snapshot を読む。

use std::path::Path;

use bmxt_ui_settings::{read_bridge_file, BRIDGE_BROWSERS};

use crate::bridge_search::frontmatter_value;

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
