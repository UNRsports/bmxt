//! EN: BMXT-WIRE/1 SyncBusCommand wire types. Source of truth: `shared/manifest/bmxt-sync-wire.json`
//!     (generated into `src/generated/wire.rs`); spec: `docs/spec/bmxt-wire.md`.
//! JA: BMXT-WIRE/1 のワイヤ型。正本は `shared/manifest/bmxt-sync-wire.json`（`src/generated/wire.rs` を生成）。

mod compat;
#[path = "generated/wire.rs"]
mod wire_gen;

pub use compat::{
    evaluate_compat, local_compat_advert, normalize_peer_capabilities, normalize_peer_features,
    CompatAdvert, CompatVerdict,
};
pub use wire_gen::*;

use thiserror::Error;

#[derive(Debug, Error)]
pub enum WireError {
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("message too large")]
    TooLarge,
    #[error("invalid bus command")]
    Invalid,
    /// EN: Well-formed message with a `type` this build does not know — receivers log and ignore.
    #[error("unknown bus command type: {0}")]
    UnknownType(String),
}

impl WireError {
    /// EN: True when the receiver should silently ignore (forward-compatible unknown type).
    pub fn is_unknown_type(&self) -> bool {
        matches!(self, WireError::UnknownType(_))
    }
}

impl SyncBusCommand {
    pub fn parse_text(text: &str) -> Result<Self, WireError> {
        if text.is_empty() || text.encode_utf16().count() > INBOUND_MESSAGE_MAX_CHARS {
            return Err(WireError::TooLarge);
        }
        let value: serde_json::Value = serde_json::from_str(text)?;
        let type_name = value
            .get("type")
            .and_then(|t| t.as_str())
            .ok_or(WireError::Invalid)?;
        if !SYNC_BUS_MESSAGE_TYPES.contains(&type_name) {
            return Err(WireError::UnknownType(type_name.to_string()));
        }
        let cmd: SyncBusCommand = serde_json::from_value(value)?;
        cmd.validate()?;
        Ok(cmd)
    }

    pub fn to_text(&self) -> Result<String, WireError> {
        self.validate()?;
        let text = serde_json::to_string(self)?;
        if text.len() > WIRE_SOFT_CAP_BYTES {
            return Err(WireError::TooLarge);
        }
        Ok(text)
    }

    /// EN: `nav_control_result` without the optional overlay detail fields.
    pub fn nav_control_result_basic(
        id: String,
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
    ) -> Self {
        SyncBusCommand::NavControlResult {
            id,
            reply_to,
            from,
            ok,
            detail,
            editable_focused: None,
            typing_multiline: None,
            initial_value: None,
            target_label: None,
            page_origin: None,
            activated_kind: None,
            activate_error: None,
            jump_match_count: None,
            jump_match_index: None,
            selected_path: None,
        }
    }

    /// EN: Manifest structural checks plus message-specific invariants not expressible in the manifest.
    pub fn validate(&self) -> Result<(), WireError> {
        self.validate_structure()?;
        if let SyncBusCommand::SettingsApply {
            setup_session_id,
            transfer_id,
            seq,
            total,
            data,
            ..
        } = self
        {
            if setup_session_id.is_empty() || transfer_id.is_empty() {
                return Err(WireError::Invalid);
            }
            if *total == 0 || *total > SETTINGS_APPLY_MAX_CHUNKS || *seq >= *total {
                return Err(WireError::Invalid);
            }
            if data.len() > SETTINGS_APPLY_CHUNK_CHARS {
                return Err(WireError::TooLarge);
            }
        }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn parse_ping_ack_fixtures() {
        let ping_raw = include_str!("../../../../_context/cli-peer/fixtures/ping.json");
        let ping = SyncBusCommand::parse_text(ping_raw.trim()).expect("ping");
        match &ping {
            SyncBusCommand::Ping { id, .. } => assert_eq!(id, "ping-fixture-001"),
            other => panic!("expected ping, got {other:?}"),
        }
        let round = ping.to_text().expect("to_text");
        let again = SyncBusCommand::parse_text(&round).expect("reparse");
        assert_eq!(ping, again);

        let ack_raw = include_str!("../../../../_context/cli-peer/fixtures/ack.json");
        let ack = SyncBusCommand::parse_text(ack_raw.trim()).expect("ack");
        match ack {
            SyncBusCommand::Ack { reply_to, .. } => {
                assert_eq!(reply_to, "ping-fixture-001");
            }
            other => panic!("expected ack, got {other:?}"),
        }
    }

    #[test]
    fn settings_apply_round_trip_and_bounds() {
        let raw = r#"{"type":"settings_apply","id":"a","from":"cli","setupSessionId":"s","transferId":"t","seq":0,"total":2,"data":"{}"}"#;
        let cmd = SyncBusCommand::parse_text(raw).expect("settings_apply");
        assert_eq!(SyncBusCommand::parse_text(&cmd.to_text().unwrap()).unwrap(), cmd);

        let bad_seq = raw.replace("\"seq\":0", "\"seq\":2");
        assert!(SyncBusCommand::parse_text(&bad_seq).is_err());
        let zero_total = raw.replace("\"total\":2", "\"total\":0");
        assert!(SyncBusCommand::parse_text(&zero_total).is_err());
        let no_session = raw.replace("\"setupSessionId\":\"s\"", "\"setupSessionId\":\"\"");
        assert!(SyncBusCommand::parse_text(&no_session).is_err());

        let result = r#"{"type":"settings_apply_result","id":"r","replyTo":"a","from":"ext","ok":true,"detail":null,"applied":true}"#;
        match SyncBusCommand::parse_text(result).expect("result") {
            SyncBusCommand::SettingsApplyResult { applied, .. } => assert!(applied),
            other => panic!("unexpected {other:?}"),
        }
    }

    #[test]
    fn unknown_type_is_distinguished() {
        let raw = r#"{"type":"future_thing","id":"x","from":"peer"}"#;
        let err = SyncBusCommand::parse_text(raw).unwrap_err();
        assert!(err.is_unknown_type());
    }

    #[test]
    fn empty_from_is_rejected() {
        let raw = r#"{"type":"ping","id":"x","from":"","at":1}"#;
        assert!(SyncBusCommand::parse_text(raw).is_err());
    }
}
