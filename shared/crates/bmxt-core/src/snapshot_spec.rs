//! EN: BMXT-SNAPSHOT readers and naming rules (`docs/spec/bmxt-snapshot.md`).
//! JA: BMXT-SNAPSHOT の読み取りと命名規則（`docs/ja/spec/bmxt-snapshot.md`）。

pub use crate::generated::snapshot_spec::*;

/// EN: Frontmatter block without the `---` fences.
fn frontmatter_block(markdown: &str) -> Option<&str> {
    let rest = markdown
        .strip_prefix("---\n")
        .or_else(|| markdown.strip_prefix("---\r\n"))?;
    let mut offset = 0usize;
    for line in rest.split_inclusive('\n') {
        let content = line.trim_end_matches('\n').trim_end_matches('\r');
        if content == "---" {
            return Some(&rest[..offset]);
        }
        offset += line.len();
    }
    None
}

/// EN: Value of one frontmatter key, or `None` when the block or key is absent.
/// JA: frontmatter の 1 項目の値。ブロックか項目が無ければ `None`。
pub fn snapshot_frontmatter_value(markdown: &str, key: &str) -> Option<String> {
    let block = frontmatter_block(markdown)?;
    let prefix = format!("{key}:");
    for line in block.lines() {
        let Some(raw) = line.strip_prefix(&prefix) else {
            continue;
        };
        let value = raw.trim();
        if value.is_empty() {
            continue;
        }
        if value.len() >= 2 && value.starts_with('"') && value.ends_with('"') {
            if let Ok(parsed) = serde_json::from_str::<String>(value) {
                return Some(parsed);
            }
            return Some(value[1..value.len() - 1].to_string());
        }
        return Some(value.to_string());
    }
    None
}

/// EN: Spec version of a document. A missing field is version 1; a malformed one is `None`.
/// JA: 文書の規格版。項目が無ければ 1、不正な値なら `None`。
pub fn snapshot_spec_version(markdown: &str) -> Option<u32> {
    let Some(raw) = snapshot_frontmatter_value(markdown, "snapshotSpec") else {
        return Some(1);
    };
    parse_version(&raw)
}

fn parse_version(raw: &str) -> Option<u32> {
    if raw.is_empty() || raw.len() > 6 || raw.starts_with('0') {
        return None;
    }
    if !raw.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    raw.parse::<u32>().ok()
}

/// EN: Only documents of this spec version may be rewritten.
pub fn is_writable_snapshot(markdown: &str) -> bool {
    snapshot_spec_version(markdown) == Some(SNAPSHOT_SPEC_VERSION)
}

pub fn is_known_snapshot_capture(value: &str) -> bool {
    SNAPSHOT_CAPTURES.contains(&value)
}

/// EN: FNV-1a 32-bit over UTF-16 code units, matching the extension.
/// JA: 拡張機能と同じく UTF-16 単位で計算する FNV-1a 32bit。
pub fn snapshot_watch_url_hash(url: &str) -> String {
    let mut hash: u32 = 0x811c_9dc5;
    for unit in url.encode_utf16() {
        hash ^= u32::from(unit);
        hash = hash.wrapping_mul(0x0100_0193);
    }
    format!("{hash:08x}")
}

pub fn snapshot_watch_file_name(capture: &str, host_slug: &str, url: &str) -> String {
    let hash = snapshot_watch_url_hash(url);
    format!("{SNAPSHOT_WATCH_PREFIX}v{SNAPSHOT_SPEC_VERSION}-{capture}-{host_slug}-{hash}.md")
}

pub fn snapshot_id_for_file_name(file_name: &str) -> String {
    format!("{SNAPSHOT_ID_PREFIX}{file_name}")
}

/// EN: Whether a file name directly under `snapshots/` is listed by search, reload, and index.
pub fn is_listed_snapshot_file_name(file_name: &str) -> bool {
    if file_name.is_empty() || file_name.contains('/') || file_name.contains('\\') {
        return false;
    }
    if file_name == SNAPSHOT_INDEX_FILE || file_name.starts_with(SNAPSHOT_CACHE_PREFIX) {
        return false;
    }
    file_name.ends_with(".md")
}

/// EN: Whether a bundle-relative path names a listed snapshot.
pub fn is_listed_snapshot_rel_path(rel_path: &str) -> bool {
    let Some(rest) = rel_path.strip_prefix(SNAPSHOT_DIR) else {
        return false;
    };
    let Some(name) = rest.strip_prefix('/') else {
        return false;
    };
    is_listed_snapshot_file_name(name)
}

#[derive(Debug, PartialEq, Eq)]
pub struct SnapshotWatchFileName {
    pub spec_version: u32,
    pub capture: String,
    pub host_slug: String,
    pub url_hash: String,
}

fn is_lower_token(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= 16
        && value
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit())
}

/// EN: Parse `watch-v<version>-<capture>-<host>-<hash>.md`.
pub fn parse_snapshot_watch_file_name(file_name: &str) -> Option<SnapshotWatchFileName> {
    let stem = file_name
        .strip_prefix(SNAPSHOT_WATCH_PREFIX)?
        .strip_suffix(".md")?;
    let mut parts = stem.splitn(3, '-');
    let version = parse_version(parts.next()?.strip_prefix('v')?)?;
    let capture = parts.next()?;
    let rest = parts.next()?;
    if !is_lower_token(capture) {
        return None;
    }
    let (host_slug, url_hash) = rest.rsplit_once('-')?;
    let host_ok = !host_slug.is_empty()
        && host_slug.len() <= SNAPSHOT_WATCH_HOST_SLUG_MAX
        && host_slug
            .bytes()
            .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
    let hash_ok = url_hash.len() == 8
        && url_hash
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte));
    if !host_ok || !hash_ok {
        return None;
    }
    Some(SnapshotWatchFileName {
        spec_version: version,
        capture: capture.to_string(),
        host_slug: host_slug.to_string(),
        url_hash: url_hash.to_string(),
    })
}

/// EN: A watch entry runs only when its capture is known and its file name matches this version.
/// JA: 取得方式が既知で、ファイル名がこの版と一致する監視登録だけを動かす。
pub fn is_active_snapshot_watch_entry(capture: &str, file_name: &str, url: &str) -> bool {
    if !is_known_snapshot_capture(capture) {
        return false;
    }
    let Some(parsed) = parse_snapshot_watch_file_name(file_name) else {
        return false;
    };
    parsed.spec_version == SNAPSHOT_SPEC_VERSION
        && parsed.capture == capture
        && parsed.url_hash == snapshot_watch_url_hash(url)
}
