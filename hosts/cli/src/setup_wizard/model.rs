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
    Settings,
    Autostart,
    Mcp,
    SaveAnswers,
    Begin,
}

pub const HUB_ITEMS: [HubItem; 9] = [
    HubItem::Language,
    HubItem::Family,
    HubItem::Host,
    HubItem::Browser,
    HubItem::Settings,
    HubItem::Autostart,
    HubItem::Mcp,
    HubItem::SaveAnswers,
    HubItem::Begin,
];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Screen {
    Language,
    Hub,
    Browser,
    Settings,
    Fallback,
    Running,
    Done,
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
    /// EN: Apply + persist the CLI UI language (`ja` / `en`).
    SetLocale(String),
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
}

impl Model {
    /** EN: Starts on the language screen; the cursor is on the active locale. */
    pub fn new(env: Environment, choices: Choices) -> Self {
        let language_cursor = language_index(choices.locale.as_deref().unwrap_or(env.locale.as_str()));
        Self {
            screen: Screen::Language,
            cursor: 0,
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
        }
    }

    /** EN: Code of the language that is effective now (choice, else the startup locale). */
    pub fn active_locale(&self) -> String {
        match &self.choices.locale {
            Some(code) => code.clone(),
            None => self.env.locale.clone(),
        }
    }

    /** EN: Skip the language screen (answer file / unattended start). */
    pub fn skip_language_screen(&mut self) {
        self.language_confirmed = true;
        self.screen = Screen::Hub;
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
        self.browser_approved() || self.fallback_peer.is_some()
    }

    /** EN: Handle one key. Returns effects for the runtime. */
    pub fn handle(&mut self, input: Input) -> Vec<Effect> {
        match self.screen {
            Screen::Language => self.handle_language(input),
            Screen::Hub => self.handle_hub(input),
            Screen::Browser => self.handle_browser(input),
            Screen::Settings => self.handle_settings(input),
            Screen::Fallback => self.handle_fallback(input),
            Screen::Running => Vec::new(),
            Screen::Done => vec![Effect::Quit],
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
                self.screen = Screen::Hub;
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
            HubItem::Family | HubItem::Host => Vec::new(),
            HubItem::Browser => self.open_browser_spoke(),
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
            BrowserPhase::Idle => {
                self.browser = BrowserPhase::Starting;
                vec![Effect::StartBrowser]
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
            (BrowserPhase::Failed { .. }, Input::Char('r')) => {
                self.browser = BrowserPhase::Starting;
                self.ext = None;
                vec![Effect::StartBrowser]
            }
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
        self.browser = BrowserPhase::Waiting { url };
    }

    pub fn on_browser_failed(&mut self, reason: String) {
        self.browser = BrowserPhase::Failed { reason };
    }

    /** EN: Apply a polled daemon status snapshot. */
    pub fn on_status(&mut self, status: &SetupStatus) {
        let ext_from_status = || ExtensionInfo {
            version: status.ext_version.clone().unwrap_or_default(),
            browser: status.browser.clone().unwrap_or_default(),
            features: status.ext_features.clone(),
            device_id: status.ext_device_id.clone(),
            settings_customized: status.ext_settings_customized,
        };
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
        assert_eq!(LANGUAGES[m.language_cursor].0, "ja", "cursor starts on the active locale");
        m.handle(Input::Down);
        assert_eq!(m.handle(Input::Enter), vec![Effect::SetLocale("en".into())]);
        assert_eq!(m.screen, Screen::Hub);
        assert_eq!(m.active_locale(), "en");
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
        goto(&mut m, HubItem::Language);
        assert!(m.handle(Input::Enter).is_empty());
        assert_eq!(m.screen, Screen::Language);
        assert!(m.handle(Input::Back).is_empty());
        assert_eq!(m.screen, Screen::Hub);
        goto(&mut m, HubItem::Language);
        m.handle(Input::Enter);
        assert!(m.handle(Input::Enter).is_empty(), "same language twice emits nothing");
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
        m.on_browser_started("http://127.0.0.1:17653/setup#c=x".into(), HostMode::ThisProcess);
        assert_eq!(
            m.handle(Input::Char('o')),
            vec![Effect::OpenUrl("http://127.0.0.1:17653/setup#c=x".into())]
        );
        assert!(m.handle(Input::Char('y')).is_empty(), "no approve before a claim");
        m.on_status(&status("pending_approval"));
        assert_eq!(m.browser, BrowserPhase::Pending { sas: "123456".into() });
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
        assert_eq!(m.ext.as_ref().unwrap().missing_features(), vec!["settings_apply"]);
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
        assert_eq!(m.choices.autostart, AutostartChoice::Unchanged, "remove needs an entry");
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
        assert!(m.handle(Input::Char('w')).is_empty(), "no ticket before the invite exists");
        m.on_fallback_ready("bmxt1.code".into());
        assert_eq!(m.handle(Input::Char('w')), vec![Effect::WriteTicket]);
        m.on_ticket_written("/tmp/t.json".into());
        assert_eq!(m.fallback.as_ref().unwrap().ticket_path.as_deref(), Some("/tmp/t.json"));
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
    fn approved_browser_ignores_fallback_key() {
        let mut m = model();
        m.screen = Screen::Browser;
        m.browser = BrowserPhase::Approved;
        assert!(m.handle(Input::Char('f')).is_empty());
        assert_eq!(m.screen, Screen::Browser);
    }
}
