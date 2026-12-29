//! EN: `<list> -list …` line → list match fields (scope, folder, pattern, dom flavor, search
//!     dispatch lines), todo §38.K-6. The extension renders lists from these fields and no longer
//!     reads list lines itself.
//! JA: `<list> -list …` の行 → 一覧の照合項目（範囲 · フォルダ · パターン · dom の種類 · search の
//!     実行行）、todo §38.K-6。拡張はこの項目で一覧を描き、行を自分で読まない。

use serde_json::{Map, Value};

use crate::line_parse::strip_invisible_format_chars;

const MAX_FOLDER_ID_BYTES: usize = 64;

/** EN: `--device <id>` / `--peers` scope of a list line. */
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum DeviceListScope {
    Local,
    Device(String),
    Peers,
}

impl DeviceListScope {
    fn to_json(&self) -> Value {
        let mut map = Map::new();
        match self {
            DeviceListScope::Local => {
                map.insert("kind".into(), Value::from("local"));
            }
            DeviceListScope::Device(device_id) => {
                map.insert("kind".into(), Value::from("device"));
                map.insert("deviceId".into(), Value::String(device_id.clone()));
            }
            DeviceListScope::Peers => {
                map.insert("kind".into(), Value::from("peers"));
            }
        }
        Value::Object(map)
    }
}

fn lower(token: &str) -> String {
    token.trim().to_lowercase()
}

/** EN: Split off `--device <id>` / `--peers`; `None` on conflict or a missing / flag-like id. */
pub fn parse_device_list_scope(tokens: &[&str]) -> Option<(DeviceListScope, Vec<String>)> {
    let mut scope = DeviceListScope::Local;
    let mut saw_scope = false;
    let mut rest = Vec::new();
    let mut index = 0;
    while index < tokens.len() {
        let raw = tokens[index];
        let token = lower(raw);
        if token == "--peers" || token == "--device" {
            if saw_scope {
                return None;
            }
            saw_scope = true;
            if token == "--peers" {
                scope = DeviceListScope::Peers;
            } else {
                let device_id = tokens.get(index + 1)?.trim();
                if device_id.is_empty() || device_id.starts_with('-') {
                    return None;
                }
                scope = DeviceListScope::Device(device_id.to_string());
                index += 1;
            }
            index += 1;
            continue;
        }
        rest.push(raw.to_string());
        index += 1;
    }
    Some((scope, rest))
}

fn head_matches(parts: &[&str], command: &str) -> bool {
    parts.len() >= 2
        && lower(&strip_invisible_format_chars(parts[0])) == command
        && lower(&strip_invisible_format_chars(parts[1])) == "-list"
}

fn object(entries: Vec<(&str, Value)>) -> Value {
    let mut map = Map::new();
    for (key, value) in entries {
        map.insert(key.to_string(), value);
    }
    Value::Object(map)
}

fn tabs_match(parts: &[&str]) -> Option<(bool, DeviceListScope)> {
    let (scope, rest) = parse_device_list_scope(&parts[2..])?;
    let mut show_url = false;
    for token in rest {
        if lower(&token) != "-url" {
            return None;
        }
        show_url = true;
    }
    Some((show_url, scope))
}

fn sanitize_folder_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    let allowed = |c: char| c.is_ascii_alphanumeric() || c == '_' || c == '-';
    if trimmed.is_empty() || trimmed.chars().count() > MAX_FOLDER_ID_BYTES {
        return None;
    }
    if !trimmed.chars().all(allowed) {
        return None;
    }
    Some(trimmed.to_string())
}

fn bookmark_match(parts: &[&str]) -> Option<Value> {
    let (scope, rest) = parse_device_list_scope(&parts[2..])?;
    let mut folder_id = Value::Null;
    let mut index = 0;
    while index < rest.len() {
        if lower(&rest[index]) != "--folder" {
            return None;
        }
        folder_id = Value::String(sanitize_folder_id(rest.get(index + 1)?)?);
        index += 2;
    }
    Some(object(vec![
        ("folderId", folder_id),
        ("scope", scope.to_json()),
    ]))
}

fn history_match(parts: &[&str]) -> Option<Value> {
    let (scope, rest) = parse_device_list_scope(&parts[2..])?;
    if rest.iter().any(|token| token.starts_with('-')) {
        return None;
    }
    Some(object(vec![
        ("pattern", Value::String(rest.join(" "))),
        ("scope", scope.to_json()),
    ]))
}

fn normalize_dom_pattern(raw: &str) -> String {
    let t = strip_invisible_format_chars(raw.trim());
    let chars: Vec<char> = t.chars().collect();
    if chars.len() >= 2 {
        let first = chars[0];
        let last = chars[chars.len() - 1];
        if (first == '"' && last == '"') || (first == '\'' && last == '\'') {
            let inner: String = chars[1..chars.len() - 1].iter().collect();
            return strip_invisible_format_chars(inner.trim());
        }
    }
    t
}

fn dom_match(parts: &[&str]) -> Option<Value> {
    let mut picker_mode = "normal";
    let mut flavor = "--html";
    let mut show_tag = false;
    let mut pattern_parts = Vec::new();
    let mut index = 2usize;
    while index < parts.len() {
        let raw = parts[index];
        let token = lower(&strip_invisible_format_chars(raw));
        match token.as_str() {
            "--normal" => picker_mode = "normal",
            "--with" => picker_mode = "with",
            "--html" => flavor = "--html",
            "--react" => flavor = "--react",
            "--tag" => show_tag = true,
            "--paths" | "--document" | "--viewport" | "--scroll-scan" => {}
            "--scroll-step-vh" | "--scroll-max" | "--scroll-stable" | "--tab" => {
                if parts.get(index + 1).is_none() {
                    return None;
                }
                index += 1;
            }
            _ if token.starts_with("--") => return None,
            _ => pattern_parts.push(raw),
        }
        index += 1;
    }
    Some(object(vec![
        ("flavor", Value::from(flavor)),
        ("pickerMode", Value::from(picker_mode)),
        ("showTag", Value::Bool(picker_mode == "with" && show_tag)),
        (
            "pattern",
            Value::String(normalize_dom_pattern(&pattern_parts.join(" "))),
        ),
    ]))
}

fn search_dispatch_line(tokens: &[String]) -> String {
    if tokens.is_empty() {
        return String::from("search -list --all");
    }
    format!("search -list {}", tokens.join(" "))
}

fn search_match(parts: &[&str]) -> Option<Value> {
    let (scope, rest) = parse_device_list_scope(&parts[2..])?;
    let all: Vec<String> = parts[2..].iter().map(|s| s.to_string()).collect();
    Some(object(vec![
        ("dispatchLine", Value::String(search_dispatch_line(&all))),
        (
            "peerDispatchLine",
            Value::String(search_dispatch_line(&rest)),
        ),
        ("scope", scope.to_json()),
    ]))
}

/** EN: List match fields for `list_id` (`tabs`, `dom`, `search`, `bookmark`, `history`, `session`, `setting`). */
pub fn list_line_match(list_id: &str, line: &str) -> Option<Value> {
    let parts: Vec<&str> = line.split_whitespace().collect();
    let command = match list_id {
        "tabs" => "tab",
        other => other,
    };
    if !head_matches(&parts, command) {
        return None;
    }
    match list_id {
        "tabs" => {
            let (show_url, scope) = tabs_match(&parts)?;
            Some(object(vec![
                ("showUrl", Value::Bool(show_url)),
                ("scope", scope.to_json()),
            ]))
        }
        "dom" => dom_match(&parts),
        "search" => search_match(&parts),
        "bookmark" => bookmark_match(&parts),
        "history" => history_match(&parts),
        "session" | "setting" if parts.len() == 2 => Some(Value::Object(Map::new())),
        _ => None,
    }
}

/** EN: Match for a list picker: tabs keep `-url` from the UiAction and fall back to the local scope. */
pub fn list_picker_match(list_id: &str, line: &str, show_url: bool) -> Option<Value> {
    if list_id != "tabs" {
        return list_line_match(list_id, line);
    }
    let parts: Vec<&str> = line.split_whitespace().collect();
    let parsed = if head_matches(&parts, "tab") {
        tabs_match(&parts)
    } else {
        None
    };
    let (line_show_url, scope) = parsed.unwrap_or((false, DeviceListScope::Local));
    Some(object(vec![
        ("showUrl", Value::Bool(show_url || line_show_url)),
        ("scope", scope.to_json()),
    ]))
}

/** EN: JSON of the match (`mode` = `plain` / `picker`), `null` when the line does not parse. */
pub fn list_match_json(list_id: &str, line: &str, mode: &str, show_url: bool) -> String {
    let matched = match mode {
        "picker" => list_picker_match(list_id, line, show_url),
        _ => list_line_match(list_id, line),
    };
    match matched {
        Some(value) => value.to_string(),
        None => String::from("null"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn m(list_id: &str, line: &str) -> String {
        list_match_json(list_id, line, "plain", false)
    }

    #[test]
    fn scopes_and_fields() {
        assert_eq!(
            m("tabs", "TAB -list --device d1 -url"),
            r#"{"scope":{"deviceId":"d1","kind":"device"},"showUrl":true}"#
        );
        assert_eq!(m("tabs", "tab -list --peers --device d1"), "null");
        assert_eq!(m("tabs", "tab -list --device -x"), "null");
        assert_eq!(m("tabs", "tab -list x"), "null");
        assert_eq!(
            m("bookmark", "bookmark -list --folder ab_1"),
            r#"{"folderId":"ab_1","scope":{"kind":"local"}}"#
        );
        assert_eq!(m("bookmark", "bookmark -list --folder a/b"), "null");
        assert_eq!(
            m("history", "history -list --peers foo bar"),
            r#"{"pattern":"foo bar","scope":{"kind":"peers"}}"#
        );
        assert_eq!(m("history", "history -list -x"), "null");
        assert_eq!(m("session", "session -list"), "{}");
        assert_eq!(m("setting", "setting -list x"), "null");
    }

    #[test]
    fn dom_and_search() {
        assert_eq!(
            m("dom", "dom -list --with --react --tag \"a b\""),
            r#"{"flavor":"--react","pattern":"a b","pickerMode":"with","showTag":true}"#
        );
        assert_eq!(
            m("dom", "dom -list --tag x"),
            r#"{"flavor":"--html","pattern":"x","pickerMode":"normal","showTag":false}"#
        );
        assert_eq!(m("dom", "dom -list --bogus"), "null");
        assert_eq!(
            m("dom", "dom -list --html --paths"),
            r#"{"flavor":"--html","pattern":"","pickerMode":"normal","showTag":false}"#
        );
        assert_eq!(
            m("search", "search -list"),
            r#"{"dispatchLine":"search -list --all","peerDispatchLine":"search -list --all","scope":{"kind":"local"}}"#
        );
        assert_eq!(
            m("search", "search -list --device d --page foo"),
            r#"{"dispatchLine":"search -list --device d --page foo","peerDispatchLine":"search -list --page foo","scope":{"deviceId":"d","kind":"device"}}"#
        );
    }

    #[test]
    fn tabs_picker_falls_back_to_local() {
        assert_eq!(
            list_match_json("tabs", "", "picker", true),
            r#"{"scope":{"kind":"local"},"showUrl":true}"#
        );
        assert_eq!(
            list_match_json("dom", "dom -list --x", "picker", true),
            "null"
        );
    }
}
