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

/// EN: Characters of a confirmation code (no look-alikes such as 0/O, 1/I/L, 2/Z, 5/S, 8/B).
const CONFIRM_ALPHABET: &[u8] = b"ACDEFHJKMNPRTUVWXY3479";
pub const CONFIRM_CODE_LEN: usize = 4;
/// EN: A request cannot be approved this soon after it arrived (a key press already in flight).
pub const HOLD_PROMPT_ARM_DELAY_MS: i64 = 800;
/// EN: Wrong codes allowed before the approval question ends.
pub const MAX_CODE_ATTEMPTS: u8 = 3;
/// EN: Longest prompt line read (longer lines are refused as unknown).
const MAX_LINE_CHARS: usize = 64;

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
    if trimmed.chars().count() != CONFIRM_CODE_LEN {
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
    Code {
        hold_id: String,
        attempts: u8,
    },
    Grant {
        hold_id: String,
        confirm: String,
    },
}

fn str_field<'a>(value: &'a Value, name: &str) -> Option<&'a str> {
    value.get(name).and_then(Value::as_str)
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
            "code" => {
                let attempts = value.get("attempts")?.as_u64()?;
                Some(PromptState::Code {
                    hold_id: str_field(value, "holdId")?.to_string(),
                    attempts: u8::try_from(attempts).ok()?,
                })
            }
            "grant" => Some(PromptState::Grant {
                hold_id: str_field(value, "holdId")?.to_string(),
                confirm: str_field(value, "confirm")?.to_string(),
            }),
            _ => None,
        }
    }

    pub fn to_value(&self) -> Value {
        match self {
            PromptState::Idle => json!({ "step": "idle" }),
            PromptState::Code { hold_id, attempts } => {
                json!({ "step": "code", "holdId": hold_id, "attempts": attempts })
            }
            PromptState::Grant { hold_id, confirm } => {
                json!({ "step": "grant", "holdId": hold_id, "confirm": confirm })
            }
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ResultAction {
    Approve,
    Deny,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PromptEvent {
    /// EN: Enter on the picker prompt.
    Line { text: String },
    /// EN: Esc / Ctrl+C on the picker prompt.
    Cancel,
    /// EN: What the gate answered for the action this machine returned.
    Result {
        action: ResultAction,
        accepted: bool,
    },
}

impl PromptEvent {
    pub fn from_value(value: &Value) -> Option<PromptEvent> {
        match str_field(value, "kind")? {
            "line" => Some(PromptEvent::Line {
                text: str_field(value, "text")?.to_string(),
            }),
            "cancel" => Some(PromptEvent::Cancel),
            "result" => {
                let action = match str_field(value, "action")? {
                    "approve" => ResultAction::Approve,
                    "deny" => ResultAction::Deny,
                    _ => return None,
                };
                let accepted = value.get("accepted")?.as_bool()?;
                Some(PromptEvent::Result { action, accepted })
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
}

impl PromptAction {
    fn to_value(&self) -> Value {
        match self {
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
}

impl PromptTurn {
    pub fn to_value(&self) -> Value {
        let lines: Vec<Value> = self.lines.iter().map(PromptLine::to_value).collect();
        let action = match &self.action {
            Some(action) => action.to_value(),
            None => Value::Null,
        };
        json!({ "lines": lines, "ask": self.ask, "action": action })
    }
}

/// EN: Every key this module emits (both locales must define them).
pub const PROMPT_KEYS: &[&str] = &[
    ASK_COMMAND,
    ASK_CODE,
    ASK_GRANT,
    "security.holdPrompt.help",
    "security.holdPrompt.unknown",
    "security.holdPrompt.noSelection",
    "security.holdPrompt.sessionNeeded",
    "security.holdPrompt.justArrived",
    "security.holdPrompt.codeIntro",
    "security.holdPrompt.codeWrong",
    "security.holdPrompt.codeTooMany",
    "security.holdPrompt.gone",
    "security.holdPrompt.cancelled",
    "security.holdPrompt.grantChoices",
    "security.holdPrompt.grantInvalid",
    "security.holdPrompt.approved",
    "security.holdPrompt.approveFailed",
    "security.holdPrompt.denied",
    "security.holdPrompt.denyFailed",
];

const ASK_COMMAND: &str = "security.holdPrompt.ask.command";
const ASK_CODE: &str = "security.holdPrompt.ask.code";
const ASK_GRANT: &str = "security.holdPrompt.ask.grant";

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
    PromptTurn { lines, ask, action }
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
    if !approval_active(context) {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.sessionNeeded")],
        );
    }
    if context.now_ms.saturating_sub(hold.created_at_ms) < HOLD_PROMPT_ARM_DELAY_MS {
        return idle(
            state,
            vec![PromptLine::key("security.holdPrompt.justArrived")],
        );
    }
    *state = PromptState::Code {
        hold_id: hold.hold_id.clone(),
        attempts: 0,
    };
    turn(
        vec![PromptLine::key("security.holdPrompt.codeIntro")],
        ASK_CODE,
        None,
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
    let Some(hold) = find_hold(context, hold_id) else {
        return Err("security.holdPrompt.gone");
    };
    if !approval_active(context) {
        return Err("security.holdPrompt.sessionNeeded");
    }
    if context.now_ms.saturating_sub(hold.created_at_ms) < HOLD_PROMPT_ARM_DELAY_MS {
        return Err("security.holdPrompt.justArrived");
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
    let Some(grant) = grant_of(text) else {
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

fn on_result(state: &mut PromptState, action: ResultAction, accepted: bool) -> PromptTurn {
    let key = match (action, accepted) {
        (ResultAction::Approve, true) => "security.holdPrompt.approved",
        (ResultAction::Approve, false) => "security.holdPrompt.approveFailed",
        (ResultAction::Deny, true) => "security.holdPrompt.denied",
        (ResultAction::Deny, false) => "security.holdPrompt.denyFailed",
    };
    idle(state, vec![PromptLine::key(key)])
}

/**
 * EN: One step of the picker prompt. Unknown input never yields an action.
 * JA: picker プロンプトの 1 手。不明な入力から操作は出ない。
 */
pub fn prompt_step(
    state: &mut PromptState,
    event: PromptEvent,
    context: &PromptContext,
) -> PromptTurn {
    match event {
        PromptEvent::Cancel => {
            if *state == PromptState::Idle {
                return idle(state, Vec::new());
            }
            idle(
                state,
                vec![PromptLine::key("security.holdPrompt.cancelled")],
            )
        }
        PromptEvent::Result { action, accepted } => on_result(state, action, accepted),
        PromptEvent::Line { text } => {
            if text.chars().count() > MAX_LINE_CHARS {
                return idle(state, vec![PromptLine::key("security.holdPrompt.unknown")]);
            }
            let text = text.trim();
            match std::mem::take(state) {
                PromptState::Idle => on_idle_line(state, text, context),
                PromptState::Code { hold_id, attempts } => {
                    on_code_line(state, hold_id, attempts, text, context)
                }
                PromptState::Grant { hold_id, confirm } => {
                    on_grant_line(state, hold_id, confirm, text, context)
                }
            }
        }
    }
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
    fn approval_needs_a_session_a_selection_and_a_short_wait() {
        let mut state = PromptState::Idle;
        let no_session = prompt_step(&mut state, line("approve"), &context(false, None));
        assert_eq!(keys(&no_session), vec!["security.holdPrompt.sessionNeeded"]);
        let expired = prompt_step(&mut state, line("approve"), &context(false, Some(NOW)));
        assert_eq!(keys(&expired), vec!["security.holdPrompt.sessionNeeded"]);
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
            },
            &context(false, None),
        );
        assert_eq!(keys(&ok), vec!["security.holdPrompt.approved"]);
        let no = prompt_step(
            &mut state,
            PromptEvent::Result {
                action: ResultAction::Deny,
                accepted: false,
            },
            &context(false, None),
        );
        assert_eq!(keys(&no), vec!["security.holdPrompt.denyFailed"]);
    }

    #[test]
    fn every_key_exists_in_both_locales() {
        let text = include_str!("../../../lib/features/setting/i18n/namespaces/security.json");
        let catalog: serde_json::Value = serde_json::from_str(text).expect("security.json");
        for key in PROMPT_KEYS {
            let entry = &catalog[*key];
            assert!(entry["en"].is_string(), "{key} en");
            assert!(entry["ja"].is_string(), "{key} ja");
        }
    }
}
