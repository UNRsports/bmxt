//! EN: `password -…` prompt dialogues as a sans-IO state machine (todo §38.K step 3). Each call
//!     gets the opaque state, one event, the raw stored values and — for this call only — the
//!     typed answer and the secrets the host holds; it returns the next state, the turn to show
//!     (i18n keys, never translated text) and effects. The state never contains a password: the
//!     host keeps typed secrets in two slots named by `hold` effects and drops them on `forget`.
//! JA: `password -…` の対話を I/O なしの状態機械として扱う（todo §38.K の 3 段目）。呼び出しごとに
//!     不透明な状態 · 出来事 1 つ · 生の保存値と、その呼び出しの間だけ入力値とホストが預かる秘密を
//!     受け取り、次の状態 · 表示する turn（翻訳前の i18n キー）· 指示を返す。状態にパスワードは入らない。
//!     入力された秘密はホストが `hold` で指定された 2 つの枠に預かり、`forget` で捨てる。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::approval::{approval_session_active, approval_session_remaining_ms};
use crate::ops::{
    run_on_view, storage_view, OpEnv, OpError, PendingJoin, Secrets, StorageView, VaultEffect,
    VaultOp, VaultStorage,
};
use crate::storage_state::VaultStatus;

pub const PASSWORD_MAX_ATTEMPTS: u32 = 3;
pub const PURGE_CONFIRM_WORD: &str = "discard";
pub const RESET_CONFIRM_WORD: &str = "reset";
/// EN: Inviter names come from another device: control characters dropped, length capped (UTF-8 bytes).
const DIALOGUE_NAME_MAX_BYTES: usize = 192;
const DEFAULT_SESSION_MINUTES: u32 = 5;

const LEGACY_PURGE_TARGETS: [&str; 6] = [
    "security.legacy.target.family",
    "security.legacy.target.roster",
    "security.legacy.target.peerGrants",
    "security.legacy.target.windowGrants",
    "security.legacy.target.discovery",
    "security.legacy.target.setupSession",
];
const LEGACY_PURGE_KEPT: [&str; 3] = [
    "security.legacy.kept.device",
    "security.legacy.kept.uiSettings",
    "security.legacy.kept.history",
];
const RESET_TARGETS: [&str; 8] = [
    "security.password.reset.target.vault",
    "security.password.reset.target.family",
    "security.password.reset.target.roster",
    "security.password.reset.target.peerGrants",
    "security.password.reset.target.windowGrants",
    "security.password.reset.target.discovery",
    "security.password.reset.target.setupSession",
    "security.password.reset.target.pendingJoin",
];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PasswordOp {
    Status,
    Set,
    Unlock,
    Lock,
    Change,
    Session,
    Join,
    PurgeLegacy,
    Reset,
}

impl PasswordOp {
    pub fn parse(token: &str) -> Option<Self> {
        match token {
            "status" => Some(Self::Status),
            "set" => Some(Self::Set),
            "unlock" => Some(Self::Unlock),
            "lock" => Some(Self::Lock),
            "change" => Some(Self::Change),
            "session" => Some(Self::Session),
            "join" => Some(Self::Join),
            "purge_legacy" => Some(Self::PurgeLegacy),
            "reset" => Some(Self::Reset),
            _ => None,
        }
    }
}

/// EN: `"5"` / `"15"` → minutes; anything else → none.
pub fn parse_session_minutes(raw: &str) -> Option<u32> {
    match raw {
        "5" => Some(5),
        "15" => Some(15),
        _ => None,
    }
}

/// EN: Whether a `password_op` UiAction may start a dialogue (`session` needs 5 or 15 minutes).
pub fn password_dialogue_accepts(op: &str, minutes: &str) -> bool {
    match PasswordOp::parse(op) {
        Some(PasswordOp::Session) => parse_session_minutes(minutes).is_some(),
        Some(_) => true,
        None => false,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "id", rename_all = "snake_case")]
enum Step {
    Idle,
    Password,
    Current,
    New { has_current: bool },
    Repeat { has_current: bool },
    Confirm { purge: bool },
}

/// EN: Opaque to the host. Holds no secret.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct DialogueState {
    op: PasswordOp,
    minutes: Option<u32>,
    step: Step,
    failures: u32,
    after_reset: bool,
}

impl Default for DialogueState {
    fn default() -> Self {
        DialogueState {
            op: PasswordOp::Status,
            minutes: None,
            step: Step::Idle,
            failures: 0,
            after_reset: false,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DialogueEvent {
    Start {
        op: PasswordOp,
        minutes: Option<u32>,
    },
    Answer,
    Cancel,
}

/// EN: The typed answer and the held secrets, for this call only.
#[derive(Clone, Copy)]
pub struct DialogueInput<'a> {
    pub answer: &'a str,
    pub held_current: &'a str,
    pub held_first: &'a str,
}

/// EN: One output line: an i18n key (`security.*`) with parameters. `remainingMs` is drawn by the
///     host as minutes and seconds.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Line {
    pub key: &'static str,
    #[serde(skip_serializing_if = "BTreeMap::is_empty")]
    pub params: BTreeMap<&'static str, Param>,
    #[serde(skip_serializing_if = "is_false")]
    pub bullet: bool,
    #[serde(rename = "remainingMs", skip_serializing_if = "Option::is_none")]
    pub remaining_ms: Option<i64>,
}

fn is_false(value: &bool) -> bool {
    !*value
}

/// EN: A parameter is literal text or another (translated) line.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(untagged)]
pub enum Param {
    Text(String),
    Line(Box<Line>),
}

impl Line {
    fn key(key: &'static str) -> Self {
        Line {
            key,
            params: BTreeMap::new(),
            bullet: false,
            remaining_ms: None,
        }
    }

    fn bullet(key: &'static str) -> Self {
        Line {
            bullet: true,
            ..Line::key(key)
        }
    }

    fn text(mut self, name: &'static str, value: String) -> Self {
        self.params.insert(name, Param::Text(value));
        self
    }

    fn line(mut self, name: &'static str, value: Line) -> Self {
        self.params.insert(name, Param::Line(Box::new(value)));
        self
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum AskKind {
    /// EN: Separate `type=password` field.
    Secret,
    /// EN: Plain text confirmation word on the prompt line.
    Confirm,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct Ask {
    pub kind: AskKind,
    pub label: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Outcome {
    Continue,
    Done,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct Turn {
    pub outcome: Outcome,
    pub lines: Vec<Line>,
    pub ask: Option<Ask>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum HeldSlot {
    Current,
    First,
}

/// EN: Secret handling by the host: keep this call's answer in a slot, or drop every slot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SecretEffect {
    Hold { slot: HeldSlot },
    Forget,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(untagged)]
pub enum DialogueEffect {
    Vault(VaultEffect),
    Secret(SecretEffect),
}

#[derive(Debug, Clone, PartialEq)]
pub struct DialogueStep {
    pub state: DialogueState,
    pub turn: Turn,
    pub effects: Vec<DialogueEffect>,
}

struct Machine<'a> {
    state: DialogueState,
    view: StorageView,
    input: DialogueInput<'a>,
    env: &'a OpEnv<'a>,
    effects: Vec<DialogueEffect>,
}

fn secret_ask(label: &'static str) -> Option<Ask> {
    Some(Ask {
        kind: AskKind::Secret,
        label,
    })
}

fn confirm_ask() -> Option<Ask> {
    Some(Ask {
        kind: AskKind::Confirm,
        label: "security.password.ask.confirmWord",
    })
}

/// EN: Errors that mean "type the password again" rather than "stop".
fn is_retryable(code: &str) -> bool {
    matches!(
        code,
        "crypto"
            | "password_too_short"
            | "password_too_long"
            | "password_too_long_input"
            | "password_control_char"
    )
}

/// EN: Vault error → security message.
pub fn error_line(err: OpError) -> Line {
    if err.code == "older_generation" {
        let found = err.key_gen.unwrap_or(1);
        return Line::key("security.vault.olderGeneration").text("found", found.to_string());
    }
    let key = match err.code {
        "crypto" => "security.vault.wrongPassword",
        "legacy_invite" => "security.vault.inviteLegacy",
        "invalid_invite" => "security.vault.inviteInvalid",
        "invalid_document" => "security.vault.invalidDocument",
        "password_too_short" => "security.vault.password.password_too_short",
        "password_too_long" | "password_too_long_input" => {
            "security.vault.password.password_too_long"
        }
        "password_control_char" => "security.vault.password.password_control_char",
        "legacy_pending" => "security.vault.error.legacy_pending",
        "no_vault" => "security.vault.error.no_vault",
        "vault_exists" => "security.vault.error.vault_exists",
        "locked" => "security.vault.error.locked",
        "session_unavailable" => "security.vault.error.session_unavailable",
        "no_pending" => "security.vault.error.no_pending",
        "newer_vault" => "security.vault.guidance.newer",
        "newer_generation" => "security.vault.guidance.newerInvite",
        _ => {
            return Line::key("security.vault.error.generic").text("code", err.code.to_string());
        }
    };
    Line::key(key)
}

/// EN: Strip control characters (C0, DEL, C1) and cap the length of a peer-supplied name.
fn sanitize_name(raw: &str) -> String {
    let filtered: String = raw
        .chars()
        .filter(|ch| {
            let code = u32::from(*ch);
            !(code < 0x20 || code == 0x7f || (0x80..0xa0).contains(&code))
        })
        .collect();
    bmxt_text::clip_utf8(&filtered, DIALOGUE_NAME_MAX_BYTES).to_string()
}

impl<'a> Machine<'a> {
    fn finish(&mut self, outcome: Outcome, lines: Vec<Line>) -> Turn {
        self.state.step = Step::Idle;
        self.effects
            .push(DialogueEffect::Secret(SecretEffect::Forget));
        Turn {
            outcome,
            lines,
            ask: None,
        }
    }

    fn done(&mut self, lines: Vec<Line>) -> Turn {
        self.finish(Outcome::Done, lines)
    }

    fn failed(&mut self, lines: Vec<Line>) -> Turn {
        self.finish(Outcome::Failed, lines)
    }

    fn ask(&mut self, step: Step, lines: Vec<Line>, ask: Option<Ask>) -> Turn {
        self.state.step = step;
        Turn {
            outcome: Outcome::Continue,
            lines,
            ask,
        }
    }

    fn hold(&mut self, slot: HeldSlot) {
        self.effects
            .push(DialogueEffect::Secret(SecretEffect::Hold { slot }));
    }

    fn status(&self) -> &VaultStatus {
        &self.view.state.status
    }

    /// EN: Run a vault operation; its effects are queued only when it succeeded.
    fn run(
        &mut self,
        op: VaultOp,
        secrets: Secrets<'_>,
    ) -> Result<serde_json::Map<String, serde_json::Value>, OpError> {
        let outcome = run_on_view(&self.view, &op, secrets, self.env);
        for effect in outcome.effects {
            self.effects.push(DialogueEffect::Vault(effect));
        }
        outcome.result
    }

    fn cancel_key(&self) -> &'static str {
        match (self.state.op, self.state.after_reset) {
            (PasswordOp::PurgeLegacy, false) => "security.password.purge.declined",
            (PasswordOp::Reset, false) => "security.password.reset.declined",
            _ => "security.password.cancelled",
        }
    }

    /// EN: Lines that stop an op when the vault is not usable; `None` when it is.
    fn blocked_by_status(&self) -> Option<Vec<Line>> {
        match self.status() {
            VaultStatus::Legacy => Some(vec![
                Line::key("security.vault.error.legacy_pending"),
                Line::key("security.password.hint.legacy"),
            ]),
            VaultStatus::None => Some(vec![
                Line::key("security.vault.error.no_vault"),
                Line::key("security.password.hint.none"),
            ]),
            VaultStatus::Newer { .. } => Some(vec![Line::key("security.vault.guidance.newer")]),
            VaultStatus::Locked { .. } | VaultStatus::Unlocked { .. } => None,
        }
    }

    fn state_text(&self) -> Line {
        match self.status() {
            VaultStatus::Legacy => Line::key("security.password.state.legacy"),
            VaultStatus::None => Line::key("security.password.state.none"),
            VaultStatus::Newer { key_gen } => {
                Line::key("security.password.state.newer").text("keyGen", key_gen.to_string())
            }
            VaultStatus::Locked { .. } => Line::key("security.password.state.locked"),
            VaultStatus::Unlocked { .. } => Line::key("security.password.state.unlocked"),
        }
    }

    fn status_lines(&self) -> Vec<Line> {
        let mut lines =
            vec![Line::key("security.password.status.line").line("state", self.state_text())];
        let family = match self.status() {
            VaultStatus::Locked { family_id } | VaultStatus::Unlocked { family_id, .. } => {
                Some(family_id.clone())
            }
            _ => None,
        };
        if let Some(family_id) = family {
            lines.push(match family_id {
                None => Line::key("security.password.status.noFamily"),
                Some(id) => Line::key("security.password.status.family").text("familyId", id),
            });
        }
        if let VaultStatus::Unlocked {
            approval_expires_at_ms,
            ..
        } = self.status()
        {
            let now = self.env.now_ms;
            if approval_session_active(*approval_expires_at_ms, now) {
                let mut line = Line::key("security.password.status.session");
                line.remaining_ms =
                    Some(approval_session_remaining_ms(*approval_expires_at_ms, now));
                lines.push(line);
            } else {
                lines.push(Line::key("security.password.status.noSession"));
            }
        }
        let pending = matches!(self.view.pending, PendingJoin::Waiting { .. });
        let usable = !matches!(
            self.status(),
            VaultStatus::Legacy | VaultStatus::Newer { .. }
        );
        if pending && usable {
            lines.push(Line::key("security.password.status.pendingJoin"));
        }
        match self.status() {
            VaultStatus::Legacy => lines.push(Line::key("security.password.hint.legacy")),
            VaultStatus::None => lines.push(Line::key("security.password.hint.none")),
            VaultStatus::Locked { .. } => lines.push(Line::key("security.password.hint.locked")),
            _ => {}
        }
        lines
    }

    fn start(&mut self, op: PasswordOp, minutes: Option<u32>) -> Turn {
        self.state = DialogueState {
            op,
            minutes,
            ..DialogueState::default()
        };
        match op {
            PasswordOp::Status => {
                let lines = self.status_lines();
                self.done(lines)
            }
            PasswordOp::Lock => self.lock(),
            PasswordOp::Set => self.start_set(),
            PasswordOp::Unlock => self.start_unlock(),
            PasswordOp::Change => self.start_change(),
            PasswordOp::Session => self.start_session(),
            PasswordOp::Join => self.start_join(),
            PasswordOp::PurgeLegacy => self.start_purge(),
            PasswordOp::Reset => self.start_reset(),
        }
    }

    fn lock(&mut self) -> Turn {
        match self.status() {
            VaultStatus::Unlocked { .. } => match self.run(VaultOp::Lock, Secrets::NONE) {
                Ok(_) => self.done(vec![Line::key("security.password.lock.done")]),
                Err(err) => self.failed(vec![error_line(err)]),
            },
            VaultStatus::Locked { .. } => {
                self.done(vec![Line::key("security.password.lock.already")])
            }
            _ => {
                let lines = self.status_lines();
                self.done(lines)
            }
        }
    }

    fn start_set(&mut self) -> Turn {
        match self.status() {
            VaultStatus::Legacy => self.failed(vec![
                Line::key("security.vault.error.legacy_pending"),
                Line::key("security.password.hint.legacy"),
            ]),
            VaultStatus::Newer { .. } => {
                self.failed(vec![Line::key("security.vault.guidance.newer")])
            }
            VaultStatus::None => self.ask(
                Step::New { has_current: false },
                vec![
                    Line::key("security.password.set.lead"),
                    Line::key("security.vault.agentWarning"),
                ],
                secret_ask("security.password.ask.newPassword"),
            ),
            VaultStatus::Locked { .. } | VaultStatus::Unlocked { .. } => self.failed(vec![
                Line::key("security.vault.error.vault_exists"),
                Line::key("security.password.hint.change"),
            ]),
        }
    }

    fn start_unlock(&mut self) -> Turn {
        if let Some(lines) = self.blocked_by_status() {
            return self.failed(lines);
        }
        if matches!(self.status(), VaultStatus::Unlocked { .. }) {
            return self.done(vec![Line::key("security.password.unlock.already")]);
        }
        self.ask(
            Step::Password,
            vec![Line::key("security.vault.agentWarning")],
            secret_ask("security.password.ask.password"),
        )
    }

    fn start_change(&mut self) -> Turn {
        if let Some(lines) = self.blocked_by_status() {
            return self.failed(lines);
        }
        self.ask(
            Step::Current,
            vec![
                Line::key("security.password.change.lead"),
                Line::key("security.vault.agentWarning"),
            ],
            secret_ask("security.password.ask.current"),
        )
    }

    fn session_minutes(&self) -> u32 {
        self.state.minutes.unwrap_or(DEFAULT_SESSION_MINUTES)
    }

    fn start_session(&mut self) -> Turn {
        if let Some(lines) = self.blocked_by_status() {
            return self.failed(lines);
        }
        let minutes = self.session_minutes().to_string();
        self.ask(
            Step::Password,
            vec![
                Line::key("security.password.session.lead").text("minutes", minutes),
                Line::key("security.vault.agentWarning"),
            ],
            secret_ask("security.password.ask.password"),
        )
    }

    fn start_join(&mut self) -> Turn {
        match self.status() {
            VaultStatus::Legacy => {
                return self.failed(vec![
                    Line::key("security.vault.error.legacy_pending"),
                    Line::key("security.password.hint.legacy"),
                ]);
            }
            VaultStatus::Newer { .. } => {
                return self.failed(vec![Line::key("security.vault.guidance.newer")]);
            }
            _ => {}
        }
        if !matches!(self.view.pending, PendingJoin::Waiting { .. }) {
            return self.failed(vec![
                Line::key("security.vault.error.no_pending"),
                Line::key("security.password.hint.pair"),
            ]);
        }
        self.ask(
            Step::Password,
            vec![
                Line::key("security.password.join.lead"),
                Line::key("security.vault.agentWarning"),
            ],
            secret_ask("security.password.ask.invitePassword"),
        )
    }

    fn start_purge(&mut self) -> Turn {
        if !matches!(self.status(), VaultStatus::Legacy) {
            return self.done(vec![Line::key("security.password.purge.notNeeded")]);
        }
        let mut lines = vec![
            Line::key("security.legacy.title"),
            Line::key("security.legacy.reason"),
            Line::key("security.legacy.targetsTitle"),
        ];
        lines.extend(LEGACY_PURGE_TARGETS.iter().copied().map(Line::bullet));
        lines.push(Line::key("security.legacy.keptTitle"));
        lines.extend(LEGACY_PURGE_KEPT.iter().copied().map(Line::bullet));
        lines.push(Line::key("security.legacy.backup"));
        lines.push(Line::key("security.password.purge.confirmPrompt"));
        self.ask(Step::Confirm { purge: true }, lines, confirm_ask())
    }

    fn start_reset(&mut self) -> Turn {
        let mut lines = vec![
            Line::key("security.password.reset.title"),
            Line::key("security.password.reset.reason"),
            Line::key("security.password.reset.agent"),
            Line::key("security.password.reset.targetsTitle"),
        ];
        lines.extend(RESET_TARGETS.iter().copied().map(Line::bullet));
        lines.push(Line::key("security.password.reset.kept"));
        lines.push(Line::key("security.password.reset.confirmPrompt"));
        self.ask(Step::Confirm { purge: false }, lines, confirm_ask())
    }

    fn reply(&mut self) -> Turn {
        let answer = self.input.answer;
        match self.state.step {
            Step::Password => self.on_password(answer),
            Step::Current => {
                self.hold(HeldSlot::Current);
                self.ask(
                    Step::New { has_current: true },
                    Vec::new(),
                    secret_ask("security.password.ask.newPassword"),
                )
            }
            Step::New { has_current } => {
                self.hold(HeldSlot::First);
                self.ask(
                    Step::Repeat { has_current },
                    Vec::new(),
                    secret_ask("security.password.ask.repeat"),
                )
            }
            Step::Repeat { has_current } => self.on_repeat(has_current, answer),
            Step::Confirm { purge } => self.on_confirm(purge, answer),
            Step::Idle => self.failed(Vec::new()),
        }
    }

    /// EN: Count a failed entry; `Some` = the stop turn, `None` = may retry.
    fn count_failure(&mut self, lines: &[Line]) -> Option<Turn> {
        self.state.failures += 1;
        if self.state.failures >= PASSWORD_MAX_ATTEMPTS {
            let mut out = lines.to_vec();
            out.push(Line::key("security.password.tooManyAttempts"));
            return Some(self.failed(out));
        }
        None
    }

    fn on_confirm(&mut self, purge: bool, value: &str) -> Turn {
        let word = if purge {
            PURGE_CONFIRM_WORD
        } else {
            RESET_CONFIRM_WORD
        };
        if value.trim() != word {
            let key = self.cancel_key();
            return self.failed(vec![Line::key(key)]);
        }
        if purge {
            return match self.run(VaultOp::PurgeLegacy, Secrets::NONE) {
                Ok(extra) if extra.get("purged") == Some(&serde_json::Value::Bool(true)) => self
                    .done(vec![
                        Line::key("security.legacy.done"),
                        Line::key("security.password.purge.next"),
                    ]),
                Ok(_) => self.done(vec![Line::key("security.password.purge.notNeeded")]),
                Err(err) => self.failed(vec![error_line(err)]),
            };
        }
        if let Err(err) = self.run(VaultOp::Reset, Secrets::NONE) {
            return self.failed(vec![error_line(err)]);
        }
        self.state.after_reset = true;
        self.state.failures = 0;
        self.ask(
            Step::New { has_current: false },
            vec![
                Line::key("security.password.reset.done"),
                Line::key("security.password.set.lead"),
            ],
            secret_ask("security.password.ask.newPassword"),
        )
    }

    fn on_password(&mut self, value: &str) -> Turn {
        match self.state.op {
            PasswordOp::Join => match self.run(VaultOp::CompleteJoin, Secrets::one(value)) {
                Ok(extra) => {
                    let family_id = extra
                        .get("familyId")
                        .and_then(serde_json::Value::as_str)
                        .unwrap_or("")
                        .to_string();
                    let name = extra
                        .get("fromDisplayName")
                        .and_then(serde_json::Value::as_str)
                        .map(sanitize_name)
                        .unwrap_or_default();
                    self.done(vec![Line::key("security.password.join.done")
                        .text("familyId", family_id)
                        .text("name", name)])
                }
                Err(err) => self.retry_password(err),
            },
            PasswordOp::Session => {
                let minutes = self.session_minutes();
                match self.run(VaultOp::SessionOpen { minutes }, Secrets::one(value)) {
                    Ok(_) => self.done(vec![Line::key("security.password.session.done")
                        .text("minutes", minutes.to_string())]),
                    Err(err) => self.retry_password(err),
                }
            }
            _ => match self.run(VaultOp::Unlock, Secrets::one(value)) {
                Ok(_) => self.done(vec![Line::key("security.password.unlock.done")]),
                Err(err) => self.retry_password(err),
            },
        }
    }

    fn retry_password(&mut self, err: OpError) -> Turn {
        let line = error_line(err);
        if !is_retryable(err.code) {
            return self.failed(vec![line]);
        }
        if let Some(stop) = self.count_failure(std::slice::from_ref(&line)) {
            return stop;
        }
        let label = if self.state.op == PasswordOp::Join {
            "security.password.ask.invitePassword"
        } else {
            "security.password.ask.password"
        };
        self.ask(Step::Password, vec![line], secret_ask(label))
    }

    fn on_repeat(&mut self, has_current: bool, value: &str) -> Turn {
        let first = self.input.held_first;
        if first != value {
            let mismatch = Line::key("security.password.mismatch");
            if let Some(stop) = self.count_failure(std::slice::from_ref(&mismatch)) {
                return stop;
            }
            return self.ask(
                Step::New { has_current },
                vec![mismatch],
                secret_ask("security.password.ask.newPassword"),
            );
        }
        if !has_current {
            return match self.run(VaultOp::Create, Secrets::one(first)) {
                Ok(_) => {
                    let next = if self.state.after_reset {
                        "security.password.reset.after"
                    } else {
                        "security.password.set.next"
                    };
                    self.done(vec![
                        Line::key("security.password.set.done"),
                        Line::key(next),
                    ])
                }
                Err(err) => self.retry_new(err, false),
            };
        }
        let secrets = Secrets {
            first: self.input.held_current,
            second: first,
        };
        match self.run(VaultOp::Change, secrets) {
            Ok(_) => self.done(vec![Line::key("security.password.change.done")]),
            Err(err) => self.retry_new(err, true),
        }
    }

    fn retry_new(&mut self, err: OpError, has_current: bool) -> Turn {
        let line = error_line(err);
        if !is_retryable(err.code) {
            return self.failed(vec![line]);
        }
        if let Some(stop) = self.count_failure(std::slice::from_ref(&line)) {
            return stop;
        }
        if err.code == "crypto" && has_current {
            return self.ask(
                Step::Current,
                vec![line],
                secret_ask("security.password.ask.current"),
            );
        }
        self.ask(
            Step::New { has_current },
            vec![line],
            secret_ask("security.password.ask.newPassword"),
        )
    }
}

/**
 * EN: One dialogue step. `cancel` (and any non-answer input) ends the dialogue; an answer after
 *     the end fails without touching the vault.
 * JA: 対話の 1 手。`cancel`（回答以外の入力すべて）で終わる。終わった後の回答は金庫に触れずに失敗する。
 */
pub fn password_dialogue_step(
    state: DialogueState,
    event: DialogueEvent,
    storage: &VaultStorage,
    input: DialogueInput<'_>,
    env: &OpEnv<'_>,
) -> DialogueStep {
    let mut machine = Machine {
        state,
        view: storage_view(storage, env.now_ms),
        input,
        env,
        effects: Vec::new(),
    };
    let turn = match event {
        DialogueEvent::Start { op, minutes } => machine.start(op, minutes),
        DialogueEvent::Answer => machine.reply(),
        DialogueEvent::Cancel => {
            let key = machine.cancel_key();
            machine.failed(vec![Line::key(key)])
        }
    };
    DialogueStep {
        state: machine.state,
        turn,
        effects: machine.effects,
    }
}

/// EN: Turn for input the dialogue cannot read (malformed event, storage or clock).
pub fn invalid_input_step() -> DialogueStep {
    DialogueStep {
        state: DialogueState::default(),
        turn: Turn {
            outcome: Outcome::Failed,
            lines: vec![
                Line::key("security.vault.error.generic").text("code", "bad_input".to_string())
            ],
            ask: None,
        },
        effects: vec![DialogueEffect::Secret(SecretEffect::Forget)],
    }
}
