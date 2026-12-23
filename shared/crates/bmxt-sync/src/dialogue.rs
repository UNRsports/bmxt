//! EN: `sync -setup` / `sync -connect <id>` dialogue (todo §37, §38.K step 4). Each step takes the
//!     opaque state, one event and the raw vault storage, and returns either a turn to show or one
//!     call for the host to run (its result comes back as the next event). Pure and sans-IO.
//! JA: `sync -setup` / `sync -connect <id>` の対話（todo §37, §38.K の 4 段目）。各手は不透明な状態 ·
//!     事象 1 つ · 金庫の生の保存値を受け取り、表示する turn か、ホストが実行する呼び出し 1 つを返す
//!     （その結果は次の事象として戻る）。純粋で I/O を持たない。

use std::collections::BTreeMap;

use bmxt_vault::ops::VaultStorage;
use bmxt_vault::storage_state::{vault_storage_state, VaultStatus};

mod wire;

use crate::codes::{
    read_invite_file, read_invite_paste, read_rtc_file, read_rtc_paste, CodeRead, RtcRole,
};

/// EN: Longest answer text accepted, in UTF-8 bytes (handshake codes are the longest).
pub const DIALOGUE_TEXT_MAX_BYTES: usize = 144_000;
/// EN: Longest peer display name shown in a line (UTF-8 bytes).
pub const DIALOGUE_NAME_MAX_BYTES: usize = 192;
/// EN: Limits on host-supplied result lines and identifiers (lengths in UTF-8 bytes).
pub const RESULT_LINES_MAX: usize = 64;
pub const RESULT_LINE_MAX_BYTES: usize = 192_000;
pub const DEVICE_ID_MAX_BYTES: usize = 128;
pub const FILE_NAME_MAX_BYTES: usize = 768;

const KEY_COPY: &str = "c";
const KEY_SAVE: &str = "s";
const KEY_OPEN: &str = "o";
const KEY_NEXT: &str = "n";

/// EN: i18n namespace of a keyed line.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Ns {
    Cmd,
    Security,
}

/// EN: One output line: an i18n key (translated by the host) or host-made text passed through.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Line {
    Key {
        ns: Ns,
        key: String,
        params: BTreeMap<String, String>,
    },
    Text {
        text: String,
    },
}

fn cmd(key: &str) -> Line {
    Line::Key {
        ns: Ns::Cmd,
        key: key.to_string(),
        params: BTreeMap::new(),
    }
}

fn cmd_with(key: &str, params: &[(&str, &str)]) -> Line {
    let mut map = BTreeMap::new();
    for (name, value) in params {
        map.insert((*name).to_string(), (*value).to_string());
    }
    Line::Key {
        ns: Ns::Cmd,
        key: key.to_string(),
        params: map,
    }
}

fn security(key: &str) -> Line {
    Line::Key {
        ns: Ns::Security,
        key: key.to_string(),
        params: BTreeMap::new(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Echo {
    Plain,
    Code,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choice {
    pub key: &'static str,
    pub label: Line,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Ask {
    pub label: Line,
    pub echo: Echo,
    pub choices: Vec<Choice>,
    pub can_go_back: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Outcome {
    Continue,
    Done,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Turn {
    pub outcome: Outcome,
    pub lines: Vec<Line>,
    pub ask: Option<Ask>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OutboundKind {
    Invite,
    Offer,
    Answer,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PasswordOp {
    Set,
    Unlock,
    Join,
}

/// EN: One request for the host; its result is the next `result` event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Call {
    HasFamily,
    CreateInvite,
    StageInvite {
        code: String,
    },
    CreateOffer,
    CreateAnswer {
        offer: String,
    },
    AcceptAnswer {
        answer: String,
    },
    Connect {
        device_id: String,
    },
    CopyOutbound,
    SaveOutbound {
        kind: OutboundKind,
    },
    PickFile,
    /// EN: Run the password sub-dialogue; `lines` lead its first turn.
    Password {
        op: PasswordOp,
        lines: Vec<Line>,
    },
}

/// EN: Side effects without a result.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    SetActive {
        active: bool,
    },
    ClearPending,
    /// EN: Send `connected {generation}` once the link to the peer is up.
    WatchConnected {
        peer_device_id: String,
        generation: u32,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
enum Step {
    #[default]
    Idle,
    Family,
    InviteIn,
    InviteOut,
    Role,
    OfferOut,
    OfferIn,
    AnswerOut,
}

/// EN: What follows a password sub-dialogue once it succeeds.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum After {
    Create,
    Continue,
    Role,
    Connect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum FileTarget {
    Invite,
    Offer,
    Answer,
}

/// EN: The call in flight and what its result continues.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Pending {
    HasFamily,
    CreateInvite,
    StageInvite,
    CreateOffer,
    CreateAnswer,
    AcceptAnswer,
    Connect,
    Copy,
    Save { kind: OutboundKind },
    PickFile { target: FileTarget },
    Password { then: After },
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SyncDialogueState {
    connect_device_id: Option<String>,
    step: Step,
    has_family: bool,
    peer_name: Option<String>,
    peer_device_id: Option<String>,
    generation: u32,
    pending: Option<Pending>,
    /// EN: Lines produced before the pending call; they lead the turn that follows it.
    carry: Vec<Line>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StartMode {
    Setup,
    Connect,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PickedKind {
    Text,
    Cancelled,
    Unavailable,
    Failed,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PickedFile {
    pub kind: PickedKind,
    pub text: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionRole {
    Offer,
    Answer,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Session {
    pub role: SessionRole,
    pub peer_device_id: Option<String>,
    pub peer_display_name: String,
}

/// EN: Result of the pending call. Fields not used by that call are ignored.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct CallResult {
    pub ok: bool,
    /// EN: Already translated text (shown as-is).
    pub lines: Vec<String>,
    pub has_family: bool,
    pub pending_password: bool,
    pub peer_device_id: Option<String>,
    pub spent: bool,
    pub already_connected: bool,
    pub session: Option<Session>,
    pub file: Option<PickedFile>,
    pub saved_name: Option<String>,
    /// EN: Password sub-dialogue: it ended on its first turn (its leading lines were not shown).
    pub immediate: bool,
    /// EN: Password sub-dialogue could not be built.
    pub unavailable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SyncDialogueEvent {
    Start {
        mode: StartMode,
        device_id: Option<String>,
    },
    Answer {
        value: String,
    },
    Back,
    Cancel,
    Result {
        result: CallResult,
    },
    Connected {
        generation: u32,
    },
}

/// EN: One step's output. At most one of `turn` / `call` is set; neither means "nothing to show".
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct SyncDialogueStep {
    pub state: SyncDialogueState,
    pub turn: Option<Turn>,
    pub call: Option<Call>,
    pub effects: Vec<Effect>,
}

enum Next {
    Turn(Turn),
    Call(Call),
    Nothing,
}

/// EN: C0, DEL or C1 control character.
fn is_control(ch: char) -> bool {
    let code = u32::from(ch);
    code < 0x20 || code == 0x7f || (0x80..0xa0).contains(&code)
}

fn is_safe_text(raw: &str, max_bytes: usize) -> bool {
    !raw.is_empty() && raw.len() <= max_bytes && !raw.chars().any(is_control)
}

/// EN: Strip control characters (C0, DEL, C1) and cap the length of a peer-supplied name.
pub fn sanitize_name(raw: &str) -> String {
    let filtered: String = raw.chars().filter(|ch| !is_control(*ch)).collect();
    bmxt_text::clip_utf8(&filtered, DIALOGUE_NAME_MAX_BYTES).to_string()
}

fn match_key(value: &str, ask: &Ask) -> Option<&'static str> {
    let normalized = value.trim().to_ascii_lowercase();
    if normalized.is_empty() {
        return None;
    }
    ask.choices
        .iter()
        .find(|choice| choice.key == normalized)
        .map(|choice| choice.key)
}

fn vault_status(storage: &VaultStorage) -> VaultStatus {
    vault_storage_state(
        storage.legacy_membership,
        storage.vault_record.as_ref(),
        storage.unlocked.as_ref(),
    )
    .status
}

fn blocked_by_status(status: &VaultStatus) -> Option<Line> {
    match status {
        VaultStatus::Legacy => Some(security("security.vault.guidance.legacy")),
        VaultStatus::Newer { .. } => Some(security("security.vault.guidance.newer")),
        _ => None,
    }
}

fn text_lines(lines: &[String]) -> Vec<Line> {
    lines
        .iter()
        .map(|text| Line::Text { text: text.clone() })
        .collect()
}

fn result_is_valid(result: &CallResult) -> bool {
    if result.lines.len() > RESULT_LINES_MAX {
        return false;
    }
    if result
        .lines
        .iter()
        .any(|line| line.len() > RESULT_LINE_MAX_BYTES)
    {
        return false;
    }
    if let Some(file) = &result.file {
        if let Some(text) = &file.text {
            if text.len() > crate::codes::RTC_FILE_MAX_BYTES * 4 {
                return false;
            }
        }
    }
    if let Some(session) = &result.session {
        if session.peer_display_name.len() > RESULT_LINE_MAX_BYTES {
            return false;
        }
    }
    true
}

fn valid_peer(raw: &Option<String>) -> Option<String> {
    match raw {
        Some(id) if is_safe_text(id, DEVICE_ID_MAX_BYTES) => Some(id.clone()),
        _ => None,
    }
}

struct Machine<'a> {
    state: SyncDialogueState,
    storage: &'a VaultStorage,
    effects: Vec<Effect>,
}

// EN: `to_<step>` names transitions of the dialogue, not conversions.
#[allow(clippy::wrong_self_convention)]
impl<'a> Machine<'a> {
    fn is_setup(&self) -> bool {
        self.state.connect_device_id.is_none()
    }

    fn set_step(&mut self, step: Step) {
        self.state.step = step;
        self.state.generation = self.state.generation.wrapping_add(1);
    }

    fn call(&mut self, pending: Pending, call: Call, carry: Vec<Line>) -> Next {
        self.state.pending = Some(pending);
        self.state.carry = carry;
        Next::Call(call)
    }

    fn take_carry(&mut self) -> Vec<Line> {
        std::mem::take(&mut self.state.carry)
    }

    fn proceed(&self, lines: Vec<Line>, ask: Ask) -> Next {
        Next::Turn(Turn {
            outcome: Outcome::Continue,
            lines,
            ask: Some(ask),
        })
    }

    fn finish(&mut self, outcome: Outcome, lines: Vec<Line>) -> Next {
        self.set_step(Step::Idle);
        self.state.pending = None;
        self.state.carry = Vec::new();
        self.effects.push(Effect::ClearPending);
        self.effects.push(Effect::SetActive { active: false });
        Next::Turn(Turn {
            outcome,
            lines,
            ask: None,
        })
    }

    fn finish_done(&mut self, lines: Vec<Line>) -> Next {
        self.finish(Outcome::Done, lines)
    }

    fn finish_failed(&mut self, lines: Vec<Line>) -> Next {
        self.finish(Outcome::Failed, lines)
    }

    fn cancel(&mut self) -> Next {
        self.finish_failed(vec![cmd("cmd.sync.setup.cancelled")])
    }

    // --- asks ----------------------------------------------------------------------------

    fn text_ask(label: &str, echo: Echo, choices: Vec<Choice>, can_go_back: bool) -> Ask {
        Ask {
            label: cmd(label),
            echo,
            choices,
            can_go_back,
        }
    }

    fn choice(key: &'static str, label: &str) -> Choice {
        Choice {
            key,
            label: cmd(label),
        }
    }

    fn family_ask(&self) -> Ask {
        let mut choices = vec![
            Self::choice("1", "cmd.sync.wizard.choiceCreateFamily"),
            Self::choice("2", "cmd.sync.wizard.choiceJoinFamily"),
        ];
        if self.state.has_family {
            choices.push(Self::choice("3", "cmd.sync.wizard.choiceContinueFamily"));
        }
        Self::text_ask("cmd.sync.dialogue.askChoice", Echo::Plain, choices, false)
    }

    fn invite_in_ask(&self) -> Ask {
        Self::text_ask(
            "cmd.sync.dialogue.askInvite",
            Echo::Code,
            vec![Self::choice(KEY_OPEN, "cmd.sync.dialogue.choiceOpenInvite")],
            true,
        )
    }

    fn invite_out_ask(&self) -> Ask {
        Self::text_ask(
            "cmd.sync.dialogue.askChoice",
            Echo::Plain,
            vec![
                Self::choice(KEY_COPY, "cmd.sync.dialogue.choiceCopy"),
                Self::choice(KEY_SAVE, "cmd.sync.dialogue.choiceSave"),
                Self::choice(KEY_NEXT, "cmd.sync.wizard.continueToRole"),
            ],
            true,
        )
    }

    fn role_ask(&self) -> Ask {
        Self::text_ask(
            "cmd.sync.dialogue.askChoice",
            Echo::Plain,
            vec![
                Self::choice("1", "cmd.sync.wizard.choiceOffer"),
                Self::choice("2", "cmd.sync.wizard.choiceAnswer"),
            ],
            true,
        )
    }

    fn offer_out_ask(&self) -> Ask {
        Self::text_ask(
            "cmd.sync.dialogue.askAnswer",
            Echo::Code,
            vec![
                Self::choice(KEY_COPY, "cmd.sync.dialogue.choiceCopy"),
                Self::choice(KEY_SAVE, "cmd.sync.dialogue.choiceSave"),
                Self::choice(KEY_OPEN, "cmd.sync.dialogue.choiceOpenAnswer"),
            ],
            self.is_setup(),
        )
    }

    fn offer_in_ask(&self) -> Ask {
        Self::text_ask(
            "cmd.sync.dialogue.askOffer",
            Echo::Code,
            vec![Self::choice(KEY_OPEN, "cmd.sync.dialogue.choiceOpenOffer")],
            self.is_setup(),
        )
    }

    fn answer_out_ask(&self) -> Ask {
        Self::text_ask(
            "cmd.sync.dialogue.askChoice",
            Echo::Plain,
            vec![
                Self::choice(KEY_COPY, "cmd.sync.dialogue.choiceCopy"),
                Self::choice(KEY_SAVE, "cmd.sync.dialogue.choiceSave"),
                Self::choice(KEY_NEXT, "cmd.sync.dialogue.choiceClose"),
            ],
            true,
        )
    }

    fn ask_of(&self, step: Step) -> Option<Ask> {
        match step {
            Step::Family => Some(self.family_ask()),
            Step::InviteIn => Some(self.invite_in_ask()),
            Step::InviteOut => Some(self.invite_out_ask()),
            Step::Role => Some(self.role_ask()),
            Step::OfferOut => Some(self.offer_out_ask()),
            Step::OfferIn => Some(self.offer_in_ask()),
            Step::AnswerOut => Some(self.answer_out_ask()),
            Step::Idle => None,
        }
    }

    /// EN: Continue on the current step's ask (finish failed when there is none).
    fn stay(&mut self, lines: Vec<Line>) -> Next {
        match self.ask_of(self.state.step) {
            Some(ask) => self.proceed(lines, ask),
            None => self.finish_failed(lines),
        }
    }

    fn invalid_choice(&mut self) -> Next {
        self.stay(vec![cmd("cmd.sync.setup.invalidChoice")])
    }

    // --- transitions ---------------------------------------------------------------------

    fn to_family(&mut self, mut lines: Vec<Line>) -> Next {
        self.set_step(Step::Family);
        lines.push(cmd("cmd.sync.setup.family.intro"));
        self.proceed(lines, self.family_ask())
    }

    fn to_role(&mut self, mut lines: Vec<Line>) -> Next {
        self.set_step(Step::Role);
        lines.push(cmd("cmd.sync.setup.role.intro"));
        self.proceed(lines, self.role_ask())
    }

    fn to_invite_in(&mut self, mut lines: Vec<Line>) -> Next {
        self.set_step(Step::InviteIn);
        lines.push(cmd("cmd.sync.dialogue.pasteInvite"));
        self.proceed(lines, self.invite_in_ask())
    }

    fn to_offer_in(&mut self, mut lines: Vec<Line>) -> Next {
        self.set_step(Step::OfferIn);
        let lead = match &self.state.peer_name {
            Some(name) => cmd_with(
                "cmd.sync.dialogue.pasteOfferNamed",
                &[("name", &sanitize_name(name))],
            ),
            None => cmd("cmd.sync.dialogue.pasteOffer"),
        };
        lines.push(lead);
        self.proceed(lines, self.offer_in_ask())
    }

    fn to_offer_out(&mut self, mut lines: Vec<Line>) -> Next {
        self.set_step(Step::OfferOut);
        let lead = match &self.state.peer_name {
            Some(name) => cmd_with(
                "cmd.sync.dialogue.offerReadyNamed",
                &[("name", &sanitize_name(name))],
            ),
            None => cmd("cmd.sync.dialogue.offerReady"),
        };
        lines.push(lead);
        self.proceed(lines, self.offer_out_ask())
    }

    fn to_answer_out(&mut self, mut lines: Vec<Line>) -> Next {
        self.set_step(Step::AnswerOut);
        if let Some(peer) = self.state.peer_device_id.clone() {
            self.effects.push(Effect::WatchConnected {
                peer_device_id: peer,
                generation: self.state.generation,
            });
        }
        lines.push(cmd("cmd.sync.dialogue.answerReady"));
        self.proceed(lines, self.answer_out_ask())
    }

    fn go_back(&mut self) -> Next {
        match self.state.step {
            Step::InviteIn | Step::Role => self.to_family(Vec::new()),
            Step::InviteOut => {
                self.effects.push(Effect::ClearPending);
                self.to_family(Vec::new())
            }
            Step::OfferOut | Step::OfferIn => {
                if !self.is_setup() {
                    return self.stay(Vec::new());
                }
                self.effects.push(Effect::ClearPending);
                self.to_role(Vec::new())
            }
            Step::AnswerOut => {
                self.effects.push(Effect::ClearPending);
                self.to_offer_in(Vec::new())
            }
            Step::Family => self.stay(Vec::new()),
            Step::Idle => self.finish_failed(Vec::new()),
        }
    }

    // --- start and password --------------------------------------------------------------

    fn start(&mut self, mode: StartMode, device_id: Option<String>) -> Next {
        self.state = SyncDialogueState::default();
        self.effects.push(Effect::SetActive { active: true });
        self.effects.push(Effect::ClearPending);
        let device = match mode {
            StartMode::Setup => None,
            StartMode::Connect => match device_id {
                Some(id) if is_safe_text(&id, DEVICE_ID_MAX_BYTES) => Some(id),
                _ => return self.finish_failed(Vec::new()),
            },
        };
        self.state.connect_device_id = device;
        let status = vault_status(self.storage);
        if let Some(blocked) = blocked_by_status(&status) {
            return self.finish_failed(vec![blocked]);
        }
        if self.state.connect_device_id.is_some() {
            if status == VaultStatus::None {
                return self.finish_failed(vec![security("security.vault.guidance.none")]);
            }
            return self.need_unlocked(After::Connect, Vec::new());
        }
        self.call(Pending::HasFamily, Call::HasFamily, Vec::new())
    }

    /// EN: Run `then` now when unlocked; otherwise ask for the password first (set or unlock).
    fn need_unlocked(&mut self, then: After, mut lines: Vec<Line>) -> Next {
        let status = vault_status(self.storage);
        match status {
            VaultStatus::Unlocked { .. } => self.after(then, lines),
            VaultStatus::None => {
                lines.push(cmd("cmd.sync.dialogue.passwordFirstSet"));
                self.start_password(PasswordOp::Set, then, lines)
            }
            VaultStatus::Locked { .. } => {
                lines.push(cmd("cmd.sync.dialogue.passwordFirstUnlock"));
                self.start_password(PasswordOp::Unlock, then, lines)
            }
            other => {
                if let Some(blocked) = blocked_by_status(&other) {
                    lines.push(blocked);
                }
                self.finish_failed(lines)
            }
        }
    }

    fn start_password(&mut self, op: PasswordOp, then: After, lines: Vec<Line>) -> Next {
        let call = Call::Password {
            op,
            lines: lines.clone(),
        };
        self.call(Pending::Password { then }, call, lines)
    }

    fn on_password(&mut self, then: After, result: &CallResult) -> Next {
        let lead = self.take_carry();
        if result.unavailable {
            return self.finish_failed(lead);
        }
        let mut lines = if result.immediate { lead } else { Vec::new() };
        lines.extend(text_lines(&result.lines));
        if !result.ok {
            if !result.immediate {
                lines.push(cmd("cmd.sync.setup.cancelled"));
            }
            return self.finish_failed(lines);
        }
        self.after(then, lines)
    }

    fn after(&mut self, then: After, mut lines: Vec<Line>) -> Next {
        match then {
            After::Create => self.call(Pending::CreateInvite, Call::CreateInvite, lines),
            After::Continue => self.to_role(lines),
            After::Role => {
                self.state.has_family = true;
                lines.push(cmd("cmd.sync.setup.familyReadyJoined"));
                self.to_role(lines)
            }
            After::Connect => match self.state.connect_device_id.clone() {
                Some(device_id) => self.call(Pending::Connect, Call::Connect { device_id }, lines),
                None => self.finish_failed(lines),
            },
        }
    }

    // --- answers -------------------------------------------------------------------------

    fn answer(&mut self, value: &str) -> Next {
        if value.len() > DIALOGUE_TEXT_MAX_BYTES {
            return self.invalid_choice();
        }
        let Some(ask) = self.ask_of(self.state.step) else {
            return self.finish_failed(Vec::new());
        };
        let key = match_key(value, &ask);
        match self.state.step {
            Step::Family => self.on_family(key),
            Step::InviteIn => self.on_invite_in(value, key),
            Step::InviteOut => self.on_outbound(key, OutboundKind::Invite),
            Step::Role => self.on_role(key),
            Step::OfferOut => self.on_offer_out(value, key),
            Step::OfferIn => self.read_rtc(value, key, FileTarget::Offer),
            Step::AnswerOut => self.on_outbound(key, OutboundKind::Answer),
            Step::Idle => self.finish_failed(Vec::new()),
        }
    }

    fn on_family(&mut self, key: Option<&str>) -> Next {
        match key {
            Some("1") => self.need_unlocked(After::Create, Vec::new()),
            Some("3") => self.need_unlocked(After::Continue, Vec::new()),
            Some("2") => self.to_invite_in(Vec::new()),
            _ => self.invalid_choice(),
        }
    }

    fn pick(&mut self, target: FileTarget) -> Next {
        self.call(Pending::PickFile { target }, Call::PickFile, Vec::new())
    }

    fn on_invite_in(&mut self, value: &str, key: Option<&str>) -> Next {
        if key == Some(KEY_OPEN) {
            return self.pick(FileTarget::Invite);
        }
        let read = read_invite_paste(value);
        self.use_invite(read)
    }

    fn use_invite(&mut self, read: CodeRead) -> Next {
        match read {
            CodeRead::Cancel => self.cancel(),
            CodeRead::Legacy => self.stay(vec![security("security.vault.inviteLegacy")]),
            CodeRead::Value(code) => {
                self.call(Pending::StageInvite, Call::StageInvite { code }, Vec::new())
            }
            CodeRead::Invalid | CodeRead::WrongRole(_) => {
                self.stay(vec![cmd("cmd.sync.wizard.invalidInvite")])
            }
        }
    }

    /// EN: Copy / save / next on a step that shows an outbound code.
    fn on_outbound(&mut self, key: Option<&str>, kind: OutboundKind) -> Next {
        match key {
            Some(KEY_COPY) => self.call(Pending::Copy, Call::CopyOutbound, Vec::new()),
            Some(KEY_SAVE) => self.call(
                Pending::Save { kind },
                Call::SaveOutbound { kind },
                Vec::new(),
            ),
            Some(KEY_NEXT) if kind == OutboundKind::Invite => {
                self.effects.push(Effect::ClearPending);
                self.to_role(Vec::new())
            }
            Some(KEY_NEXT) if kind == OutboundKind::Answer => {
                self.finish_done(vec![cmd("cmd.sync.dialogue.closedAnswer")])
            }
            _ => self.invalid_choice(),
        }
    }

    fn on_role(&mut self, key: Option<&str>) -> Next {
        match key {
            Some("1") => self.call(Pending::CreateOffer, Call::CreateOffer, Vec::new()),
            Some("2") => self.to_offer_in(Vec::new()),
            _ => self.invalid_choice(),
        }
    }

    fn on_offer_out(&mut self, value: &str, key: Option<&str>) -> Next {
        match key {
            Some(KEY_COPY) | Some(KEY_SAVE) => self.on_outbound(key, OutboundKind::Offer),
            _ => self.read_rtc(value, key, FileTarget::Answer),
        }
    }

    /// EN: A handshake code from the prompt line, or open a ticket file.
    fn read_rtc(&mut self, value: &str, key: Option<&str>, target: FileTarget) -> Next {
        if key == Some(KEY_OPEN) {
            return self.pick(target);
        }
        match read_rtc_paste(value) {
            CodeRead::Cancel => self.cancel(),
            CodeRead::Value(code) => self.use_rtc(code, target),
            _ => self.stay(vec![cmd("cmd.sync.wizard.invalidRtcCode")]),
        }
    }

    fn use_rtc(&mut self, code: String, target: FileTarget) -> Next {
        match target {
            FileTarget::Answer => self.call(
                Pending::AcceptAnswer,
                Call::AcceptAnswer { answer: code },
                Vec::new(),
            ),
            FileTarget::Offer => self.call(
                Pending::CreateAnswer,
                Call::CreateAnswer { offer: code },
                Vec::new(),
            ),
            FileTarget::Invite => self.finish_failed(Vec::new()),
        }
    }

    // --- call results --------------------------------------------------------------------

    fn on_result(&mut self, pending: Pending, result: &CallResult) -> Next {
        match pending {
            Pending::HasFamily => {
                self.take_carry();
                self.state.has_family = result.has_family;
                self.to_family(Vec::new())
            }
            Pending::Password { then } => self.on_password(then, result),
            Pending::CreateInvite => self.on_create_invite(result),
            Pending::StageInvite => {
                self.take_carry();
                if !result.ok {
                    return self.stay(text_lines(&result.lines));
                }
                if !result.pending_password {
                    return self.after(After::Role, Vec::new());
                }
                self.start_password(PasswordOp::Join, After::Role, Vec::new())
            }
            Pending::CreateOffer => {
                self.take_carry();
                if !result.ok {
                    return self.stay(text_lines(&result.lines));
                }
                self.to_offer_out(Vec::new())
            }
            Pending::CreateAnswer => {
                self.take_carry();
                if !result.ok {
                    return self.stay(text_lines(&result.lines));
                }
                if let Some(peer) = valid_peer(&result.peer_device_id) {
                    self.state.peer_device_id = Some(peer);
                }
                self.to_answer_out(Vec::new())
            }
            Pending::AcceptAnswer => {
                self.take_carry();
                let mut lines = text_lines(&result.lines);
                if result.ok {
                    lines.push(cmd("cmd.sync.setup.done"));
                    return self.finish_done(lines);
                }
                if result.spent {
                    lines.push(cmd("cmd.sync.setup.acceptRetryHint"));
                    return self.finish_failed(lines);
                }
                self.stay(lines)
            }
            Pending::Connect => self.on_connect(result),
            Pending::Copy => {
                self.take_carry();
                self.stay(text_lines(&result.lines))
            }
            Pending::Save { .. } => {
                self.take_carry();
                let line = match &result.saved_name {
                    Some(name) if result.ok && is_safe_text(name, FILE_NAME_MAX_BYTES) => {
                        cmd_with("cmd.sync.wizard.savedFile", &[("name", name)])
                    }
                    _ => cmd("cmd.sync.wizard.saveFileFailed"),
                };
                self.stay(vec![line])
            }
            Pending::PickFile { target } => self.on_picked(target, result),
        }
    }

    fn on_create_invite(&mut self, result: &CallResult) -> Next {
        let mut lines = self.take_carry();
        if !result.ok {
            lines.extend(text_lines(&result.lines));
            lines.push(cmd("cmd.sync.setup.retryFamily"));
            self.set_step(Step::Family);
            return self.proceed(lines, self.family_ask());
        }
        self.state.has_family = true;
        self.set_step(Step::InviteOut);
        lines.push(cmd("cmd.sync.dialogue.inviteReady"));
        self.proceed(lines, self.invite_out_ask())
    }

    fn on_connect(&mut self, result: &CallResult) -> Next {
        let mut all = self.take_carry();
        all.extend(text_lines(&result.lines));
        if !result.ok {
            return self.finish_failed(all);
        }
        let session = match &result.session {
            Some(session) if !result.already_connected => session.clone(),
            _ => return self.finish_done(all),
        };
        self.state.peer_name = Some(sanitize_name(&session.peer_display_name));
        self.state.peer_device_id = valid_peer(&session.peer_device_id);
        match session.role {
            SessionRole::Offer => self.to_offer_out(all),
            SessionRole::Answer => self.to_offer_in(all),
        }
    }

    fn on_picked(&mut self, target: FileTarget, result: &CallResult) -> Next {
        self.take_carry();
        let Some(file) = &result.file else {
            return self.stay(vec![cmd("cmd.sync.wizard.openFileFailed")]);
        };
        let text = match (file.kind, &file.text) {
            (PickedKind::Text, Some(text)) => text.clone(),
            (PickedKind::Cancelled, _) => {
                return self.stay(vec![cmd("cmd.sync.dialogue.fileCancelled")])
            }
            (PickedKind::Unavailable, _) => {
                return self.stay(vec![cmd("cmd.sync.dialogue.fileUnavailable")])
            }
            _ => return self.stay(vec![cmd("cmd.sync.wizard.openFileFailed")]),
        };
        let expected = match target {
            FileTarget::Invite => {
                return match read_invite_file(&text) {
                    CodeRead::Invalid => self.stay(vec![cmd("cmd.sync.wizard.invalidInviteFile")]),
                    read => self.use_invite(read),
                };
            }
            FileTarget::Offer => RtcRole::Offer,
            FileTarget::Answer => RtcRole::Answer,
        };
        match read_rtc_file(&text, expected) {
            CodeRead::Value(code) => self.use_rtc(code, target),
            CodeRead::WrongRole(actual) => self.stay(vec![cmd_with(
                "cmd.sync.wizard.wrongHandshakeFileRole",
                &[("expected", expected.as_str()), ("actual", actual.as_str())],
            )]),
            _ => self.stay(vec![cmd("cmd.sync.wizard.invalidHandshakeFile")]),
        }
    }

    fn on_connected(&mut self, generation: u32) -> Next {
        if generation != self.state.generation
            || self.state.step != Step::AnswerOut
            || self.state.pending.is_some()
        {
            return Next::Nothing;
        }
        self.finish_done(vec![cmd("cmd.sync.setup.done")])
    }

    fn step(&mut self, event: SyncDialogueEvent) -> Next {
        if let SyncDialogueEvent::Start { mode, device_id } = event {
            return self.start(mode, device_id);
        }
        if let SyncDialogueEvent::Connected { generation } = event {
            return self.on_connected(generation);
        }
        match (self.state.pending, event) {
            (Some(pending), SyncDialogueEvent::Result { result }) => {
                self.state.pending = None;
                if !result_is_valid(&result) {
                    return self.finish_failed(Vec::new());
                }
                self.on_result(pending, &result)
            }
            (Some(_), _) | (None, SyncDialogueEvent::Result { .. }) => {
                self.finish_failed(Vec::new())
            }
            (None, SyncDialogueEvent::Cancel) => self.cancel(),
            (None, SyncDialogueEvent::Back) => self.go_back(),
            (None, SyncDialogueEvent::Answer { value }) => self.answer(&value),
            (None, SyncDialogueEvent::Start { .. })
            | (None, SyncDialogueEvent::Connected { .. }) => Next::Nothing,
        }
    }
}

/**
 * EN: Advance the sync dialogue by one event. `storage` is the raw vault storage read just before.
 * JA: 同期の対話を事象 1 つ分進める。`storage` は直前に読んだ金庫の生の保存値。
 */
pub fn sync_dialogue_step(
    state: SyncDialogueState,
    event: SyncDialogueEvent,
    storage: &VaultStorage,
) -> SyncDialogueStep {
    let mut machine = Machine {
        state,
        storage,
        effects: Vec::new(),
    };
    let next = machine.step(event);
    let (turn, call) = match next {
        Next::Turn(turn) => (Some(turn), None),
        Next::Call(call) => (None, Some(call)),
        Next::Nothing => (None, None),
    };
    SyncDialogueStep {
        state: machine.state,
        turn,
        call,
        effects: machine.effects,
    }
}

/**
 * EN: Step reply for unreadable input: end the dialogue (failed) and release the host state.
 * JA: 読めない入力への応答。対話を失敗で終え、ホスト側の状態を解放する。
 */
pub fn invalid_input_step() -> SyncDialogueStep {
    SyncDialogueStep {
        state: SyncDialogueState::default(),
        turn: Some(Turn {
            outcome: Outcome::Failed,
            lines: vec![cmd("cmd.sync.setup.cancelled")],
            ask: None,
        }),
        call: None,
        effects: vec![Effect::ClearPending, Effect::SetActive { active: false }],
    }
}
