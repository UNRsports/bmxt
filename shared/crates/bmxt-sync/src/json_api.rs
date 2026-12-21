//! EN: JSON boundary for the WASM host (bmxt-core) and tests.
//! JA: WASM ホスト（bmxt-core）とテスト向けの JSON 境界。

use bmxt_vault::ops::VaultStorage;
use serde_json::Value;

use crate::dialogue::{
    invalid_input_step, sync_dialogue_step, SyncDialogueState, SyncDialogueStep,
};

/// EN: Largest state / event / storage JSON accepted (codes are at most 48 000 chars).
pub const SYNC_DIALOGUE_JSON_MAX_BYTES: usize = 1024 * 1024;

fn parse_inputs(
    state_json: &str,
    event_json: &str,
    storage_json: &str,
) -> Option<(
    SyncDialogueState,
    crate::dialogue::SyncDialogueEvent,
    VaultStorage,
)> {
    for raw in [state_json, event_json, storage_json] {
        if raw.len() > SYNC_DIALOGUE_JSON_MAX_BYTES {
            return None;
        }
    }
    let state = if state_json.trim().is_empty() {
        SyncDialogueState::default()
    } else {
        let value: Value = serde_json::from_str(state_json).ok()?;
        SyncDialogueState::from_value(&value)?
    };
    let event_value: Value = serde_json::from_str(event_json).ok()?;
    let event = crate::dialogue::SyncDialogueEvent::from_value(&event_value)?;
    let storage_value: Value = serde_json::from_str(storage_json).ok()?;
    let storage = VaultStorage::from_value(&storage_value)?;
    Some((state, event, storage))
}

fn to_json(step: &SyncDialogueStep) -> String {
    step.to_value().to_string()
}

/**
 * EN: `(state, event, storage)` JSON → `{ state, turn, call, effects }` JSON. Unreadable input ends
 *     the dialogue (failed).
 * JA: `(state, event, storage)` の JSON から `{ state, turn, call, effects }` の JSON を返す。
 *     読めない入力では対話を失敗で終える。
 */
pub fn sync_dialogue_json(state_json: &str, event_json: &str, storage_json: &str) -> String {
    let step = match parse_inputs(state_json, event_json, storage_json) {
        Some((state, event, storage)) => sync_dialogue_step(state, event, &storage),
        None => invalid_input_step(),
    };
    to_json(&step)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn garbage_ends_the_dialogue() {
        let out: Value = serde_json::from_str(&sync_dialogue_json("{", "{}", "{}")).unwrap();
        assert_eq!(out["turn"]["outcome"], "failed");
        assert_eq!(out["call"], Value::Null);
    }

    #[test]
    fn setup_starts_with_has_family() {
        let storage = r#"{"legacyMembership":false,"sessionAvailable":true}"#;
        let out: Value = serde_json::from_str(&sync_dialogue_json(
            "",
            r#"{"kind":"start","mode":"setup"}"#,
            storage,
        ))
        .unwrap();
        assert_eq!(out["call"]["call"], "has_family");
        assert_eq!(out["turn"], Value::Null);
        let state = out["state"].to_string();
        let next: Value = serde_json::from_str(&sync_dialogue_json(
            &state,
            r#"{"kind":"result","result":{"hasFamily":true}}"#,
            storage,
        ))
        .unwrap();
        assert_eq!(next["turn"]["outcome"], "continue");
        assert_eq!(next["turn"]["ask"]["choices"][2]["key"], "3");
    }
}
