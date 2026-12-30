//! EN: JSON string in / JSON string out surface for WASM hosts and fuzzing.
//! Every parse failure is fail-closed (deny / error object), never a panic.
//! Output types are plain `Serialize` structs (no `serde_json::Value`) to keep WASM small.
//! JA: WASM・ファジング向けの JSON 入出力。解析失敗は必ず拒否側に倒す。

use serde::{Deserialize, Serialize};

use crate::audit::{append as audit_append, audit_worthy, AuditRecord};
use crate::authorize::{
    authorize, ApprovalState, AuthorizeDenyReason, AuthorizeVerdict, GateAction,
};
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
    /// EN: Whether BMXt-gate records this decision in the audit log (todo §38.C).
    audit: bool,
}

fn verdict_json(verdict: Verdict, audit: bool) -> String {
    let out = match verdict {
        Verdict::Allow => VerdictOut {
            verdict: "allow",
            reason: None,
            detail: None,
            audit,
        },
        Verdict::Hold => VerdictOut {
            verdict: "hold",
            reason: None,
            detail: None,
            audit,
        },
        Verdict::Deny(reason) => VerdictOut {
            verdict: "deny",
            reason: Some(reason.token()),
            detail: Some(reason.detail_token()),
            audit,
        },
    };
    to_json(&out, FALLBACK_DENY)
}

/// EN: `evaluate` over JSON. Output: `{"verdict":"allow"|"hold"}` or
/// `{"verdict":"deny","reason":…,"detail":…}`.
pub fn evaluate_json(meta_json: &str, state_json: &str, now_ms: f64) -> String {
    let invalid = Verdict::Deny(DenyReason::InvalidInput);
    let Some(now) = now_from_js(now_ms) else {
        return verdict_json(invalid, true);
    };
    let Ok(meta) = serde_json::from_str::<InboundMeta>(meta_json) else {
        return verdict_json(invalid, true);
    };
    let Ok(state) = serde_json::from_str::<PolicyState>(state_json) else {
        return verdict_json(invalid, true);
    };
    let verdict = evaluate(&meta, &state, now);
    verdict_json(verdict, audit_worthy(&meta, verdict))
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

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct AuthorizeInput {
    action: String,
    key_open: bool,
    approval_expires_at_ms: Option<f64>,
}

#[derive(Serialize)]
struct AuthorizeOut {
    verdict: &'static str,
    #[serde(skip_serializing_if = "Option::is_none")]
    reason: Option<&'static str>,
}

fn authorize_out(verdict: AuthorizeVerdict) -> String {
    let out = match verdict {
        AuthorizeVerdict::Allow => AuthorizeOut {
            verdict: "allow",
            reason: None,
        },
        AuthorizeVerdict::Deny(reason) => AuthorizeOut {
            verdict: "deny",
            reason: Some(reason.token()),
        },
    };
    to_json(&out, r#"{"verdict":"deny","reason":"invalid_input"}"#)
}

/// EN: `authorize` over JSON. Input `{"action","keyOpen","approvalExpiresAtMs":number|null}`.
/// Output `{"verdict":"allow"}` or `{"verdict":"deny","reason":…}` (fail-closed).
pub fn authorize_json(input_json: &str, now_ms: f64) -> String {
    let invalid = AuthorizeVerdict::Deny(AuthorizeDenyReason::InvalidInput);
    let Some(now) = now_from_js(now_ms) else {
        return authorize_out(invalid);
    };
    let Ok(input) = serde_json::from_str::<AuthorizeInput>(input_json) else {
        return authorize_out(invalid);
    };
    let Some(action) = GateAction::from_token(&input.action) else {
        return authorize_out(invalid);
    };
    let expires = match input.approval_expires_at_ms {
        None => None,
        Some(raw) if raw.fract() == 0.0 => match now_from_js(raw) {
            Some(v) => Some(v as i64),
            None => return authorize_out(invalid),
        },
        Some(_) => return authorize_out(invalid),
    };
    let state = ApprovalState {
        key_open: input.key_open,
        approval_expires_at_ms: expires,
    };
    authorize_out(authorize(action, state, now as i64))
}

/// EN: Append one audit record. Input: stored records (JSON array; `""` = empty) and one record.
/// Output `{"ok":true,"records":[…]}` (trimmed) or `{"ok":false}` when either input is invalid.
pub fn audit_append_json(records_json: &str, record_json: &str, now_ms: f64) -> String {
    const FAIL: &str = r#"{"ok":false}"#;
    let Some(now) = now_from_js(now_ms) else {
        return FAIL.to_string();
    };
    let mut records: Vec<AuditRecord> = if records_json.trim().is_empty() {
        Vec::new()
    } else {
        match serde_json::from_str(records_json) {
            Ok(v) => v,
            Err(_) => return FAIL.to_string(),
        }
    };
    let Ok(record) = serde_json::from_str::<AuditRecord>(record_json) else {
        return FAIL.to_string();
    };
    if audit_append(&mut records, record, now as i64).is_err() {
        return FAIL.to_string();
    }
    #[derive(Serialize)]
    struct Out<'a> {
        ok: bool,
        records: &'a [AuditRecord],
    }
    to_json(
        &Out {
            ok: true,
            records: &records,
        },
        FAIL,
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
        assert_eq!(
            parse(&hold_admit_json("{}", entry, f64::NAN))["error"],
            "invalid_now"
        );
        assert_eq!(
            parse(&hold_admit_json("{}", "{", 0.0))["error"],
            "invalid_entry"
        );
        assert_eq!(
            parse(&hold_expire_json("{}", f64::NAN))["error"],
            "invalid_now"
        );
        assert_eq!(parse(&hold_expire_json("[", 0.0))["error"], "invalid_queue");
        assert_eq!(
            parse(&hold_take_json("{}", "h1", f64::NAN))["error"],
            "invalid_now"
        );
        assert_eq!(
            parse(&hold_drop_sender_json("[", "a"))["error"],
            "invalid_queue"
        );
        let d = parse(&hold_drop_sender_json(&q, "a"));
        assert_eq!(d["dropped"].as_array().map(Vec::len), Some(1));
    }

    #[test]
    fn audit_append_json_validates_and_trims() {
        let rec = r#"{"atMs":5,"from":"dev-a","kind":"open_tabs","verdict":"hold","approval":false,"reason":null}"#;
        let out = parse(&audit_append_json("", rec, 5.0));
        assert_eq!(out["ok"], true);
        assert_eq!(out["records"][0]["verdict"], "hold");
        let again = parse(&audit_append_json(&out["records"].to_string(), rec, 6.0));
        assert_eq!(again["records"].as_array().map(Vec::len), Some(2));
        let url = r#"{"atMs":5,"from":"dev-a","kind":"open_tabs","verdict":"deny","approval":false,"reason":"https://x"}"#;
        assert_eq!(parse(&audit_append_json("", url, 5.0))["ok"], false);
        assert_eq!(parse(&audit_append_json("{", rec, 5.0))["ok"], false);
        assert_eq!(parse(&audit_append_json("", rec, f64::NAN))["ok"], false);
        let stored_bad = r#"[{"atMs":1,"from":"dev-a","kind":"dom_list ","verdict":"deny","approval":false,"reason":null}]"#;
        assert_eq!(
            parse(&audit_append_json(stored_bad, rec, 5.0))["ok"],
            false,
            "an invalid stored record is never carried forward"
        );
    }

    #[test]
    fn authorize_json_fail_closed() {
        let ok = r#"{"action":"approve_hold","keyOpen":true,"approvalExpiresAtMs":60000}"#;
        assert_eq!(parse(&authorize_json(ok, 1.0))["verdict"], "allow");
        assert_eq!(
            parse(&authorize_json(ok, 60_000.0))["reason"],
            "approval_required"
        );
        let locked = r#"{"action":"peer_allow","keyOpen":false,"approvalExpiresAtMs":60000}"#;
        assert_eq!(parse(&authorize_json(locked, 1.0))["reason"], "key_locked");
        let deny = r#"{"action":"deny_hold","keyOpen":false,"approvalExpiresAtMs":null}"#;
        assert_eq!(parse(&authorize_json(deny, 1.0))["verdict"], "allow");
        for bad in [
            "nope",
            r#"{"action":"root","keyOpen":true,"approvalExpiresAtMs":60000}"#,
            r#"{"action":"approve_hold","keyOpen":"yes","approvalExpiresAtMs":60000}"#,
            r#"{"action":"approve_hold","keyOpen":true,"approvalExpiresAtMs":-5}"#,
            r#"{"action":"approve_hold","keyOpen":true,"approvalExpiresAtMs":60000,"x":1}"#,
        ] {
            assert_eq!(
                parse(&authorize_json(bad, 1.0))["reason"],
                "invalid_input",
                "{bad}"
            );
        }
        assert_eq!(
            parse(&authorize_json(ok, f64::NAN))["reason"],
            "invalid_input"
        );
        let frac = r#"{"action":"approve_hold","keyOpen":true,"approvalExpiresAtMs":60000.5}"#;
        assert_eq!(parse(&authorize_json(frac, 1.0))["reason"], "invalid_input");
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
