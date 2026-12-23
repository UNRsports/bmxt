//! EN: Validation of the optional sender-supplied `reason` shown on the hold prompt.
//! JA: 保留プロンプトに表示する任意の `reason` の検証。

use crate::generated::policy_table::SECURITY_REASON_MAX_BYTES;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReasonError {
    TooLong,
    ControlChar,
}

impl ReasonError {
    pub fn token(self) -> &'static str {
        match self {
            ReasonError::TooLong => "too_long",
            ReasonError::ControlChar => "control_char",
        }
    }
}

/// EN: Trim; empty → `Ok(None)`; reject over-long text and any control character
/// (newlines included, so the prompt stays one line and cannot fake extra UI rows).
pub fn normalize_reason(raw: &str) -> Result<Option<String>, ReasonError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    if trimmed.len() > SECURITY_REASON_MAX_BYTES {
        return Err(ReasonError::TooLong);
    }
    for c in trimmed.chars() {
        if c.is_control() || is_bidi_override(c) {
            return Err(ReasonError::ControlChar);
        }
    }
    Ok(Some(trimmed.to_string()))
}

/// EN: Bidirectional embedding / override / isolate controls (CVE-2021-42574 class).
fn is_bidi_override(c: char) -> bool {
    matches!(c, '\u{202A}'..='\u{202E}' | '\u{2066}'..='\u{2069}')
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules() {
        assert_eq!(normalize_reason("  "), Ok(None));
        assert_eq!(
            normalize_reason(" open docs "),
            Ok(Some("open docs".into()))
        );
        assert_eq!(normalize_reason("a\nb"), Err(ReasonError::ControlChar));
        assert_eq!(
            normalize_reason("a\u{202E}b"),
            Err(ReasonError::ControlChar)
        );
        let max = "あ".repeat(SECURITY_REASON_MAX_BYTES / 3);
        assert_eq!(max.len(), SECURITY_REASON_MAX_BYTES);
        assert!(normalize_reason(&max).is_ok());
        let long = format!("{max}a");
        assert_eq!(normalize_reason(&long), Err(ReasonError::TooLong));
        let ascii_max = "a".repeat(SECURITY_REASON_MAX_BYTES);
        assert!(normalize_reason(&ascii_max).is_ok());
    }
}
