//! EN: Command core. Extension builds with default `wasm`; CLI uses `default-features = false`.
//! JA: 拡張は default `wasm`。CLI は default-features = false（complete はネイティブでも利用可）。
#![cfg_attr(not(feature = "wasm"), allow(dead_code, unused_imports))]

mod cmd;
pub mod command_output;
pub mod complete;
pub mod compound;
pub mod compound_eligibility;
pub mod dispatch;
pub mod file_transfer;
mod generated;
pub mod ir;
pub mod line_parse;
pub mod list_line;
pub mod log_level;
pub mod pipe_consumer;
pub mod send_payload;
pub mod setting_set;
pub mod settings_import;
pub mod snapshot_remote;
pub mod snapshot_rule;
pub mod snapshot_spec;
pub mod snapshot_watch_merge;
pub mod tabs_picker;
pub mod time_bound;
pub mod ui_gate;

pub use command_output::{CommandOutput, LogChannel};
pub use complete::{
    candidate_match_rank, complete_line, filter_candidates_by_match, is_pipe_continuation_token,
    CompleteHit,
};
pub use dispatch::run_line;
pub use ir::{DispatchBundle, HostEffect, Msg, UiAction};

/**
 * EN: Lines for the `help.builtInCommandUsages` msg (sorted by name; aliases appended), same
 *     format as the extension's `builtInCommandUsageLines` in `expand-msgs.ts`.
 * JA: `help.builtInCommandUsages` の展開行（名前順・エイリアス付き）。拡張の
 *     `expand-msgs.ts` の `builtInCommandUsageLines` と同じ形式。
 */
pub fn builtin_command_usage_lines() -> Vec<String> {
    let mut metas: Vec<_> = generated::all_command_metas().iter().collect();
    metas.sort_by(|a, b| a.name.cmp(b.name));
    let mut lines = Vec::new();
    for meta in metas {
        let mut line = format!("  {}", meta.usage_primary);
        if !meta.aliases.is_empty() {
            line.push_str(" | ");
            line.push_str(&meta.aliases.join(" | "));
        }
        lines.push(line);
    }
    lines
}

/** EN: First-command tokens for Tab empty-prefix menus (extension `emptyFirstPrefixShowsAll`). */
pub fn all_completion_tokens() -> Vec<String> {
    cmd::all_completion_tokens()
}

#[cfg(feature = "wasm")]
mod wasm_api {
    use wasm_bindgen::prelude::*;

    /** EN: Host plan for a SyncOpen / SyncBookmarkSend payload (`crate::send_payload`). */
    /** EN: Message key when the host must refuse a UiAction `kind` (empty string: run it). */
    #[wasm_bindgen]
    pub fn ui_action_refusal(kind: &str, sync_enabled: bool) -> String {
        crate::ui_gate::ui_action_refusal(kind, sync_enabled)
            .unwrap_or("")
            .to_string()
    }

    /** EN: File transfer progress and queue decisions (`crate::file_transfer`). */
    #[wasm_bindgen]
    pub fn file_transfer(payload_json: &str) -> String {
        crate::file_transfer::file_transfer_json(payload_json)
    }

    /** EN: Snapshot rule validation and matching JSON (`crate::snapshot_rule`). */
    #[wasm_bindgen]
    pub fn snapshot_rule(payload_json: &str) -> String {
        crate::snapshot_rule::snapshot_rule_json(payload_json)
    }

    /** EN: Local effect for a peer snapshot request (`crate::snapshot_remote`). */
    #[wasm_bindgen]
    pub fn snapshot_remote(payload_json: &str) -> String {
        crate::snapshot_remote::snapshot_remote_json(payload_json)
    }

    /** EN: Multi-capture watch merge JSON (`crate::snapshot_watch_merge`). */
    #[wasm_bindgen]
    pub fn snapshot_watch_merge(payload_json: &str) -> String {
        crate::snapshot_watch_merge::merge_snapshot_watch_json(payload_json)
    }

    /** EN: `setting -set` patch JSON in the extension draft shape, or `null` (`crate::setting_set`). */
    #[wasm_bindgen]
    pub fn setting_set_patch(key: &str, value: &str) -> String {
        crate::setting_set::setting_set_patch_json(key, value)
    }

    /**
     * EN: Whether the prompt shows an activity entry of `level` under `threshold` (`crate::log_level`).
     */
    #[wasm_bindgen]
    pub fn log_level_visible(level: &str, threshold: &str) -> bool {
        crate::log_level::log_level_visible(level, threshold)
    }

    /** EN: Validated `settings.json` import or refusal JSON (`crate::settings_import`). */
    #[wasm_bindgen]
    pub fn settings_import(raw_text: &str) -> String {
        crate::settings_import::settings_import_json(raw_text)
    }

    /** EN: List match fields JSON for a `-list` line, or `null` (`crate::list_line`). */
    #[wasm_bindgen]
    pub fn list_match(list_id: &str, line: &str, mode: &str, show_url: bool) -> String {
        crate::list_line::list_match_json(list_id, line, mode, show_url)
    }

    #[wasm_bindgen]
    pub fn send_payload_plan(kind: &str, mode: &str, payload: &str) -> String {
        crate::send_payload::send_payload_plan_json(kind, mode, payload)
    }

    #[wasm_bindgen]
    pub fn run(line: &str, _locale: &str) -> String {
        serde_json::to_string(&crate::dispatch::run_line(line)).unwrap_or_else(|e| {
            format!(
                r#"{{"ty":"lines","lines":["error: dispatch failed ({})","Reload the BMXt window / extension if this persists."],"exitStatus":1}}"#,
                e
            )
        })
    }

    #[wasm_bindgen]
    pub fn classify(line: &str, locale: &str) -> String {
        run(line, locale)
    }

    #[wasm_bindgen]
    pub fn parse_pipe(line: &str) -> String {
        crate::compound::parse_pipe_segments_json(line)
    }

    #[wasm_bindgen]
    pub fn parse_compound(line: &str) -> String {
        crate::compound::parse_compound_segments_json(line)
    }

    #[wasm_bindgen]
    pub fn plan_compound(line: &str) -> String {
        crate::compound::plan_compound_line_json(line)
    }

    #[wasm_bindgen]
    pub fn should_run_after_operator(operator: &str, prior_exit_status: i32) -> bool {
        crate::compound::should_run_after_operator(operator, prior_exit_status)
    }

    #[wasm_bindgen]
    pub fn compound_should_stop(exit_status: i32) -> bool {
        crate::compound::compound_should_stop(exit_status)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_reduce(state_json: &str, event_json: &str) -> String {
        crate::tabs_picker::reducer::reduce_json(state_json, event_json)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_confirm_plan(context_json: &str) -> String {
        crate::tabs_picker::execute_plan::resolve_confirm_plan_json(context_json)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_move_plan(context_json: &str) -> String {
        crate::tabs_picker::execute_plan::resolve_move_plan_json(context_json)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_create_group_plan(context_json: &str) -> String {
        crate::tabs_picker::create_group_plan::resolve_create_group_plan_json(context_json)
    }

    /** EN: Tab picker selection decisions (`crate::tabs_picker::selection`). */
    #[wasm_bindgen]
    pub fn tabs_picker_selection(rows_json: &str, request_json: &str) -> String {
        crate::tabs_picker::selection::selection_json(rows_json, request_json)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_validate_execute(context_json: &str) -> String {
        crate::tabs_picker::validate::validate_execute_json(context_json)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_enter_intent(context_json: &str) -> String {
        crate::tabs_picker::intent::resolve_enter_intent_json(context_json)
    }

    #[wasm_bindgen]
    pub fn tabs_picker_target(context_json: &str) -> String {
        crate::tabs_picker::target::resolve_target_json(context_json)
    }

    #[wasm_bindgen]
    pub fn completion_tokens() -> String {
        serde_json::to_string(&crate::cmd::all_completion_tokens())
            .unwrap_or_else(|e| format!(r#"{{"error":"{}"}}"#, e))
    }

    /** EN: Fixed-token completion for tiers 1–3; JSON object or `null`. */
    #[wasm_bindgen]
    pub fn complete(line: &str, cursor: usize) -> String {
        crate::complete::complete_json(line, cursor)
    }

    /** EN: Compound/pipe segment eligibility from `run` plan shape. */
    #[wasm_bindgen]
    pub fn compound_segment_eligibility(segment: &str) -> String {
        crate::compound_eligibility::classify_segment_json(segment)
    }

    /** EN: Pipe RHS consumer id (+ flags), or JSON `null`. */
    #[wasm_bindgen]
    pub fn classify_pipe_consumer(segment: &str) -> String {
        crate::pipe_consumer::classify_pipe_consumer_json(segment)
    }
}

#[cfg(feature = "wasm")]
pub use wasm_api::*;

/**
 * EN: Password vault (todo §36). Randomness is supplied by the caller (`crypto.getRandomValues`);
 *     replies are JSON `{ ok, ... }` / `{ ok: false, error }` from `bmxt_vault::json_api`.
 * JA: パスワード金庫（todo §36）。乱数は呼び出し側（`crypto.getRandomValues`）が渡す。
 *     返り値は `bmxt_vault::json_api` の JSON。
 */
#[cfg(feature = "vault")]
mod wasm_vault_api {
    use wasm_bindgen::prelude::*;

    #[wasm_bindgen]
    pub fn vault_create(password: &str, family_json: &str, random_b64: &str) -> String {
        bmxt_vault::json_api::vault_create_json(password, family_json, random_b64)
    }

    #[wasm_bindgen]
    pub fn vault_open(password: &str, doc_json: &str) -> String {
        bmxt_vault::json_api::vault_open_json(password, doc_json)
    }

    #[wasm_bindgen]
    pub fn vault_reseal(
        keys_json: &str,
        doc_json: &str,
        family_json: &str,
        nonce_b64: &str,
    ) -> String {
        bmxt_vault::json_api::vault_reseal_json(keys_json, doc_json, family_json, nonce_b64)
    }

    /** EN: `keyGen` of a stored record (absent → 1); -1 when the JSON is unreadable. */
    #[wasm_bindgen]
    pub fn vault_key_generation(record_json: &str) -> i32 {
        let found = bmxt_vault::json_api::vault_key_generation_json(record_json);
        i32::try_from(found).unwrap_or(-1)
    }

    #[wasm_bindgen]
    pub fn vault_current_generation() -> u32 {
        bmxt_vault::json_api::vault_current_generation()
    }

    #[wasm_bindgen]
    pub fn vault_invite_seal(
        keys_json: &str,
        doc_json: &str,
        plain_json: &str,
        nonce_b64: &str,
    ) -> String {
        bmxt_vault::json_api::vault_invite_seal_json(keys_json, doc_json, plain_json, nonce_b64)
    }

    #[wasm_bindgen]
    pub fn vault_invite_inspect(raw: &str) -> String {
        bmxt_vault::json_api::vault_invite_inspect_json(raw)
    }

    #[wasm_bindgen]
    pub fn vault_invite_open(password: &str, raw: &str) -> String {
        bmxt_vault::json_api::vault_invite_open_json(password, raw)
    }

    #[wasm_bindgen]
    pub fn vault_grants_mac(grants_key_b64: &str, scope: &str, grants_json: &str) -> String {
        bmxt_vault::json_api::vault_grants_mac_json(grants_key_b64, scope, grants_json)
    }

    #[wasm_bindgen]
    pub fn vault_grants_verify(
        grants_key_b64: &str,
        scope: &str,
        grants_json: &str,
        mac_b64: &str,
    ) -> bool {
        bmxt_vault::json_api::vault_grants_verify(grants_key_b64, scope, grants_json, mac_b64)
    }

    #[wasm_bindgen]
    pub fn vault_approval_expiry(minutes: u32, now_ms: f64) -> String {
        bmxt_vault::json_api::vault_approval_expiry_json(minutes, now_ms)
    }

    #[wasm_bindgen]
    pub fn vault_approval_active(expires_at_ms: f64, now_ms: f64) -> bool {
        bmxt_vault::json_api::vault_approval_active(expires_at_ms, now_ms)
    }

    #[wasm_bindgen]
    pub fn vault_validate_password(password: &str) -> String {
        bmxt_vault::json_api::vault_validate_password_json(password)
    }

    /** EN: Vault operation (todo §38.K-2): stored values + op + this call's passwords → result + effects. */
    #[wasm_bindgen]
    pub fn vault_op(
        storage_json: &str,
        op_json: &str,
        secret_a: &str,
        secret_b: &str,
        entropy_b64: &str,
        now_ms: f64,
    ) -> String {
        bmxt_vault::json_api::vault_op_json(
            storage_json,
            op_json,
            secret_a,
            secret_b,
            entropy_b64,
            now_ms,
        )
    }

    /** EN: One `password -…` dialogue step (todo §38.K-3); secrets are arguments only, never state. */
    #[wasm_bindgen]
    #[allow(clippy::too_many_arguments)]
    pub fn password_dialogue_step(
        state_json: &str,
        event_json: &str,
        storage_json: &str,
        answer: &str,
        held_current: &str,
        held_first: &str,
        entropy_b64: &str,
        now_ms: f64,
    ) -> String {
        bmxt_vault::json_api::password_dialogue_json(
            state_json,
            event_json,
            storage_json,
            answer,
            held_current,
            held_first,
            entropy_b64,
            now_ms,
        )
    }

    /** EN: Whether `password -<op> [minutes]` starts a dialogue (unknown op / bad minutes → false). */
    #[wasm_bindgen]
    pub fn password_dialogue_accepts(op: &str, minutes: &str) -> bool {
        bmxt_vault::password_dialogue::password_dialogue_accepts(op, minutes)
    }

    /** EN: Sync setup / connect dialogue step (todo §38.K step 4): state + event + vault storage. */
    #[wasm_bindgen]
    pub fn sync_dialogue_step(state_json: &str, event_json: &str, storage_json: &str) -> String {
        bmxt_sync::json_api::sync_dialogue_json(state_json, event_json, storage_json)
    }

    /** EN: Sync service / Family mesh decision (todo §38.K step 5): kind + input → decision. */
    #[wasm_bindgen]
    pub fn sync_decide(kind: &str, input_json: &str) -> String {
        bmxt_sync::decide::sync_decide_json(kind, input_json)
    }

    /** EN: BMXt-gate step (todo §38.H): opaque state + event (+ snapshot, entropy) → effects. */
    #[wasm_bindgen]
    pub fn security_gate_step(
        state_json: &str,
        event_json: &str,
        snapshot_json: &str,
        entropy_b64: &str,
        now_ms: f64,
    ) -> String {
        bmxt_gate::json_api::gate_step_json(
            state_json,
            event_json,
            snapshot_json,
            entropy_b64,
            now_ms,
        )
    }

    /** EN: Approval picker prompt step (todo §38.L): opaque state + event + held context → turn. */
    #[wasm_bindgen]
    pub fn security_hold_prompt_step(
        state_json: &str,
        event_json: &str,
        context_json: &str,
        now_ms: f64,
    ) -> String {
        bmxt_gate::json_api::hold_prompt_step_json(state_json, event_json, context_json, now_ms)
    }

    /** EN: Approval picker prompt candidate menu for an opaque state (todo §38.P). */
    #[wasm_bindgen]
    pub fn security_hold_prompt_candidates(state_json: &str) -> String {
        bmxt_gate::json_api::hold_prompt_candidates_json(state_json)
    }

    /** EN: BMXT-WIRE/2 §4.2 `busy` reply for a request refused by a full idempotency table. */
    #[wasm_bindgen]
    pub fn wire_idempotency_busy_reply(
        request_json: &str,
        self_id: &str,
        reply_id: &str,
    ) -> String {
        bmxt_gate::json_api::idempotency_busy_reply_json(request_json, self_id, reply_id)
    }

    /** EN: Read view of the security state (vault, verified grants, roster kinds, audit). */
    #[wasm_bindgen]
    pub fn security_gate_view(snapshot_json: &str, now_ms: f64) -> String {
        bmxt_gate::json_api::gate_view_json(snapshot_json, now_ms)
    }

    /** EN: `sync -allow` / `sync -deny` decision and storage effects. */
    #[wasm_bindgen]
    pub fn security_gate_peer_grant(
        snapshot_json: &str,
        device_id: &str,
        action: &str,
        kinds: &str,
        now_ms: f64,
    ) -> String {
        bmxt_gate::json_api::gate_peer_grant_json(snapshot_json, device_id, action, kinds, now_ms)
    }

    #[wasm_bindgen]
    pub fn security_gate_window_revoke(
        snapshot_json: &str,
        device_id: &str,
        now_ms: f64,
    ) -> String {
        bmxt_gate::json_api::gate_window_revoke_json(snapshot_json, device_id, now_ms)
    }

    /** EN: Seal a roster document with the grants key (todo §38.F). */
    #[wasm_bindgen]
    pub fn security_gate_roster_seal(snapshot_json: &str, doc_json: &str, now_ms: f64) -> String {
        bmxt_gate::json_api::gate_roster_seal_json(snapshot_json, doc_json, now_ms)
    }

    /** EN: Merge one member into the roster; carried-over kinds and sealing decided by Rust (todo §38.K). */
    #[wasm_bindgen]
    pub fn security_gate_roster_upsert(
        snapshot_json: &str,
        self_json: &str,
        member_json: &str,
        now_ms: f64,
    ) -> String {
        bmxt_gate::json_api::gate_roster_upsert_json(snapshot_json, self_json, member_json, now_ms)
    }

    /** EN: Re-MAC every protected slot after a password change. */
    #[wasm_bindgen]
    pub fn security_gate_rekey(
        snapshot_json: &str,
        previous_key: &str,
        next_key: &str,
        now_ms: f64,
    ) -> String {
        bmxt_gate::json_api::gate_rekey_json(snapshot_json, previous_key, next_key, now_ms)
    }

    /** EN: Vault status and trusted keys from the raw stored values (`""` = absent). */
    #[wasm_bindgen]
    pub fn security_vault_state(
        legacy_present: bool,
        record_json: &str,
        unlocked_json: &str,
    ) -> String {
        bmxt_gate::json_api::vault_state_json(legacy_present, record_json, unlocked_json)
    }
}

#[cfg(feature = "vault")]
pub use wasm_vault_api::*;

#[cfg(all(test, feature = "wasm"))]
mod wasm_api_tests {
    use super::*;

    #[test]
    fn completion_tokens_json_array() {
        let raw = completion_tokens();
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert!(v.is_array());
    }

    #[test]
    fn complete_returns_object_or_null() {
        let raw = complete("tab ", 5);
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert!(v.is_object() || v.is_null());
    }

    #[test]
    fn compound_segment_eligibility_json() {
        let raw = compound_segment_eligibility("tab");
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["kind"], "continuation");
    }

    #[test]
    fn classify_pipe_consumer_json_export() {
        let raw = classify_pipe_consumer("picker");
        let v: serde_json::Value = serde_json::from_str(&raw).unwrap();
        assert_eq!(v["id"], "picker");
        assert_eq!(classify_pipe_consumer("not-a-consumer"), "null");
    }
}
