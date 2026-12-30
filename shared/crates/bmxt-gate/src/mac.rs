//! EN: Grant MAC helpers over `bmxt-vault` (same canonical forms and keys as before §38).
//! JA: `bmxt-vault` の MAC を使う補助（正規形と鍵は §38 以前と同じ）。

use serde_json::Value;

use bmxt_vault::json_api::{vault_grants_mac_json, vault_grants_verify};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    Peer,
    Window,
    Audit,
    Roster,
}

impl Scope {
    pub fn token(self) -> &'static str {
        match self {
            Scope::Peer => "peer",
            Scope::Window => "window",
            Scope::Audit => "audit",
            Scope::Roster => "roster",
        }
    }
}

const MAC_CHARS: usize = 43;

pub fn is_mac_text(value: &Value) -> bool {
    match value {
        Value::String(s) => {
            s.len() == MAC_CHARS
                && s.bytes()
                    .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
        }
        _ => false,
    }
}

/// EN: `None` when the key or the map is malformed.
pub fn mac_of(grants_key: &str, scope: Scope, map: &Value) -> Option<String> {
    let text = serde_json::to_string(map).ok()?;
    let reply: Value =
        serde_json::from_str(&vault_grants_mac_json(grants_key, scope.token(), &text)).ok()?;
    if reply.get("ok").and_then(Value::as_bool) != Some(true) {
        return None;
    }
    reply.get("mac").and_then(Value::as_str).map(str::to_string)
}

pub fn verify(grants_key: &str, scope: Scope, map: &Value, mac: Option<&Value>) -> bool {
    let Some(mac) = mac else {
        return false;
    };
    if !is_mac_text(mac) {
        return false;
    }
    let Some(mac_text) = mac.as_str() else {
        return false;
    };
    let Ok(text) = serde_json::to_string(map) else {
        return false;
    };
    vault_grants_verify(grants_key, scope.token(), &text, mac_text)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::{json, Value};

    #[test]
    fn mac_text_rejects_wrong_length_and_alphabet() {
        assert!(!is_mac_text(&json!("short")));
        assert!(!is_mac_text(&Value::String("+".repeat(43))));
        assert!(is_mac_text(&Value::String("A".repeat(43))));
        assert!(!verify("not-a-key", Scope::Peer, &json!({}), None));
        assert!(mac_of("not-a-key", Scope::Window, &json!({"a": 1})).is_none());
    }
}
