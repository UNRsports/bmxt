//! EN: Time-limited mutate grants for browser senders.
//! JA: ブラウザ送信元向けの時間制限付き書き換え許可。

use serde::Deserialize;

use crate::policy::SenderKind;
use crate::DESTRUCTIVE_OPS;

/// EN: 15 minutes in milliseconds.
pub const GRANT_MIN15_MS: u64 = 15 * 60 * 1_000;
/// EN: 1 hour in milliseconds.
pub const GRANT_HOUR1_MS: u64 = 60 * 60 * 1_000;

/// EN: Duration options offered on the approval prompt.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrantDuration {
    Min15,
    Hour1,
    /// EN: Until the receiving browser session ends (host stores it in session storage).
    BrowserSession,
}

impl GrantDuration {
    /// EN: Closed token set shared with the TS host (`min15` / `hour1` / `browser_session`).
    pub fn from_token(token: &str) -> Option<GrantDuration> {
        match token {
            "min15" => Some(GrantDuration::Min15),
            "hour1" => Some(GrantDuration::Hour1),
            "browser_session" => Some(GrantDuration::BrowserSession),
            _ => None,
        }
    }

    /// EN: Absolute expiry for a grant created at `now_ms`; `None` = browser session.
    pub fn expires_at(self, now_ms: u64) -> Option<u64> {
        match self {
            GrantDuration::Min15 => Some(now_ms.saturating_add(GRANT_MIN15_MS)),
            GrantDuration::Hour1 => Some(now_ms.saturating_add(GRANT_HOUR1_MS)),
            GrantDuration::BrowserSession => None,
        }
    }
}

/// EN: One stored window grant.
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowGrant {
    pub device_id: String,
    /// EN: Exclusive expiry (ms since epoch); `None` = until browser session ends.
    #[serde(default)]
    pub expires_at_ms: Option<u64>,
}

impl WindowGrant {
    pub fn is_active(&self, now_ms: u64) -> bool {
        match self.expires_at_ms {
            Some(expires) => now_ms < expires,
            None => true,
        }
    }
}

/// EN: CLI / unknown senders never get a time-limited window option.
pub fn offers_window_grant(kind: SenderKind) -> bool {
    kind == SenderKind::Browser
}

/// EN: Token of the grant that lasts until the receiving prompt window closes (todo §49).
pub const PROMPT_SESSION_TOKEN: &str = "prompt_session";

/**
 * EN: Non-browser senders may receive a prompt session grant. Destructive ops are always approved
 *     one at a time, so they neither offer nor use it.
 * JA: ブラウザ以外の送信元はプロンプト窓のあいだの許可を受けられる。破壊的操作は常に一件ずつ承認する。
 */
pub fn offers_prompt_session_grant(
    kind: SenderKind,
    command_type: &str,
    op_kind: Option<&str>,
) -> bool {
    kind != SenderKind::Browser && is_prompt_session_op(command_type, op_kind)
}

/// EN: Whether a prompt session grant may cover this request.
pub fn is_prompt_session_op(command_type: &str, op_kind: Option<&str>) -> bool {
    for (t, tag) in DESTRUCTIVE_OPS {
        if *t != command_type {
            continue;
        }
        match op_kind {
            // EN: A request of a type that has destructive ops must name its op (fail closed).
            None => return false,
            Some(op) if op == *tag => return false,
            Some(_) => {}
        }
    }
    true
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn expiry_math() {
        assert_eq!(
            GrantDuration::Min15.expires_at(1_000),
            Some(1_000 + GRANT_MIN15_MS)
        );
        assert_eq!(GrantDuration::Hour1.expires_at(0), Some(GRANT_HOUR1_MS));
        assert_eq!(GrantDuration::BrowserSession.expires_at(5), None);
        assert_eq!(GrantDuration::Hour1.expires_at(u64::MAX), Some(u64::MAX));
    }

    #[test]
    fn active_window() {
        let g = WindowGrant {
            device_id: "a".into(),
            expires_at_ms: Some(10),
        };
        assert!(g.is_active(9));
        assert!(!g.is_active(10));
        assert!(WindowGrant {
            device_id: "a".into(),
            expires_at_ms: None
        }
        .is_active(u64::MAX));
        assert_eq!(
            GrantDuration::from_token("hour1"),
            Some(GrantDuration::Hour1)
        );
        assert_eq!(GrantDuration::from_token("forever"), None);
    }

    #[test]
    fn only_browser_offered() {
        assert!(offers_window_grant(SenderKind::Browser));
        assert!(!offers_window_grant(SenderKind::Cli));
        assert!(!offers_window_grant(SenderKind::Unknown));
    }

    #[test]
    fn prompt_session_offered_to_non_browsers_only() {
        assert!(offers_prompt_session_grant(
            SenderKind::Cli,
            "open_tabs",
            None
        ));
        assert!(offers_prompt_session_grant(
            SenderKind::Unknown,
            "nav_control",
            Some("click_path")
        ));
        assert!(!offers_prompt_session_grant(
            SenderKind::Browser,
            "open_tabs",
            None
        ));
        assert_eq!(GrantDuration::from_token(PROMPT_SESSION_TOKEN), None);
    }

    #[test]
    fn prompt_session_never_covers_destructive_ops() {
        for (t, tag) in DESTRUCTIVE_OPS {
            assert!(!offers_prompt_session_grant(
                SenderKind::Unknown,
                t,
                Some(tag)
            ));
            assert!(!is_prompt_session_op(t, None));
        }
    }
}
