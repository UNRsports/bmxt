//! EN: Inbound request evaluation: Allow / Hold / Deny.
//! JA: 受信リクエストの判定（許可・保留・拒否）。

use serde::Deserialize;

use crate::generated::policy_table::{PASSIVE_OPS, PASS_THROUGH_TYPES, REQUEST_POLICY_TABLE};
use crate::grant::{offers_prompt_session_grant, WindowGrant};
use crate::{is_valid_id, PolicyClass};

/// EN: What kind of process sent the request, decided conservatively by the receiver.
/// Only `Browser` may receive a time-limited window grant.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SenderKind {
    Browser,
    Cli,
    Unknown,
}

/// EN: Metadata of one inbound bus message (`from` is already bound to the transport).
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct InboundMeta {
    pub command_type: String,
    pub from: String,
    pub sender_kind: SenderKind,
    /// EN: Tag of the request's op union (e.g. `nav_control.op.kind`), when present.
    #[serde(default)]
    pub op_kind: Option<String>,
}

/// EN: Per-peer read grants (feature B).
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PeerGrant {
    pub device_id: String,
    #[serde(default)]
    pub dom: bool,
    #[serde(default)]
    pub capture: bool,
}

/// EN: Receiver state snapshot passed in by the host for each evaluation.
/// Grants are lists (not maps) to keep the WASM deserializer small.
#[derive(Debug, Clone, Default, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PolicyState {
    /// EN: `remote-nav --on|--off` master switch.
    #[serde(default)]
    pub remote_nav_accept: bool,
    #[serde(default)]
    pub peer_grants: Vec<PeerGrant>,
    /// EN: Mutate window grants (browser senders only).
    #[serde(default)]
    pub window_grants: Vec<WindowGrant>,
    /// EN: Senders granted until the prompt window closes (todo §49). Only the gate state machine
    ///     fills this; it is never read from JSON.
    #[serde(skip)]
    pub prompt_session_grants: Vec<String>,
}

impl PolicyState {
    fn peer_grant(&self, device_id: &str) -> Option<&PeerGrant> {
        self.peer_grants.iter().find(|g| g.device_id == device_id)
    }

    fn window_grant(&self, device_id: &str) -> Option<&WindowGrant> {
        self.window_grants.iter().find(|g| g.device_id == device_id)
    }
}

/// EN: Why a request was refused outright (never held).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DenyReason {
    /// EN: Sender has no DOM grant.
    Dom,
    /// EN: Sender has no capture grant.
    Capture,
    /// EN: `remote-nav --off` on the receiver.
    RemoteNavOff,
    /// EN: Request type not in the generated table.
    UnknownType,
    /// EN: Malformed metadata (empty / oversized ids, bad clock).
    InvalidInput,
}

impl DenyReason {
    pub fn token(self) -> &'static str {
        match self {
            DenyReason::Dom => "dom",
            DenyReason::Capture => "capture",
            DenyReason::RemoteNavOff => "remote_nav_off",
            DenyReason::UnknownType => "unknown_type",
            DenyReason::InvalidInput => "invalid_input",
        }
    }

    /// EN: Stable detail token sent back to the sender.
    pub fn detail_token(self) -> &'static str {
        match self {
            DenyReason::Dom => "peer_grant_denied:dom",
            DenyReason::Capture => "peer_grant_denied:capture",
            DenyReason::RemoteNavOff => "remote_nav_disabled",
            DenyReason::UnknownType => "security_unknown_request",
            DenyReason::InvalidInput => "security_invalid_request",
        }
    }
}

/// EN: Decision for one inbound message.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Verdict {
    Allow,
    Hold,
    Deny(DenyReason),
}

/// EN: Policy class of a request type; `None` for unknown types and non-requests.
pub fn classify(command_type: &str) -> Option<PolicyClass> {
    for (t, class) in REQUEST_POLICY_TABLE {
        if *t == command_type {
            return Some(*class);
        }
    }
    None
}

fn is_pass_through(command_type: &str) -> bool {
    PASS_THROUGH_TYPES.contains(&command_type)
}

/// EN: Overlay-only ops that never hold (`policyPassive` in the wire manifest).
pub fn is_passive_op(command_type: &str, op_kind: Option<&str>) -> bool {
    let Some(op) = op_kind else {
        return false;
    };
    for (t, tag) in PASSIVE_OPS {
        if *t == command_type && *tag == op {
            return true;
        }
    }
    false
}

fn window_grant_active(state: &PolicyState, from: &str, now_ms: u64) -> bool {
    match state.window_grant(from) {
        Some(grant) => grant.is_active(now_ms),
        None => false,
    }
}

/// EN: Evaluate one inbound message. Responses / streams / broadcasts are not gated here.
/// JA: 受信メッセージを判定する。応答・ストリーム・ブロードキャストは対象外（Allow）。
pub fn evaluate(meta: &InboundMeta, state: &PolicyState, now_ms: u64) -> Verdict {
    if !is_valid_id(&meta.from) || meta.command_type.is_empty() || meta.command_type.len() > 64 {
        return Verdict::Deny(DenyReason::InvalidInput);
    }
    if is_pass_through(&meta.command_type) {
        return Verdict::Allow;
    }
    let Some(class) = classify(&meta.command_type) else {
        return Verdict::Deny(DenyReason::UnknownType);
    };
    match class {
        PolicyClass::Read | PolicyClass::Setup => Verdict::Allow,
        PolicyClass::Dom => {
            let granted = state.peer_grant(&meta.from).map(|g| g.dom).unwrap_or(false);
            if granted {
                Verdict::Allow
            } else {
                Verdict::Deny(DenyReason::Dom)
            }
        }
        PolicyClass::Capture => {
            let granted = state
                .peer_grant(&meta.from)
                .map(|g| g.capture)
                .unwrap_or(false);
            if granted {
                Verdict::Allow
            } else {
                Verdict::Deny(DenyReason::Capture)
            }
        }
        PolicyClass::Mutate => evaluate_mutate(meta, state, now_ms),
    }
}

fn evaluate_mutate(meta: &InboundMeta, state: &PolicyState, now_ms: u64) -> Verdict {
    if meta.command_type == "nav_control" && !state.remote_nav_accept {
        return Verdict::Deny(DenyReason::RemoteNavOff);
    }
    if is_passive_op(&meta.command_type, meta.op_kind.as_deref()) {
        return Verdict::Allow;
    }
    if meta.sender_kind == SenderKind::Browser && window_grant_active(state, &meta.from, now_ms) {
        return Verdict::Allow;
    }
    if prompt_session_grant_covers(meta, state) {
        return Verdict::Allow;
    }
    Verdict::Hold
}

/// EN: Whether this sender's prompt session grant lets this request skip the hold.
pub fn prompt_session_grant_covers(meta: &InboundMeta, state: &PolicyState) -> bool {
    if !state.prompt_session_grants.contains(&meta.from) {
        return false;
    }
    offers_prompt_session_grant(
        meta.sender_kind,
        &meta.command_type,
        meta.op_kind.as_deref(),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    fn meta(t: &str, kind: SenderKind) -> InboundMeta {
        InboundMeta {
            command_type: t.to_string(),
            from: "peer-a".to_string(),
            sender_kind: kind,
            op_kind: None,
        }
    }

    #[test]
    fn read_and_setup_allowed() {
        let s = PolicyState::default();
        assert_eq!(
            evaluate(&meta("ping", SenderKind::Cli), &s, 0),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("tabs_list", SenderKind::Unknown), &s, 0),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("snapshot_query", SenderKind::Cli), &s, 0),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("settings_apply", SenderKind::Cli), &s, 0),
            Verdict::Allow
        );
    }

    #[test]
    fn responses_pass_through() {
        let s = PolicyState::default();
        assert_eq!(
            evaluate(&meta("tabs_list_result", SenderKind::Cli), &s, 0),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("hold_notice", SenderKind::Cli), &s, 0),
            Verdict::Allow
        );
    }

    #[test]
    fn unknown_type_denied() {
        let s = PolicyState::default();
        assert_eq!(
            evaluate(&meta("evil_op", SenderKind::Browser), &s, 0),
            Verdict::Deny(DenyReason::UnknownType)
        );
    }

    #[test]
    fn invalid_from_denied() {
        let s = PolicyState::default();
        let mut m = meta("ping", SenderKind::Browser);
        m.from = String::new();
        assert_eq!(evaluate(&m, &s, 0), Verdict::Deny(DenyReason::InvalidInput));
    }

    #[test]
    fn dom_capture_need_grants() {
        let mut s = PolicyState::default();
        assert_eq!(
            evaluate(&meta("dom_list", SenderKind::Cli), &s, 0),
            Verdict::Deny(DenyReason::Dom)
        );
        assert_eq!(
            evaluate(&meta("tab_capture", SenderKind::Cli), &s, 0),
            Verdict::Deny(DenyReason::Capture)
        );
        s.peer_grants.push(PeerGrant {
            device_id: "peer-a".into(),
            dom: true,
            capture: false,
        });
        assert_eq!(
            evaluate(&meta("dom_list", SenderKind::Cli), &s, 0),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("tab_capture", SenderKind::Cli), &s, 0),
            Verdict::Deny(DenyReason::Capture)
        );
    }

    #[test]
    fn mutate_held_without_window_grant() {
        let s = PolicyState::default();
        for t in [
            "open_tabs",
            "tabs_ops",
            "bookmarks_import",
            "bookmarks_ops",
            "snapshot_ops",
        ] {
            assert_eq!(
                evaluate(&meta(t, SenderKind::Browser), &s, 0),
                Verdict::Hold,
                "{t}"
            );
        }
    }

    #[test]
    fn window_grant_only_for_browser() {
        let mut s = PolicyState::default();
        s.window_grants.push(WindowGrant {
            device_id: "peer-a".into(),
            expires_at_ms: Some(1_000),
        });
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Browser), &s, 500),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Browser), &s, 1_000),
            Verdict::Hold
        );
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Cli), &s, 500),
            Verdict::Hold
        );
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Unknown), &s, 500),
            Verdict::Hold
        );
    }

    #[test]
    fn grant_is_not_transitive() {
        let mut s = PolicyState::default();
        s.window_grants.push(WindowGrant {
            device_id: "peer-b".into(),
            expires_at_ms: None,
        });
        s.peer_grants.push(PeerGrant {
            device_id: "peer-b".into(),
            dom: true,
            capture: true,
        });
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Browser), &s, 0),
            Verdict::Hold
        );
        assert_eq!(
            evaluate(&meta("dom_list", SenderKind::Browser), &s, 0),
            Verdict::Deny(DenyReason::Dom)
        );
    }

    #[test]
    fn nav_control_rules() {
        let mut s = PolicyState::default();
        let mut m = meta("nav_control", SenderKind::Cli);
        m.op_kind = Some("move".into());
        assert_eq!(evaluate(&m, &s, 0), Verdict::Deny(DenyReason::RemoteNavOff));
        s.remote_nav_accept = true;
        assert_eq!(evaluate(&m, &s, 0), Verdict::Allow);
        for op in [
            "click",
            "click_path",
            "type_path",
            "key",
            "apply_typing",
            "clear_typing",
        ] {
            m.op_kind = Some(op.into());
            assert_eq!(evaluate(&m, &s, 0), Verdict::Hold, "{op}");
        }
        m.op_kind = None;
        assert_eq!(evaluate(&m, &s, 0), Verdict::Hold);
        m.op_kind = Some("future_op".into());
        assert_eq!(evaluate(&m, &s, 0), Verdict::Hold);
    }

    #[test]
    fn prompt_session_grant_covers_one_sender_and_safe_ops() {
        let s = PolicyState {
            prompt_session_grants: vec!["peer-a".to_string()],
            ..PolicyState::default()
        };
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Unknown), &s, 0),
            Verdict::Allow
        );
        assert_eq!(
            evaluate(&meta("open_tabs", SenderKind::Browser), &s, 0),
            Verdict::Hold
        );
        assert_eq!(
            evaluate(&meta("nav_control", SenderKind::Unknown), &s, 0),
            Verdict::Deny(DenyReason::RemoteNavOff)
        );
        assert_eq!(
            evaluate(&meta("dom_list", SenderKind::Unknown), &s, 0),
            Verdict::Deny(DenyReason::Dom)
        );
        let mut close = meta("tabs_ops", SenderKind::Unknown);
        close.op_kind = Some("close_tabs".to_string());
        assert_eq!(evaluate(&close, &s, 0), Verdict::Hold);
        let mut other = meta("open_tabs", SenderKind::Unknown);
        other.from = "peer-b".to_string();
        assert_eq!(evaluate(&other, &s, 0), Verdict::Hold);
        let read: PolicyState =
            serde_json::from_str(r#"{"promptSessionGrants":["peer-a"]}"#).expect("state");
        assert!(read.prompt_session_grants.is_empty());
    }

    #[test]
    fn passive_op_tag_does_not_leak_to_other_types() {
        let s = PolicyState::default();
        let mut m = meta("tabs_ops", SenderKind::Browser);
        m.op_kind = Some("move".into());
        assert_eq!(evaluate(&m, &s, 0), Verdict::Hold);
    }
}
