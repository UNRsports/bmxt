//! EN: BMXT-WIRE/2 SyncBusCommand wire types. Source of truth: `shared/manifest/bmxt-sync-wire.json`
//!     (generated into `src/generated/wire.rs`); spec: `docs/spec/bmxt-wire.md`.
//! JA: BMXT-WIRE/2 のワイヤ型。正本は `shared/manifest/bmxt-sync-wire.json`（`src/generated/wire.rs` を生成）。

mod compat;
#[path = "generated/wire.rs"]
#[rustfmt::skip]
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
        if text.is_empty() || text.len() > INBOUND_MESSAGE_MAX_BYTES {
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
        match self {
            SyncBusCommand::SettingsApply {
                setup_session_id,
                transfer_id,
                seq,
                total,
                data,
                ..
            } => {
                if setup_session_id.is_empty() || transfer_id.is_empty() {
                    return Err(WireError::Invalid);
                }
                settings_apply_chunk_check(*seq, *total, data.len())?;
            }
            SyncBusCommand::StorageBridgePut {
                browser,
                transfer_id,
                rel_path,
                seq,
                total,
                data,
                ..
            } => {
                storage_bridge_browser_check(browser)?;
                if transfer_id.is_empty() || rel_path.is_empty() {
                    return Err(WireError::Invalid);
                }
                settings_apply_chunk_check(*seq, *total, data.len())?;
            }
            SyncBusCommand::StorageBridgeGet {
                browser, rel_path, ..
            } => {
                storage_bridge_browser_check(browser)?;
                if rel_path.is_empty() {
                    return Err(WireError::Invalid);
                }
            }
            SyncBusCommand::StorageBridgeList { browser, .. } => {
                storage_bridge_browser_check(browser)?;
            }
            SyncBusCommand::SnapshotFileStage {
                browser,
                transfer_id,
                file_name,
                seq,
                total,
                data,
                ..
            } => {
                storage_bridge_browser_check(browser)?;
                if transfer_id.is_empty() || file_name.is_empty() || file_name.contains('/') {
                    return Err(WireError::Invalid);
                }
                settings_apply_chunk_check(*seq, *total, data.len())?;
            }
            SyncBusCommand::SnapshotFileOpen {
                browser,
                store,
                path,
                ..
            } => {
                storage_bridge_browser_check(browser)?;
                if store != "internal" && store != "bridge" {
                    return Err(WireError::Invalid);
                }
                if path.is_empty() {
                    return Err(WireError::Invalid);
                }
            }
            SyncBusCommand::StorageBridgeGetResult { total, .. } => {
                if *total > SETTINGS_APPLY_MAX_CHUNKS {
                    return Err(WireError::Invalid);
                }
            }
            SyncBusCommand::StorageBridgeGetChunk { seq, data, .. } => {
                if *seq >= SETTINGS_APPLY_MAX_CHUNKS {
                    return Err(WireError::Invalid);
                }
                if data.len() > SETTINGS_APPLY_CHUNK_BYTES {
                    return Err(WireError::TooLarge);
                }
            }
            SyncBusCommand::StorageBridgeListResult { files, .. } => {
                for file in files {
                    if file.is_empty() || file.len() > 192 {
                        return Err(WireError::Invalid);
                    }
                }
            }
            _ => {}
        }
        Ok(())
    }
}

fn storage_bridge_browser_check(browser: &str) -> Result<(), WireError> {
    if browser == "chrome" || browser == "brave" || browser == "firefox" {
        Ok(())
    } else {
        Err(WireError::Invalid)
    }
}

/**
 * EN: `settings_apply` chunk bounds (spec §8): `0 < total ≤ SETTINGS_APPLY_MAX_CHUNKS`,
 *     `seq < total`, data at most `SETTINGS_APPLY_CHUNK_BYTES` UTF-8 bytes (spec §3).
 *     `data_len` is the UTF-8 byte length (`str::len`).
 * JA: `settings_apply` の分割の境界（仕様 §8）。data は UTF-8 で `SETTINGS_APPLY_CHUNK_BYTES`
 *     バイト以下（仕様 §3）。`data_len` は UTF-8 のバイト数（`str::len`）。
 */
pub fn settings_apply_chunk_check(seq: u32, total: u32, data_len: usize) -> Result<(), WireError> {
    if total == 0 || total > SETTINGS_APPLY_MAX_CHUNKS || seq >= total {
        return Err(WireError::Invalid);
    }
    if data_len > SETTINGS_APPLY_CHUNK_BYTES {
        return Err(WireError::TooLarge);
    }
    Ok(())
}

/// EN: Properties shared by the Kani proofs and the unit tests (todo §39.D).
/// JA: Kani の証明と単体テストが共有する性質（todo §39.D）。
#[cfg(any(kani, test))]
fn assert_chunk_check_properties(seq: u32, total: u32, data_len: usize) {
    let verdict = settings_apply_chunk_check(seq, total, data_len);
    if verdict.is_ok() {
        assert!(total >= 1 && total <= SETTINGS_APPLY_MAX_CHUNKS);
        assert!(seq < total);
        assert!(data_len <= SETTINGS_APPLY_CHUNK_BYTES);
        let index = usize::try_from(seq).expect("u32 fits usize");
        let offset = index.checked_mul(SETTINGS_APPLY_CHUNK_BYTES);
        assert!(offset.is_some(), "the chunk offset never overflows");
        let end = offset.and_then(|o| o.checked_add(data_len));
        assert!(end.is_some(), "the chunk end never overflows");
    } else {
        let in_range = total >= 1 && total <= SETTINGS_APPLY_MAX_CHUNKS && seq < total;
        assert!(!in_range || data_len > SETTINGS_APPLY_CHUNK_BYTES);
    }
}

#[cfg(kani)]
mod proofs {
    #[kani::proof]
    fn settings_apply_chunk_check_is_exact_and_overflow_free() {
        let seq: u32 = kani::any();
        let total: u32 = kani::any();
        let data_len: usize = kani::any();
        super::assert_chunk_check_properties(seq, total, data_len);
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
        assert_eq!(
            SyncBusCommand::parse_text(&cmd.to_text().unwrap()).unwrap(),
            cmd
        );

        let bad_seq = raw.replace("\"seq\":0", "\"seq\":2");
        assert!(SyncBusCommand::parse_text(&bad_seq).is_err());
        let zero_total = raw.replace("\"total\":2", "\"total\":0");
        assert!(SyncBusCommand::parse_text(&zero_total).is_err());
        let no_session = raw.replace("\"setupSessionId\":\"s\"", "\"setupSessionId\":\"\"");
        assert!(SyncBusCommand::parse_text(&no_session).is_err());

        let cap_text = "日".repeat(SETTINGS_APPLY_CHUNK_BYTES / 3);
        assert_eq!(cap_text.len(), SETTINGS_APPLY_CHUNK_BYTES);
        let at_cap = raw.replace("\"data\":\"{}\"", &format!("\"data\":\"{cap_text}\""));
        assert!(
            SyncBusCommand::parse_text(&at_cap).is_ok(),
            "the cap counts UTF-8 bytes"
        );
        let over_cap = raw.replace("\"data\":\"{}\"", &format!("\"data\":\"{cap_text}x\""));
        assert!(matches!(
            SyncBusCommand::parse_text(&over_cap),
            Err(WireError::TooLarge)
        ));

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

    #[test]
    fn chunk_check_properties_hold_on_the_edges() {
        let seqs = [0, 1, 98, 99, 100, 101, u32::MAX];
        let totals = [0, 1, 2, 99, 100, 101, u32::MAX];
        let lens = [
            0,
            1,
            SETTINGS_APPLY_CHUNK_BYTES - 1,
            SETTINGS_APPLY_CHUNK_BYTES,
            SETTINGS_APPLY_CHUNK_BYTES + 1,
            usize::MAX,
        ];
        for seq in seqs {
            for total in totals {
                for len in lens {
                    assert_chunk_check_properties(seq, total, len);
                }
            }
        }
        assert!(settings_apply_chunk_check(99, 100, SETTINGS_APPLY_CHUNK_BYTES).is_ok());
        assert!(settings_apply_chunk_check(100, 100, 0).is_err());
    }
}
