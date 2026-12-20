//! EN: JSON string in / JSON string out surface for WASM hosts and fuzzing.
//! Every parse failure is fail-closed (deny / error object), never a panic.
//! Output types are plain `Serialize` structs (no `serde_json::Value`) to keep WASM small.
//! JA: WASM・ファジング向けの JSON 入出力。解析失敗は必ず拒否側に倒す。

use serde::{Deserialize, Serialize};

use crate::grant::{offers_window_grant, GrantDuration};
use crate::hold::{HoldEntry, HoldQueue};
use crate::policy::{evaluate, DenyReason, InboundMeta, PolicyState, SenderKind, Verdict};
use crate::reason::normalize_reason;

/// EN: Largest integer a JS `number` represents exactly (2^53 - 1).
const JS_MAX_SAFE_INTEGER: f64 = 9_007_199_254_740_991.0;

const FALLBACK_DENY: &str =
    r#"{"verdict":"deny","reason":"invalid_input","detail":"security_invalid_request"}"#;
const FALLBACK_ERROR: &str = r#"{"error":"internal"}"#;

/// EN: Convert a JS `Date.now()` value; non-finite, negative, or beyond 2^53 → `None`.
pub fn now_from_js(now_ms: f64) -> Option<u64> {
    if !now_ms.is_finite() || now_ms < 0.0 || now_ms > JS_MAX_SAFE_INTEGER {
        return None;
    }
    Some(now_ms.floor() as u64)
}

fn to_json<T: Serialize>(value: &T, fallback: &str) -> String {
    serde_json::to_string(value).unwrap_or_else(|_| fallback.to_string())
}

#[derive(Serialize)]
struct VerdictOut {
    verdict: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<&'static str>,
    #[serde(skip_serializing_if = "Option::is_none")]
    detail: Option<&'static str>,
}

fn verdict_json(verdict: Verdict) -> String {
    let out = match verdict {
        Verdict::Allow => VerdictOut {
            verdict: "allow",
            reason: None,
            detail: None,
        },
        Verdict::Hold => VerdictOut {
            verdict: "hold",
            reason: None,
            detail: None,
        },
        Verdict::Deny(reason) => VerdictOut {
            verdict: "deny",
            reason: Some(reason.token()),
            detail: Some(reason.detail_token()),
        },
    };
    to_json(&out, FALLBACK_DENY)
}

/// EN: `evaluate` over JSON. Output: `{"verdict":"allow"|"hold"}` or
/// `{"verdict":"deny","reason":…,"detail":…}`.
pub fn evaluate_json(meta_json: &str, state_json: &str, now_ms: f64) -> String {
    let Some(now) = now_from_js(now_ms) else {
        return verdict_json(Verdict::Deny(DenyReason::InvalidInput));
    };
    let Ok(meta) = serde_json::from_str::<InboundMeta>(meta_json) else {
        return verdict_json(Verdict::Deny(DenyReason::InvalidInput));
    };
    let Ok(state) = serde_json::from_str::<PolicyState>(state_json) else {
        return verdict_json(Verdict::Deny(DenyReason::InvalidInput));
    };
    verdict_json(evaluate(&meta, &state, now))
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct AdmitInput {
    hold_id: String,
    request_id: String,
    from: String,
    request_type: String,
}

#[derive(Serialize)]
struct ErrorOut {
    error: &'static str,
}

fn error_json(code: &'static str) -> String {
    to_json(&ErrorOut { error: code }, FALLBACK_ERROR)
}

#[derive(Serialize)]
struct AdmitOut<'a> {
    queue: &'a HoldQueue,
    outcome: &'static str,
    expired: &'a [HoldEntry],
}

#[derive(Serialize)]
struct ExpireOut<'a> {
    queue: &'a HoldQueue,
    expired: &'a [HoldEntry],
}

#[derive(Serialize)]
struct TakeOut<'a> {
    queue: &'a HoldQueue,
    entry: Option<&'a HoldEntry>,
}

#[derive(Serialize)]
struct DropOut<'a> {
    queue: &'a HoldQueue,
    dropped: &'a [HoldEntry],
}

fn parse_queue(queue_json: &str) -> Option<HoldQueue> {
    serde_json::from_str(queue_json).ok()
}

/// EN: Expire stale entries then try to admit. Output `{"queue","outcome","expired"}` or `{"error"}`.
pub fn hold_admit_json(queue_json: &str, entry_json: &str, now_ms: f64) -> String {
    let Some(now) = now_from_js(now_ms) else {
        return error_json("invalid_now");
    };
    let Some(mut queue) = parse_queue(queue_json) else {
        return error_json("invalid_queue");
    };
    let Ok(input) = serde_json::from_str::<AdmitInput>(entry_json) else {
        return error_json("invalid_entry");
    };
    let expired = queue.expire(now);
    let outcome = queue.admit(
        &input.hold_id,
        &input.request_id,
        &input.from,
        &input.request_type,
        now,
    );
    let out = AdmitOut {
        queue: &queue,
        outcome: outcome.token(),
        expired: &expired,
    };
    to_json(&out, FALLBACK_ERROR)
}

/// EN: Output `{"queue","expired"}` or `{"error"}`.
pub fn hold_expire_json(queue_json: &str, now_ms: f64) -> String {
    let Some(now) = now_from_js(now_ms) else {
        return error_json("invalid_now");
    };
    let Some(mut queue) = parse_queue(queue_json) else {
        return error_json("invalid_queue");
    };
    let expired = queue.expire(now);
    to_json(
        &ExpireOut {
            queue: &queue,
            expired: &expired,
        },
        FALLBACK_ERROR,
    )
}

/// EN: Output `{"queue","entry": HoldEntry|null}` or `{"error"}`.
pub fn hold_take_json(queue_json: &str, hold_id: &str, now_ms: f64) -> String {
    let Some(now) = now_from_js(now_ms) else {
        return error_json("invalid_now");
    };
    let Some(mut queue) = parse_queue(queue_json) else {
        return error_json("invalid_queue");
    };
    let entry = queue.take(hold_id, now);
    to_json(
        &TakeOut {
            queue: &queue,
            entry: entry.as_ref(),
        },
        FALLBACK_ERROR,
    )
}

/// EN: Output `{"queue","dropped"}` or `{"error"}`.
pub fn hold_drop_sender_json(queue_json: &str, from: &str) -> String {
    let Some(mut queue) = parse_queue(queue_json) else {
        return error_json("invalid_queue");
    };
    let dropped = queue.drop_sender(from);
    to_json(
        &DropOut {
            queue: &queue,
            dropped: &dropped,
        },
        FALLBACK_ERROR,
    )
}

#[derive(Serialize)]
struct ReasonOut {
    ok: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    error: Option<&'static str>,
    reason: Option<String>,
}

/// EN: Output `{"ok":true,"reason":string|null}` or `{"ok":false,"error":…,"reason":null}`.
pub fn normalize_reason_json(raw: &str) -> String {
    let out = match normalize_reason(raw) {
        Ok(reason) => ReasonOut {
            ok: true,
            error: None,
            reason,
        },
        Err(e) => ReasonOut {
            ok: false,
            error: Some(e.token()),
            reason: None,
        },
    };
    to_json(&out, r#"{"ok":false,"error":"internal","reason":null}"#)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
struct ExpiryOut {
    expires_at_ms: Option<u64>,
}

/// EN: Output `{"expiresAtMs": number|null}` or `{"error"}`.
pub fn grant_expiry_json(duration: &str, now_ms: f64) -> String {
    let Some(now) = now_from_js(now_ms) else {
        return error_json("invalid_now");
    };
    let Some(parsed) = GrantDuration::from_token(duration) else {
        return error_json("invalid_duration");
    };
    to_json(
        &ExpiryOut {
            expires_at_ms: parsed.expires_at(now),
        },
        FALLBACK_ERROR,
    )
}

/// EN: Unknown sender-kind strings are treated as `Unknown` (no window option).
pub fn offers_window_grant_str(sender_kind: &str) -> bool {
    let kind = match sender_kind {
        "browser" => SenderKind::Browser,
        "cli" => SenderKind::Cli,
        _ => SenderKind::Unknown,
    };
    offers_window_grant(kind)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    fn parse(s: &str) -> Value {
        serde_json::from_str(s).expect("json")
    }

    #[test]
    fn evaluate_json_fail_closed() {
        let v = parse(&evaluate_json("not json", "{}", 0.0));
        assert_eq!(v["verdict"], "deny");
        let meta = r#"{"commandType":"open_tabs","from":"a","senderKind":"browser"}"#;
        assert_eq!(
            parse(&evaluate_json(meta, "{}", f64::NAN))["verdict"],
            "deny"
        );
        assert_eq!(parse(&evaluate_json(meta, "{}", -1.0))["verdict"], "deny");
        assert_eq!(parse(&evaluate_json(meta, "{}", 1.0))["verdict"], "hold");
        let bad_kind = r#"{"commandType":"open_tabs","from":"a","senderKind":"root"}"#;
        assert_eq!(
            parse(&evaluate_json(bad_kind, "{}", 1.0))["verdict"],
            "deny"
        );
        assert_eq!(
            parse(&evaluate_json(meta, r#"{"peerGrants":{}}"#, 1.0))["verdict"],
            "deny"
        );
    }

    #[test]
    fn evaluate_json_window_grant_list() {
        let meta = r#"{"commandType":"open_tabs","from":"a","senderKind":"browser"}"#;
        let state = r#"{"windowGrants":[{"deviceId":"a","expiresAtMs":10}]}"#;
        assert_eq!(parse(&evaluate_json(meta, state, 5.0))["verdict"], "allow");
        assert_eq!(parse(&evaluate_json(meta, state, 10.0))["verdict"], "hold");
    }

    #[test]
    fn evaluate_json_deny_detail() {
        let meta = r#"{"commandType":"dom_list","from":"a","senderKind":"cli"}"#;
        let v = parse(&evaluate_json(meta, "{}", 1.0));
        assert_eq!(v["reason"], "dom");
        assert_eq!(v["detail"], "peer_grant_denied:dom");
    }

    #[test]
    fn hold_round_trip() {
        let entry = r#"{"holdId":"h1","requestId":"r1","from":"a","requestType":"open_tabs"}"#;
        let v = parse(&hold_admit_json("{}", entry, 0.0));
        assert_eq!(v["outcome"], "admitted");
        let q = v["queue"].to_string();
        let t = parse(&hold_take_json(&q, "h1", 1.0));
        assert_eq!(t["entry"]["requestId"], "r1");
        assert!(parse(&hold_take_json(&t["queue"].to_string(), "h1", 1.0))["entry"].is_null());
        assert_eq!(
            parse(&hold_admit_json("[", entry, 0.0))["error"],
            "invalid_queue"
        );
        let d = parse(&hold_drop_sender_json(&q, "a"));
        assert_eq!(d["dropped"].as_array().map(Vec::len), Some(1));
    }

    #[test]
    fn grant_and_reason_json() {
        assert_eq!(
            parse(&grant_expiry_json("min15", 0.0))["expiresAtMs"],
            900_000
        );
        assert!(parse(&grant_expiry_json("browser_session", 0.0))["expiresAtMs"].is_null());
        assert_eq!(
            parse(&grant_expiry_json("forever", 0.0))["error"],
            "invalid_duration"
        );
        assert_eq!(parse(&normalize_reason_json("x\u{7}"))["ok"], false);
        assert_eq!(parse(&normalize_reason_json(" ok "))["reason"], "ok");
        assert!(offers_window_grant_str("browser"));
        assert!(!offers_window_grant_str("cli"));
        assert!(!offers_window_grant_str("\"browser\""));
    }
}
