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
    authorize, classify, evaluate, is_passive_op, is_valid_id, normalize_reason,
    offers_prompt_session_grant, offers_window_grant, prompt_session_grant_covers, AdmitOutcome,
    ApprovalState, AuditVerdict, AuthorizeVerdict, DenyReason, GateAction, GrantDuration,
    HoldEntry, HoldQueue, InboundMeta, PolicyClass, Verdict, PASS_THROUGH_TYPES,
    PROMPT_SESSION_TOKEN, SECURITY_HOLD_NOTICE_WAIT_MAX_MS,
};

use crate::activity::{self, grant_entry, request_entry, verdict_entry};
use crate::activity_level::{self, LogLevel, RunningLog};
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
/// EN: Upper bound of prompt session grants kept at once.
pub const PROMPT_SESSION_MAX: usize = 32;
const SESSION_PASSED_REASON: &str = "prompt_session";
const SESSION_GRANTED_REASON: &str = "grant:prompt_session";
const SESSION_REVOKED_REASON: &str = "prompt_session:revoked";
const SESSION_DISCONNECTED_REASON: &str = "prompt_session:disconnected";

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HeldRecord {
    pub hold_id: String,
    /// EN: The frozen command; approval runs exactly this value.
    pub command: Value,
    pub sender_kind: String,
    pub offers_window_grant: bool,
    #[serde(default)]
    pub offers_prompt_session: bool,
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
    /// EN: Senders whose changes run without a hold until the prompt window closes (todo §49).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub prompt_sessions: Vec<PromptSession>,
    /// EN: Running requests and their log level, for their replies (todo §50).
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub running_logs: Vec<RunningLog>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PromptSession {
    pub device_id: String,
    #[serde(default)]
    pub display_name: Option<String>,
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
    /// EN: The user ended a prompt session grant.
    SessionRevoke {
        #[serde(rename = "deviceId")]
        device_id: String,
    },
    /// EN: The connection to this peer ended.
    PeerGone {
        #[serde(rename = "deviceId")]
        device_id: String,
    },
    /// EN: Vault state changed; grants end when the key is locked.
    VaultChanged,
    /// EN: Storage could not be read while a grant had to end or be re-checked: drop them all.
    AbandonSessions,
    /// EN: This browser replied to a request (activity log only).
    Replied {
        to: String,
        command: Value,
    },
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

    fn verdict(&mut self, key: &str, command: &Value, env: &Envelope, detail: &str, failed: bool) {
        let name = self.ctx.roster.display_name(&env.from);
        let effect = verdict_entry(key, command, env, name.as_deref(), detail, failed);
        self.effects.push(effect);
    }

    fn arrived(&mut self, key: &str, command: &Value, env: &Envelope) {
        let name = self.ctx.roster.display_name(&env.from);
        let effect = request_entry(key, command, env, name.as_deref());
        self.effects.push(effect);
    }

    /// EN: A sender that arrived while locked looks `unknown`; withdraw the offer once the
    ///     verified roster shows it is a browser.
    fn withdraw_browser_offers(&self, state: &mut GateState) {
        for record in state.held.iter_mut() {
            if !record.offers_prompt_session {
                continue;
            }
            let Some(from) = record.command.get("from").and_then(Value::as_str) else {
                record.offers_prompt_session = false;
                continue;
            };
            if offers_window_grant(self.ctx.roster.sender_kind(from)) {
                record.offers_prompt_session = false;
            }
        }
    }

    /// EN: Drop grants that outlived their key, and any beyond the bound.
    fn settle_sessions(&mut self, state: &mut GateState) {
        self.withdraw_browser_offers(state);
        if state.prompt_sessions.is_empty() {
            return;
        }
        if self.ctx.grants_key().is_none() {
            for session in state.prompt_sessions.drain(..) {
                self.effects.push(grant_entry(
                    activity::LOG_SESSION_LOCKED,
                    &session.device_id,
                    session.display_name.as_deref(),
                ));
            }
            return;
        }
        state.prompt_sessions.truncate(PROMPT_SESSION_MAX);
    }

    fn finish_expired(&mut self, records: Vec<HeldRecord>) {
        for record in records {
            let Some(env) = Envelope::of(&record.command) else {
                continue;
            };
            self.verdict(activity::LOG_EXPIRED, &record.command, &env, "", true);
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
            "offersPromptSession": record.offers_prompt_session,
            "reason": record.reason,
            "summary": record.summary,
            "confirmCode": record.confirm_code,
            "createdAtMs": entry.created_at_ms,
            "expiresAtMs": entry.expires_at_ms,
            "paused": entry.paused_at_ms.is_some(),
        }));
    }
    let sessions: Vec<Value> = state
        .prompt_sessions
        .iter()
        .map(|s| json!({ "deviceId": s.device_id, "displayName": s.display_name }))
        .collect();
    Effect::View {
        holds,
        watch: !sessions.is_empty(),
        sessions,
    }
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
            work.verdict(
                activity::LOG_REJECTED,
                &command,
                env,
                SECURITY_INVALID_REASON_DETAIL,
                true,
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
            let offers_prompt_session =
                offers_prompt_session_grant(kind, &env.command_type, summary.op_kind.as_deref());
            work.arrived(activity::LOG_HELD, &command, env);
            state.held.push(HeldRecord {
                hold_id,
                command,
                sender_kind: sender_kind_token(kind).to_string(),
                offers_window_grant: offers_window_grant(kind),
                offers_prompt_session,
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
        AdmitOutcome::Duplicate => {
            work.verdict(activity::LOG_DUPLICATE, &command, env, "", false);
        }
        other => {
            work.audit.record(
                &env.from,
                &env.command_type,
                AuditVerdict::Reject,
                Some(other.token()),
            );
            work.verdict(activity::LOG_REJECTED, &command, env, other.token(), true);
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
        let log = activity::traffic_entry(&command, &env);
        return StepResult::effects(vec![log, Effect::Run { command }]);
    }
    let Some(snapshot) = snapshot else {
        return StepResult::effects(vec![Effect::NeedSnapshot]);
    };
    let Some(ids) = ids else {
        return StepResult::effects(Vec::new());
    };
    let mut work = Work::new(Context::derive(snapshot, now_ms), ids);
    work.settle_sessions(state);
    let meta = InboundMeta {
        command_type: env.command_type.clone(),
        from: env.from.clone(),
        sender_kind: work.ctx.roster.sender_kind(&env.from),
        op_kind: op_kind_of(&command),
    };
    let mut policy = work.ctx.policy_state();
    for session in &state.prompt_sessions {
        policy.prompt_session_grants.push(session.device_id.clone());
    }
    let verdict = evaluate(&meta, &policy, now_u64(now_ms));
    let granted_change = classify(&meta.command_type) == Some(PolicyClass::Mutate)
        && !is_passive_op(&meta.command_type, meta.op_kind.as_deref());
    match verdict {
        Verdict::Allow => {
            if audit_worthy(&meta, verdict) {
                let reason = if granted_change && prompt_session_grant_covers(&meta, &policy) {
                    Some(SESSION_PASSED_REASON)
                } else {
                    None
                };
                work.audit
                    .record(&env.from, &env.command_type, AuditVerdict::Allow, reason);
            }
            let key = if granted_change {
                activity::LOG_AUTO_PASSED
            } else {
                activity::LOG_ALLOWED
            };
            work.arrived(key, &command, &env);
            let level = activity_level::request_level(key, &command, &env);
            activity_level::remember_running(&mut state.running_logs, &env, level);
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
            work.verdict(activity::LOG_BLOCKED_BY_GATE, &command, &env, detail, true);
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

/// EN: Re-checks the sender now: the roster may have changed while the request waited.
fn start_session(
    state: &mut GateState,
    work: &mut Work,
    record: &HeldRecord,
    env: &Envelope,
) -> bool {
    let op = op_kind_of(&record.command);
    let kind = work.ctx.roster.sender_kind(&env.from);
    if !record.offers_prompt_session
        || !offers_prompt_session_grant(kind, &env.command_type, op.as_deref())
        || !is_valid_id(&env.from)
    {
        return false;
    }
    if state
        .prompt_sessions
        .iter()
        .any(|s| s.device_id == env.from)
    {
        return true;
    }
    if state.prompt_sessions.len() >= PROMPT_SESSION_MAX {
        return false;
    }
    let display_name = work.ctx.roster.display_name(&env.from);
    work.effects.push(grant_entry(
        activity::LOG_SESSION_STARTED,
        &env.from,
        display_name.as_deref(),
    ));
    state.prompt_sessions.push(PromptSession {
        device_id: env.from.clone(),
        display_name,
    });
    true
}

fn end_session(
    state: &mut GateState,
    mut work: Work,
    device_id: &str,
    key: &str,
    reason: &str,
) -> StepResult {
    if let Some(index) = state
        .prompt_sessions
        .iter()
        .position(|s| s.device_id == device_id)
    {
        let session = state.prompt_sessions[index].clone();
        state.prompt_sessions.retain(|s| s.device_id != device_id);
        work.audit.record(
            device_id,
            PROMPT_SESSION_TOKEN,
            AuditVerdict::Revoke,
            Some(reason),
        );
        work.effects
            .push(grant_entry(key, device_id, session.display_name.as_deref()));
    }
    StepResult::effects(work.finish(state))
}

/// EN: A request that arrived before its peer disconnected cannot start a grant afterwards.
fn forget_peer_offers(state: &mut GateState, device_id: &str) -> bool {
    let mut changed = false;
    for record in state.held.iter_mut() {
        if !record.offers_prompt_session {
            continue;
        }
        if record.command.get("from").and_then(Value::as_str) == Some(device_id) {
            record.offers_prompt_session = false;
            changed = true;
        }
    }
    changed
}

/// EN: Fail closed without storage: no grant and no open offer survives.
pub fn abandon_sessions(state: &mut GateState) -> StepResult {
    let mut effects = Vec::new();
    let mut changed = !state.prompt_sessions.is_empty();
    for session in state.prompt_sessions.drain(..) {
        effects.push(grant_entry(
            activity::LOG_SESSION_REVOKED,
            &session.device_id,
            session.display_name.as_deref(),
        ));
    }
    for record in state.held.iter_mut() {
        if record.offers_prompt_session {
            record.offers_prompt_session = false;
            changed = true;
        }
    }
    if changed {
        effects.push(view_effect(state));
    }
    StepResult::effects(effects)
}

pub fn ends_sessions(event: &GateEvent) -> bool {
    matches!(
        event,
        GateEvent::SessionRevoke { .. } | GateEvent::PeerGone { .. } | GateEvent::VaultChanged
    )
}

/// EN: Events settled without storage; `None` when a snapshot is needed.
fn without_snapshot(state: &mut GateState, event: &GateEvent) -> Option<StepResult> {
    match event {
        GateEvent::AbandonSessions => Some(abandon_sessions(state)),
        GateEvent::Replied { to, command } => match Envelope::of(command) {
            Some(env) => {
                let request =
                    activity_level::take_running(&mut state.running_logs, to, command, &env);
                Some(StepResult::effects(vec![activity::result_entry(
                    to, command, &env, request,
                )]))
            }
            None => Some(StepResult::effects(Vec::new())),
        },
        GateEvent::PeerGone { device_id } => {
            activity_level::forget_running_peer(&mut state.running_logs, device_id);
            let changed = forget_peer_offers(state, device_id);
            if state
                .prompt_sessions
                .iter()
                .any(|s| &s.device_id == device_id)
            {
                return None;
            }
            if changed {
                return Some(StepResult::effects(vec![view_effect(state)]));
            }
            Some(StepResult::effects(Vec::new()))
        }
        GateEvent::VaultChanged => {
            let pending = state.held.iter().any(|r| r.offers_prompt_session);
            if state.prompt_sessions.is_empty() && !pending {
                return Some(StepResult::effects(Vec::new()));
            }
            None
        }
        GateEvent::SessionRevoke { .. } => {
            if state.prompt_sessions.is_empty() {
                return Some(StepResult::effects(Vec::new()));
            }
            None
        }
        _ => None,
    }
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
            work.verdict(
                activity::LOG_BLOCKED,
                &pending.command,
                &env,
                CONFIRM_MISMATCH_REASON,
                true,
            );
        }
        return StepResult::click(work.finish(state), false);
    }
    let wants_session = grant == Some(PROMPT_SESSION_TOKEN);
    let duration = match grant {
        None => None,
        Some(_) if wants_session => None,
        Some(token) => match GrantDuration::from_token(token) {
            Some(d) => Some((d, token)),
            None => return StepResult::click(work.finish(state), false),
        },
    };
    let Some(env) = Envelope::of(&pending.command) else {
        return StepResult::click(work.finish(state), false);
    };
    let action = if duration.is_some() || wants_session {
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
        work.verdict(
            activity::LOG_BLOCKED,
            &pending.command,
            &env,
            reason.token(),
            true,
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
                work.effects.push(grant_entry(
                    activity::LOG_WINDOW_GRANTED,
                    &env.from,
                    record.display_name.as_deref(),
                ));
            }
        }
    }
    if wants_session && start_session(state, &mut work, &record, &env) {
        granted = Some(SESSION_GRANTED_REASON.to_string());
    }
    work.verdict(activity::LOG_APPROVED, &record.command, &env, "", false);
    work.audit.record(
        &env.from,
        &env.command_type,
        AuditVerdict::Approve,
        granted.as_deref(),
    );
    work.notice(&env, NoticeState::Approved);
    activity_level::remember_running(&mut state.running_logs, &env, LogLevel::Info);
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
        work.verdict(activity::LOG_DENIED, &record.command, &env, "", true);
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
    if let Some(result) = without_snapshot(state, &event) {
        return result;
    }
    let Some(snapshot) = snapshot else {
        return StepResult::effects(vec![Effect::NeedSnapshot]);
    };
    let Some(ids) = ids else {
        return StepResult::effects(Vec::new());
    };
    let mut work = Work::new(Context::derive(snapshot, now_ms), ids);
    work.settle_sessions(state);
    match event {
        GateEvent::Approve {
            hold_id,
            grant,
            confirm,
        } => approve(state, work, &hold_id, grant.as_deref(), &confirm),
        GateEvent::Deny { hold_id } => deny(state, work, &hold_id),
        GateEvent::Engage { hold_id } => engage(state, work, &hold_id),
        GateEvent::Release { hold_id } => release(state, work, &hold_id),
        GateEvent::Tick | GateEvent::VaultChanged => tick(state, work),
        GateEvent::SessionRevoke { device_id } => end_session(
            state,
            work,
            &device_id,
            activity::LOG_SESSION_REVOKED,
            SESSION_REVOKED_REASON,
        ),
        GateEvent::PeerGone { device_id } => end_session(
            state,
            work,
            &device_id,
            activity::LOG_SESSION_DISCONNECTED,
            SESSION_DISCONNECTED_REASON,
        ),
        GateEvent::Inbound { .. } | GateEvent::Replied { .. } | GateEvent::AbandonSessions => {
            StepResult::effects(Vec::new())
        }
    }
}
