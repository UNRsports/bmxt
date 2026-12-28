//! EN: Answer `search_query` from CLI-managed bridge snapshots (BMXT-WIRE/2 `search_query`).
//! JA: CLI が管轄する bridge snapshot から `search_query` に答える（BMXT-WIRE/2 の `search_query`）。

use std::path::Path;

use bmxt_sync_wire::SyncRemoteSearchHit;
use bmxt_text::{clip_utf8, clip_utf8_with_ellipsis};
use bmxt_ui_settings::{list_bridge_files, read_bridge_file, BRIDGE_BROWSERS};

const SEARCH_DISPATCH_LINE_MAX_BYTES: usize = 6000;
const SEARCH_REMOTE_MAX_HITS: usize = 400;
const SEARCH_REMOTE_TITLE_MAX_BYTES: usize = 600;
const SEARCH_REMOTE_URL_MAX_BYTES: usize = 1500;
const SEARCH_REMOTE_PATH_MAX_BYTES: usize = 192;

pub struct BridgeSearchAnswer {
    pub ok: bool,
    pub detail: String,
    pub hits: Vec<SyncRemoteSearchHit>,
}

struct ParsedSearchLine {
    include_snapshot: bool,
    pattern: String,
}

fn is_scope_or_modifier(token: &str) -> bool {
    matches!(
        token,
        "--all" | "--history" | "--bookmark" | "--page" | "--snapshot" | "--unlimit" | "--peers"
    )
}

fn parse_search_list_line(dispatch_line: &str) -> Result<ParsedSearchLine, &'static str> {
    let line = dispatch_line.trim();
    if line.is_empty() || line.len() > SEARCH_DISPATCH_LINE_MAX_BYTES {
        return Err("bad_dispatch_line");
    }
    let parts: Vec<&str> = line.split_whitespace().collect();
    if parts.len() < 2 {
        return Err("not_search_list");
    }
    if !parts[0].eq_ignore_ascii_case("search") || !parts[1].eq_ignore_ascii_case("-list") {
        return Err("not_search_list");
    }

    let mut include_snapshot = true;
    let mut saw_scope = false;
    let mut pattern_parts: Vec<&str> = Vec::new();
    let mut index = 2;
    while index < parts.len() {
        let token = parts[index];
        let lower = token.to_ascii_lowercase();
        if lower == "--device" {
            index += 1;
            if index < parts.len() {
                index += 1;
            }
            continue;
        }
        if is_scope_or_modifier(&lower) {
            if lower == "--all"
                || lower == "--history"
                || lower == "--bookmark"
                || lower == "--page"
                || lower == "--snapshot"
            {
                if !saw_scope {
                    include_snapshot = lower == "--all" || lower == "--snapshot";
                    saw_scope = true;
                } else if lower == "--all" || lower == "--snapshot" {
                    include_snapshot = true;
                }
            }
            index += 1;
            continue;
        }
        pattern_parts.push(token);
        index += 1;
    }

    Ok(ParsedSearchLine {
        include_snapshot,
        pattern: strip_ascii_quotes(&pattern_parts.join(" ")),
    })
}

fn strip_ascii_quotes(pattern: &str) -> String {
    let trimmed = pattern.trim();
    if trimmed.len() >= 2 {
        let bytes = trimmed.as_bytes();
        let first = bytes[0];
        let last = bytes[trimmed.len() - 1];
        if (first == b'"' && last == b'"') || (first == b'\'' && last == b'\'') {
            return trimmed[1..trimmed.len() - 1].to_string();
        }
    }
    trimmed.to_string()
}

fn strip_invisible_format_chars(text: &str) -> String {
    text.chars()
        .filter(|ch| {
            !matches!(
                ch,
                '\u{FEFF}'
                    | '\u{200B}'
                    | '\u{200E}'
                    | '\u{200F}'
                    | '\u{202A}'..='\u{202E}'
                    | '\u{2066}'..='\u{2069}'
            )
        })
        .collect()
}

fn normalize_for_match(text: &str) -> String {
    strip_invisible_format_chars(text).to_lowercase()
}

fn matches_needle(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    normalize_for_match(haystack).contains(&normalize_for_match(needle))
}

fn snapshot_body(markdown: &str) -> &str {
    if !markdown.starts_with("---\n") && !markdown.starts_with("---\r\n") {
        return markdown;
    }
    let after_open = if markdown.starts_with("---\r\n") {
        5
    } else {
        4
    };
    let rest = &markdown[after_open..];
    if let Some(end) = rest.find("\n---\n") {
        return &rest[end + 5..];
    }
    if let Some(end) = rest.find("\n---\r\n") {
        return &rest[end + 6..];
    }
    markdown
}

pub(crate) fn frontmatter_value(markdown: &str, key: &str) -> String {
    let body_start = markdown;
    let Some(rest) = body_start
        .strip_prefix("---\n")
        .or_else(|| body_start.strip_prefix("---\r\n"))
    else {
        return String::new();
    };
    let block = if let Some(end) = rest.find("\n---\n") {
        &rest[..end]
    } else if let Some(end) = rest.find("\n---\r\n") {
        &rest[..end]
    } else {
        return String::new();
    };
    let prefix = format!("{key}:");
    for line in block.lines() {
        let trimmed = line.trim();
        if let Some(raw) = trimmed.strip_prefix(&prefix) {
            let value = raw.trim();
            if value.starts_with('"') && value.ends_with('"') && value.len() >= 2 {
                if let Ok(parsed) = serde_json::from_str::<String>(value) {
                    return parsed;
                }
                return value[1..value.len() - 1].to_string();
            }
            return value.to_string();
        }
    }
    String::new()
}

fn count_snapshot_hits(markdown: &str, path: &str, pattern: &str) -> Option<i64> {
    let title = frontmatter_value(markdown, "title");
    let url = frontmatter_value(markdown, "url");
    if pattern.trim().is_empty() {
        return Some(1);
    }
    let mut line_hits = 0_i64;
    for line in snapshot_body(markdown).split('\n') {
        let line = line.trim_end_matches('\r');
        if matches_needle(line, pattern) {
            line_hits += 1;
        }
    }
    if line_hits > 0 {
        return Some(line_hits);
    }
    let blob = format!("{title} {url} {path}");
    if matches_needle(&blob, pattern) {
        return Some(1);
    }
    None
}

fn clip_hit(hit: SyncRemoteSearchHit) -> SyncRemoteSearchHit {
    let path = hit
        .path
        .as_ref()
        .map(|value| clip_utf8(value, SEARCH_REMOTE_PATH_MAX_BYTES).to_string());
    SyncRemoteSearchHit {
        title: clip_utf8_with_ellipsis(&hit.title, SEARCH_REMOTE_TITLE_MAX_BYTES),
        url: clip_utf8(&hit.url, SEARCH_REMOTE_URL_MAX_BYTES).to_string(),
        path,
        ..hit
    }
}

pub fn search_bridge_snapshots(config_dir: &Path, dispatch_line: &str) -> BridgeSearchAnswer {
    let parsed = match parse_search_list_line(dispatch_line) {
        Ok(parsed) => parsed,
        Err(detail) => {
            return BridgeSearchAnswer {
                ok: false,
                detail: detail.to_string(),
                hits: Vec::new(),
            };
        }
    };
    if !parsed.include_snapshot {
        return BridgeSearchAnswer {
            ok: true,
            detail: "hits=0".to_string(),
            hits: Vec::new(),
        };
    }

    let mut hits: Vec<SyncRemoteSearchHit> = Vec::new();
    let mut truncated = false;
    for browser in BRIDGE_BROWSERS {
        let files = match list_bridge_files(config_dir, browser) {
            Ok(files) => files,
            Err(_) => continue,
        };
        for rel in files {
            if !rel.starts_with("snapshots/") || !rel.ends_with(".md") {
                continue;
            }
            if rel["snapshots/".len()..].contains('/') {
                continue;
            }
            let bytes = match read_bridge_file(config_dir, browser, &rel) {
                Ok(Some(bytes)) => bytes,
                Ok(None) | Err(_) => continue,
            };
            let markdown = String::from_utf8_lossy(&bytes);
            let Some(hit_count) = count_snapshot_hits(&markdown, &rel, &parsed.pattern) else {
                continue;
            };
            if hits.len() >= SEARCH_REMOTE_MAX_HITS {
                truncated = true;
                break;
            }
            let title = frontmatter_value(&markdown, "title");
            let url = frontmatter_value(&markdown, "url");
            let display_title = if title.trim().is_empty() {
                rel.clone()
            } else {
                title
            };
            hits.push(clip_hit(SyncRemoteSearchHit {
                index: (hits.len() as i64) + 1,
                source: "snapshot".to_string(),
                title: display_title,
                url,
                tab_id: None,
                hit_count,
                pattern: parsed.pattern.clone(),
                window_id: None,
                bookmark_id: None,
                parent_id: None,
                path: Some(format!("bridge/{browser}/{rel}")),
                store: Some("bridge".to_string()),
                absolute_path: Some(format!("snapshot://bridge/bridge/{browser}/{rel}")),
                date_added: None,
                last_visit_time: None,
                visit_count: None,
            }));
        }
        if truncated {
            break;
        }
    }

    let detail = if truncated {
        format!("truncated={SEARCH_REMOTE_MAX_HITS}")
    } else {
        format!("hits={}", hits.len())
    };
    BridgeSearchAnswer {
        ok: true,
        detail,
        hits,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use bmxt_ui_settings::write_bridge_file;
    use std::fs;

    fn write_snapshot(config_dir: &Path, browser: &str, name: &str, markdown: &str) {
        write_bridge_file(
            config_dir,
            browser,
            &format!("snapshots/{name}"),
            markdown.as_bytes(),
        )
        .expect("write snapshot");
    }

    #[test]
    fn snapshot_scope_finds_bridge_markdown() {
        let dir = std::env::temp_dir().join(format!("bmxt-bridge-search-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("temp config");
        let markdown = "---\ntitle: \"BMXt - Google Gemini\"\nurl: \"https://gemini.google.com/\"\nsavedAt: \"2026-12-26T00:00:00.000Z\"\nsource: bmxt\n---\n\n# BMXt - Google Gemini\n\n著者フォローといった SNS\n";
        write_snapshot(&dir, "firefox", "gemini.md", markdown);

        let hit = search_bridge_snapshots(&dir, "search -list --peers 著者フォロー");
        assert!(hit.ok);
        assert_eq!(hit.hits.len(), 1);
        assert_eq!(hit.hits[0].source, "snapshot");
        assert!(hit.hits[0].title.contains("Gemini"));
        assert_eq!(
            hit.hits[0].path.as_deref(),
            Some("bridge/firefox/snapshots/gemini.md")
        );
        assert_eq!(hit.hits[0].store.as_deref(), Some("bridge"));

        let page_only = search_bridge_snapshots(&dir, "search -list --page 著者フォロー");
        assert!(page_only.ok);
        assert!(page_only.hits.is_empty());

        write_bridge_file(
            &dir,
            "firefox",
            "snapshots/cache/watchcache-abcd1234-20261228.md",
            markdown.as_bytes(),
        )
        .expect("write cache");
        let cache_hidden = search_bridge_snapshots(&dir, "search -list --peers 著者フォロー");
        assert!(cache_hidden.ok);
        assert_eq!(cache_hidden.hits.len(), 1);
        assert_eq!(
            cache_hidden.hits[0].path.as_deref(),
            Some("bridge/firefox/snapshots/gemini.md")
        );

        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn rejects_non_search_list_lines() {
        let dir = std::env::temp_dir().join("bmxt-bridge-search-reject");
        let answer = search_bridge_snapshots(&dir, "tab -list");
        assert!(!answer.ok);
        assert_eq!(answer.detail, "not_search_list");
    }
}
