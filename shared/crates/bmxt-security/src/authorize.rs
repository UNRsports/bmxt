//! EN: BMXt-gate authorization of human actions that change permissions (todo §38). Granting
//!     (approve a held request, give a time-limited window, `sync -allow`) needs an open key and
//!     active approval; reducing permissions (deny a held request, `sync -deny`) is always allowed.
//! JA: 権限を変える人の操作の BMXt-gate 判定（todo §38）。与える操作（保留の承認 · 期限付き許可 ·
//!     `sync -allow`）は鍵がオープンで承認中のときだけ。減らす操作（保留の拒否 · `sync -deny`）は常に可。

use crate::approval::approval_active;

/// EN: Closed set of permission-changing actions.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GateAction {
    /// EN: Run one held request.
    ApproveHold,
    /// EN: Run a held request and allow the sender for a limited time.
    GrantWindow,
    /// EN: `sync -allow` (DOM / capture read grant for a peer).
    PeerAllow,
    /// EN: Refuse a held request.
    DenyHold,
    /// EN: `sync -deny` (revoke a peer grant).
    PeerDeny,
}

impl GateAction {
    pub fn from_token(token: &str) -> Option<Self> {
        match token {
            "approve_hold" => Some(Self::ApproveHold),
            "grant_window" => Some(Self::GrantWindow),
            "peer_allow" => Some(Self::PeerAllow),
            "deny_hold" => Some(Self::DenyHold),
            "peer_deny" => Some(Self::PeerDeny),
            _ => None,
        }
    }

    pub fn token(self) -> &'static str {
        match self {
            Self::ApproveHold => "approve_hold",
            Self::GrantWindow => "grant_window",
            Self::PeerAllow => "peer_allow",
            Self::DenyHold => "deny_hold",
            Self::PeerDeny => "peer_deny",
        }
    }

    /// EN: True when the action adds a permission (needs approval).
    pub fn grants(self) -> bool {
        matches!(
            self,
            Self::ApproveHold | Self::GrantWindow | Self::PeerAllow
        )
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthorizeDenyReason {
    /// EN: The key is locked (no vault keys in this browser session).
    KeyLocked,
    /// EN: No active approval (`password -session 5|15`).
    ApprovalRequired,
    /// EN: Unknown action or malformed input.
    InvalidInput,
}

impl AuthorizeDenyReason {
    pub fn token(self) -> &'static str {
        match self {
            Self::KeyLocked => "key_locked",
            Self::ApprovalRequired => "approval_required",
            Self::InvalidInput => "invalid_input",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuthorizeVerdict {
    Allow,
    Deny(AuthorizeDenyReason),
}

/// EN: State BMXt-gate needs to authorize an action (collected by the host, decided here).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct ApprovalState {
    pub key_open: bool,
    pub approval_expires_at_ms: Option<i64>,
}

pub fn authorize(action: GateAction, state: ApprovalState, now_ms: i64) -> AuthorizeVerdict {
    if !action.grants() {
        return AuthorizeVerdict::Allow;
    }
    if !state.key_open {
        return AuthorizeVerdict::Deny(AuthorizeDenyReason::KeyLocked);
    }
    if !approval_active(state.approval_expires_at_ms, now_ms) {
        return AuthorizeVerdict::Deny(AuthorizeDenyReason::ApprovalRequired);
    }
    AuthorizeVerdict::Allow
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_700_000_000_000;

    fn open(expires: Option<i64>) -> ApprovalState {
        ApprovalState {
            key_open: true,
            approval_expires_at_ms: expires,
        }
    }

    #[test]
    fn granting_needs_open_key_and_active_approval() {
        for action in [
            GateAction::ApproveHold,
            GateAction::GrantWindow,
            GateAction::PeerAllow,
        ] {
            assert_eq!(
                authorize(action, open(Some(NOW + 60_000)), NOW),
                AuthorizeVerdict::Allow
            );
            assert_eq!(
                authorize(action, open(None), NOW),
                AuthorizeVerdict::Deny(AuthorizeDenyReason::ApprovalRequired)
            );
            assert_eq!(
                authorize(action, open(Some(NOW)), NOW),
                AuthorizeVerdict::Deny(AuthorizeDenyReason::ApprovalRequired)
            );
            let locked = ApprovalState {
                key_open: false,
                approval_expires_at_ms: Some(NOW + 60_000),
            };
            assert_eq!(
                authorize(action, locked, NOW),
                AuthorizeVerdict::Deny(AuthorizeDenyReason::KeyLocked)
            );
        }
    }

    #[test]
    fn reducing_is_always_allowed() {
        let locked = ApprovalState {
            key_open: false,
            approval_expires_at_ms: None,
        };
        for action in [GateAction::DenyHold, GateAction::PeerDeny] {
            assert_eq!(authorize(action, locked, NOW), AuthorizeVerdict::Allow);
        }
    }

    #[test]
    fn tokens_round_trip() {
        for action in [
            GateAction::ApproveHold,
            GateAction::GrantWindow,
            GateAction::PeerAllow,
            GateAction::DenyHold,
            GateAction::PeerDeny,
        ] {
            assert_eq!(GateAction::from_token(action.token()), Some(action));
        }
        assert_eq!(GateAction::from_token("APPROVE_HOLD"), None);
    }
}
