//! EN: sudo-style approval session: a password opens a 5- or 15-minute window in which held
//!     requests are approved by click alone. Outside it, approving needs the password again.
//! JA: sudo 式の承認セッション。パスワードで 5 分か 15 分の時間を開き、その間はクリックだけで
//!     承認できる。時間外は再びパスワードが要る。

/// EN: The only offered lengths, in minutes.
pub const APPROVAL_SESSION_MINUTES: [u32; 2] = [5, 15];
const MINUTE_MS: i64 = 60_000;
/// EN: Longest valid session; a stored expiry further out than this is treated as tampered.
pub const APPROVAL_SESSION_MAX_MS: i64 = bmxt_security::APPROVAL_MAX_MS;

/// EN: Expiry for a new session; `None` for any other length or an unusable clock.
pub fn approval_session_expiry(minutes: u32, now_ms: i64) -> Option<i64> {
    if !APPROVAL_SESSION_MINUTES.contains(&minutes) || now_ms <= 0 {
        return None;
    }
    now_ms.checked_add(i64::from(minutes).checked_mul(MINUTE_MS)?)
}

/// EN: Active only while `now < expires <= now + 15 min`; the rule lives in BMXt-gate
///     (`bmxt_security::approval_active`) so status and authorization never disagree.
pub fn approval_session_active(expires_at_ms: Option<i64>, now_ms: i64) -> bool {
    bmxt_security::approval_active(expires_at_ms, now_ms)
}

/// EN: Remaining milliseconds (0 when inactive).
pub fn approval_session_remaining_ms(expires_at_ms: Option<i64>, now_ms: i64) -> i64 {
    if !approval_session_active(expires_at_ms, now_ms) {
        return 0;
    }
    expires_at_ms.unwrap_or(now_ms) - now_ms
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_700_000_000_000;

    #[test]
    fn only_five_or_fifteen_minutes() {
        assert_eq!(approval_session_expiry(5, NOW), Some(NOW + 5 * MINUTE_MS));
        assert_eq!(approval_session_expiry(15, NOW), Some(NOW + 15 * MINUTE_MS));
        assert_eq!(approval_session_expiry(60, NOW), None);
        assert_eq!(approval_session_expiry(0, NOW), None);
        assert_eq!(approval_session_expiry(5, 0), None);
    }

    #[test]
    fn active_window_and_far_future_rejection() {
        let exp = approval_session_expiry(5, NOW);
        assert!(approval_session_active(exp, NOW));
        assert!(approval_session_active(exp, NOW + 5 * MINUTE_MS - 1));
        assert!(!approval_session_active(exp, NOW + 5 * MINUTE_MS));
        assert!(!approval_session_active(None, NOW));
        assert!(!approval_session_active(
            Some(NOW + APPROVAL_SESSION_MAX_MS + 1),
            NOW
        ));
        assert!(!approval_session_active(
            Some(i64::MAX),
            i64::MAX - 1 - APPROVAL_SESSION_MAX_MS + 2
        ));
        assert_eq!(
            approval_session_remaining_ms(exp, NOW + 1_000),
            5 * MINUTE_MS - 1_000
        );
        assert_eq!(approval_session_remaining_ms(exp, NOW + 10 * MINUTE_MS), 0);
    }
}
