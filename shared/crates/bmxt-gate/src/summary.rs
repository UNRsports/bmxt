//! EN: Display model of a held request — the request's own fields (envelope removed), so what
//!     the user approves is exactly what will run. Values are JSON-escaped (newlines and bidi
//!     controls stay visible); the host renders them as plain text only.
//! JA: 保留中の要求の表示モデル。要求そのもののフィールド（封筒は除外）を見せるため、承認した内容と
//!     実行内容が一致する。値は JSON エスケープ（改行や双方向制御も見える形）し、ホストは文字としてのみ描く。

use serde::Serialize;
use serde_json::Value;

use crate::messages::op_kind_of;

pub const HELD_MAX_FIELDS: usize = 40;
/// EN: Longest shown value, in UTF-8 bytes (an ellipsis follows a cut value).
pub const HELD_MAX_VALUE_BYTES: usize = 720;
const HELD_MAX_DEPTH: usize = 4;
const ENVELOPE_KEYS: [&str; 6] = [
    "type",
    "id",
    "from",
    "idempotencyKey",
    "reason",
    "waitExtends",
];

#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize)]
pub struct HeldField {
    pub path: String,
    pub value: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, serde::Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldSummary {
    pub request_type: String,
    pub op_kind: Option<String>,
    pub fields: Vec<HeldField>,
    /// EN: Fields not shown because of the display cap.
    pub hidden_field_count: usize,
}

fn is_bidi_control(c: char) -> bool {
    matches!(c, '\u{202a}'..='\u{202e}' | '\u{2066}'..='\u{2069}')
}

fn escape_for_display(value: &Value) -> String {
    let text = match value {
        Value::Number(n) => n.to_string(),
        Value::Bool(b) => b.to_string(),
        Value::Null => "null".to_string(),
        other => serde_json::to_string(other).unwrap_or_default(),
    };
    let mut out = String::new();
    for c in text.chars() {
        if is_bidi_control(c) {
            out.push_str(&format!("\\u{:04x}", u32::from(c)));
        } else {
            out.push(c);
        }
    }
    if out.len() > HELD_MAX_VALUE_BYTES {
        let mut cut = bmxt_text::clip_utf8(&out, HELD_MAX_VALUE_BYTES).to_string();
        cut.push('…');
        return cut;
    }
    out
}

fn flatten(value: &Value, path: &str, depth: usize, out: &mut Vec<HeldField>) {
    match value {
        Value::Array(items) => {
            if items.is_empty() || depth >= HELD_MAX_DEPTH {
                out.push(HeldField {
                    path: path.to_string(),
                    value: escape_for_display(value),
                });
                return;
            }
            for (index, item) in items.iter().enumerate() {
                flatten(item, &format!("{path}[{index}]"), depth + 1, out);
            }
        }
        Value::Object(map) => {
            if map.is_empty() || depth >= HELD_MAX_DEPTH {
                out.push(HeldField {
                    path: path.to_string(),
                    value: escape_for_display(value),
                });
                return;
            }
            for (key, child) in map {
                let child_path = if path.is_empty() {
                    key.clone()
                } else {
                    format!("{path}.{key}")
                };
                flatten(child, &child_path, depth + 1, out);
            }
        }
        // EN: An unset value (null or "") changes nothing the user could judge; showing it is noise.
        Value::Null => {}
        Value::String(text) if text.is_empty() => {}
        _ => out.push(HeldField {
            path: path.to_string(),
            value: escape_for_display(value),
        }),
    }
}

pub fn summarize(command: &Value, request_type: &str) -> HeldSummary {
    let mut all = Vec::new();
    if let Some(obj) = command.as_object() {
        for (key, value) in obj {
            if ENVELOPE_KEYS.contains(&key.as_str()) {
                continue;
            }
            flatten(value, key, 0, &mut all);
        }
    }
    let hidden_field_count = all.len().saturating_sub(HELD_MAX_FIELDS);
    all.truncate(HELD_MAX_FIELDS);
    HeldSummary {
        request_type: request_type.to_string(),
        op_kind: op_kind_of(command),
        fields: all,
        hidden_field_count,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn hides_envelope_and_escapes_values() {
        let command = json!({
            "type": "open_tabs", "id": "r1", "from": "a", "reason": "x",
            "urls": ["https://a.example/\u{202e}txt", "line\nbreak"]
        });
        let s = summarize(&command, "open_tabs");
        assert_eq!(s.fields.len(), 2);
        assert_eq!(s.fields[0].path, "urls[0]");
        assert!(s.fields[0].value.contains("\\u202e"));
        assert_eq!(s.fields[1].value, "\"line\\nbreak\"");
    }

    #[test]
    fn hides_wait_extends_and_unset_values() {
        let command = json!({
            "type": "bookmarks_ops", "id": "r1", "from": "a", "waitExtends": true,
            "op": { "kind": "folder_add", "title": "x", "dupMode": "", "parentId": null }
        });
        let s = summarize(&command, "bookmarks_ops");
        let paths: Vec<&str> = s.fields.iter().map(|f| f.path.as_str()).collect();
        assert_eq!(paths, vec!["op.kind", "op.title"]);
    }

    #[test]
    fn caps_fields_and_value_length() {
        let many: Vec<Value> = (0..50).map(|i| json!(i)).collect();
        let s = summarize(
            &json!({ "items": many, "long": "x".repeat(HELD_MAX_VALUE_BYTES + 100) }),
            "tabs_ops",
        );
        assert_eq!(s.fields.len(), HELD_MAX_FIELDS);
        assert_eq!(s.hidden_field_count, 11);
        let long = summarize(
            &json!({ "long": "x".repeat(HELD_MAX_VALUE_BYTES + 100) }),
            "tabs_ops",
        );
        assert_eq!(
            long.fields[0].value.len(),
            HELD_MAX_VALUE_BYTES + '…'.len_utf8()
        );
        let kana = summarize(
            &json!({ "long": "あ".repeat(HELD_MAX_VALUE_BYTES) }),
            "tabs_ops",
        );
        let shown = &kana.fields[0].value;
        assert!(shown.ends_with('…'));
        let kept = shown.len() - '…'.len_utf8();
        assert!(kept <= HELD_MAX_VALUE_BYTES);
        assert!(kept > HELD_MAX_VALUE_BYTES - "あ".len());
    }
}
