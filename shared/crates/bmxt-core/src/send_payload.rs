//! EN: Trailing payloads of `tab -send` / SyncOpen and `bookmark -send` / SyncBookmarkSend, and
//!     what the host does with them (todo §38.K-6). The extension and the CLI both read payloads
//!     here; hosts only run the open / import calls.
//! JA: `tab -send` / SyncOpen と `bookmark -send` / SyncBookmarkSend の末尾 payload の解釈と、
//!     ホストが行うこと（todo §38.K-6）。拡張も CLI もここで読み、ホストは開く · 取り込むだけ。

use serde_json::{Map, Value};

use crate::line_parse::{parse_http_url_candidate, split_shell_words, strip_wrapping_quotes};

/** EN: URLs one send carries (extra URLs are refused by the command, dropped by the parser). */
pub const MAX_SEND_URLS: usize = 20;
/** EN: Tab group title length for a send. */
pub const MAX_SEND_GROUP_TITLE_BYTES: usize = 192;
const MAX_SEND_PARENT_ID_BYTES: usize = 64;
/** EN: Line when a payload has no usable URL. */
pub const NO_URLS_LINE: &str = "sync.open.noUrls";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedOpenPayload {
    pub urls: Vec<String>,
    pub group_title: Option<String>,
    pub close_after: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedBookmarkSendPayload {
    pub urls: Vec<String>,
    pub group_title: Option<String>,
    pub parent_id: Option<String>,
}

fn payload_words(payload: &str) -> Vec<String> {
    split_shell_words(payload)
        .into_iter()
        .map(|w| w.value)
        .filter(|p| !p.is_empty())
        .collect()
}

fn push_url(urls: &mut Vec<String>, token: &str) {
    if let Some(url) = parse_http_url_candidate(token) {
        if urls.len() < MAX_SEND_URLS {
            urls.push(url);
        }
    }
}

/** EN: Unquoted, trimmed group title of 1..=64 bytes without control characters. */
pub fn sanitize_send_group_title(raw: &str) -> Option<String> {
    let stripped = strip_wrapping_quotes(raw);
    let trimmed = stripped.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_SEND_GROUP_TITLE_BYTES {
        return None;
    }
    if trimmed.chars().any(|ch| ch.is_control()) {
        return None;
    }
    Some(trimmed.to_string())
}

/** EN: Bookmark folder id: 1..=64 ASCII letters, digits, `_` or `-`. */
pub fn sanitize_send_parent_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_SEND_PARENT_ID_BYTES {
        return None;
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return None;
    }
    Some(trimmed.to_string())
}

/** EN: `urls… [--group title] [--close]`: http(s) URLs only (first 20), other tokens ignored. */
pub fn parse_open_payload(payload: &str) -> ParsedOpenPayload {
    let words = payload_words(payload);
    let mut group_title: Option<String> = None;
    let mut close_after = false;
    let mut urls: Vec<String> = Vec::new();
    let mut i = 0;
    while i < words.len() {
        let part = words[i].as_str();
        if part == "--group" && i + 1 < words.len() {
            group_title = sanitize_send_group_title(&words[i + 1]);
            i += 2;
            continue;
        }
        if part == "--close" {
            close_after = true;
            i += 1;
            continue;
        }
        push_url(&mut urls, part);
        i += 1;
    }
    ParsedOpenPayload {
        urls,
        group_title,
        close_after,
    }
}

/** EN: `urls… [--group title] [--parent id]`: http(s) URLs only (first 20), other tokens ignored. */
pub fn parse_bookmark_send_payload(payload: &str) -> ParsedBookmarkSendPayload {
    let words = payload_words(payload);
    let mut group_title: Option<String> = None;
    let mut parent_id: Option<String> = None;
    let mut urls: Vec<String> = Vec::new();
    let mut i = 0;
    while i < words.len() {
        let part = words[i].as_str();
        if part == "--group" && i + 1 < words.len() {
            group_title = sanitize_send_group_title(&words[i + 1]);
            i += 2;
            continue;
        }
        if part == "--parent" && i + 1 < words.len() {
            parent_id = sanitize_send_parent_id(&words[i + 1]);
            i += 2;
            continue;
        }
        push_url(&mut urls, part);
        i += 1;
    }
    ParsedBookmarkSendPayload {
        urls,
        group_title,
        parent_id,
    }
}

/** EN: Which of open / save a SyncBookmarkSend `mode` asks for; `None` for an unknown mode. */
pub fn bookmark_send_steps(mode: &str) -> Option<(bool, bool)> {
    match mode {
        "open" => Some((true, false)),
        "save" => Some((false, true)),
        "both" => Some((true, true)),
        _ => None,
    }
}

fn opt_text(value: Option<String>) -> Value {
    match value {
        Some(text) => Value::String(text),
        None => Value::Null,
    }
}

fn url_list(urls: Vec<String>) -> Value {
    Value::Array(urls.into_iter().map(Value::String).collect())
}

fn object(pairs: Vec<(&str, Value)>) -> Value {
    let mut map = Map::new();
    for (key, value) in pairs {
        map.insert(key.to_string(), value);
    }
    Value::Object(map)
}

fn refuse(line: &str) -> Value {
    object(vec![
        ("kind", Value::String("refuse".to_string())),
        ("line", Value::String(line.to_string())),
    ])
}

/** EN: Host plan for an `open` (SyncOpen) or `bookmark` (SyncBookmarkSend) payload: `send`, `refuse` (no URL), or `{"error":"invalid_input"}`. */
pub fn send_payload_plan_json(kind: &str, mode: &str, payload: &str) -> String {
    let invalid = || String::from(r#"{"error":"invalid_input"}"#);
    let out = match kind {
        "open" => {
            let parsed = parse_open_payload(payload);
            if parsed.urls.is_empty() {
                refuse(NO_URLS_LINE)
            } else {
                object(vec![
                    ("kind", Value::String("send".to_string())),
                    ("urls", url_list(parsed.urls)),
                    ("groupTitle", opt_text(parsed.group_title)),
                    ("closeAfter", Value::Bool(parsed.close_after)),
                ])
            }
        }
        "bookmark" => {
            let Some((open, save)) = bookmark_send_steps(mode) else {
                return invalid();
            };
            let parsed = parse_bookmark_send_payload(payload);
            if parsed.urls.is_empty() {
                refuse(NO_URLS_LINE)
            } else {
                object(vec![
                    ("kind", Value::String("send".to_string())),
                    ("open", Value::Bool(open)),
                    ("save", Value::Bool(save)),
                    ("urls", url_list(parsed.urls)),
                    ("groupTitle", opt_text(parsed.group_title)),
                    ("parentId", opt_text(parsed.parent_id)),
                ])
            }
        }
        _ => return invalid(),
    };
    out.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn open_parses_urls_group_and_close() {
        let parsed =
            parse_open_payload("https://a.example/ https://b.example/ --group MyGroup --close");
        assert_eq!(
            parsed.urls,
            vec![
                "https://a.example/".to_string(),
                "https://b.example/".to_string()
            ]
        );
        assert_eq!(parsed.group_title.as_deref(), Some("MyGroup"));
        assert!(parsed.close_after);
    }

    #[test]
    fn open_rejects_non_http_and_caps_urls() {
        let parsed = parse_open_payload("ftp://x https://ok.example/ javascript:alert(1)");
        assert_eq!(parsed.urls, vec!["https://ok.example/".to_string()]);
        assert!(parsed.group_title.is_none());
        assert!(!parsed.close_after);
        let many: Vec<String> = (0..25).map(|i| format!("https://e{i}.example/")).collect();
        assert_eq!(
            parse_open_payload(&many.join(" ")).urls.len(),
            MAX_SEND_URLS
        );
    }

    #[test]
    fn urls_with_control_chars_are_dropped() {
        let parsed = parse_open_payload(
            "http:///\u{1b} 'https://a\u{0}.example/' \"https://b.example/\u{7f}\" https://ok.example/",
        );
        assert_eq!(parsed.urls, vec!["https://ok.example/".to_string()]);
        let parsed = parse_bookmark_send_payload(
            "http:///\u{1b} 'https://a\u{0}.example/' https://ok.example/ \"https://b.example/\u{9b}\"",
        );
        assert_eq!(parsed.urls, vec!["https://ok.example/".to_string()]);
    }

    #[test]
    fn group_titles_are_unquoted_and_capped() {
        let parsed = parse_open_payload("https://a.example/ --group '仕事 メモ' --close");
        assert_eq!(parsed.group_title.as_deref(), Some("仕事 メモ"));
        let parsed = parse_open_payload("https://a.example/ --group \"'仕事'\"");
        assert_eq!(parsed.group_title.as_deref(), Some("仕事"));
        let parsed = parse_bookmark_send_payload("--group 'it'\\''s work' https://a.example/");
        assert_eq!(parsed.group_title.as_deref(), Some("it's work"));
        let long = "x".repeat(MAX_SEND_GROUP_TITLE_BYTES + 1);
        let parsed = parse_open_payload(&format!("https://ok.example/ --group {long}"));
        assert!(parsed.group_title.is_none());
        assert_eq!(parsed.urls, vec!["https://ok.example/".to_string()]);
    }

    #[test]
    fn bookmark_parses_urls_group_and_parent() {
        let parsed = parse_bookmark_send_payload(
            "https://a.example/ https://b.example/ --group MyGroup --parent folder1",
        );
        assert_eq!(parsed.urls.len(), 2);
        assert_eq!(parsed.group_title.as_deref(), Some("MyGroup"));
        assert_eq!(parsed.parent_id.as_deref(), Some("folder1"));
        let parsed = parse_bookmark_send_payload("https://a.example/ --parent 'x y'");
        assert!(parsed.parent_id.is_none());
    }

    #[test]
    fn plans_over_json() {
        let plan: Value = serde_json::from_str(&send_payload_plan_json(
            "bookmark",
            "both",
            "--parent p1 https://a.example/",
        ))
        .unwrap();
        assert_eq!(plan["kind"], "send");
        assert_eq!(plan["open"], true);
        assert_eq!(plan["save"], true);
        assert_eq!(plan["parentId"], "p1");
        assert_eq!(plan["groupTitle"], Value::Null);
        let plan: Value =
            serde_json::from_str(&send_payload_plan_json("open", "", "--close javascript:x"))
                .unwrap();
        assert_eq!(plan["kind"], "refuse");
        assert_eq!(plan["line"], NO_URLS_LINE);
        assert_eq!(
            send_payload_plan_json("bookmark", "delete", "https://a.example/"),
            r#"{"error":"invalid_input"}"#
        );
        assert_eq!(
            send_payload_plan_json("other", "", "https://a.example/"),
            r#"{"error":"invalid_input"}"#
        );
    }
}
