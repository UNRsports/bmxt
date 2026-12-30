//! EN: JSON-string wrappers for the WASM host. Malformed input never produces a `run` effect.
//! JA: WASM ホスト向けの JSON 文字列ラッパー。不正な入力から `run` 効果は出ない。

use serde::Serialize;
use serde_json::{json, Value};

pub use bmxt_vault::clock::now_from_js;
use bmxt_vault::storage_state::vault_storage_state;

use crate::effect::Effect;
use crate::gate::{abandon_sessions, ends_sessions, step, GateEvent, GateState};
use crate::hold_prompt::{prompt_candidates, prompt_step, PromptContext, PromptEvent, PromptState};
use crate::ids::IdSource;
use crate::messages::{failure_reply, Envelope, IDEMPOTENCY_BUSY_DETAIL};
use crate::ops::{peer_grant_command, rekey, roster_seal, view, window_grant_revoke};
use crate::roster::roster_upsert;
use crate::snapshot::Snapshot;
use bmxt_security::is_valid_id;

fn parse_snapshot(snapshot_json: &str) -> Option<Snapshot> {
    serde_json::from_str(snapshot_json).ok()
}

fn optional_value(raw: &str) -> Option<Value> {
    if raw.is_empty() {
        return None;
    }
    Some(serde_json::from_str(raw).unwrap_or(Value::Null))
}

#[derive(Serialize)]
struct StepOut<'a> {
    state: String,
    effects: &'a [Effect],
    accepted: Option<bool>,
}

fn step_out(state: &GateState, effects: &[Effect], accepted: Option<bool>) -> String {
    let state_text = serde_json::to_string(state).unwrap_or_else(|_| "{}".to_string());
    serde_json::to_string(&StepOut {
        state: state_text,
        effects,
        accepted,
    })
    .unwrap_or_else(|_| r#"{"state":"{}","effects":[],"accepted":null}"#.to_string())
}

/**
 * EN: `state_json` = the opaque state from the previous step (`""` = fresh). `snapshot_json`
 *     = `""` when the host has not read storage for this event. Output:
 *     `{"state": string, "effects": [...], "accepted": bool|null}`.
 * JA: `state_json` は前回の不透明な状態（`""` は初期状態）。`snapshot_json` はこの出来事のために
 *     保存値を読んでいなければ `""`。
 */
pub fn gate_step_json(
    state_json: &str,
    event_json: &str,
    snapshot_json: &str,
    entropy_b64: &str,
    now_ms: f64,
) -> String {
    let mut state: GateState = if state_json.is_empty() {
        GateState::default()
    } else {
        serde_json::from_str(state_json).unwrap_or_default()
    };
    let Some(now) = now_from_js(now_ms) else {
        return step_out(&state, &[], None);
    };
    let Ok(event) = serde_json::from_str::<GateEvent>(event_json) else {
        return step_out(&state, &[], None);
    };
    let snapshot = if snapshot_json.is_empty() {
        None
    } else {
        match parse_snapshot(snapshot_json) {
            Some(s) => Some(s),
            None if ends_sessions(&event) => {
                let result = abandon_sessions(&mut state);
                return step_out(&state, &result.effects, None);
            }
            None => return step_out(&state, &[], None),
        }
    };
    let ids = IdSource::from_b64(entropy_b64);
    if ids.is_none() && snapshot.is_some() && ends_sessions(&event) {
        let result = abandon_sessions(&mut state);
        return step_out(&state, &result.effects, None);
    }
    let result = step(&mut state, event, snapshot.as_ref(), ids, now);
    step_out(&state, &result.effects, result.accepted)
}

fn effects_out(effects: &[Effect], extra: Option<(&str, Value)>) -> String {
    let mut out = json!({ "ok": true, "effects": effects });
    if let Some((key, value)) = extra {
        out[key] = value;
    }
    out.to_string()
}

const FAILED: &str = r#"{"ok":false,"effects":[]}"#;

/// EN: `{"ok":true,"view":{...},"effects":[...]}`.
pub fn gate_view_json(snapshot_json: &str, now_ms: f64) -> String {
    let (Some(snapshot), Some(now)) = (parse_snapshot(snapshot_json), now_from_js(now_ms)) else {
        return FAILED.to_string();
    };
    let (out, effects) = view(&snapshot, now);
    effects_out(&effects, Some(("view", out)))
}

/// EN: `{"ok":true,"result":{"status":...},"effects":[...]}`.
pub fn gate_peer_grant_json(
    snapshot_json: &str,
    device_id: &str,
    action: &str,
    kinds: &str,
    now_ms: f64,
) -> String {
    let (Some(snapshot), Some(now)) = (parse_snapshot(snapshot_json), now_from_js(now_ms)) else {
        return FAILED.to_string();
    };
    let (result, effects) = peer_grant_command(&snapshot, device_id, action, kinds, now);
    effects_out(&effects, Some(("result", result)))
}

pub fn gate_window_revoke_json(snapshot_json: &str, device_id: &str, now_ms: f64) -> String {
    let (Some(snapshot), Some(now)) = (parse_snapshot(snapshot_json), now_from_js(now_ms)) else {
        return FAILED.to_string();
    };
    effects_out(&window_grant_revoke(&snapshot, device_id, now), None)
}

pub fn gate_roster_seal_json(snapshot_json: &str, doc_json: &str, now_ms: f64) -> String {
    let (Some(snapshot), Some(now)) = (parse_snapshot(snapshot_json), now_from_js(now_ms)) else {
        return FAILED.to_string();
    };
    let Ok(doc) = serde_json::from_str::<Value>(doc_json) else {
        return FAILED.to_string();
    };
    effects_out(&roster_seal(&snapshot, &doc, now), None)
}

/**
 * EN: Merge one member into the stored roster (see `roster::roster_upsert`).
 *     `{"ok":true,"result":{"status":"done"|"invalid"|"full"},"effects":[...]}`.
 * JA: 保存済みの名簿へ 1 台を結合する（`roster::roster_upsert`）。
 */
pub fn gate_roster_upsert_json(
    snapshot_json: &str,
    self_json: &str,
    member_json: &str,
    now_ms: f64,
) -> String {
    let (Some(snapshot), Some(now)) = (parse_snapshot(snapshot_json), now_from_js(now_ms)) else {
        return FAILED.to_string();
    };
    let (Ok(self_device), Ok(member)) = (
        serde_json::from_str::<Value>(self_json),
        serde_json::from_str::<Value>(member_json),
    ) else {
        return FAILED.to_string();
    };
    let (status, effects) = roster_upsert(&snapshot, &self_device, &member, now);
    effects_out(
        &effects,
        Some(("result", json!({ "status": status.token() }))),
    )
}

pub fn gate_rekey_json(
    snapshot_json: &str,
    previous_key: &str,
    next_key: &str,
    now_ms: f64,
) -> String {
    let (Some(snapshot), Some(now)) = (parse_snapshot(snapshot_json), now_from_js(now_ms)) else {
        return FAILED.to_string();
    };
    effects_out(&rekey(&snapshot, previous_key, next_key, now), None)
}

/**
 * EN: One step of the approval picker prompt (`hold_prompt::prompt_step`). `state_json` = the
 *     opaque state from the previous step (`""` = fresh). Output:
 *     `{"ok":true,"state":string,"turn":{"lines":[...],"ask":key,"action":null|{...}}}`;
 *     malformed input gives `{"ok":false}` (no action).
 * JA: 承認 picker プロンプトの 1 手。不正な入力は `{"ok":false}`（操作なし）。
 */
pub fn hold_prompt_step_json(
    state_json: &str,
    event_json: &str,
    context_json: &str,
    now_ms: f64,
) -> String {
    const PROMPT_FAILED: &str = r#"{"ok":false}"#;
    let mut state = if state_json.is_empty() {
        PromptState::default()
    } else {
        let parsed = serde_json::from_str::<Value>(state_json)
            .ok()
            .and_then(|value| PromptState::from_value(&value));
        match parsed {
            Some(state) => state,
            None => return PROMPT_FAILED.to_string(),
        }
    };
    let Some(now) = now_from_js(now_ms) else {
        return PROMPT_FAILED.to_string();
    };
    let event = serde_json::from_str::<Value>(event_json)
        .ok()
        .and_then(|value| PromptEvent::from_value(&value));
    let Some(event) = event else {
        return PROMPT_FAILED.to_string();
    };
    let context = serde_json::from_str::<Value>(context_json)
        .ok()
        .and_then(|value| PromptContext::from_value(&value, now));
    let Some(context) = context else {
        return PROMPT_FAILED.to_string();
    };
    let turn = prompt_step(&mut state, event, &context);
    json!({ "ok": true, "state": state.to_value().to_string(), "turn": turn.to_value() })
        .to_string()
}

/**
 * EN: Candidate menu of the approval picker prompt for a state (`""` = fresh). Output:
 *     `{"ok":true,"candidates":[{"token":string,"help":key}]}`; a malformed state gives
 *     `{"ok":false}` (the host shows no candidates).
 * JA: 承認 picker プロンプトの候補メニュー。不正な状態は `{"ok":false}`（候補なし）。
 */
pub fn hold_prompt_candidates_json(state_json: &str) -> String {
    let state = if state_json.is_empty() {
        PromptState::default()
    } else {
        let parsed = serde_json::from_str::<Value>(state_json)
            .ok()
            .and_then(|value| PromptState::from_value(&value));
        match parsed {
            Some(state) => state,
            None => return r#"{"ok":false}"#.to_string(),
        }
    };
    let candidates: Vec<Value> = prompt_candidates(&state)
        .iter()
        .map(|c| json!({ "token": c.token, "help": c.help }))
        .collect();
    json!({ "ok": true, "candidates": candidates }).to_string()
}

/**
 * EN: BMXT-WIRE/2 §4.2 `busy` refusal for a request whose new `idempotencyKey` found the key table
 *     full: the matching `*_result` with `ok: false, detail: "busy"`, re-addressed to the request.
 *     `"null"` when the request is not a known non-idempotent type or an id is invalid.
 * JA: BMXT-WIRE/2 §4.2 の `busy` 拒否。新しい `idempotencyKey` の要求が満杯のキー表に当たったとき、
 *     対応する `*_result`（`ok: false, detail: "busy"`）を返す。既知の型でない · ID が不正なら `"null"`。
 */
pub fn idempotency_busy_reply_json(request_json: &str, self_id: &str, reply_id: &str) -> String {
    let Ok(request) = serde_json::from_str::<Value>(request_json) else {
        return "null".to_string();
    };
    let Some(env) = Envelope::of(&request) else {
        return "null".to_string();
    };
    if !is_valid_id(&env.from) || !is_valid_id(&env.id) {
        return "null".to_string();
    }
    if !is_valid_id(self_id) || !is_valid_id(reply_id) {
        return "null".to_string();
    }
    match failure_reply(&env, self_id, reply_id, IDEMPOTENCY_BUSY_DETAIL) {
        Some(reply) => reply.to_string(),
        None => "null".to_string(),
    }
}

/// EN: Vault state from the three raw stored values (`""` = absent). See `storage_state`.
pub fn vault_state_json(legacy_present: bool, record_json: &str, unlocked_json: &str) -> String {
    let record = optional_value(record_json);
    let unlocked = optional_value(unlocked_json);
    let state = vault_storage_state(legacy_present, record.as_ref(), unlocked.as_ref());
    serde_json::to_string(&state).unwrap_or_else(|_| {
        r#"{"status":{"kind":"none"},"record":null,"unlocked":null,"trusted":null}"#.to_string()
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn malformed_snapshots_and_prompts_fail_closed() {
        assert_eq!(gate_view_json("{", 1.0), FAILED);
        assert_eq!(gate_view_json("{}", f64::NAN), FAILED);
        assert_eq!(
            gate_peer_grant_json("{", "dev", "allow", "dom", 1.0),
            FAILED
        );
        assert_eq!(gate_window_revoke_json("{}", "dev", f64::NAN), FAILED);
        assert_eq!(gate_roster_seal_json("{}", "{", 1.0), FAILED);
        assert_eq!(gate_roster_upsert_json("{}", "{", "{}", 1.0), FAILED);
        assert_eq!(gate_rekey_json("{", "a", "b", 1.0), FAILED);
        assert_eq!(hold_prompt_candidates_json("{"), r#"{"ok":false}"#);
        assert_eq!(
            hold_prompt_step_json("{", "{}", "{}", 1.0),
            r#"{"ok":false}"#
        );
        assert_eq!(
            hold_prompt_step_json("", "{}", "{}", f64::NAN),
            r#"{"ok":false}"#
        );
        assert_eq!(
            idempotency_busy_reply_json("{", "self-device", "reply-1"),
            "null"
        );
    }
}
