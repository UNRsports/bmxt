//! EN: Carries the optional agent-supplied `reason` from the door / hub RPC entry down to the
//! bus send of a mutate request, scoped to one request future (no global mutable state).
//! JA: door / hub RPC の入口から mutate 送信まで、任意の `reason` を 1 リクエストの
//! future に限定して運ぶ（グローバルな可変状態は使わない）。

use std::future::Future;

use bmxt_security::normalize_reason;

tokio::task_local! {
    static MUTATE_REASON: Option<String>;
}

/// EN: Validate `raw` with the shared Rust rules. `Err` carries the i18n-free error token.
pub fn validated_reason(raw: Option<&str>) -> Result<Option<String>, &'static str> {
    let Some(text) = raw else {
        return Ok(None);
    };
    match normalize_reason(text) {
        Ok(v) => Ok(v),
        Err(bmxt_security::ReasonError::TooLong) => Err("too_long"),
        Err(bmxt_security::ReasonError::ControlChar) => Err("control_char"),
    }
}

/// EN: Run `fut` with `reason` visible to [`current_reason`]. Callers validate first.
pub async fn with_reason<F, T>(reason: Option<String>, fut: F) -> T
where
    F: Future<Output = T>,
{
    MUTATE_REASON.scope(reason, fut).await
}

/// EN: Reason for the mutate request being built on this task, if any.
pub fn current_reason() -> Option<String> {
    MUTATE_REASON.try_with(|r| r.clone()).ok().flatten()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn scoped_reason_is_visible_only_inside() {
        assert_eq!(current_reason(), None);
        let inner = with_reason(Some("open docs".into()), async { current_reason() }).await;
        assert_eq!(inner.as_deref(), Some("open docs"));
        assert_eq!(current_reason(), None);
    }

    #[test]
    fn validation_uses_shared_rules() {
        assert_eq!(validated_reason(None), Ok(None));
        assert_eq!(validated_reason(Some("  ")), Ok(None));
        assert_eq!(validated_reason(Some("a\nb")), Err("control_char"));
        let over = "x".repeat(bmxt_security::SECURITY_REASON_MAX_BYTES + 1);
        assert_eq!(validated_reason(Some(&over)), Err("too_long"));
        let kana_over = "あ".repeat(bmxt_security::SECURITY_REASON_MAX_BYTES / 3 + 1);
        assert_eq!(validated_reason(Some(&kana_over)), Err("too_long"));
    }
}
