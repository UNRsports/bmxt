//! EN: Approval window rule (todo §36 / §38). A password opens approval for 5 or 15 minutes; only
//!     while it is active may BMXt-gate let a human grant new permissions. `bmxt-vault` delegates
//!     its session check here so the rule exists once.
//! JA: 承認の時間の規則（todo §36 / §38）。パスワードで 5 分か 15 分の承認を開き、その間だけ
//!     BMXt-gate は人が新しい許可を与えることを認める。`bmxt-vault` の判定もここに委ねる。

const MINUTE_MS: i64 = 60_000;

/// EN: Longest valid approval; a stored expiry further out than this is treated as tampered.
pub const APPROVAL_MAX_MS: i64 = 15 * MINUTE_MS;

/// EN: Active only while `now < expires <= now + 15 min` (a far-future expiry is rejected).
pub fn approval_active(expires_at_ms: Option<i64>, now_ms: i64) -> bool {
    let Some(expires) = expires_at_ms else {
        return false;
    };
    if expires <= now_ms {
        return false;
    }
    match now_ms.checked_add(APPROVAL_MAX_MS) {
        Some(limit) => expires <= limit,
        None => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_700_000_000_000;

    #[test]
    fn active_only_inside_the_window() {
        assert!(!approval_active(None, NOW));
        assert!(approval_active(Some(NOW + 5 * MINUTE_MS), NOW));
        assert!(approval_active(Some(NOW + APPROVAL_MAX_MS), NOW));
        assert!(!approval_active(Some(NOW), NOW));
        assert!(!approval_active(Some(NOW - 1), NOW));
        assert!(!approval_active(Some(NOW + APPROVAL_MAX_MS + 1), NOW));
        assert!(!approval_active(Some(i64::MAX), i64::MAX - 1));
    }
}
