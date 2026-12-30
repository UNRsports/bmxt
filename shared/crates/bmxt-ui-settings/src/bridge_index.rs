//! EN: `snapshots/index.json` upkeep and overwrite checks on the CLI bridge (todo §51).
//! JA: CLI bridge 上の `snapshots/index.json` の更新と上書き可否の判定（todo §51）。

use std::collections::HashSet;
use std::fs::File;
use std::io::Read;
use std::path::Path;

use bmxt_core::snapshot_spec::{
    is_listed_snapshot_rel_path, is_writable_snapshot, snapshot_frontmatter_value,
    snapshot_id_for_file_name, SNAPSHOT_RULE_VERSION, SNAPSHOT_STORE_VERSION,
};
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::bridge::{
    list_bridge_files, read_bridge_file, resolve_bridge_file, write_bridge_file, BridgePathError,
    SNAPSHOT_RULES_DIR_PREFIX,
};

pub const SNAPSHOT_INDEX_REL_PATH: &str = "snapshots/index.json";

/// EN: Bytes read from the start of a snapshot to find its frontmatter.
const FRONTMATTER_PROBE_BYTES: u64 = 64 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotIndexEntry {
    pub id: String,
    pub file_name: String,
    pub title: String,
    pub url: String,
    pub saved_at: String,
}

#[derive(Debug, Serialize)]
struct SnapshotIndex<'a> {
    version: u32,
    entries: &'a [SnapshotIndexEntry],
}

/// EN: Start of a bridge file as text, long enough for its frontmatter.
pub fn read_bridge_head(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
) -> Result<Option<String>, BridgePathError> {
    let dest = resolve_bridge_file(config_dir, browser, rel_path)?;
    if !dest.is_file() {
        return Ok(None);
    }
    let mut head = Vec::new();
    File::open(dest)?
        .take(FRONTMATTER_PROBE_BYTES)
        .read_to_end(&mut head)?;
    let text = String::from_utf8_lossy(&head).into_owned();
    let cut_inside_frontmatter = head.len() as u64 == FRONTMATTER_PROBE_BYTES
        && text.starts_with("---")
        && !text.lines().skip(1).any(|line| line.trim_end() == "---");
    if cut_inside_frontmatter {
        let whole = read_bridge_file(config_dir, browser, rel_path)?.unwrap_or_default();
        return Ok(Some(String::from_utf8_lossy(&whole).into_owned()));
    }
    Ok(Some(text))
}

fn has_unknown_store_version(value: &Value) -> bool {
    match value.as_object().and_then(|object| object.get("version")) {
        Some(version) => version.as_u64() != Some(u64::from(SNAPSHOT_STORE_VERSION)),
        None => false,
    }
}

/// EN: Entries of the index, or `None` when it declares an unknown version.
fn load_index(
    config_dir: &Path,
    browser: &str,
) -> Result<Option<Vec<SnapshotIndexEntry>>, BridgePathError> {
    let Some(bytes) = read_bridge_file(config_dir, browser, SNAPSHOT_INDEX_REL_PATH)? else {
        return Ok(Some(Vec::new()));
    };
    let Ok(value) = serde_json::from_slice::<Value>(&bytes) else {
        return Ok(Some(Vec::new()));
    };
    if has_unknown_store_version(&value) {
        return Ok(None);
    }
    let Some(items) = value.get("entries").and_then(Value::as_array) else {
        return Ok(Some(Vec::new()));
    };
    let entries = items
        .iter()
        .filter_map(|item| serde_json::from_value::<SnapshotIndexEntry>(item.clone()).ok())
        .collect();
    Ok(Some(entries))
}

fn save_index(
    config_dir: &Path,
    browser: &str,
    entries: &mut [SnapshotIndexEntry],
) -> Result<(), BridgePathError> {
    entries.sort_by(|a, b| b.saved_at.cmp(&a.saved_at));
    let index = SnapshotIndex {
        version: SNAPSHOT_STORE_VERSION,
        entries,
    };
    let mut text =
        serde_json::to_string_pretty(&index).map_err(|err| BridgePathError::Io(err.to_string()))?;
    text.push('\n');
    write_bridge_file(
        config_dir,
        browser,
        SNAPSHOT_INDEX_REL_PATH,
        text.as_bytes(),
    )
}

/// EN: Refuse to replace a file written by a newer spec. `Err` carries a wire detail token.
pub fn check_bridge_overwrite(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
) -> Result<(), String> {
    let io = |err: BridgePathError| err.to_string();
    if is_listed_snapshot_rel_path(rel_path) {
        if let Some(head) = read_bridge_head(config_dir, browser, rel_path).map_err(io)? {
            if !is_writable_snapshot(&head) {
                return Err("unknown_spec_version".into());
            }
        }
        if load_index(config_dir, browser).map_err(io)?.is_none() {
            return Err("unknown_store_version".into());
        }
        return Ok(());
    }
    if rel_path == SNAPSHOT_INDEX_REL_PATH {
        if load_index(config_dir, browser).map_err(io)?.is_none() {
            return Err("unknown_store_version".into());
        }
        return Ok(());
    }
    if rel_path.starts_with(SNAPSHOT_RULES_DIR_PREFIX) {
        if let Some(bytes) = read_bridge_file(config_dir, browser, rel_path).map_err(io)? {
            let version = serde_json::from_slice::<Value>(&bytes)
                .ok()
                .and_then(|value| value.get("version").and_then(Value::as_f64));
            if let Some(version) = version {
                if version != f64::from(SNAPSHOT_RULE_VERSION) {
                    return Err("unknown_rule_version".into());
                }
            }
        }
    }
    Ok(())
}

fn file_name_of(rel_path: &str) -> &str {
    rel_path.strip_prefix("snapshots/").unwrap_or(rel_path)
}

/// EN: Index entry described by a snapshot's frontmatter.
pub fn index_entry_from_frontmatter(file_name: &str, head: &str) -> Option<SnapshotIndexEntry> {
    let saved_at = snapshot_frontmatter_value(head, "savedAt")?;
    let title = snapshot_frontmatter_value(head, "title").unwrap_or_else(|| "(no title)".into());
    let url = snapshot_frontmatter_value(head, "url").unwrap_or_default();
    Some(SnapshotIndexEntry {
        id: snapshot_id_for_file_name(file_name),
        file_name: file_name.to_string(),
        title,
        url,
        saved_at,
    })
}

/// EN: Record one committed snapshot in `snapshots/index.json`.
pub fn record_snapshot_in_index(
    config_dir: &Path,
    browser: &str,
    rel_path: &str,
    title: &str,
    url: &str,
    saved_at: &str,
) -> Result<(), BridgePathError> {
    if !is_listed_snapshot_rel_path(rel_path) {
        return Err(BridgePathError::PathRejected);
    }
    let Some(mut entries) = load_index(config_dir, browser)? else {
        return Err(BridgePathError::Io("unknown_store_version".into()));
    };
    let file_name = file_name_of(rel_path);
    entries.retain(|entry| entry.file_name != file_name);
    entries.push(SnapshotIndexEntry {
        id: snapshot_id_for_file_name(file_name),
        file_name: file_name.to_string(),
        title: title.to_string(),
        url: url.to_string(),
        saved_at: saved_at.to_string(),
    });
    save_index(config_dir, browser, &mut entries)
}

/// EN: Add index entries for committed snapshots the index does not list.
pub fn repair_snapshot_index(config_dir: &Path, browser: &str) -> Result<usize, BridgePathError> {
    let Some(mut entries) = load_index(config_dir, browser)? else {
        return Ok(0);
    };
    let known: HashSet<String> = entries
        .iter()
        .map(|entry| entry.file_name.clone())
        .collect();
    let mut added = 0usize;
    for rel_path in list_bridge_files(config_dir, browser)? {
        if !is_listed_snapshot_rel_path(&rel_path) {
            continue;
        }
        let file_name = file_name_of(&rel_path);
        if known.contains(file_name) {
            continue;
        }
        let Some(head) = read_bridge_head(config_dir, browser, &rel_path)? else {
            continue;
        };
        if let Some(entry) = index_entry_from_frontmatter(file_name, &head) {
            entries.push(entry);
            added += 1;
        }
    }
    if added > 0 {
        save_index(config_dir, browser, &mut entries)?;
    }
    Ok(added)
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    fn doc(saved_at: &str, spec: u32) -> String {
        format!("---\ntitle: \"T\"\nurl: \"https://e.test/\"\nsavedAt: \"{saved_at}\"\nsource: bmxt\nsnapshotSpec: {spec}\n---\n\nbody\n")
    }

    #[test]
    fn records_and_repairs_the_index() {
        let dir = tempdir().expect("tempdir");
        let a = "snapshots/a.md";
        let b = "snapshots/b.md";
        write_bridge_file(dir.path(), "firefox", a, doc("2026-01-01", 1).as_bytes()).expect("a");
        record_snapshot_in_index(
            dir.path(),
            "firefox",
            a,
            "A",
            "https://e.test/",
            "2026-01-01",
        )
        .expect("record");
        write_bridge_file(dir.path(), "firefox", b, doc("2026-01-02", 1).as_bytes()).expect("b");
        assert_eq!(
            repair_snapshot_index(dir.path(), "firefox").expect("repair"),
            1
        );
        assert_eq!(
            repair_snapshot_index(dir.path(), "firefox").expect("again"),
            0
        );
        let entries = load_index(dir.path(), "firefox")
            .expect("load")
            .expect("known");
        assert_eq!(entries.len(), 2);
        assert_eq!(entries[0].file_name, "b.md");
        assert_eq!(entries[0].id, "snapshot:b.md");
        assert_eq!(entries[1].title, "A");
    }

    #[test]
    fn refuses_to_overwrite_newer_versions() {
        let dir = tempdir().expect("tempdir");
        write_bridge_file(
            dir.path(),
            "chrome",
            "snapshots/n.md",
            doc("x", 2).as_bytes(),
        )
        .expect("write");
        assert_eq!(
            check_bridge_overwrite(dir.path(), "chrome", "snapshots/n.md"),
            Err("unknown_spec_version".to_string())
        );
        assert!(check_bridge_overwrite(dir.path(), "chrome", "snapshots/new.md").is_ok());
        write_bridge_file(
            dir.path(),
            "chrome",
            SNAPSHOT_INDEX_REL_PATH,
            b"{\"version\":9,\"entries\":[]}",
        )
        .expect("index");
        assert_eq!(
            check_bridge_overwrite(dir.path(), "chrome", "snapshots/new.md"),
            Err("unknown_store_version".to_string())
        );
        assert_eq!(
            repair_snapshot_index(dir.path(), "chrome").expect("repair"),
            0
        );
    }
}
