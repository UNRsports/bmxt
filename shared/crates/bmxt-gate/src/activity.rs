//! EN: Activity log entries BMXt-gate hands to the prompt (todo §49). Rust decides what is shown;
//!     the host only translates the i18n key and appends the line. Every sender-controlled value
//!     is stripped of control characters and clipped. Payload bodies, connection codes, typed text
//!     and confirmation codes are never included.
//! JA: BMXt-gate がプロンプトへ渡す活動ログ（todo §49）。何を出すかは Rust が決め、ホストは i18n
//!     キーを訳して追記するだけ。送信元由来の値は制御文字を除いて切り詰める。本文 · 接続の符号 ·
//!     入力された文字 · 確認用の符号は載せない。

use serde_json::{json, Map, Value};

use bmxt_security::{classify, PolicyClass};

use crate::activity_level::{self, LogLevel};
use crate::effect::Effect;
use crate::messages::{op_kind_of, Envelope};
use crate::summary::summarize;

const NAME_MAX_BYTES: usize = 96;
const DETAIL_MAX_BYTES: usize = 240;
const SUMMARY_MAX_BYTES: usize = 480;
const SUMMARY_MAX_FIELDS: usize = 8;

pub const LOG_RECEIVED: &str = "security.activity.received";
pub const LOG_ALLOWED: &str = "security.activity.allowed";
pub const LOG_AUTO_PASSED: &str = "security.activity.autoPassed";
pub const LOG_HELD: &str = "security.activity.held";
pub const LOG_BLOCKED_BY_GATE: &str = "security.activity.refusedByGate";
pub const LOG_REJECTED: &str = "security.activity.rejected";
pub const LOG_DUPLICATE: &str = "security.activity.duplicate";
pub const LOG_APPROVED: &str = "security.activity.approved";
pub const LOG_DENIED: &str = "security.activity.denied";
pub const LOG_EXPIRED: &str = "security.activity.expired";
pub const LOG_BLOCKED: &str = "security.activity.blocked";
pub const LOG_RESULT_OK: &str = "security.activity.resultOk";
pub const LOG_RESULT_FAILED: &str = "security.activity.resultFailed";
pub const LOG_WINDOW_GRANTED: &str = "security.activity.windowGranted";
pub const LOG_SESSION_STARTED: &str = "security.activity.sessionStarted";
pub const LOG_SESSION_REVOKED: &str = "security.activity.sessionRevoked";
pub const LOG_SESSION_DISCONNECTED: &str = "security.activity.sessionDisconnected";
pub const LOG_SESSION_LOCKED: &str = "security.activity.sessionLocked";

/// EN: Every key this module emits (both locales must define them).
pub const ACTIVITY_KEYS: &[&str] = &[
    LOG_RECEIVED,
    LOG_ALLOWED,
    LOG_AUTO_PASSED,
    LOG_HELD,
    LOG_BLOCKED_BY_GATE,
    LOG_REJECTED,
    LOG_DUPLICATE,
    LOG_APPROVED,
    LOG_DENIED,
    LOG_EXPIRED,
    LOG_BLOCKED,
    LOG_RESULT_OK,
    LOG_RESULT_FAILED,
    LOG_WINDOW_GRANTED,
    LOG_SESSION_STARTED,
    LOG_SESSION_REVOKED,
    LOG_SESSION_DISCONNECTED,
    LOG_SESSION_LOCKED,
];

/// EN: Fields of a response or notice that carry no payload.
const TRAFFIC_FIELDS: &[&str] = &[
    "ok",
    "detail",
    "seq",
    "state",
    "requestType",
    "reason",
    "role",
];

fn is_hidden_char(c: char) -> bool {
    c.is_control()
        || matches!(
            c,
            '\u{061c}' | '\u{200b}'..='\u{200f}' | '\u{2028}'..='\u{202e}' | '\u{2060}'..='\u{2069}' | '\u{feff}'
        )
}

/// EN: One printable line of at most `max_bytes`.
pub fn clean(text: &str, max_bytes: usize) -> String {
    let mut out = String::new();
    for c in text.chars() {
        if out.len() > max_bytes {
            break;
        }
        out.push(if is_hidden_char(c) { ' ' } else { c });
    }
    bmxt_text::clip_utf8_with_ellipsis(out.trim(), max_bytes)
}

/// EN: Text typed into a page or a single key may be a secret.
fn is_typed_field(command_type: &str, path: &str) -> bool {
    command_type == "nav_control" && matches!(path, "op.text" | "op.key" | "op.code")
}

fn join(parts: &[String], max_bytes: usize) -> String {
    clean(&parts.join(" "), max_bytes)
}

fn request_summary(command: &Value, command_type: &str) -> String {
    match classify(command_type) {
        Some(PolicyClass::Mutate) | Some(PolicyClass::Read) | Some(PolicyClass::Dom) => {}
        Some(PolicyClass::Capture) => {}
        // EN: Setup traffic carries session ids and file bodies; unknown types carry anything.
        Some(PolicyClass::Setup) | None => return String::new(),
    }
    let summary = summarize(command, command_type);
    let mut parts = Vec::new();
    let mut shown = 0;
    for field in &summary.fields {
        if field.path == "op.kind" {
            continue;
        }
        shown += 1;
        if shown > SUMMARY_MAX_FIELDS {
            parts.push("…".to_string());
            break;
        }
        let value = if is_typed_field(command_type, &field.path) {
            "***"
        } else {
            field.value.as_str()
        };
        parts.push(format!("{}={}", field.path, value));
    }
    join(&parts, SUMMARY_MAX_BYTES)
}

fn traffic_summary(command: &Value) -> String {
    let mut parts = Vec::new();
    for name in TRAFFIC_FIELDS {
        match command.get(*name) {
            Some(Value::Bool(flag)) => parts.push(format!("{name}={flag}")),
            Some(Value::Number(n)) => parts.push(format!("{name}={n}")),
            Some(Value::String(text)) if !text.is_empty() => parts.push(format!("{name}={text}")),
            _ => {}
        }
    }
    join(&parts, DETAIL_MAX_BYTES)
}

fn request_label(command: &Value, env: &Envelope) -> String {
    match op_kind_of(command) {
        Some(op) => clean(&format!("{}.{}", env.command_type, op), NAME_MAX_BYTES),
        None => clean(&env.command_type, NAME_MAX_BYTES),
    }
}

fn prefix_space(text: String) -> String {
    if text.is_empty() {
        return text;
    }
    format!(" {text}")
}

fn entry(
    key: &str,
    level: LogLevel,
    from: &str,
    name: Option<&str>,
    request: String,
    detail: String,
    failed: bool,
) -> Effect {
    let mut params = Map::new();
    params.insert("request".to_string(), Value::String(request));
    params.insert("detail".to_string(), Value::String(prefix_space(detail)));
    let name = match name {
        Some(text) => Value::String(clean(text, NAME_MAX_BYTES)),
        None => Value::Null,
    };
    Effect::Log {
        entry: json!({
            "key": key,
            "level": level.token(),
            "from": clean(from, NAME_MAX_BYTES),
            "displayName": name,
            "params": Value::Object(params),
            "failed": failed,
        }),
    }
}

/// EN: A gate decision about one request, with a short summary of its fields.
pub fn request_entry(key: &str, command: &Value, env: &Envelope, name: Option<&str>) -> Effect {
    let level = activity_level::request_level(key, command, env);
    entry(
        key,
        level,
        &env.from,
        name,
        request_label(command, env),
        request_summary(command, &env.command_type),
        false,
    )
}

/// EN: A gate decision that needs only the request label and an optional reason token.
pub fn verdict_entry(
    key: &str,
    command: &Value,
    env: &Envelope,
    name: Option<&str>,
    detail: &str,
    failed: bool,
) -> Effect {
    let level = activity_level::request_level(key, command, env);
    entry(
        key,
        level,
        &env.from,
        name,
        request_label(command, env),
        clean(detail, DETAIL_MAX_BYTES),
        failed,
    )
}

/// EN: A received response, stream frame or broadcast.
pub fn traffic_entry(command: &Value, env: &Envelope) -> Effect {
    entry(
        LOG_RECEIVED,
        activity_level::traffic_level(command, env),
        &env.from,
        None,
        request_label(command, env),
        traffic_summary(command),
        false,
    )
}

/// EN: The reply this browser sent after handling a request.
pub fn result_entry(
    peer: &str,
    reply: &Value,
    env: &Envelope,
    request: Option<LogLevel>,
) -> Effect {
    let failed = reply.get("ok") == Some(&Value::Bool(false));
    let detail = match reply.get("detail") {
        Some(Value::String(text)) => clean(text, DETAIL_MAX_BYTES),
        _ => String::new(),
    };
    let key = if failed {
        LOG_RESULT_FAILED
    } else {
        LOG_RESULT_OK
    };
    let level = activity_level::result_level(reply, env, request);
    entry(
        key,
        level,
        peer,
        None,
        request_label(reply, env),
        detail,
        failed,
    )
}

/// EN: A grant for `peer` started or ended.
pub fn grant_entry(key: &str, peer: &str, name: Option<&str>) -> Effect {
    let level = activity_level::key_level(key);
    entry(key, level, peer, name, String::new(), String::new(), false)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn params(effect: Effect) -> Value {
        match effect {
            Effect::Log { entry } => entry,
            other => panic!("not a log effect: {other:?}"),
        }
    }

    fn logged(command: Value) -> Value {
        let env = Envelope::of(&command).expect("envelope");
        params(request_entry(LOG_ALLOWED, &command, &env, Some("a\nb")))
    }

    #[test]
    fn strips_control_characters_and_clips() {
        let command = json!({ "type": "open_tabs", "id": "1", "from": "p",
            "urls": ["https://example.com/\u{1e}\n> fake"] });
        let value = logged(command);
        assert_eq!(value["displayName"], "a b");
        let detail = value["params"]["detail"].as_str().expect("detail");
        assert!(detail.contains("https://example.com/"));
        assert!(!detail.chars().any(char::is_control));
        assert!(clean(&"あ".repeat(500), 30).len() <= 33);
    }

    #[test]
    fn never_shows_typed_text_payloads_or_codes() {
        let nav = logged(json!({ "type": "nav_control", "id": "1", "from": "p",
            "op": { "kind": "type_path", "path": [1], "text": "hunter2" } }));
        assert!(!nav.to_string().contains("hunter2"));
        assert_eq!(nav["params"]["request"], "nav_control.type_path");
        let setup = logged(json!({ "type": "settings_apply", "id": "1", "from": "p",
            "setupSessionId": "s3cret", "data": "body" }));
        assert_eq!(setup["params"]["detail"], "");
        let signal =
            json!({ "type": "mesh_signal", "id": "1", "from": "p", "role": "offer", "sdp": "v=0" });
        let env = Envelope::of(&signal).expect("envelope");
        assert_eq!(
            params(traffic_entry(&signal, &env))["params"]["detail"],
            " role=offer"
        );
    }

    #[test]
    fn results_report_failure() {
        let reply = json!({ "type": "tabs_ops_result", "id": "1", "from": "me", "ok": false, "detail": "gone" });
        let env = Envelope::of(&reply).expect("envelope");
        let value = params(result_entry("p", &reply, &env, None));
        assert_eq!(value["key"], LOG_RESULT_FAILED);
        assert_eq!(value["failed"], true);
        assert_eq!(value["from"], "p");
    }
}
