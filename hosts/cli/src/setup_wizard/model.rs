//! EN: Pure `bmxt setup` hub/spoke state machine (Anaconda-style). No I/O: the runtime feeds
//!     inputs / backend events and executes the returned effects.
//! JA: 純粋な `bmxt setup` ハブ／スポーク状態機械（Anaconda 風）。I/O なし。ランタイムが入力と
//!     バックエンドの事象を渡し、返された効果を実行する。

use crate::setup_session::SetupStatus;

/** EN: Features the extension must advertise for the settings push. */
pub const REQUIRED_EXT_FEATURES: [&str; 2] = ["setup_session", "settings_apply"];

/** EN: Selectable UI languages (code, native name). Native names are not translated. */
pub const LANGUAGES: [(&str, &str); 2] = [("ja", "日本語"), ("en", "English")];

pub fn language_name(code: &str) -> &'static str {
    for (candidate, name) in LANGUAGES {
        if candidate == code {
            return name;
        }
    }
    LANGUAGES[1].1
}

fn language_index(code: &str) -> usize {
    LANGUAGES.iter().position(|(c, _)| *c == code).unwrap_or(1)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HubItem {
    Language,
    Family,
    Host,
    Browser,
    AddBrowser,
    Settings,
    Autostart,
    Mcp,
    SaveAnswers,
    Begin,
}

pub const HUB_ITEMS: [HubItem; 10] = [
    HubItem::Language,
    HubItem::Family,
    HubItem::Host,
    HubItem::Browser,
    HubItem::AddBrowser,
    HubItem::Settings,
    HubItem::Autostart,
    HubItem::Mcp,
    HubItem::SaveAnswers,
    HubItem::Begin,
];

/**
 * EN: How the browser stays connected after setup: an always-on daemon, or a hub that lives only
 *     while `bmxt` (REPL) is open.
 * JA: セットアップ後の接続の持ち方。常時稼働の daemon か、`bmxt`（REPL）を開いている間だけの
 *     ハブか。
 */
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HostChoice {
    Daemon,
    Repl,
}

pub const HOST_CHOICES: [HostChoice; 2] = [HostChoice::Daemon, HostChoice::Repl];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Screen {
    Language,
    HostChoice,
    Hub,
    Browser,
    AddBrowser,
    Settings,
    Fallback,
    Running,
    Done,
}

/**
 * EN: Which spoke owns the daemon's single setup claim. Starting a claim replaces the previous one,
 *     so status snapshots are routed to the owner only.
 * JA: デーモンの単一のセットアップ受付をどのスポークが持つか。受付を開始すると前の受付は
 *     置き換わるため、状態はその持ち主にだけ反映する。
 */
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ClaimOwner {
    Main,
    Add,
}

/** EN: Result of the per-browser settings push in the add-browser flow. */
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PushOutcome {
    Sent,
    Declined,
    /// EN: The extension lacks `setup_session` / `settings_apply`.
    Unsupported,
    Failed(String),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AddPushState {
    Ask,
    Pushing,
    Finished(PushOutcome),
}

/** EN: One browser joined through the add-browser flow in this run. */
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkedBrowser {
    pub ext: ExtensionInfo,
    pub outcome: PushOutcome,
}

/** EN: Add-browser flow: claim → approve → optional immediate push to that browser. */
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AddFlow {
    pub phase: BrowserPhase,
    pub ext: Option<ExtensionInfo>,
    /// EN: `None` until the browser is approved.
    pub push: Option<AddPushState>,
    pub include_images: bool,
}

impl Default for AddFlow {
    fn default() -> Self {
        Self {
            phase: BrowserPhase::Idle,
            ext: None,
            push: None,
            include_images: false,
        }
    }
}

impl AddFlow {
    /** EN: Claim started and not finished yet (another start would replace its claim). */
    fn in_progress(&self) -> bool {
        let finished = matches!(self.push, Some(AddPushState::Finished(_)));
        !finished && self.phase != BrowserPhase::Idle
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum HostMode {
    /// EN: Not resolved yet (resolved when the browser spoke starts).
    Unknown,
    /// EN: This process owns the door for the duration of setup.
    ThisProcess,
    /// EN: Another resident (daemon / REPL) owns the door; setup goes through hub rpc.
    Resident { daemon: bool },
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum BrowserPhase {
    Idle,
    Starting,
    Waiting { url: String },
    Pending { sas: String },
    Approved,
    Failed { reason: String },
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct ExtensionInfo {
    pub version: String,
    pub browser: String,
    pub features: Vec<String>,
    pub device_id: Option<String>,
    pub settings_customized: bool,
}

impl ExtensionInfo {
    pub fn missing_features(&self) -> Vec<&'static str> {
        REQUIRED_EXT_FEATURES
            .iter()
            .copied()
            .filter(|f| !self.features.iter().any(|have| have == f))
            .collect()
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Input {
    Up,
    Down,
    Enter,
    Back,
    Char(char),
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Effect {
    StartBrowser,
    OpenUrl(String),
    Approve(bool),
    ShowFallback,
    WriteTicket,
    RunInstall,
    /// EN: Push the CLI UI settings to a browser joined through the add-browser flow.
    PushAdded {
        remote: String,
        include_images: bool,
    },
    /// EN: Apply + persist the CLI UI language (`ja` / `en`).
    SetLocale(String),
    /// EN: Resolve the connection host (start the daemon / use this process) for the choice.
    BootHost(HostChoice),
    Quit,
}

/** EN: Invite-code fallback when the setup page cannot be used (no settings push). */
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct FallbackInfo {
    pub invite: String,
    pub ticket_path: Option<String>,
}

/** EN: What to do with the login autostart entry. */
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AutostartChoice {
    Unchanged,
    Register,
    Remove,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choices {
    pub push_settings: bool,
    pub include_images: bool,
    pub autostart: AutostartChoice,
    pub mcp_cursor: bool,
    pub save_answers: bool,
    /// EN: Language chosen on the first screen (or from the answer file).
    pub locale: Option<String>,
    /// EN: Connection host chosen after the language (`None` = automatic, answer files only).
    pub host: Option<HostChoice>,
}

impl Default for Choices {
    fn default() -> Self {
        Self {
            push_settings: true,
            include_images: false,
            autostart: AutostartChoice::Unchanged,
            mcp_cursor: false,
            save_answers: false,
            locale: None,
            host: None,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Environment {
    /// EN: Active CLI locale when the wizard starts (`ja` / `en`).
    pub locale: String,
    pub family_existing: bool,
    pub family_short: String,
    pub daemon_running: bool,
    pub cli_settings_custom: usize,
    pub autostart_existing: bool,
    pub mcp_existing: bool,
}

#[derive(Debug, Clone)]
pub struct Model {
    pub screen: Screen,
    pub cursor: usize,
    pub env: Environment,
    pub host: HostMode,
    pub browser: BrowserPhase,
    pub ext: Option<ExtensionInfo>,
    pub peer_connected: bool,
    pub choices: Choices,
    pub log: Vec<String>,
    pub install_ok: Option<bool>,
    pub fallback: Option<FallbackInfo>,
    /// EN: Peers already connected when the fallback started (a new one is the joined browser).
    pub fallback_baseline: Option<Vec<String>>,
    pub fallback_peer: Option<String>,
    pub language_cursor: usize,
    /// EN: The first-run language screen was confirmed (Back then returns to the hub).
    pub language_confirmed: bool,
    pub claim_owner: ClaimOwner,
    pub add: AddFlow,
    /// EN: Browsers joined through the add-browser flow (in order).
    pub linked: Vec<LinkedBrowser>,
    /// EN: Screen to return to when leaving the add-browser spoke (hub or done).
    pub add_return: Screen,
    pub host_cursor: usize,
    /// EN: The host choice was confirmed (the daemon memo is shown from then on).
    pub host_chosen: bool,
    /// EN: Resolving the host failed; the Host hub item reopens the choice.
    pub host_error: Option<String>,
}

impl Model {
    /** EN: Starts on the language screen; the cursor is on the active locale. */
    pub fn new(env: Environment, choices: Choices) -> Self {
        let language_cursor =
            language_index(choices.locale.as_deref().unwrap_or(env.locale.as_str()));
        // EN: With an existing Family the usual task is adding another browser — start there.
        let cursor = if env.family_existing {
            HUB_ITEMS
                .iter()
                .position(|i| *i == HubItem::AddBrowser)
                .unwrap_or(0)
        } else {
            0
        };
        // EN: The recommended daemon is preselected unless an answer file chose the REPL hub.
        let host_cursor = match choices.host {
            Some(HostChoice::Repl) => 1,
            _ => 0,
        };
        Self {
            screen: Screen::Language,
            cursor,
            env,
            host: HostMode::Unknown,
            browser: BrowserPhase::Idle,
            ext: None,
            peer_connected: false,
            choices,
            log: Vec::new(),
            install_ok: None,
            fallback: None,
            fallback_baseline: None,
            fallback_peer: None,
            language_cursor,
            language_confirmed: false,
            claim_owner: ClaimOwner::Main,
            add: AddFlow::default(),
            linked: Vec::new(),
            add_return: Screen::Hub,
            host_cursor,
            host_chosen: false,
            host_error: None,
        }
    }

    /** EN: Code of the language that is effective now (choice, else the startup locale). */
    pub fn active_locale(&self) -> String {
        match &self.choices.locale {
            Some(code) => code.clone(),
            None => self.env.locale.clone(),
        }
    }

    /** EN: Skip the language and host screens (answer file / unattended start). */
    pub fn skip_language_screen(&mut self) {
        self.language_confirmed = true;
        self.host_chosen = true;
        self.screen = Screen::Hub;
    }

    pub fn on_host_ready(&mut self, host: HostMode) {
        self.host = host;
        self.host_error = None;
    }

    pub fn on_host_failed(&mut self, reason: String) {
        self.host_error = Some(reason);
    }

    pub fn current_item(&self) -> HubItem {
        HUB_ITEMS[self.cursor.min(HUB_ITEMS.len() - 1)]
    }

    pub fn browser_approved(&self) -> bool {
        matches!(self.browser, BrowserPhase::Approved)
    }

    /** EN: Push is possible only when the extension advertises the required features. */
    pub fn push_supported(&self) -> bool {
        match &self.ext {
            Some(ext) => ext.missing_features().is_empty() && ext.device_id.is_some(),
            None => false,
        }
    }

    /** EN: Browser joined through the invite fallback instead of the setup page. */
    pub fn joined_via_fallback(&self) -> bool {
        !self.browser_approved() && self.fallback_peer.is_some()
    }

    pub fn ready_to_begin(&self) -> bool {
        self.browser_approved() || self.fallback_peer.is_some() || !self.linked.is_empty()
    }

    /**
     * EN: Adding a browser replaces the setup claim, which would end the first browser's setup
     *     session before Begin pushes settings to it. Blocked until Begin has run in that case.
     * JA: ブラウザ追加は受付を置き換えるため、「実行」で最初のブラウザへ設定を送る前だと
     *     そのセットアップセッションが終わってしまう。その場合は「実行」後まで使えない。
     */
    pub fn add_browser_blocked(&self) -> bool {
        self.browser_approved()
            && self.choices.push_settings
            && self.push_supported()
            && self.install_ok.is_none()
    }

    fn add_push_supported(&self) -> bool {
        match &self.add.ext {
            Some(ext) => ext.missing_features().is_empty() && ext.device_id.is_some(),
            None => false,
        }
    }

    /** EN: Handle one key. Returns effects for the runtime. */
    pub fn handle(&mut self, input: Input) -> Vec<Effect> {
        match self.screen {
            Screen::Language => self.handle_language(input),
            Screen::HostChoice => self.handle_host_choice(input),
            Screen::Hub => self.handle_hub(input),
            Screen::Browser => self.handle_browser(input),
            Screen::AddBrowser => self.handle_add(input),
            Screen::Settings => self.handle_settings(input),
            Screen::Fallback => self.handle_fallback(input),
            Screen::Running => Vec::new(),
            Screen::Done => match input {
                Input::Char('a') => self.open_add_spoke(Screen::Done),
                _ => vec![Effect::Quit],
            },
        }
    }

    fn handle_language(&mut self, input: Input) -> Vec<Effect> {
        match input {
            Input::Up => {
                if self.language_cursor > 0 {
                    self.language_cursor -= 1;
                }
                Vec::new()
            }
            Input::Down => {
                if self.language_cursor + 1 < LANGUAGES.len() {
                    self.language_cursor += 1;
                }
                Vec::new()
            }
            Input::Enter | Input::Char(' ') => {
                let code = LANGUAGES[self.language_cursor].0.to_string();
                self.language_confirmed = true;
                self.screen = if self.host_chosen {
                    Screen::Hub
                } else {
                    Screen::HostChoice
                };
                if self.active_locale() == code && self.choices.locale.is_some() {
                    return Vec::new();
                }
                self.choices.locale = Some(code.clone());
                vec![Effect::SetLocale(code)]
            }
            Input::Back | Input::Char('q') => {
                if self.language_confirmed {
                    self.screen = Screen::Hub;
                    Vec::new()
                } else {
                    vec![Effect::Quit]
                }
            }
            _ => Vec::new(),
        }
    }

    fn handle_host_choice(&mut self, input: Input) -> Vec<Effect> {
        match input {
            Input::Up => {
                if self.host_cursor > 0 {
                    self.host_cursor -= 1;
                }
                Vec::new()
            }
            Input::Down => {
                if self.host_cursor + 1 < HOST_CHOICES.len() {
                    self.host_cursor += 1;
                }
                Vec::new()
            }
            Input::Enter | Input::Char(' ') => {
                let choice = HOST_CHOICES[self.host_cursor];
                self.choices.host = Some(choice);
                self.host_chosen = true;
                self.host_error = None;
                self.screen = Screen::Hub;
                vec![Effect::BootHost(choice)]
            }
            Input::Back => {
                self.screen = Screen::Language;
                Vec::new()
            }
            Input::Char('q') => vec![Effect::Quit],
            _ => Vec::new(),
        }
    }

    fn handle_hub(&mut self, input: Input) -> Vec<Effect> {
        match input {
            Input::Up => {
                if self.cursor > 0 {
                    self.cursor -= 1;
                }
                Vec::new()
            }
            Input::Down => {
                if self.cursor + 1 < HUB_ITEMS.len() {
                    self.cursor += 1;
                }
                Vec::new()
            }
            Input::Char('q') | Input::Back => vec![Effect::Quit],
            Input::Enter | Input::Char(' ') => self.activate_hub_item(),
            _ => Vec::new(),
        }
    }

    fn activate_hub_item(&mut self) -> Vec<Effect> {
        match self.current_item() {
            HubItem::Language => {
                self.language_cursor = language_index(&self.active_locale());
                self.screen = Screen::Language;
                Vec::new()
            }
            HubItem::Host if self.host_error.is_some() => {
                self.host_chosen = false;
                self.screen = Screen::HostChoice;
                Vec::new()
            }
            HubItem::Family | HubItem::Host => Vec::new(),
            HubItem::Browser => self.open_browser_spoke(),
            HubItem::AddBrowser => self.open_add_spoke(Screen::Hub),
            HubItem::Settings => {
                self.screen = Screen::Settings;
                Vec::new()
            }
            HubItem::Autostart => {
                self.choices.autostart = match self.choices.autostart {
                    AutostartChoice::Unchanged => AutostartChoice::Register,
                    AutostartChoice::Register => {
                        if self.env.autostart_existing {
                            AutostartChoice::Remove
                        } else {
                            AutostartChoice::Unchanged
                        }
                    }
                    AutostartChoice::Remove => AutostartChoice::Unchanged,
                };
                Vec::new()
            }
            HubItem::Mcp => {
                self.choices.mcp_cursor = !self.choices.mcp_cursor;
                Vec::new()
            }
            HubItem::SaveAnswers => {
                self.choices.save_answers = !self.choices.save_answers;
                Vec::new()
            }
            HubItem::Begin => {
                if !self.ready_to_begin() {
                    return Vec::new();
                }
                self.screen = Screen::Running;
                vec![Effect::RunInstall]
            }
        }
    }

    /** EN: Enter the browser spoke; starts the claim window the first time. */
    pub fn open_browser_spoke(&mut self) -> Vec<Effect> {
        self.screen = Screen::Browser;
        match self.browser {
            BrowserPhase::Idle => self.start_main_claim(),
            _ => Vec::new(),
        }
    }

    fn start_main_claim(&mut self) -> Vec<Effect> {
        if self.add.in_progress() {
            self.add = AddFlow::default();
        }
        self.claim_owner = ClaimOwner::Main;
        self.browser = BrowserPhase::Starting;
        self.ext = None;
        vec![Effect::StartBrowser]
    }

    /** EN: Enter the add-browser spoke from the hub or the done screen. */
    pub fn open_add_spoke(&mut self, from: Screen) -> Vec<Effect> {
        if self.add_browser_blocked() {
            return Vec::new();
        }
        self.add_return = from;
        self.screen = Screen::AddBrowser;
        if self.add.phase == BrowserPhase::Idle {
            return self.start_add_claim();
        }
        Vec::new()
    }

    fn start_add_claim(&mut self) -> Vec<Effect> {
        // EN: A main claim that is not approved yet loses its URL once the claim is replaced.
        if !self.browser_approved() && self.browser != BrowserPhase::Idle {
            self.browser = BrowserPhase::Idle;
            self.ext = None;
        }
        self.claim_owner = ClaimOwner::Add;
        self.add = AddFlow {
            phase: BrowserPhase::Starting,
            include_images: self.choices.include_images,
            ..AddFlow::default()
        };
        vec![Effect::StartBrowser]
    }

    fn finish_add(&mut self, outcome: PushOutcome) {
        if let Some(ext) = self.add.ext.clone() {
            self.linked.push(LinkedBrowser {
                ext,
                outcome: outcome.clone(),
            });
        }
        self.add.push = Some(AddPushState::Finished(outcome));
    }

    pub fn on_add_push_result(&mut self, result: Result<(), String>) {
        let outcome = match result {
            Ok(()) => PushOutcome::Sent,
            Err(err) => PushOutcome::Failed(err),
        };
        self.finish_add(outcome);
    }

    fn handle_add(&mut self, input: Input) -> Vec<Effect> {
        if self.add.push == Some(AddPushState::Pushing) {
            return Vec::new();
        }
        let asking = self.add.push == Some(AddPushState::Ask);
        let finished = matches!(self.add.push, Some(AddPushState::Finished(_)));
        match (&self.add.phase, input) {
            (_, Input::Back) | (_, Input::Char('q')) => {
                self.screen = self.add_return;
                Vec::new()
            }
            (BrowserPhase::Waiting { url }, Input::Char('o')) => vec![Effect::OpenUrl(url.clone())],
            (BrowserPhase::Pending { .. }, Input::Char('y')) => vec![Effect::Approve(true)],
            (BrowserPhase::Pending { .. }, Input::Char('n')) => vec![Effect::Approve(false)],
            (BrowserPhase::Failed { .. }, Input::Char('r')) => self.start_add_claim(),
            (BrowserPhase::Approved, Input::Char('p')) if asking => {
                let remote = self
                    .add
                    .ext
                    .as_ref()
                    .and_then(|e| e.device_id.clone())
                    .unwrap_or_default();
                self.add.push = Some(AddPushState::Pushing);
                vec![Effect::PushAdded {
                    remote,
                    include_images: self.add.include_images,
                }]
            }
            (BrowserPhase::Approved, Input::Char('s')) if asking => {
                self.finish_add(PushOutcome::Declined);
                Vec::new()
            }
            (BrowserPhase::Approved, Input::Char('i')) if asking => {
                self.add.include_images = !self.add.include_images;
                Vec::new()
            }
            (BrowserPhase::Approved, Input::Char('a')) if finished => self.start_add_claim(),
            (BrowserPhase::Approved, Input::Enter) if finished => {
                self.screen = self.add_return;
                Vec::new()
            }
            (BrowserPhase::Approved, _) => Vec::new(),
            (_, Input::Char('f')) => {
                self.screen = Screen::Fallback;
                if self.fallback.is_none() {
                    vec![Effect::ShowFallback]
                } else {
                    Vec::new()
                }
            }
            _ => Vec::new(),
        }
    }

    fn handle_browser(&mut self, input: Input) -> Vec<Effect> {
        match (&self.browser, input) {
            (_, Input::Back) | (_, Input::Char('q')) => {
                self.screen = Screen::Hub;
                Vec::new()
            }
            (BrowserPhase::Waiting { url }, Input::Char('o')) => vec![Effect::OpenUrl(url.clone())],
            (BrowserPhase::Pending { .. }, Input::Char('y')) => vec![Effect::Approve(true)],
            (BrowserPhase::Pending { .. }, Input::Char('n')) => vec![Effect::Approve(false)],
            (BrowserPhase::Failed { .. }, Input::Char('r')) => self.start_main_claim(),
            (BrowserPhase::Approved, Input::Enter) => {
                self.screen = Screen::Hub;
                Vec::new()
            }
            (BrowserPhase::Approved, _) => Vec::new(),
            (_, Input::Char('f')) => {
                self.screen = Screen::Fallback;
                if self.fallback.is_none() {
                    vec![Effect::ShowFallback]
                } else {
                    Vec::new()
                }
            }
            _ => Vec::new(),
        }
    }

    fn handle_fallback(&mut self, input: Input) -> Vec<Effect> {
        match input {
            Input::Back | Input::Enter | Input::Char('q') => {
                self.screen = Screen::Hub;
                Vec::new()
            }
            Input::Char('w') => {
                if self.fallback.is_some() {
                    vec![Effect::WriteTicket]
                } else {
                    Vec::new()
                }
            }
            _ => Vec::new(),
        }
    }

    pub fn on_fallback_ready(&mut self, invite: String) {
        self.fallback = Some(FallbackInfo {
            invite,
            ticket_path: None,
        });
    }

    pub fn on_ticket_written(&mut self, path: String) {
        if let Some(info) = self.fallback.as_mut() {
            info.ticket_path = Some(path);
        }
    }

    fn handle_settings(&mut self, input: Input) -> Vec<Effect> {
        match input {
            Input::Back | Input::Enter | Input::Char('q') => {
                self.screen = Screen::Hub;
            }
            Input::Char('p') => {
                self.choices.push_settings = !self.choices.push_settings;
            }
            Input::Char('i') => {
                self.choices.include_images = !self.choices.include_images;
            }
            _ => {}
        }
        Vec::new()
    }

    pub fn on_browser_started(&mut self, url: String, host: HostMode) {
        self.host = host;
        match self.claim_owner {
            ClaimOwner::Main => self.browser = BrowserPhase::Waiting { url },
            ClaimOwner::Add => self.add.phase = BrowserPhase::Waiting { url },
        }
    }

    pub fn on_browser_failed(&mut self, reason: String) {
        match self.claim_owner {
            ClaimOwner::Main => self.browser = BrowserPhase::Failed { reason },
            ClaimOwner::Add => self.add.phase = BrowserPhase::Failed { reason },
        }
    }

    /** EN: Apply a polled daemon status snapshot to the spoke that owns the claim. */
    pub fn on_status(&mut self, status: &SetupStatus) {
        match self.claim_owner {
            ClaimOwner::Main => self.on_main_status(status),
            ClaimOwner::Add => self.on_add_status(status),
        }
    }

    fn on_add_status(&mut self, status: &SetupStatus) {
        let ext = ext_from_status(status);
        match status.phase.as_str() {
            "pending_approval" => {
                if let Some(sas) = &status.sas {
                    if !matches!(self.add.phase, BrowserPhase::Pending { .. }) {
                        self.add.phase = BrowserPhase::Pending { sas: sas.clone() };
                        self.screen = Screen::AddBrowser;
                    }
                }
                self.add.ext = Some(ext);
            }
            "approved" | "delivered" => {
                self.add.ext = Some(ext);
                if matches!(self.add.phase, BrowserPhase::Failed { .. }) || self.add.push.is_some()
                {
                    return;
                }
                self.add.phase = BrowserPhase::Approved;
                if self.add_push_supported() {
                    self.add.push = Some(AddPushState::Ask);
                } else {
                    self.finish_add(PushOutcome::Unsupported);
                }
            }
            "expired" => {
                if self.add.phase != BrowserPhase::Approved {
                    self.add.phase = BrowserPhase::Failed {
                        reason: "expired".into(),
                    };
                }
            }
            "aborted" if self.add.push.is_none() => {
                self.add.phase = BrowserPhase::Failed {
                    reason: status.reason.clone().unwrap_or_else(|| "aborted".into()),
                };
            }
            _ => {}
        }
    }

    fn on_main_status(&mut self, status: &SetupStatus) {
        let ext_from_status = || ext_from_status(status);
        match status.phase.as_str() {
            "pending_approval" => {
                if let Some(sas) = &status.sas {
                    if !matches!(self.browser, BrowserPhase::Pending { .. }) {
                        self.browser = BrowserPhase::Pending { sas: sas.clone() };
                        self.screen = Screen::Browser;
                    }
                }
                self.ext = Some(ext_from_status());
            }
            "approved" | "delivered" => {
                self.ext = Some(ext_from_status());
                if !matches!(self.browser, BrowserPhase::Failed { .. }) {
                    self.browser = BrowserPhase::Approved;
                }
            }
            "expired" => {
                if !self.browser_approved() {
                    self.browser = BrowserPhase::Failed {
                        reason: "expired".into(),
                    };
                }
            }
            "aborted" => {
                self.browser = BrowserPhase::Failed {
                    reason: status.reason.clone().unwrap_or_else(|| "aborted".into()),
                };
            }
            _ => {}
        }
    }

    pub fn on_peers(&mut self, connected_ids: &[String]) {
        self.track_fallback_peer(connected_ids);
        let Some(target) = self.ext.as_ref().and_then(|e| e.device_id.clone()) else {
            self.peer_connected = false;
            return;
        };
        self.peer_connected = connected_ids.iter().any(|id| id == &target);
    }

    fn track_fallback_peer(&mut self, connected_ids: &[String]) {
        if self.fallback.is_none() || self.fallback_peer.is_some() {
            return;
        }
        let Some(baseline) = self.fallback_baseline.as_ref() else {
            self.fallback_baseline = Some(connected_ids.to_vec());
            return;
        };
        let mut joined: Option<String> = None;
        for id in connected_ids {
            if !baseline.contains(id) {
                joined = Some(id.clone());
                break;
            }
        }
        self.fallback_peer = joined;
    }

    pub fn push_log(&mut self, line: String) {
        self.log.push(line);
        if self.log.len() > 200 {
            self.log.remove(0);
        }
    }

    pub fn on_install_finished(&mut self, ok: bool) {
        self.install_ok = Some(ok);
        self.screen = Screen::Done;
    }
}

fn ext_from_status(status: &SetupStatus) -> ExtensionInfo {
    ExtensionInfo {
        version: status.ext_version.clone().unwrap_or_default(),
        browser: status.browser.clone().unwrap_or_default(),
        features: status.ext_features.clone(),
        device_id: status.ext_device_id.clone(),
        settings_customized: status.ext_settings_customized,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model() -> Model {
        let mut m = Model::new(Environment::default(), Choices::default());
        m.skip_language_screen();
        m
    }

    fn env_with_locale(locale: &str) -> Environment {
        Environment {
            locale: locale.into(),
            ..Environment::default()
        }
    }

    #[test]
    fn starts_on_language_screen_and_sets_locale() {
        let mut m = Model::new(env_with_locale("ja"), Choices::default());
        assert_eq!(m.screen, Screen::Language);
        assert_eq!(
            LANGUAGES[m.language_cursor].0, "ja",
            "cursor starts on the active locale"
        );
        m.handle(Input::Down);
        assert_eq!(m.handle(Input::Enter), vec![Effect::SetLocale("en".into())]);
        assert_eq!(m.screen, Screen::HostChoice);
        assert_eq!(m.active_locale(), "en");
    }

    #[test]
    fn host_choice_follows_language_and_boots() {
        let mut m = Model::new(env_with_locale("ja"), Choices::default());
        m.handle(Input::Enter);
        assert_eq!(m.screen, Screen::HostChoice);
        assert_eq!(
            HOST_CHOICES[m.host_cursor],
            HostChoice::Daemon,
            "daemon is the default"
        );
        m.handle(Input::Back);
        assert_eq!(
            m.screen,
            Screen::Language,
            "Back returns to the language screen"
        );
        m.handle(Input::Enter);
        m.handle(Input::Down);
        assert_eq!(
            m.handle(Input::Enter),
            vec![Effect::BootHost(HostChoice::Repl)]
        );
        assert_eq!(m.screen, Screen::Hub);
        assert!(m.host_chosen);
        goto(&mut m, HubItem::Language);
        m.handle(Input::Enter);
        m.handle(Input::Enter);
        assert_eq!(
            m.screen,
            Screen::Hub,
            "changing the language later skips the host screen"
        );
        m.on_host_failed("door busy".into());
        goto(&mut m, HubItem::Host);
        m.handle(Input::Enter);
        assert_eq!(
            m.screen,
            Screen::HostChoice,
            "a failed host can be chosen again"
        );
    }

    #[test]
    fn recommended_daemon_is_preselected() {
        let m = Model::new(Environment::default(), Choices::default());
        assert_eq!(HOST_CHOICES[m.host_cursor], HostChoice::Daemon);
        let repl = Choices {
            host: Some(HostChoice::Repl),
            ..Choices::default()
        };
        let m = Model::new(Environment::default(), repl);
        assert_eq!(
            HOST_CHOICES[m.host_cursor],
            HostChoice::Repl,
            "answer file wins"
        );
    }

    #[test]
    fn language_screen_back_quits_first_then_returns_to_hub() {
        let mut m = Model::new(env_with_locale("en"), Choices::default());
        assert_eq!(m.handle(Input::Back), vec![Effect::Quit]);
        assert_eq!(
            m.handle(Input::Enter),
            vec![Effect::SetLocale("en".into())],
            "confirming the current language still records the choice"
        );
        m.handle(Input::Enter);
        goto(&mut m, HubItem::Language);
        assert!(m.handle(Input::Enter).is_empty());
        assert_eq!(m.screen, Screen::Language);
        assert!(m.handle(Input::Back).is_empty());
        assert_eq!(m.screen, Screen::Hub);
        goto(&mut m, HubItem::Language);
        m.handle(Input::Enter);
        assert!(
            m.handle(Input::Enter).is_empty(),
            "same language twice emits nothing"
        );
    }

    fn status(phase: &str) -> SetupStatus {
        SetupStatus {
            phase: phase.into(),
            sas: Some("123456".into()),
            ext_version: Some("0.97.0".into()),
            ext_features: vec!["setup_session".into(), "settings_apply".into()],
            browser: Some("chrome".into()),
            ext_device_id: Some("ext-1".into()),
            ..SetupStatus::default()
        }
    }

    fn goto(m: &mut Model, item: HubItem) {
        m.cursor = HUB_ITEMS.iter().position(|i| *i == item).unwrap();
    }

    #[test]
    fn begin_requires_approved_browser() {
        let mut m = model();
        goto(&mut m, HubItem::Begin);
        assert!(m.handle(Input::Enter).is_empty());
        assert_eq!(m.screen, Screen::Hub);
        m.browser = BrowserPhase::Approved;
        assert_eq!(m.handle(Input::Enter), vec![Effect::RunInstall]);
        assert_eq!(m.screen, Screen::Running);
    }

    #[test]
    fn browser_spoke_flow_start_open_approve() {
        let mut m = model();
        goto(&mut m, HubItem::Browser);
        assert_eq!(m.handle(Input::Enter), vec![Effect::StartBrowser]);
        m.on_browser_started(
            "http://127.0.0.1:17653/setup#c=x".into(),
            HostMode::ThisProcess,
        );
        assert_eq!(
            m.handle(Input::Char('o')),
            vec![Effect::OpenUrl("http://127.0.0.1:17653/setup#c=x".into())]
        );
        assert!(
            m.handle(Input::Char('y')).is_empty(),
            "no approve before a claim"
        );
        m.on_status(&status("pending_approval"));
        assert_eq!(
            m.browser,
            BrowserPhase::Pending {
                sas: "123456".into()
            }
        );
        assert_eq!(m.handle(Input::Char('y')), vec![Effect::Approve(true)]);
        m.on_status(&status("approved"));
        assert!(m.browser_approved());
        assert!(m.push_supported());
        m.on_peers(&["other".into(), "ext-1".into()]);
        assert!(m.peer_connected);
    }

    #[test]
    fn old_extension_disables_push() {
        let mut m = model();
        let mut st = status("approved");
        st.ext_features = vec!["setup_session".into()];
        m.on_status(&st);
        assert!(!m.push_supported());
        assert_eq!(
            m.ext.as_ref().unwrap().missing_features(),
            vec!["settings_apply"]
        );
    }

    #[test]
    fn expiry_and_abort_fail_and_allow_retry() {
        let mut m = model();
        m.screen = Screen::Browser;
        m.browser = BrowserPhase::Waiting { url: "u".into() };
        m.on_status(&SetupStatus {
            phase: "expired".into(),
            ..SetupStatus::default()
        });
        assert!(matches!(m.browser, BrowserPhase::Failed { .. }));
        assert_eq!(m.handle(Input::Char('r')), vec![Effect::StartBrowser]);
        m.on_status(&SetupStatus {
            phase: "aborted".into(),
            reason: Some("duplicate_claim".into()),
            ..SetupStatus::default()
        });
        assert_eq!(
            m.browser,
            BrowserPhase::Failed {
                reason: "duplicate_claim".into()
            }
        );
    }

    #[test]
    fn optional_items_toggle_and_settings_keys() {
        let mut m = model();
        goto(&mut m, HubItem::Autostart);
        m.handle(Input::Enter);
        assert_eq!(m.choices.autostart, AutostartChoice::Register);
        m.handle(Input::Enter);
        assert_eq!(
            m.choices.autostart,
            AutostartChoice::Unchanged,
            "remove needs an entry"
        );
        m.env.autostart_existing = true;
        m.handle(Input::Enter);
        m.handle(Input::Enter);
        assert_eq!(m.choices.autostart, AutostartChoice::Remove);
        goto(&mut m, HubItem::Settings);
        m.handle(Input::Enter);
        assert_eq!(m.screen, Screen::Settings);
        m.handle(Input::Char('i'));
        m.handle(Input::Char('p'));
        assert!(m.choices.include_images);
        assert!(!m.choices.push_settings);
        m.handle(Input::Back);
        assert_eq!(m.screen, Screen::Hub);
        assert_eq!(m.handle(Input::Char('q')), vec![Effect::Quit]);
    }

    #[test]
    fn fallback_shows_invite_and_detects_new_peer() {
        let mut m = model();
        m.screen = Screen::Browser;
        m.browser = BrowserPhase::Waiting { url: "u".into() };
        assert_eq!(m.handle(Input::Char('f')), vec![Effect::ShowFallback]);
        assert_eq!(m.screen, Screen::Fallback);
        assert!(
            m.handle(Input::Char('w')).is_empty(),
            "no ticket before the invite exists"
        );
        m.on_fallback_ready("bmxt1.code".into());
        assert_eq!(m.handle(Input::Char('w')), vec![Effect::WriteTicket]);
        m.on_ticket_written("/tmp/t.json".into());
        assert_eq!(
            m.fallback.as_ref().unwrap().ticket_path.as_deref(),
            Some("/tmp/t.json")
        );
        m.on_peers(&["old".into()]);
        assert!(!m.ready_to_begin(), "baseline peers do not count");
        m.on_peers(&["old".into(), "new-browser".into()]);
        assert_eq!(m.fallback_peer.as_deref(), Some("new-browser"));
        assert!(m.joined_via_fallback());
        assert!(m.ready_to_begin());
        assert!(!m.push_supported(), "fallback join has no setup session");
        m.handle(Input::Back);
        m.screen = Screen::Browser;
        assert!(m.handle(Input::Char('f')).is_empty(), "invite is reused");
    }

    #[test]
    fn existing_family_starts_on_add_browser() {
        let env = Environment {
            family_existing: true,
            ..Environment::default()
        };
        let mut m = Model::new(env, Choices::default());
        m.skip_language_screen();
        assert_eq!(m.current_item(), HubItem::AddBrowser);
        assert_eq!(
            model().current_item(),
            HubItem::Language,
            "new Family starts at the top"
        );
    }

    #[test]
    fn add_browser_flow_pushes_per_browser_and_repeats() {
        let mut m = model();
        goto(&mut m, HubItem::AddBrowser);
        assert_eq!(m.handle(Input::Enter), vec![Effect::StartBrowser]);
        assert_eq!(m.screen, Screen::AddBrowser);
        assert_eq!(m.claim_owner, ClaimOwner::Add);
        m.on_browser_started("u2".into(), HostMode::ThisProcess);
        assert_eq!(m.add.phase, BrowserPhase::Waiting { url: "u2".into() });
        assert_eq!(m.browser, BrowserPhase::Idle, "main spoke is untouched");
        m.on_status(&status("pending_approval"));
        assert_eq!(m.handle(Input::Char('y')), vec![Effect::Approve(true)]);
        m.on_status(&status("approved"));
        assert_eq!(m.add.push, Some(AddPushState::Ask));
        assert!(m.ext.is_none(), "status goes to the add flow only");
        m.handle(Input::Char('i'));
        assert_eq!(
            m.handle(Input::Char('p')),
            vec![Effect::PushAdded {
                remote: "ext-1".into(),
                include_images: true
            }]
        );
        assert!(
            m.handle(Input::Char('a')).is_empty(),
            "keys are ignored while pushing"
        );
        m.on_add_push_result(Ok(()));
        assert_eq!(m.add.push, Some(AddPushState::Finished(PushOutcome::Sent)));
        assert_eq!(m.linked.len(), 1);
        assert!(m.ready_to_begin());
        assert_eq!(
            m.handle(Input::Char('a')),
            vec![Effect::StartBrowser],
            "add another"
        );
        assert_eq!(m.add.phase, BrowserPhase::Starting);
        let mut second = status("approved");
        second.ext_device_id = Some("ext-2".into());
        m.on_status(&second);
        assert_eq!(m.handle(Input::Char('s')), Vec::new());
        assert_eq!(m.linked[1].outcome, PushOutcome::Declined);
        m.handle(Input::Enter);
        assert_eq!(m.screen, Screen::Hub);
    }

    #[test]
    fn add_browser_with_old_extension_finishes_without_push() {
        let mut m = model();
        goto(&mut m, HubItem::AddBrowser);
        m.handle(Input::Enter);
        let mut st = status("approved");
        st.ext_features = vec!["setup_session".into()];
        m.on_status(&st);
        assert_eq!(
            m.add.push,
            Some(AddPushState::Finished(PushOutcome::Unsupported))
        );
        assert_eq!(m.linked.len(), 1);
    }

    #[test]
    fn add_browser_waits_for_first_browser_push_and_opens_from_done() {
        let mut m = model();
        m.on_status(&status("approved"));
        assert!(
            m.add_browser_blocked(),
            "first browser still needs its push"
        );
        goto(&mut m, HubItem::AddBrowser);
        assert!(m.handle(Input::Enter).is_empty());
        assert_eq!(m.screen, Screen::Hub);
        m.on_install_finished(true);
        assert!(!m.add_browser_blocked());
        assert_eq!(m.handle(Input::Char('a')), vec![Effect::StartBrowser]);
        assert_eq!(m.screen, Screen::AddBrowser);
        m.handle(Input::Back);
        assert_eq!(m.screen, Screen::Done);
        assert_eq!(m.handle(Input::Char('x')), vec![Effect::Quit]);
    }

    #[test]
    fn starting_one_claim_resets_the_other_unfinished_claim() {
        let mut m = model();
        goto(&mut m, HubItem::Browser);
        m.handle(Input::Enter);
        m.on_browser_started("u1".into(), HostMode::ThisProcess);
        m.handle(Input::Back);
        goto(&mut m, HubItem::AddBrowser);
        m.handle(Input::Enter);
        assert_eq!(
            m.browser,
            BrowserPhase::Idle,
            "the main URL is no longer valid"
        );
        m.on_browser_started("u2".into(), HostMode::ThisProcess);
        m.handle(Input::Back);
        goto(&mut m, HubItem::Browser);
        assert_eq!(m.handle(Input::Enter), vec![Effect::StartBrowser]);
        assert_eq!(m.claim_owner, ClaimOwner::Main);
        assert_eq!(
            m.add,
            AddFlow::default(),
            "the unfinished add claim is dropped"
        );
    }

    #[test]
    fn approved_browser_ignores_fallback_key() {
        let mut m = model();
        m.screen = Screen::Browser;
        m.browser = BrowserPhase::Approved;
        assert!(m.handle(Input::Char('f')).is_empty());
        assert_eq!(m.screen, Screen::Browser);
    }
}
