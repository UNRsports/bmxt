//! EN: BMXt-gate decisions (todo §35 / §38): receiver-side policy for the BMXt Family mesh and
//! authorization of human actions that change permissions.
//! The receiving extension is the trust anchor: every inbound request is classified here and
//! either allowed, held for a human click, or denied. Pure logic only — no I/O, no clocks
//! (callers pass `now_ms`), no `unsafe`.
//! JA: Family メッシュ受信側のセキュリティ判定（todo §35）。受信拡張が最終判定者。
//! 入出力・時計を持たない純粋ロジック（`now_ms` は呼び出し側が渡す）。

#![forbid(unsafe_code)]

pub mod approval;
pub mod audit;
pub mod authorize;
mod generated;
pub mod grant;
pub mod hold;
pub mod json_api;
pub mod policy;
pub mod reason;

pub use approval::{approval_active, APPROVAL_MAX_MS};
pub use audit::{AuditRecord, AuditVerdict, AUDIT_MAX_AGE_MS, AUDIT_MAX_RECORDS};
pub use authorize::{authorize, ApprovalState, AuthorizeDenyReason, AuthorizeVerdict, GateAction};
pub use generated::policy_table::{
    DESTRUCTIVE_OPS, PASSIVE_OPS, PASS_THROUGH_TYPES, REQUEST_POLICY_TABLE, SECURITY_HOLD_MAX,
    SECURITY_HOLD_MAX_PER_SENDER, SECURITY_HOLD_NOTICE_WAIT_MAX_MS, SECURITY_HOLD_PAUSE_MAX_MS,
    SECURITY_HOLD_TTL_MS, SECURITY_REASON_MAX_BYTES,
};
pub use grant::{
    is_prompt_session_op, offers_prompt_session_grant, offers_window_grant, GrantDuration,
    WindowGrant, PROMPT_SESSION_TOKEN,
};
pub use hold::{AdmitOutcome, HoldEntry, HoldQueue};
pub use policy::{
    classify, evaluate, is_passive_op, prompt_session_grant_covers, DenyReason, InboundMeta,
    PeerGrant, PolicyState, SenderKind, Verdict,
};
pub use reason::{normalize_reason, ReasonError};

use serde::{Deserialize, Serialize};

/// EN: Closed policy vocabulary (mirrors `policyClass` in `bmxt-sync-wire.json`).
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PolicyClass {
    /// EN: Read-only listing / probing.
    Read,
    /// EN: Page DOM inventory (requires per-peer grant).
    Dom,
    /// EN: Tab screenshot (requires per-peer grant).
    Capture,
    /// EN: Changes browser state (held for human approval).
    Mutate,
    /// EN: Settings push during a human-started setup session (existing gate).
    Setup,
}

/// EN: Maximum length in UTF-8 bytes for ids (device ids, command ids, hold ids) accepted by this crate.
pub const SECURITY_ID_MAX_BYTES: usize = 64;

/// EN: True when `id` is non-empty, within [`SECURITY_ID_MAX_BYTES`], and free of control chars.
pub fn is_valid_id(id: &str) -> bool {
    if id.is_empty() {
        return false;
    }
    if id.len() > SECURITY_ID_MAX_BYTES {
        return false;
    }
    for c in id.chars() {
        if c.is_control() {
            return false;
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn valid_id_rules() {
        assert!(is_valid_id("dev-1"));
        assert!(!is_valid_id(""));
        assert!(!is_valid_id("a\u{0}b"));
        assert!(!is_valid_id(&"x".repeat(SECURITY_ID_MAX_BYTES + 1)));
        assert!(is_valid_id(&"x".repeat(SECURITY_ID_MAX_BYTES)));
    }

    #[test]
    fn generated_table_is_closed_and_unique() {
        let mut seen = std::collections::BTreeSet::new();
        for (t, _) in REQUEST_POLICY_TABLE {
            assert!(seen.insert(*t), "duplicate request type {t}");
        }
        for t in PASS_THROUGH_TYPES {
            assert!(!seen.contains(t), "{t} is both request and pass-through");
        }
        for (t, _) in PASSIVE_OPS {
            assert_eq!(classify(t), Some(PolicyClass::Mutate));
        }
    }

    #[test]
    fn destructive_ops_are_held_mutations() {
        assert!(!DESTRUCTIVE_OPS.is_empty());
        for (t, tag) in DESTRUCTIVE_OPS {
            assert_eq!(classify(t), Some(PolicyClass::Mutate), "{t}.{tag}");
            assert!(
                !is_passive_op(t, Some(tag)),
                "{t}.{tag} must never skip the hold"
            );
        }
    }
}
