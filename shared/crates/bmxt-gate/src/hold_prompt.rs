//! EN: Approval picker prompt (todo §38.L). The held-request picker has its own prompt line; this
//!     state machine reads what the user typed there, decides the next question, and returns at
//!     most one action (approve / deny) for the host to hand to the gate. Approval needs the
//!     confirmation code shown for that request, an active approval session and a short delay
//!     after the request arrived; the gate checks the code again before running anything.
//!     Refusing needs none of these. Every message is an i18n key (`security.holdPrompt.*`).
//! JA: 承認 picker のプロンプト（todo §38.L）。保留要求の picker には専用のプロンプト行があり、
//!     この状態機械が入力を読み、次の問いを決め、ホストが gate へ渡す操作（承認 / 拒否）を高々 1 つ返す。
//!     承認にはその要求に表示した確認用の符号 · 承認中であること · 届いてから少し待つことが要る。
//!     gate も実行前に符号を確かめ直す。拒否にはどれも要らない。文言はすべて i18n キー。

use serde_json::{json, Value};

use bmxt_security::PROMPT_SESSION_TOKEN;

/// EN: Characters of a confirmation code (no look-alikes such as 0/O, 1/I/L, 2/Z, 5/S, 8/B).
const CONFIRM_ALPHABET: &[u8] = b"ACDEFHJKMNPRTUVWXY3479";
pub const CONFIRM_CODE_LEN: usize = 4;
/// EN: A request cannot be approved this soon after it arrived (a key press already in flight).
pub const HOLD_PROMPT_ARM_DELAY_MS: i64 = 800;
/// EN: Wrong codes allowed before the approval question ends.
pub const MAX_CODE_ATTEMPTS: u8 = 3;
/// EN: Wrong passwords allowed before the approval question ends.
pub const MAX_PASSWORD_ATTEMPTS: u8 = 3;
/// EN: Approval session lengths offered in the picker (`password -session 5|15`).
const SESSION_MINUTES_DEFAULT: u8 = 5;
const SESSION_MINUTES_LONG: u8 = 15;
/// EN: Longest error token from the host shown in `sessionFailed`.
const MAX_ERROR_TOKEN_BYTES: usize = 32;
/// EN: Longest prompt line read, in UTF-8 bytes (longer lines are refused as unknown).
pub const MAX_LINE_BYTES: usize = 192;

/// EN: `None` unless `bytes` has at least `CONFIRM_CODE_LEN` bytes.
pub fn confirm_code_from(bytes: &[u8]) -> Option<String> {
    if bytes.len() < CONFIRM_CODE_LEN {
        return None;
    }
    let mut code = String::with_capacity(CONFIRM_CODE_LEN);
    for byte in &bytes[..CONFIRM_CODE_LEN] {
        let index = usize::from(*byte) % CONFIRM_ALPHABET.len();
        code.push(char::from(CONFIRM_ALPHABET[index]));
    }
    Some(code)
}

/// EN: Typed code in canonical form (trimmed, upper case), or `None` when it cannot be a code.
pub fn normalize_confirm(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.len() != CONFIRM_CODE_LEN {
        return None;
    }
    let upper = trimmed.to_ascii_uppercase();
    if upper.bytes().all(|b| CONFIRM_ALPHABET.contains(&b)) {
        Some(upper)
    } else {
        None
    }
}

/// EN: True only for a non-empty expected code typed exactly (case-insensitive).
pub fn confirm_matches(expected: &str, typed: &str) -> bool {
    if expected.is_empty() {
        return false;
    }
    match normalize_confirm(typed) {
        Some(code) => code == expected,
        None => false,
    }
}

// EN: JSON is read and written by hand (`Value`); serde derives here cost ~45 KiB of WASM.

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub enum PromptState {
    #[default]
    Idle,
    /// EN: Approval is closed; asking how long to open it.
    Minutes {
        hold_id: String,
    },
    /// EN: Asking for the password in the prompt's masked field (the text never reaches here).
    Password {
        hold_id: String,
        minutes: u8,
        attempts: u8,
    },
    /// EN: The host is opening the approval session with the password it collected.
    Opening {
        hold_id: String,
        minutes: u8,
        attempts: u8,
    },
    Code {
        hold_id: String,
        attempts: u8,
    },
    Grant {
        hold_id: String,
        confirm: String,
    },
    /// EN: Non-browser sender: once, or until the prompt window closes (todo §49).
    SessionGrant {
        hold_id: String,
        confirm: String,
    },
}

fn str_field<'a>(value: &'a Value, name: &str) -> Option<&'a str> {
    value.get(name).and_then(Value::as_str)
}

fn u8_field(value: &Value, name: &str) -> Option<u8> {
    let raw = value.get(name)?.as_u64()?;
    u8::try_from(raw).ok()
}

fn session_minutes(raw: u8) -> Option<u8> {
    if raw == SESSION_MINUTES_DEFAULT || raw == SESSION_MINUTES_LONG {
        Some(raw)
    } else {
        None
    }
}

fn optional_i64(value: &Value, name: &str) -> Option<Option<i64>> {
    match value.get(name) {
        None | Some(Value::Null) => Some(None),
        Some(raw) => raw.as_i64().map(Some),
    }
}

impl PromptState {
    /// EN: `None` for anything but a state written by `to_value`.
    pub fn from_value(value: &Value) -> Option<PromptState> {
        match str_field(value, "step")? {
            "idle" => Some(PromptState::Idle),
            "minutes" => Some(PromptState::Minutes {
                hold_id: str_field(value, "holdId")?.to_string(),
            }),
            "password" => Some(PromptState::Password {
                hold_id: str_field(value, "holdId")?.to_string(),
                minutes: session_minutes(u8_field(value, "minutes")?)?,
                attempts: u8_field(value, "attempts")?,
            }),
            "opening" => Some(PromptState::Opening {
                hold_id: str_field(value, "holdId")?.to_string(),
                minutes: session_minutes(u8_field(value, "minutes")?)?,
                attempts: u8_field(value, "attempts")?,
            }),
            "code" => Some(PromptState::Code {
                hold_id: str_field(value, "holdId")?.to_string(),
                attempts: u8_field(value, "attempts")?,
            }),
            "grant" => Some(PromptState::Grant {
                hold_id: str_field(value, "holdId")?.to_string(),
                confirm: str_field(value, "confirm")?.to_string(),
            }),
            "session_grant" => Some(PromptState::SessionGrant {
                hold_id: str_field(value, "holdId")?.to_string(),
                confirm: str_field(value, "confirm")?.to_string(),
            }),
            _ => None,
        }
    }

    pub fn to_value(&self) -> Value {
        match self {
            PromptState::Idle => json!({ "step": "idle" }),
            PromptState::Minutes { hold_id } => json!({ "step": "minutes", "holdId": hold_id }),
            PromptState::Password {
                hold_id,
                minutes,
                attempts,
            } => {
                json!({ "step": "password", "holdId": hold_id, "minutes": minutes, "attempts": attempts })
            }
            PromptState::Opening {
                hold_id,
                minutes,
                attempts,
            } => {
                json!({ "step": "opening", "holdId": hold_id, "minutes": minutes, "attempts": attempts })
            }
            PromptState::Code { hold_id, attempts } => {
                json!({ "step": "code", "holdId": hold_id, "attempts": attempts })
            }
            PromptState::Grant { hold_id, confirm } => {
                json!({ "step": "grant", "holdId": hold_id, "confirm": confirm })
            }
            PromptState::SessionGrant { hold_id, confirm } => {
                json!({ "step": "session_grant", "holdId": hold_id, "confirm": confirm })
            }
        }
    }

    /// EN: The request this dialogue is about (`None` when idle).
    pub fn hold_id(&self) -> Option<&str> {
        match self {
            PromptState::Idle => None,
            PromptState::Minutes { hold_id }
            | PromptState::Password { hold_id, .. }
            | PromptState::Opening { hold_id, .. }
            | PromptState::Code { hold_id, .. }
            | PromptState::Grant { hold_id, .. }
            | PromptState::SessionGrant { hold_id, .. } => Some(hold_id),
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResultAction {
    Approve,
    Deny,
    /// EN: Opening the approval session with the password from the masked field.
    Session,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PromptEvent {
    /// EN: Enter on the picker prompt.
    Line { text: String },
    /// EN: Esc / Ctrl+C on the picker prompt.
    Cancel,
    /// EN: Enter on the masked field with a non-empty value. The value stays with the host.
    Secret,
    /// EN: What the gate (approve / deny) or the vault (session) answered for the action this
    ///     machine returned. `error` is the vault's error token for a refused session.
    Result {
        action: ResultAction,
        accepted: bool,
        error: Option<String>,
    },
}

/// EN: Host error tokens are shown as-is, so only short `[a-z_]` tokens pass.
fn error_token(raw: &str) -> Option<String> {
    if raw.is_empty() || raw.len() > MAX_ERROR_TOKEN_BYTES {
        return None;
    }
    if raw.bytes().all(|b| b.is_ascii_lowercase() || b == b'_') {
        Some(raw.to_string())
    } else {
        None
    }
}

impl PromptEvent {
    pub fn from_value(value: &Value) -> Option<PromptEvent> {
        match str_field(value, "kind")? {
            "line" => Some(PromptEvent::Line {
                text: str_field(value, "text")?.to_string(),
            }),
            "cancel" => Some(PromptEvent::Cancel),
            "secret" => Some(PromptEvent::Secret),
            "result" => {
                let action = match str_field(value, "action")? {
                    "approve" => ResultAction::Approve,
                    "deny" => ResultAction::Deny,
                    "session" => ResultAction::Session,
                    _ => return None,
                };
                let accepted = value.get("accepted")?.as_bool()?;
                let error = match value.get("error") {
                    None | Some(Value::Null) => None,
                    Some(raw) => {
                        Some(error_token(raw.as_str()?).unwrap_or_else(|| "unknown".to_string()))
                    }
                };
                Some(PromptEvent::Result {
                    action,
                    accepted,
                    error,
                })
            }
            _ => None,
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PromptHold {
    pub hold_id: String,
    pub confirm_code: String,
    pub offers_window_grant: bool,
    pub offers_prompt_session: bool,
    pub created_at_ms: i64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PromptContext {
    /// EN: Requests currently held (the gate `view`).
    pub holds: Vec<PromptHold>,
    /// EN: The request highlighted in the picker.
    pub selected_hold_id: Option<String>,
    /// EN: End of the approval session (`password -session`), from the vault status.
    pub approval_expires_at_ms: Option<i64>,
    pub now_ms: i64,
}

impl PromptContext {
    /// EN: `now_ms` comes from the caller's clock argument, never from the JSON.
    pub fn from_value(value: &Value, now_ms: i64) -> Option<PromptContext> {
        let mut holds = Vec::new();
        for raw in value.get("holds")?.as_array()? {
            holds.push(PromptHold {
                hold_id: str_field(raw, "holdId")?.to_string(),
                confirm_code: str_field(raw, "confirmCode")?.to_string(),
                offers_window_grant: raw.get("offersWindowGrant")?.as_bool()?,
                offers_prompt_session: match raw.get("offersPromptSession") {
                    None => false,
                    Some(flag) => flag.as_bool()?,
                },
                created_at_ms: raw.get("createdAtMs")?.as_i64()?,
            });
        }
        let selected_hold_id = match value.get("selectedHoldId") {
            None | Some(Value::Null) => None,
            Some(raw) => Some(raw.as_str()?.to_string()),
        };
        Some(PromptContext {
            holds,
            selected_hold_id,
            approval_expires_at_ms: optional_i64(value, "approvalExpiresAtMs")?,
            now_ms,
        })
    }
}

/// EN: One output line: an i18n key and its literal parameters.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PromptLine {
    pub key: &'static str,
    pub params: Vec<(&'static str, String)>,
}

impl PromptLine {
    fn key(key: &'static str) -> Self {
        PromptLine {
            key,
            params: Vec::new(),
        }
    }

    fn param(mut self, name: &'static str, value: String) -> Self {
        self.params.push((name, value));
        self
    }

    fn to_value(&self) -> Value {
        let mut params = serde_json::Map::new();
        for (name, value) in &self.params {
            params.insert((*name).to_string(), Value::String(value.clone()));
        }
        json!({ "key": self.key, "params": params })
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PromptAction {
    Approve {
        hold_id: String,
        confirm: String,
        grant: Option<&'static str>,
    },
    Deny {
        hold_id: String,
    },
    /// EN: Open the approval session with the password the host collected in the masked field.
    OpenSession {
        hold_id: String,
        minutes: u8,
    },
}

impl PromptAction {
    fn to_value(&self) -> Value {
        match self {
            PromptAction::OpenSession { hold_id, minutes } => {
                json!({ "kind": "open_session", "holdId": hold_id, "minutes": minutes })
            }
            PromptAction::Approve {
                hold_id,
                confirm,
                grant,
            } => {
                json!({ "kind": "approve", "holdId": hold_id, "confirm": confirm, "grant": grant })
            }
            PromptAction::Deny { hold_id } => json!({ "kind": "deny", "holdId": hold_id }),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PromptTurn {
    pub lines: Vec<PromptLine>,
    /// EN: Label key of the prompt line for the next input.
    pub ask: &'static str,
    pub action: Option<PromptAction>,
    /// EN: The next input is a password: masked, never echoed, never kept in history.
    pub secret: bool,
    /// EN: The dialogue on this request started (the host stops its clock).
    pub engage: Option<String>,
    /// EN: The dialogue on this request ended (the host restarts its clock, after the action).
    pub release: Option<String>,
}

fn optional_string(value: &Option<String>) -> Value {
    match value {
        Some(text) => Value::String(text.clone()),
        None => Value::Null,
    }
}

impl PromptTurn {
    pub fn to_value(&self) -> Value {
        let lines: Vec<Value> = self.lines.iter().map(PromptLine::to_value).collect();
        let action = match &self.action {
            Some(action) => action.to_value(),
            None => Value::Null,
        };
        json!({
            "lines": lines,
            "ask": self.ask,
            "action": action,
            "secret": self.secret,
            "engage": optional_string(&self.engage),
            "release": optional_string(&self.release),
        })
    }
}

/// EN: A word the prompt accepts at the current step, with the i18n key of its help text.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PromptCandidate {
    pub token: &'static str,
    pub help: &'static str,
}

const fn candidate(token: &'static str, help: &'static str) -> PromptCandidate {
    PromptCandidate { token, help }
}

const CANDIDATE_CANCEL: PromptCandidate = candidate("cancel", "security.holdPrompt.cand.cancel");

const IDLE_CANDIDATES: &[PromptCandidate] = &[
    candidate("approve", "security.holdPrompt.cand.approve"),
    candidate("deny", "security.holdPrompt.cand.deny"),
    candidate("help", "security.holdPrompt.cand.help"),
];

const MINUTES_CANDIDATES: &[PromptCandidate] = &[
    candidate("5", "security.holdPrompt.cand.minutesShort"),
    candidate("15", "security.holdPrompt.cand.minutesLong"),
    CANDIDATE_CANCEL,
];

const GRANT_CANDIDATES: &[PromptCandidate] = &[
    candidate("1", "security.holdPrompt.cand.grantOnce"),
    candidate("2", "security.holdPrompt.cand.grantShort"),
    candidate("3", "security.holdPrompt.cand.grantLong"),
    candidate("4", "security.holdPrompt.cand.grantBrowserSession"),
    CANDIDATE_CANCEL,
];

const SESSION_GRANT_CANDIDATES: &[PromptCandidate] = &[
    candidate("1", "security.holdPrompt.cand.grantOnce"),
    candidate("2", "security.holdPrompt.cand.grantPromptSession"),
    CANDIDATE_CANCEL,
];

const CODE_CANDIDATES: &[PromptCandidate] = &[CANDIDATE_CANCEL];

/**
 * EN: Words to offer in the picker's candidate menu for the current step. The confirmation code
 *     and the password are never offered: the person must read and type them.
 * JA: 候補メニューに出す語（段ごと）。確認用の符号とパスワードは候補にしない（人が読んで打つ）。
 */
pub fn prompt_candidates(state: &PromptState) -> &'static [PromptCandidate] {
    match state {
        PromptState::Idle => IDLE_CANDIDATES,
        PromptState::Minutes { .. } => MINUTES_CANDIDATES,
        PromptState::Code { .. } => CODE_CANDIDATES,
        PromptState::Grant { .. } => GRANT_CANDIDATES,
        PromptState::SessionGrant { .. } => SESSION_GRANT_CANDIDATES,
        PromptState::Password { .. } | PromptState::Opening { .. } => &[],
    }
}

/// EN: Help keys of every candidate (both locales must define them).
pub const CANDIDATE_KEYS: &[&str] = &[
    "security.holdPrompt.cand.cancel",
    "security.holdPrompt.cand.approve",
    "security.holdPrompt.cand.deny",
    "security.holdPrompt.cand.help",
    "security.holdPrompt.cand.minutesShort",
    "security.holdPrompt.cand.minutesLong",
    "security.holdPrompt.cand.grantOnce",
    "security.holdPrompt.cand.grantShort",
    "security.holdPrompt.cand.grantLong",
    "security.holdPrompt.cand.grantBrowserSession",
    "security.holdPrompt.cand.grantPromptSession",
];

/// EN: Every key this module emits (both locales must define them).
pub const PROMPT_KEYS: &[&str] = &[
    ASK_COMMAND,
    ASK_CODE,
    ASK_GRANT,
    ASK_SESSION_GRANT,
    ASK_MINUTES,
    ASK_PASSWORD,
    ASK_WAIT,
    AGENT_WARNING,
    "security.holdPrompt.help",
    "security.holdPrompt.unknown",
    "security.holdPrompt.noSelection",
    "security.holdPrompt.sessionNeeded",
    "security.holdPrompt.sessionIntro",
    "security.holdPrompt.minutesInvalid",
    "security.holdPrompt.passwordIntro",
    "security.holdPrompt.passwordWrong",
    "security.holdPrompt.passwordTooMany",
    "security.holdPrompt.sessionFailed",
    "security.holdPrompt.sessionOpened",
    "security.holdPrompt.justArrived",
    "security.holdPrompt.codeIntro",
    "security.holdPrompt.codeWrong",
    "security.holdPrompt.codeTooMany",
    "security.holdPrompt.gone",
    "security.holdPrompt.cancelled",
    "security.holdPrompt.grantChoices",
    "security.holdPrompt.grantInvalid",
    "security.holdPrompt.sessionGrantChoices",
    "security.holdPrompt.sessionGrantInvalid",
    "security.holdPrompt.approved",
    "security.holdPrompt.approveFailed",
    "security.holdPrompt.denied",
    "security.holdPrompt.denyFailed",
];

const ASK_COMMAND: &str = "security.holdPrompt.ask.command";
const ASK_CODE: &str = "security.holdPrompt.ask.code";
const ASK_GRANT: &str = "security.holdPrompt.ask.grant";
const ASK_SESSION_GRANT: &str = "security.holdPrompt.ask.sessionGrant";
const ASK_MINUTES: &str = "security.holdPrompt.ask.minutes";
const ASK_PASSWORD: &str = "security.holdPrompt.ask.password";
const ASK_WAIT: &str = "security.holdPrompt.ask.wait";
const AGENT_WARNING: &str = "security.vault.agentWarning";

fn is_cancel_word(text: &str) -> bool {
    matches!(text, "q" | "Q" | "cancel")
}

fn grant_of(text: &str) -> Option<Option<&'static str>> {
    match text {
        "1" | "once" => Some(None),
        "2" | "min15" => Some(Some("min15")),
        "3" | "hour1" => Some(Some("hour1")),
        "4" | "browser_session" => Some(Some("browser_session")),
        _ => None,
    }
}

fn session_grant_of(text: &str) -> Option<Option<&'static str>> {
    match text {
        "1" | "once" => Some(None),
        "2" | "prompt_session" => Some(Some(PROMPT_SESSION_TOKEN)),
        _ => None,
    }
}

fn approval_active(context: &PromptContext) -> bool {
    match context.approval_expires_at_ms {
        Some(until) => until > context.now_ms,
        None => false,
    }
}

fn find_hold<'a>(context: &'a PromptContext, hold_id: &str) -> Option<&'a PromptHold> {
    context.holds.iter().find(|h| h.hold_id == hold_id)
}

fn turn(lines: Vec<PromptLine>, ask: &'static str, action: Option<PromptAction>) -> PromptTurn {
    PromptTurn {
        lines,
        ask,
        action,
        secret: ask == ASK_PASSWORD,
        engage: None,
        release: None,
    }
}

fn ask_code(state: &mut PromptState, hold_id: String, mut lines: Vec<PromptLine>) -> PromptTurn {
    *state = PromptState::Code {
        hold_id,
        attempts: 0,
    };
    lines.push(PromptLine::key("security.holdPrompt.codeIntro"));
    turn(lines, ASK_CODE, None)
}

fn ask_password(
    state: &mut PromptState,
    hold_id: String,
    minutes: u8,
    attempts: u8,
    lines: Vec<PromptLine>,
) -> PromptTurn {
    *state = PromptState::Password {
        hold_id,
        minutes,
        attempts,
    };
    turn(lines, ASK_PASSWORD, None)
}

fn cancelled(state: &mut PromptState) -> PromptTurn {
    idle(
        state,
        vec![PromptLine::key("security.holdPrompt.cancelled")],
    )
}

/// EN: The request still exists and arrived long enough ago (no session check).
fn armed<'a>(context: &'a PromptContext, hold_id: &str) -> Result<&'a PromptHold, &'static str> {
    let Some(hold) = find_hold(context, hold_id) else {
        return Err("security.holdPrompt.gone");
    };
    if context.now_ms.saturating_sub(hold.created_at_ms) < HOLD_PROMPT_ARM_DELAY_MS {
        return Err("security.holdPrompt.justArrived");
    }
    Ok(hold)
}

fn idle(state: &mut PromptState, lines: Vec<PromptLine>) -> PromptTurn {
    *state = PromptState::Idle;
    turn(lines, ASK_COMMAND, None)
}

fn start_approve(state: &mut PromptState, context: &PromptContext) -> PromptTurn {
    let selected = context
        .selected_hold_id
        .as_deref()
        .and_then(|id| find_hold(context, id));
    let Some(hold) = selected else {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.noSelection")],
        );
    };
    if let Err(key) = armed(context, &hold.hold_id) {
        return idle(state, vec![PromptLine::key(key)]);
    }
    if approval_active(context) {
        return ask_code(state, hold.hold_id.clone(), Vec::new());
    }
    *state = PromptState::Minutes {
        hold_id: hold.hold_id.clone(),
    };
    turn(
        vec![PromptLine::key("security.holdPrompt.sessionIntro")],
        ASK_MINUTES,
        None,
    )
}

fn on_minutes_line(
    state: &mut PromptState,
    hold_id: String,
    text: &str,
    context: &PromptContext,
) -> PromptTurn {
    if is_cancel_word(text) {
        return cancelled(state);
    }
    if let Err(key) = armed(context, &hold_id) {
        return idle(state, vec![PromptLine::key(key)]);
    }
    if approval_active(context) {
        return ask_code(state, hold_id, Vec::new());
    }
    let minutes = match text {
        "" | "5" => SESSION_MINUTES_DEFAULT,
        "15" => SESSION_MINUTES_LONG,
        _ => {
            *state = PromptState::Minutes { hold_id };
            return turn(
                vec![PromptLine::key("security.holdPrompt.minutesInvalid")],
                ASK_MINUTES,
                None,
            );
        }
    };
    ask_password(
        state,
        hold_id,
        minutes,
        0,
        vec![
            PromptLine::key("security.holdPrompt.passwordIntro"),
            PromptLine::key(AGENT_WARNING),
        ],
    )
}

fn on_secret(state: &mut PromptState, context: &PromptContext) -> PromptTurn {
    let PromptState::Password {
        hold_id,
        minutes,
        attempts,
    } = std::mem::take(state)
    else {
        return cancelled(state);
    };
    if let Err(key) = armed(context, &hold_id) {
        return idle(state, vec![PromptLine::key(key)]);
    }
    let action = PromptAction::OpenSession {
        hold_id: hold_id.clone(),
        minutes,
    };
    *state = PromptState::Opening {
        hold_id,
        minutes,
        attempts,
    };
    turn(Vec::new(), ASK_WAIT, Some(action))
}

fn on_session_result(
    state: &mut PromptState,
    accepted: bool,
    error: Option<String>,
    context: &PromptContext,
) -> PromptTurn {
    let PromptState::Opening {
        hold_id,
        minutes,
        attempts,
    } = std::mem::take(state)
    else {
        return idle(state, Vec::new());
    };
    if accepted {
        if let Err(key) = armed(context, &hold_id) {
            return idle(state, vec![PromptLine::key(key)]);
        }
        if !approval_active(context) {
            return idle(
                state,
                vec![PromptLine::key("security.holdPrompt.sessionNeeded")],
            );
        }
        let opened = PromptLine::key("security.holdPrompt.sessionOpened")
            .param("minutes", minutes.to_string());
        return ask_code(state, hold_id, vec![opened]);
    }
    let code = error.unwrap_or_else(|| "unknown".to_string());
    if code != "crypto" {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.sessionFailed").param("code", code)],
        );
    }
    let used = attempts.saturating_add(1);
    if used >= MAX_PASSWORD_ATTEMPTS {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.passwordTooMany")],
        );
    }
    if let Err(key) = armed(context, &hold_id) {
        return idle(state, vec![PromptLine::key(key)]);
    }
    let left = MAX_PASSWORD_ATTEMPTS - used;
    ask_password(
        state,
        hold_id,
        minutes,
        used,
        vec![PromptLine::key("security.holdPrompt.passwordWrong").param("left", left.to_string())],
    )
}

fn start_deny(state: &mut PromptState, context: &PromptContext) -> PromptTurn {
    let selected = context
        .selected_hold_id
        .as_deref()
        .and_then(|id| find_hold(context, id));
    let Some(hold) = selected else {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.noSelection")],
        );
    };
    let action = PromptAction::Deny {
        hold_id: hold.hold_id.clone(),
    };
    *state = PromptState::Idle;
    turn(Vec::new(), ASK_COMMAND, Some(action))
}

fn on_idle_line(state: &mut PromptState, text: &str, context: &PromptContext) -> PromptTurn {
    match text {
        "" => idle(state, Vec::new()),
        "help" => idle(state, vec![PromptLine::key("security.holdPrompt.help")]),
        "approve" => start_approve(state, context),
        "deny" => start_deny(state, context),
        _ => idle(state, vec![PromptLine::key("security.holdPrompt.unknown")]),
    }
}

/// EN: Every approval precondition except the code, re-checked before each step of the question
///     (the state string comes back from the host and is not trusted).
fn approvable<'a>(
    context: &'a PromptContext,
    hold_id: &str,
) -> Result<&'a PromptHold, &'static str> {
    let hold = armed(context, hold_id)?;
    if !approval_active(context) {
        return Err("security.holdPrompt.sessionNeeded");
    }
    Ok(hold)
}

fn on_code_line(
    state: &mut PromptState,
    hold_id: String,
    attempts: u8,
    text: &str,
    context: &PromptContext,
) -> PromptTurn {
    if is_cancel_word(text) {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.cancelled")],
        );
    }
    let hold = match approvable(context, &hold_id) {
        Ok(hold) => hold,
        Err(key) => return idle(state, vec![PromptLine::key(key)]),
    };
    if !confirm_matches(&hold.confirm_code, text) {
        let used = attempts.saturating_add(1);
        if used >= MAX_CODE_ATTEMPTS {
            return idle(
                state,
                vec![PromptLine::key("security.holdPrompt.codeTooMany")],
            );
        }
        *state = PromptState::Code {
            hold_id,
            attempts: used,
        };
        let left = MAX_CODE_ATTEMPTS - used;
        return turn(
            vec![PromptLine::key("security.holdPrompt.codeWrong").param("left", left.to_string())],
            ASK_CODE,
            None,
        );
    }
    let confirm = hold.confirm_code.clone();
    if hold.offers_window_grant {
        *state = PromptState::Grant { hold_id, confirm };
        return turn(
            vec![PromptLine::key("security.holdPrompt.grantChoices")],
            ASK_GRANT,
            None,
        );
    }
    if hold.offers_prompt_session {
        *state = PromptState::SessionGrant { hold_id, confirm };
        return turn(
            vec![PromptLine::key("security.holdPrompt.sessionGrantChoices")],
            ASK_SESSION_GRANT,
            None,
        );
    }
    *state = PromptState::Idle;
    turn(
        Vec::new(),
        ASK_COMMAND,
        Some(PromptAction::Approve {
            hold_id,
            confirm,
            grant: None,
        }),
    )
}

fn on_grant_line(
    state: &mut PromptState,
    hold_id: String,
    confirm: String,
    session_choice: bool,
    text: &str,
    context: &PromptContext,
) -> PromptTurn {
    if is_cancel_word(text) {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.cancelled")],
        );
    }
    let hold = match approvable(context, &hold_id) {
        Ok(hold) => hold,
        Err(key) => return idle(state, vec![PromptLine::key(key)]),
    };
    if !confirm_matches(&hold.confirm_code, &confirm) {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.cancelled")],
        );
    }
    let still_offered = if session_choice {
        hold.offers_prompt_session
    } else {
        hold.offers_window_grant
    };
    if !still_offered {
        // EN: The offer was withdrawn while asking (the sender disconnected).
        return cancelled(state);
    }
    let chosen = if session_choice {
        session_grant_of(text)
    } else {
        grant_of(text)
    };
    let Some(grant) = chosen else {
        if session_choice {
            *state = PromptState::SessionGrant { hold_id, confirm };
            return turn(
                vec![PromptLine::key("security.holdPrompt.sessionGrantInvalid")],
                ASK_SESSION_GRANT,
                None,
            );
        }
        *state = PromptState::Grant { hold_id, confirm };
        return turn(
            vec![PromptLine::key("security.holdPrompt.grantInvalid")],
            ASK_GRANT,
            None,
        );
    };
    *state = PromptState::Idle;
    turn(
        Vec::new(),
        ASK_COMMAND,
        Some(PromptAction::Approve {
            hold_id,
            confirm,
            grant,
        }),
    )
}

fn on_result(
    state: &mut PromptState,
    action: ResultAction,
    accepted: bool,
    error: Option<String>,
    context: &PromptContext,
) -> PromptTurn {
    let key = match (action, accepted) {
        (ResultAction::Session, _) => return on_session_result(state, accepted, error, context),
        (ResultAction::Approve, true) => "security.holdPrompt.approved",
        (ResultAction::Approve, false) => "security.holdPrompt.approveFailed",
        (ResultAction::Deny, true) => "security.holdPrompt.denied",
        (ResultAction::Deny, false) => "security.holdPrompt.denyFailed",
    };
    idle(state, vec![PromptLine::key(key)])
}

fn step_inner(state: &mut PromptState, event: PromptEvent, context: &PromptContext) -> PromptTurn {
    match event {
        PromptEvent::Cancel => {
            if *state == PromptState::Idle {
                return idle(state, Vec::new());
            }
            cancelled(state)
        }
        PromptEvent::Secret => on_secret(state, context),
        PromptEvent::Result {
            action,
            accepted,
            error,
        } => on_result(state, action, accepted, error, context),
        PromptEvent::Line { text } => {
            if text.len() > MAX_LINE_BYTES {
                return idle(state, vec![PromptLine::key("security.holdPrompt.unknown")]);
            }
            let text = text.trim();
            match std::mem::take(state) {
                PromptState::Idle => on_idle_line(state, text, context),
                PromptState::Minutes { hold_id } => on_minutes_line(state, hold_id, text, context),
                // EN: The password must come through the masked field (`secret`), never as a
                //     visible line; a line here ends the question without reading it.
                PromptState::Password { .. } | PromptState::Opening { .. } => cancelled(state),
                PromptState::Code { hold_id, attempts } => {
                    on_code_line(state, hold_id, attempts, text, context)
                }
                PromptState::Grant { hold_id, confirm } => {
                    on_grant_line(state, hold_id, confirm, false, text, context)
                }
                PromptState::SessionGrant { hold_id, confirm } => {
                    on_grant_line(state, hold_id, confirm, true, text, context)
                }
            }
        }
    }
}

/**
 * EN: One step of the picker prompt. Unknown input never yields an action. When the request the
 *     dialogue is about changes, the turn names it in `engage` / `release` so the host can stop
 *     and restart that request's clock.
 * JA: picker プロンプトの 1 手。不明な入力から操作は出ない。対話中の要求が変わったら
 *     `engage` / `release` で知らせ、ホストがその要求の時計を止める · 再開する。
 */
pub fn prompt_step(
    state: &mut PromptState,
    event: PromptEvent,
    context: &PromptContext,
) -> PromptTurn {
    let before = state.hold_id().map(str::to_string);
    let mut out = step_inner(state, event, context);
    let after = state.hold_id().map(str::to_string);
    if before != after {
        out.release = before;
        out.engage = after;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_700_000_000_000;

    fn hold(id: &str, grant: bool) -> PromptHold {
        PromptHold {
            hold_id: id.to_string(),
            confirm_code: "K7PF".to_string(),
            offers_window_grant: grant,
            offers_prompt_session: false,
            created_at_ms: NOW - 5_000,
        }
    }

    fn context(grant: bool, approval: Option<i64>) -> PromptContext {
        PromptContext {
            holds: vec![hold("h1", grant)],
            selected_hold_id: Some("h1".to_string()),
            approval_expires_at_ms: approval,
            now_ms: NOW,
        }
    }

    fn line(text: &str) -> PromptEvent {
        PromptEvent::Line {
            text: text.to_string(),
        }
    }

    fn keys(turn: &PromptTurn) -> Vec<&'static str> {
        turn.lines.iter().map(|l| l.key).collect()
    }

    #[test]
    fn codes_use_the_unambiguous_alphabet() {
        let code = confirm_code_from(&[0, 21, 22, 255]).expect("code");
        assert_eq!(code.len(), CONFIRM_CODE_LEN);
        assert!(code.bytes().all(|b| CONFIRM_ALPHABET.contains(&b)));
        assert_eq!(confirm_code_from(&[1, 2, 3]), None);
        assert!(confirm_matches("K7PF", " k7pf "));
        assert!(!confirm_matches("K7PF", "K7PE"));
        assert!(!confirm_matches("", ""));
        assert!(!confirm_matches("K7PF", "K7PF0"));
    }

    #[test]
    fn approve_asks_for_the_code_then_returns_the_action() {
        let ctx = context(false, Some(NOW + 60_000));
        let mut state = PromptState::Idle;
        let first = prompt_step(&mut state, line("approve"), &ctx);
        assert_eq!(first.ask, ASK_CODE);
        assert_eq!(first.action, None);
        let done = prompt_step(&mut state, line("k7pf"), &ctx);
        assert_eq!(
            done.action,
            Some(PromptAction::Approve {
                hold_id: "h1".into(),
                confirm: "K7PF".into(),
                grant: None
            })
        );
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn browser_senders_choose_a_grant_after_the_code() {
        let ctx = context(true, Some(NOW + 60_000));
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &ctx);
        let ask = prompt_step(&mut state, line("K7PF"), &ctx);
        assert_eq!(ask.ask, ASK_GRANT);
        let bad = prompt_step(&mut state, line("9"), &ctx);
        assert_eq!(keys(&bad), vec!["security.holdPrompt.grantInvalid"]);
        let done = prompt_step(&mut state, line("3"), &ctx);
        assert_eq!(
            done.action,
            Some(PromptAction::Approve {
                hold_id: "h1".into(),
                confirm: "K7PF".into(),
                grant: Some("hour1")
            })
        );
    }

    #[test]
    fn other_senders_choose_once_or_prompt_session() {
        let mut ctx = context(false, Some(NOW + 60_000));
        ctx.holds[0].offers_prompt_session = true;
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &ctx);
        let ask = prompt_step(&mut state, line("K7PF"), &ctx);
        assert_eq!(keys(&ask), vec!["security.holdPrompt.sessionGrantChoices"]);
        assert_eq!(ask.ask, ASK_SESSION_GRANT);
        assert_eq!(ask.action, None);
        assert_eq!(
            PromptState::from_value(&state.to_value()),
            Some(state.clone())
        );
        let tokens: Vec<&str> = prompt_candidates(&state).iter().map(|c| c.token).collect();
        assert_eq!(tokens, vec!["1", "2", "cancel"]);
        for wrong in ["3", "hour1", "browser_session"] {
            let bad = prompt_step(&mut state, line(wrong), &ctx);
            assert_eq!(keys(&bad), vec!["security.holdPrompt.sessionGrantInvalid"]);
        }
        let mut withdrawn = ctx.clone();
        withdrawn.holds[0].offers_prompt_session = false;
        let mut stale = state.clone();
        let ended = prompt_step(&mut stale, line("2"), &withdrawn);
        assert_eq!(keys(&ended), vec!["security.holdPrompt.cancelled"]);
        assert_eq!(ended.action, None);
        let mut once = state.clone();
        let granted = |chosen: PromptTurn| match chosen.action {
            Some(PromptAction::Approve { grant, .. }) => grant,
            other => panic!("expected approval, got {other:?}"),
        };
        assert_eq!(granted(prompt_step(&mut once, line("1"), &ctx)), None);
        assert_eq!(
            granted(prompt_step(&mut state, line("2"), &ctx)),
            Some("prompt_session")
        );
    }

    fn session_result(accepted: bool, error: Option<&str>) -> PromptEvent {
        PromptEvent::Result {
            action: ResultAction::Session,
            accepted,
            error: error.map(str::to_string),
        }
    }

    #[test]
    fn a_closed_session_is_opened_inside_the_picker() {
        let closed = context(false, None);
        let mut state = PromptState::Idle;
        let ask = prompt_step(&mut state, line("approve"), &closed);
        assert_eq!(keys(&ask), vec!["security.holdPrompt.sessionIntro"]);
        assert_eq!(ask.ask, ASK_MINUTES);
        assert_eq!(ask.engage.as_deref(), Some("h1"));
        let bad = prompt_step(&mut state, line("7"), &closed);
        assert_eq!(keys(&bad), vec!["security.holdPrompt.minutesInvalid"]);
        assert_eq!(bad.engage, None);
        let password = prompt_step(&mut state, line(""), &closed);
        assert_eq!(password.ask, ASK_PASSWORD);
        assert!(password.secret);
        let open = prompt_step(&mut state, PromptEvent::Secret, &closed);
        assert_eq!(
            open.action,
            Some(PromptAction::OpenSession {
                hold_id: "h1".into(),
                minutes: 5
            })
        );
        assert!(!open.secret);
        let opened = context(false, Some(NOW + 300_000));
        let code = prompt_step(&mut state, session_result(true, None), &opened);
        assert_eq!(
            keys(&code),
            vec![
                "security.holdPrompt.sessionOpened",
                "security.holdPrompt.codeIntro"
            ]
        );
        assert_eq!(code.ask, ASK_CODE);
        let done = prompt_step(&mut state, line("K7PF"), &opened);
        assert_eq!(
            done.action,
            Some(PromptAction::Approve {
                hold_id: "h1".into(),
                confirm: "K7PF".into(),
                grant: None
            })
        );
        assert_eq!(done.release.as_deref(), Some("h1"));
    }

    #[test]
    fn fifteen_minutes_and_wrong_passwords() {
        let closed = context(false, None);
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &closed);
        prompt_step(&mut state, line("15"), &closed);
        let open = prompt_step(&mut state, PromptEvent::Secret, &closed);
        assert_eq!(
            open.action,
            Some(PromptAction::OpenSession {
                hold_id: "h1".into(),
                minutes: 15
            })
        );
        let wrong = prompt_step(&mut state, session_result(false, Some("crypto")), &closed);
        assert_eq!(keys(&wrong), vec!["security.holdPrompt.passwordWrong"]);
        assert_eq!(wrong.lines[0].params, vec![("left", "2".to_string())]);
        assert!(wrong.secret);
        prompt_step(&mut state, PromptEvent::Secret, &closed);
        prompt_step(&mut state, session_result(false, Some("crypto")), &closed);
        prompt_step(&mut state, PromptEvent::Secret, &closed);
        let last = prompt_step(&mut state, session_result(false, Some("crypto")), &closed);
        assert_eq!(keys(&last), vec!["security.holdPrompt.passwordTooMany"]);
        assert_eq!(last.release.as_deref(), Some("h1"));
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn other_vault_errors_end_the_question_with_a_safe_token() {
        let closed = context(false, None);
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &closed);
        prompt_step(&mut state, line("5"), &closed);
        prompt_step(&mut state, PromptEvent::Secret, &closed);
        let raw = serde_json::json!({ "kind": "result", "action": "session", "accepted": false, "error": "<b>x</b>" });
        let event = PromptEvent::from_value(&raw).expect("event");
        let failed = prompt_step(&mut state, event, &closed);
        assert_eq!(keys(&failed), vec!["security.holdPrompt.sessionFailed"]);
        assert_eq!(
            failed.lines[0].params,
            vec![("code", "unknown".to_string())]
        );
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn a_visible_line_never_counts_as_the_password() {
        let closed = context(false, None);
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &closed);
        prompt_step(&mut state, line("5"), &closed);
        let typed = prompt_step(&mut state, line("hunter2"), &closed);
        assert_eq!(keys(&typed), vec!["security.holdPrompt.cancelled"]);
        assert_eq!(typed.action, None);
        assert_eq!(typed.release.as_deref(), Some("h1"));
        let stray = prompt_step(&mut state, PromptEvent::Secret, &closed);
        assert_eq!(stray.action, None);
        let late = prompt_step(&mut state, session_result(true, None), &closed);
        assert_eq!(late.action, None);
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn a_session_opened_elsewhere_skips_to_the_code() {
        let mut state = PromptState::Minutes {
            hold_id: "h1".into(),
        };
        let turn = prompt_step(&mut state, line(""), &context(false, Some(NOW + 60_000)));
        assert_eq!(turn.ask, ASK_CODE);
        assert_eq!(turn.engage, None, "same request, no new engage");
    }

    #[test]
    fn states_round_trip_and_bad_minutes_are_refused() {
        let states = [
            PromptState::Minutes {
                hold_id: "h1".into(),
            },
            PromptState::Password {
                hold_id: "h1".into(),
                minutes: 15,
                attempts: 1,
            },
            PromptState::Opening {
                hold_id: "h1".into(),
                minutes: 5,
                attempts: 2,
            },
        ];
        for state in states {
            assert_eq!(PromptState::from_value(&state.to_value()), Some(state));
        }
        let forged = serde_json::json!({ "step": "password", "holdId": "h1", "minutes": 600, "attempts": 0 });
        assert_eq!(PromptState::from_value(&forged), None);
    }

    #[test]
    fn approval_needs_a_selection_and_a_short_wait() {
        let mut state = PromptState::Idle;
        let mut fresh = context(false, Some(NOW + 60_000));
        fresh.holds[0].created_at_ms = NOW - 100;
        let early = prompt_step(&mut state, line("approve"), &fresh);
        assert_eq!(keys(&early), vec!["security.holdPrompt.justArrived"]);
        let mut none = context(false, Some(NOW + 60_000));
        none.selected_hold_id = None;
        let missing = prompt_step(&mut state, line("approve"), &none);
        assert_eq!(keys(&missing), vec!["security.holdPrompt.noSelection"]);
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn three_wrong_codes_end_the_question() {
        let ctx = context(false, Some(NOW + 60_000));
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &ctx);
        let first = prompt_step(&mut state, line("AAAA"), &ctx);
        assert_eq!(keys(&first), vec!["security.holdPrompt.codeWrong"]);
        assert_eq!(first.lines[0].params, vec![("left", "2".to_string())]);
        prompt_step(&mut state, line(""), &ctx);
        let last = prompt_step(&mut state, line("K7P"), &ctx);
        assert_eq!(keys(&last), vec!["security.holdPrompt.codeTooMany"]);
        assert_eq!(last.action, None);
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn deny_needs_no_code_or_session() {
        let ctx = context(false, None);
        let mut state = PromptState::Idle;
        let turn = prompt_step(&mut state, line("deny"), &ctx);
        assert_eq!(
            turn.action,
            Some(PromptAction::Deny {
                hold_id: "h1".into()
            })
        );
    }

    #[test]
    fn cancel_gone_and_unknown_input_never_act() {
        let ctx = context(false, Some(NOW + 60_000));
        let mut state = PromptState::Idle;
        prompt_step(&mut state, line("approve"), &ctx);
        let cancelled = prompt_step(&mut state, line("q"), &ctx);
        assert_eq!(keys(&cancelled), vec!["security.holdPrompt.cancelled"]);
        prompt_step(&mut state, line("approve"), &ctx);
        let mut gone = ctx.clone();
        gone.holds.clear();
        let after = prompt_step(&mut state, line("K7PF"), &gone);
        assert_eq!(keys(&after), vec!["security.holdPrompt.gone"]);
        assert_eq!(after.action, None);
        let unknown = prompt_step(&mut state, line("yes"), &ctx);
        assert_eq!(keys(&unknown), vec!["security.holdPrompt.unknown"]);
        let long = prompt_step(&mut state, line(&"approve ".repeat(20)), &ctx);
        assert_eq!(keys(&long), vec!["security.holdPrompt.unknown"]);
        prompt_step(&mut state, line("approve"), &ctx);
        let esc = prompt_step(&mut state, PromptEvent::Cancel, &ctx);
        assert_eq!(keys(&esc), vec!["security.holdPrompt.cancelled"]);
        assert_eq!(state, PromptState::Idle);
    }

    #[test]
    fn a_forged_state_cannot_skip_the_checks() {
        let ctx = context(true, Some(NOW + 60_000));
        let mut forged = PromptState::Grant {
            hold_id: "h1".into(),
            confirm: "AAAA".into(),
        };
        let turn = prompt_step(&mut forged, line("1"), &ctx);
        assert_eq!(turn.action, None);
        let mut fresh = context(false, Some(NOW + 60_000));
        fresh.holds[0].created_at_ms = NOW - 10;
        let mut skipped = PromptState::Code {
            hold_id: "h1".into(),
            attempts: 0,
        };
        let early = prompt_step(&mut skipped, line("K7PF"), &fresh);
        assert_eq!(early.action, None);
        assert_eq!(keys(&early), vec!["security.holdPrompt.justArrived"]);
    }

    #[test]
    fn results_are_reported() {
        let mut state = PromptState::Idle;
        let ok = prompt_step(
            &mut state,
            PromptEvent::Result {
                action: ResultAction::Approve,
                accepted: true,
                error: None,
            },
            &context(false, None),
        );
        assert_eq!(keys(&ok), vec!["security.holdPrompt.approved"]);
        let no = prompt_step(
            &mut state,
            PromptEvent::Result {
                action: ResultAction::Deny,
                accepted: false,
                error: None,
            },
            &context(false, None),
        );
        assert_eq!(keys(&no), vec!["security.holdPrompt.denyFailed"]);
    }

    #[test]
    fn every_key_exists_in_both_locales() {
        let text = include_str!("../../../lib/features/setting/i18n/namespaces/security.json");
        let catalog: serde_json::Value = serde_json::from_str(text).expect("security.json");
        for key in PROMPT_KEYS
            .iter()
            .chain(CANDIDATE_KEYS.iter())
            .chain(crate::activity::ACTIVITY_KEYS.iter())
        {
            let entry = &catalog[*key];
            assert!(entry["en"].is_string(), "{key} en");
            assert!(entry["ja"].is_string(), "{key} ja");
        }
    }

    #[test]
    fn candidates_are_words_the_step_accepts() {
        let states = [
            PromptState::Idle,
            PromptState::Minutes {
                hold_id: "h1".to_string(),
            },
            PromptState::Code {
                hold_id: "h1".to_string(),
                attempts: 0,
            },
            PromptState::Grant {
                hold_id: "h1".to_string(),
                confirm: "K7PF".to_string(),
            },
        ];
        for state in states {
            for offered in prompt_candidates(&state) {
                assert!(CANDIDATE_KEYS.contains(&offered.help), "{}", offered.help);
                let mut probe = state.clone();
                let out = prompt_step(&mut probe, line(offered.token), &context(true, None));
                assert!(
                    !keys(&out).contains(&"security.holdPrompt.unknown"),
                    "{} at {:?}",
                    offered.token,
                    state
                );
                assert!(
                    !keys(&out).contains(&"security.holdPrompt.minutesInvalid"),
                    "{}",
                    offered.token
                );
                assert!(
                    !keys(&out).contains(&"security.holdPrompt.grantInvalid"),
                    "{}",
                    offered.token
                );
            }
        }
    }

    #[test]
    fn secrets_and_codes_are_never_offered() {
        let password = PromptState::Password {
            hold_id: "h1".to_string(),
            minutes: 5,
            attempts: 0,
        };
        assert!(prompt_candidates(&password).is_empty());
        let code = PromptState::Code {
            hold_id: "h1".to_string(),
            attempts: 0,
        };
        let tokens: Vec<&str> = prompt_candidates(&code).iter().map(|c| c.token).collect();
        assert_eq!(tokens, vec!["cancel"]);
    }
}
