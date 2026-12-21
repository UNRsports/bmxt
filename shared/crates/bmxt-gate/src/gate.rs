//! EN: BMXt-gate receiver state machine (todo §38.H): `step(state, event, snapshot) → effects`.
//!     Every inbound message, approval click, refusal click and expiry timer is one event. The
//!     host executes the returned effects in order and keeps the state as an opaque string; a
//!     handler can only run a command handed out by a `run` effect.
//! JA: BMXt-gate の受信側の状態機械（todo §38.H）。受信 · 承認クリック · 拒否クリック · 期限タイマーを
//!     それぞれ 1 つの出来事として処理し、効果を返す。ホストは効果を順に実行し、状態は中身を見ない文字列として
//!     保持する。処理側が実行できるのは `run` 効果で渡された命令だけ。

use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

use bmxt_security::audit::audit_worthy;
use bmxt_security::{
    authorize, evaluate, is_valid_id, normalize_reason, offers_window_grant, AdmitOutcome,
    ApprovalState, AuditVerdict, AuthorizeVerdict, DenyReason, GateAction, GrantDuration,
    HoldEntry, HoldQueue, InboundMeta, Verdict, PASS_THROUGH_TYPES,
    SECURITY_HOLD_NOTICE_WAIT_MAX_MS,
};

use crate::audit_log::AuditWriter;
use crate::effect::{Effect, Slot};
use crate::hold_prompt::{confirm_code_from, confirm_matches, CONFIRM_CODE_LEN};
use crate::ids::{IdSource, HOLD_ID_BYTES, MESSAGE_ID_BYTES};
use crate::mac::{self, Scope};
use crate::messages::{
    failure_reply, hold_notice, op_kind_of, Envelope, NoticeState, HOLD_DENIED_DETAIL,
    HOLD_EXPIRED_DETAIL, HOLD_REJECTED_DETAIL, SECURITY_INVALID_REASON_DETAIL,
};
use crate::snapshot::{
    sender_kind_token, window_grants_value, Context, Snapshot, WINDOW_GRANTS_DOC_VERSION,
};
use crate::summary::{summarize, HeldSummary};

/// EN: Timer slack so the tick lands after the expiry instant.
const TIMER_SLACK_MS: i64 = 5;
/// EN: Audit reason when an approval carries the wrong confirmation code.
const CONFIRM_MISMATCH_REASON: &str = "confirm_mismatch";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldRecord {
    pub hold_id: String,
    /// EN: The frozen command; approval runs exactly this value.
    pub command: Value,
    pub sender_kind: String,
    pub offers_window_grant: bool,
    pub reason: Option<String>,
    pub display_name: Option<String>,
    pub summary: HeldSummary,
    /// EN: Shown only in this browser's approval picker; approval must repeat it.
    ///     Records saved before codes existed have none and cannot be approved.
    #[serde(default)]
    pub confirm_code: String,
    /// EN: The sender extends its reply wait on `hold_notice` `paused`; only then may the clock
    ///     stop while the user answers in the picker.
    #[serde(default)]
    pub wait_extends: bool,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GateState {
    #[serde(default)]
    pub queue: HoldQueue,
    #[serde(default)]
    pub held: Vec<HeldRecord>,
}

#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GateEvent {
    Inbound {
        command: Value,
    },
    Approve {
        #[serde(rename = "holdId")]
        hold_id: String,
        #[serde(default)]
        grant: Option<String>,
        /// EN: Confirmation code typed in the approval picker.
        #[serde(default)]
        confirm: String,
    },
    Deny {
        #[serde(rename = "holdId")]
        hold_id: String,
    },
    /// EN: The approval picker started a dialogue on this request (stop its clock).
    Engage {
        #[serde(rename = "holdId")]
        hold_id: String,
    },
    /// EN: The dialogue ended or was cancelled (restart its clock).
    Release {
        #[serde(rename = "holdId")]
        hold_id: String,
    },
    Tick,
}

#[derive(Debug, Clone, PartialEq)]
pub struct StepResult {
    pub effects: Vec<Effect>,
    /// EN: Outcome of an approve / deny click (`None` for other events).
    pub accepted: Option<bool>,
}

impl StepResult {
    fn effects(effects: Vec<Effect>) -> StepResult {
        StepResult {
            effects,
            accepted: None,
        }
    }

    fn click(effects: Vec<Effect>, accepted: bool) -> StepResult {
        StepResult {
            effects,
            accepted: Some(accepted),
        }
    }
}

struct Work {
    ctx: Context,
    ids: IdSource,
    audit: AuditWriter,
    effects: Vec<Effect>,
}

impl Work {
    fn new(ctx: Context, ids: IdSource) -> Work {
        let audit = AuditWriter::new(&ctx);
        let mut effects = Vec::new();
        if let Some(alert) = ctx.alert_update() {
            effects.push(Effect::Store {
                slot: Slot::GrantAlert,
                value: Some(alert),
            });
        }
        Work {
            ctx,
            ids,
            audit,
            effects,
        }
    }

    fn notice(&mut self, request: &Envelope, state: NoticeState) {
        let Some(id) = self.ids.next(MESSAGE_ID_BYTES) else {
            return;
        };
        let command = hold_notice(request, &self.ctx.self_id, &id, state);
        self.effects.push(Effect::Notify {
            to: request.from.clone(),
            command,
        });
    }

    fn failure(&mut self, request: &Envelope, detail: &str) {
        if !is_valid_id(&request.from) {
            return;
        }
        let Some(id) = self.ids.next(MESSAGE_ID_BYTES) else {
            return;
        };
        if let Some(command) = failure_reply(request, &self.ctx.self_id, &id, detail) {
            self.effects.push(Effect::Reply {
                to: request.from.clone(),
                command,
            });
        }
    }

    fn finish_expired(&mut self, records: Vec<HeldRecord>) {
        for record in records {
            let Some(env) = Envelope::of(&record.command) else {
                continue;
            };
            self.audit
                .record(&env.from, &env.command_type, AuditVerdict::Expire, None);
            self.notice(&env, NoticeState::Expired);
            self.failure(&env, HOLD_EXPIRED_DETAIL);
        }
    }

    fn approval_state(&self) -> ApprovalState {
        ApprovalState {
            key_open: self.ctx.grants_key().is_some(),
            approval_expires_at_ms: self.ctx.approval_expires_at_ms(),
        }
    }

    fn finish(mut self, state: &GateState) -> Vec<Effect> {
        self.audit.finish(&mut self.effects);
        self.effects.push(view_effect(state));
        self.effects.push(timer_effect(state));
        self.effects
    }
}

fn now_u64(now_ms: i64) -> u64 {
    u64::try_from(now_ms).unwrap_or(0)
}

fn detach(state: &mut GateState, entries: &[HoldEntry]) -> Vec<HeldRecord> {
    let mut out = Vec::new();
    for entry in entries {
        if let Some(index) = state.held.iter().position(|r| r.hold_id == entry.hold_id) {
            out.push(state.held.remove(index));
        }
    }
    out
}

/// EN: Drop records whose queue entry is gone (keeps state consistent after any transition).
fn prune(state: &mut GateState) {
    let queue = &state.queue;
    state
        .held
        .retain(|r| queue.entries.iter().any(|e| e.hold_id == r.hold_id));
}

fn view_effect(state: &GateState) -> Effect {
    let mut holds = Vec::new();
    for entry in &state.queue.entries {
        let Some(record) = state.held.iter().find(|r| r.hold_id == entry.hold_id) else {
            continue;
        };
        holds.push(json!({
            "holdId": record.hold_id,
            "from": entry.from,
            "displayName": record.display_name,
            "senderKind": record.sender_kind,
            "offersWindowGrant": record.offers_window_grant,
            "reason": record.reason,
            "summary": record.summary,
            "confirmCode": record.confirm_code,
            "createdAtMs": entry.created_at_ms,
            "expiresAtMs": entry.expires_at_ms,
            "paused": entry.paused_at_ms.is_some(),
        }));
    }
    Effect::View { holds }
}

fn timer_effect(state: &GateState) -> Effect {
    let next = state
        .queue
        .entries
        .iter()
        .map(|e| e.expires_at_ms)
        .min()
        .and_then(|ms| i64::try_from(ms).ok())
        .map(|ms| ms.saturating_add(TIMER_SLACK_MS));
    Effect::Timer { at_ms: next }
}

enum ReasonCheck {
    Valid(Option<String>),
    Invalid,
}

fn reason_of(command: &Value) -> ReasonCheck {
    match command.get("reason") {
        None | Some(Value::Null) => ReasonCheck::Valid(None),
        Some(Value::String(raw)) => match normalize_reason(raw) {
            Ok(reason) => ReasonCheck::Valid(reason),
            Err(_) => ReasonCheck::Invalid,
        },
        Some(_) => ReasonCheck::Invalid,
    }
}

fn hold(state: &mut GateState, work: &mut Work, command: Value, env: &Envelope) {
    let reason = match reason_of(&command) {
        ReasonCheck::Valid(reason) => reason,
        ReasonCheck::Invalid => {
            work.audit.record(
                &env.from,
                &env.command_type,
                AuditVerdict::Reject,
                Some(SECURITY_INVALID_REASON_DETAIL),
            );
            work.failure(env, SECURITY_INVALID_REASON_DETAIL);
            return;
        }
    };
    let now = now_u64(work.ctx.now_ms);
    let expired_entries = state.queue.expire(now);
    let expired = detach(state, &expired_entries);
    work.finish_expired(expired);
    let Some(hold_id) = work.ids.next(HOLD_ID_BYTES) else {
        return;
    };
    let Some(confirm_code) = work
        .ids
        .next_bytes(CONFIRM_CODE_LEN)
        .and_then(|bytes| confirm_code_from(&bytes))
    else {
        return;
    };
    let outcome = state
        .queue
        .admit(&hold_id, &env.id, &env.from, &env.command_type, now);
    match outcome {
        AdmitOutcome::Admitted => {
            let kind = work.ctx.roster.sender_kind(&env.from);
            let summary = summarize(&command, &env.command_type);
            let wait_extends = command.get("waitExtends") == Some(&Value::Bool(true));
            state.held.push(HeldRecord {
                hold_id,
                command,
                sender_kind: sender_kind_token(kind).to_string(),
                offers_window_grant: offers_window_grant(kind),
                reason,
                display_name: work.ctx.roster.display_name(&env.from),
                summary,
                confirm_code,
                wait_extends,
            });
            work.audit
                .record(&env.from, &env.command_type, AuditVerdict::Hold, None);
            work.notice(env, NoticeState::Held);
        }
        AdmitOutcome::Duplicate => {}
        other => {
            work.audit.record(
                &env.from,
                &env.command_type,
                AuditVerdict::Reject,
                Some(other.token()),
            );
            work.notice(env, NoticeState::Rejected);
            work.failure(env, HOLD_REJECTED_DETAIL);
        }
    }
}

fn inbound(
    state: &mut GateState,
    command: Value,
    snapshot: Option<&Snapshot>,
    ids: Option<IdSource>,
    now_ms: i64,
) -> StepResult {
    let Some(env) = Envelope::of(&command) else {
        return StepResult::effects(Vec::new());
    };
    if PASS_THROUGH_TYPES.contains(&env.command_type.as_str()) {
        return StepResult::effects(vec![Effect::Run { command }]);
    }
    let Some(snapshot) = snapshot else {
        return StepResult::effects(vec![Effect::NeedSnapshot]);
    };
    let Some(ids) = ids else {
        return StepResult::effects(Vec::new());
    };
    let mut work = Work::new(Context::derive(snapshot, now_ms), ids);
    let meta = InboundMeta {
        command_type: env.command_type.clone(),
        from: env.from.clone(),
        sender_kind: work.ctx.roster.sender_kind(&env.from),
        op_kind: op_kind_of(&command),
    };
    let verdict = evaluate(&meta, &work.ctx.policy_state(), now_u64(now_ms));
    match verdict {
        Verdict::Allow => {
            if audit_worthy(&meta, verdict) {
                work.audit
                    .record(&env.from, &env.command_type, AuditVerdict::Allow, None);
            }
            work.effects.push(Effect::Run { command });
        }
        Verdict::Deny(reason) => {
            let detail = reason.detail_token();
            work.audit.record(
                &env.from,
                &env.command_type,
                AuditVerdict::Deny,
                Some(detail),
            );
            if reason != DenyReason::InvalidInput {
                work.failure(&env, detail);
            }
        }
        Verdict::Hold => hold(state, &mut work, command, &env),
    }
    prune(state);
    StepResult::effects(work.finish(state))
}

enum Taken {
    Record(Box<HeldRecord>),
    Expired,
    Missing,
}

fn take(state: &mut GateState, work: &mut Work, hold_id: &str) -> Taken {
    let now = now_u64(work.ctx.now_ms);
    let queued = state.queue.entries.iter().any(|e| e.hold_id == hold_id);
    let entry = state.queue.take(hold_id, now);
    let record = state
        .held
        .iter()
        .position(|r| r.hold_id == hold_id)
        .map(|index| state.held.remove(index));
    match (queued, entry, record) {
        (true, Some(_), Some(record)) => Taken::Record(Box::new(record)),
        (true, None, Some(record)) => {
            work.finish_expired(vec![record]);
            Taken::Expired
        }
        _ => Taken::Missing,
    }
}

fn save_window_grant(work: &mut Work, device_id: &str, expires_at_ms: Option<i64>) -> bool {
    let Some(key) = work.ctx.grants_key().map(str::to_string) else {
        return false;
    };
    let mut grants = work.ctx.window_grants.clone();
    grants.insert(device_id.to_string(), expires_at_ms);
    let map = window_grants_value(&grants);
    let Some(mac) = mac::mac_of(&key, Scope::Window, &map) else {
        return false;
    };
    work.effects.push(Effect::Store {
        slot: Slot::WindowGrants,
        value: Some(json!({ "v": WINDOW_GRANTS_DOC_VERSION, "grants": map, "mac": mac })),
    });
    true
}

fn approve(
    state: &mut GateState,
    mut work: Work,
    hold_id: &str,
    grant: Option<&str>,
    confirm: &str,
) -> StepResult {
    let Some(pending) = state.held.iter().find(|r| r.hold_id == hold_id).cloned() else {
        return StepResult::click(work.finish(state), false);
    };
    if !confirm_matches(&pending.confirm_code, confirm) {
        if let Some(env) = Envelope::of(&pending.command) {
            work.audit.record(
                &env.from,
                &env.command_type,
                AuditVerdict::Blocked,
                Some(CONFIRM_MISMATCH_REASON),
            );
        }
        return StepResult::click(work.finish(state), false);
    }
    let duration = match grant {
        None => None,
        Some(token) => match GrantDuration::from_token(token) {
            Some(d) => Some((d, token)),
            None => return StepResult::click(work.finish(state), false),
        },
    };
    let Some(env) = Envelope::of(&pending.command) else {
        return StepResult::click(work.finish(state), false);
    };
    let action = if duration.is_some() {
        GateAction::GrantWindow
    } else {
        GateAction::ApproveHold
    };
    if let AuthorizeVerdict::Deny(reason) =
        authorize(action, work.approval_state(), work.ctx.now_ms)
    {
        work.audit.record(
            &env.from,
            &env.command_type,
            AuditVerdict::Blocked,
            Some(reason.token()),
        );
        return StepResult::click(work.finish(state), false);
    }
    let record = match take(state, &mut work, hold_id) {
        Taken::Record(record) => record,
        Taken::Expired | Taken::Missing => {
            prune(state);
            return StepResult::click(work.finish(state), false);
        }
    };
    let mut granted: Option<String> = None;
    if let Some((duration, token)) = duration {
        if record.offers_window_grant {
            let expires = duration
                .expires_at(now_u64(work.ctx.now_ms))
                .and_then(|ms| i64::try_from(ms).ok());
            if save_window_grant(&mut work, &env.from, expires) {
                granted = Some(format!("grant:{token}"));
            }
        }
    }
    work.audit.record(
        &env.from,
        &env.command_type,
        AuditVerdict::Approve,
        granted.as_deref(),
    );
    work.notice(&env, NoticeState::Approved);
    work.effects.push(Effect::Run {
        command: record.command,
    });
    prune(state);
    StepResult::click(work.finish(state), true)
}

fn deny(state: &mut GateState, mut work: Work, hold_id: &str) -> StepResult {
    if let AuthorizeVerdict::Deny(_) =
        authorize(GateAction::DenyHold, work.approval_state(), work.ctx.now_ms)
    {
        return StepResult::click(work.finish(state), false);
    }
    let record = match take(state, &mut work, hold_id) {
        Taken::Record(record) => record,
        Taken::Expired | Taken::Missing => {
            prune(state);
            return StepResult::click(work.finish(state), false);
        }
    };
    if let Some(env) = Envelope::of(&record.command) {
        work.audit
            .record(&env.from, &env.command_type, AuditVerdict::Refuse, None);
        work.notice(&env, NoticeState::Denied);
        work.failure(&env, HOLD_DENIED_DETAIL);
    }
    prune(state);
    StepResult::click(work.finish(state), true)
}

fn tick(state: &mut GateState, mut work: Work) -> StepResult {
    let expired_entries = state.queue.expire(now_u64(work.ctx.now_ms));
    let expired = detach(state, &expired_entries);
    work.finish_expired(expired);
    prune(state);
    StepResult::effects(work.finish(state))
}

fn engage(state: &mut GateState, mut work: Work, hold_id: &str) -> StepResult {
    let now = now_u64(work.ctx.now_ms);
    let expired_entries = state.queue.expire(now);
    let expired = detach(state, &expired_entries);
    work.finish_expired(expired);
    prune(state);
    let Some(record) = state.held.iter().find(|r| r.hold_id == hold_id) else {
        return StepResult::effects(work.finish(state));
    };
    if !record.wait_extends {
        return StepResult::effects(work.finish(state));
    }
    let Some(env) = Envelope::of(&record.command) else {
        return StepResult::effects(work.finish(state));
    };
    if let Some(wait) = state.queue.pause(hold_id, now) {
        let wait_ms = u32::try_from(wait)
            .unwrap_or(SECURITY_HOLD_NOTICE_WAIT_MAX_MS)
            .min(SECURITY_HOLD_NOTICE_WAIT_MAX_MS);
        work.notice(&env, NoticeState::Paused { wait_ms });
    }
    StepResult::effects(work.finish(state))
}

fn release(state: &mut GateState, mut work: Work, hold_id: &str) -> StepResult {
    let now = now_u64(work.ctx.now_ms);
    state.queue.resume(hold_id, now);
    let expired_entries = state.queue.expire(now);
    let expired = detach(state, &expired_entries);
    work.finish_expired(expired);
    prune(state);
    StepResult::effects(work.finish(state))
}

/**
 * EN: One step. Events other than a pass-through message need a storage snapshot and 32 bytes
 *     of entropy; without them the step asks for a snapshot (`need_snapshot`) and changes
 *     nothing. Malformed input yields no effects (nothing runs).
 * JA: 1 回の処理。素通しのメッセージ以外は保存値のスナップショットと 32 バイトの乱数が要る。
 *     無ければ `need_snapshot` を返し状態は変えない。不正な入力では効果なし（何も実行しない）。
 */
pub fn step(
    state: &mut GateState,
    event: GateEvent,
    snapshot: Option<&Snapshot>,
    ids: Option<IdSource>,
    now_ms: i64,
) -> StepResult {
    if now_ms <= 0 {
        return StepResult::effects(Vec::new());
    }
    if let GateEvent::Inbound { command } = event {
        return inbound(state, command, snapshot, ids, now_ms);
    }
    let Some(snapshot) = snapshot else {
        return StepResult::effects(vec![Effect::NeedSnapshot]);
    };
    let Some(ids) = ids else {
        return StepResult::effects(Vec::new());
    };
    let work = Work::new(Context::derive(snapshot, now_ms), ids);
    match event {
        GateEvent::Approve {
            hold_id,
            grant,
            confirm,
        } => approve(state, work, &hold_id, grant.as_deref(), &confirm),
        GateEvent::Deny { hold_id } => deny(state, work, &hold_id),
        GateEvent::Engage { hold_id } => engage(state, work, &hold_id),
        GateEvent::Release { hold_id } => release(state, work, &hold_id),
        GateEvent::Tick => tick(state, work),
        GateEvent::Inbound { .. } => StepResult::effects(Vec::new()),
    }
}
