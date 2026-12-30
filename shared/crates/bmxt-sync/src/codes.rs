//! EN: Reading invite / handshake codes from a prompt line or a ticket file (todo §37, §38.K).
//! JA: プロンプト行やチケットファイルから招待 · 握手のコードを読む（todo §37, §38.K）。

use bmxt_vault::ops::{scan_invite_token, InviteScan};
use serde_json::Value;

/// EN: Prefix of a Family-authenticated RTC handshake code.
pub const RTC_HANDSHAKE_PREFIX: &str = "bmxt-rtc1.";
/// EN: Accepted handshake code length (UTF-8 bytes; codes are ASCII).
pub const RTC_CODE_MIN_BYTES: usize = 16;
pub const RTC_CODE_MAX_BYTES: usize = 48_000;
/// EN: Largest invite / handshake ticket file body (UTF-8 bytes, after trimming).
pub const INVITE_FILE_MAX_BYTES: usize = 16_384;
pub const RTC_FILE_MAX_BYTES: usize = 64_000;

pub const FAMILY_INVITE_FILE_KIND: &str = "bmxt-family-invite";
pub const RTC_HANDSHAKE_FILE_KIND: &str = "bmxt-rtc-handshake";
const TICKET_FILE_VERSION: i64 = 1;

const CANCEL_WORDS: [&str; 8] = [
    "cancel",
    "abort",
    "n",
    "no",
    "q",
    "quit",
    "キャンセル",
    "中止",
];

/// EN: Handshake role named in a ticket file.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RtcRole {
    Offer,
    Answer,
}

impl RtcRole {
    pub fn as_str(self) -> &'static str {
        match self {
            RtcRole::Offer => "offer",
            RtcRole::Answer => "answer",
        }
    }

    fn from_value(value: &Value) -> Option<Self> {
        match value.as_str()? {
            "offer" => Some(RtcRole::Offer),
            "answer" => Some(RtcRole::Answer),
            _ => None,
        }
    }
}

/// EN: What a pasted line or a ticket file yielded.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum CodeRead {
    Value(String),
    Invalid,
    Legacy,
    Cancel,
    WrongRole(RtcRole),
}

/// EN: True for the words that end a setup step (`cancel`, `q`, `中止`, …).
pub fn is_setup_cancel(raw: &str) -> bool {
    let normalized = raw.trim().to_ascii_lowercase();
    CANCEL_WORDS.contains(&normalized.as_str())
}

fn compact(raw: &str) -> String {
    raw.chars().filter(|ch| !ch.is_whitespace()).collect()
}

/// EN: Bare `bmxt-rtc1.…` or a CLI line holding one (whitespace removed; first prefix wins).
pub fn extract_rtc_code(raw: &str) -> Option<String> {
    let compacted = compact(raw);
    let at = compacted.find(RTC_HANDSHAKE_PREFIX)?;
    let code = &compacted[at..];
    let len = code.len();
    if !(RTC_CODE_MIN_BYTES..=RTC_CODE_MAX_BYTES).contains(&len) {
        return None;
    }
    Some(code.to_string())
}

fn invite_read(raw: &str) -> CodeRead {
    match scan_invite_token(raw) {
        InviteScan::V2(code) => CodeRead::Value(code),
        InviteScan::Legacy => CodeRead::Legacy,
        InviteScan::Invalid => CodeRead::Invalid,
    }
}

/// EN: An invite pasted on the prompt line (bare token or a `sync -pair …` line).
pub fn read_invite_paste(raw: &str) -> CodeRead {
    if is_setup_cancel(raw) {
        return CodeRead::Cancel;
    }
    invite_read(raw)
}

/// EN: A handshake code pasted on the prompt line.
pub fn read_rtc_paste(raw: &str) -> CodeRead {
    if is_setup_cancel(raw) {
        return CodeRead::Cancel;
    }
    match extract_rtc_code(raw) {
        Some(code) => CodeRead::Value(code),
        None => CodeRead::Invalid,
    }
}

/// EN: The `{ v, kind, ... }` object of a ticket file, or None when the shape is wrong.
fn ticket_object<'a>(parsed: &'a Value, kind: &str) -> Option<&'a serde_json::Map<String, Value>> {
    let obj = parsed.as_object()?;
    if obj.get("v").and_then(Value::as_i64) != Some(TICKET_FILE_VERSION) {
        return None;
    }
    if obj.get("kind").and_then(Value::as_str) != Some(kind) {
        return None;
    }
    Some(obj)
}

/// EN: An invite ticket file (`bmxt-…-invite.json`) or a file holding a bare invite.
pub fn read_invite_file(text: &str) -> CodeRead {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() > INVITE_FILE_MAX_BYTES {
        return CodeRead::Invalid;
    }
    if !trimmed.starts_with('{') {
        return invite_read(trimmed);
    }
    let parsed: Value = match serde_json::from_str(trimmed) {
        Ok(value) => value,
        Err(_) => return CodeRead::Invalid,
    };
    let Some(obj) = ticket_object(&parsed, FAMILY_INVITE_FILE_KIND) else {
        return CodeRead::Invalid;
    };
    match obj.get("code").and_then(Value::as_str) {
        Some(code) => invite_read(code),
        None => CodeRead::Invalid,
    }
}

/// EN: A handshake ticket file; a structured file must name the `expected` role.
pub fn read_rtc_file(text: &str, expected: RtcRole) -> CodeRead {
    let trimmed = text.trim();
    if trimmed.is_empty() || trimmed.len() > RTC_FILE_MAX_BYTES {
        return CodeRead::Invalid;
    }
    if !trimmed.starts_with('{') {
        return match extract_rtc_code(trimmed) {
            Some(code) => CodeRead::Value(code),
            None => CodeRead::Invalid,
        };
    }
    let parsed: Value = match serde_json::from_str(trimmed) {
        Ok(value) => value,
        Err(_) => return CodeRead::Invalid,
    };
    let Some(obj) = ticket_object(&parsed, RTC_HANDSHAKE_FILE_KIND) else {
        return CodeRead::Invalid;
    };
    let Some(role) = obj.get("role").and_then(RtcRole::from_value) else {
        return CodeRead::Invalid;
    };
    let Some(code) = obj
        .get("code")
        .and_then(Value::as_str)
        .and_then(extract_rtc_code)
    else {
        return CodeRead::Invalid;
    };
    if role != expected {
        return CodeRead::WrongRole(role);
    }
    CodeRead::Value(code)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rejects_empty_and_oversized_handshake_files() {
        assert!(matches!(
            read_rtc_file("", RtcRole::Offer),
            CodeRead::Invalid
        ));
        let huge = "x".repeat(RTC_FILE_MAX_BYTES + 1);
        assert!(matches!(
            read_rtc_file(&huge, RtcRole::Answer),
            CodeRead::Invalid
        ));
    }

    #[test]
    fn paste_cancel_and_wrong_handshake_role() {
        assert!(matches!(read_rtc_paste("cancel"), CodeRead::Cancel));
        assert!(matches!(read_rtc_paste("not-a-code"), CodeRead::Invalid));
        let file = r#"{"v":1,"kind":"bmxt-rtc-handshake","role":"offer","code":"bmxt-rtc1.abcdef0123456789"}"#;
        assert!(matches!(
            read_rtc_file(file, RtcRole::Answer),
            CodeRead::WrongRole(RtcRole::Offer)
        ));
        assert!(matches!(read_invite_file(""), CodeRead::Invalid));
    }

    #[test]
    fn invite_files_and_bare_handshake_files_reject_bad_shapes() {
        assert!(matches!(read_invite_paste("cancel"), CodeRead::Cancel));
        assert!(matches!(
            read_invite_paste("not-an-invite"),
            CodeRead::Invalid
        ));
        let huge = "x".repeat(INVITE_FILE_MAX_BYTES + 1);
        assert!(matches!(read_invite_file(&huge), CodeRead::Invalid));
        assert!(matches!(read_invite_file("{"), CodeRead::Invalid));
        assert!(matches!(
            read_invite_file(r#"{"v":1,"kind":"other","code":"bmxt-inv2.abc"}"#),
            CodeRead::Invalid
        ));
        assert!(matches!(
            read_invite_file(r#"{"v":1,"kind":"bmxt-family-invite"}"#),
            CodeRead::Invalid
        ));
        assert!(matches!(
            read_rtc_file("bmxt-rtc1.short", RtcRole::Offer),
            CodeRead::Invalid
        ));
        assert!(matches!(
            read_rtc_file("bmxt-rtc1.abcdef0123456789", RtcRole::Offer),
            CodeRead::Value(_)
        ));
        assert!(matches!(
            read_rtc_file("{", RtcRole::Offer),
            CodeRead::Invalid
        ));
        assert!(matches!(
            read_rtc_file(
                r#"{"v":1,"kind":"bmxt-rtc-handshake","role":"sideways","code":"bmxt-rtc1.abcdef0123456789"}"#,
                RtcRole::Offer
            ),
            CodeRead::Invalid
        ));
        assert!(extract_rtc_code("bmxt-rtc1.short").is_none());
        assert!(RtcRole::from_value(&serde_json::json!("sideways")).is_none());
    }
}
