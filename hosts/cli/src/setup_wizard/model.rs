//! EN: Pure `bmxt setup` hub/spoke state machine (Anaconda-style). No I/O: the runtime feeds
//!     inputs / backend events and executes the returned effects.
//! JA: 純粋な `bmxt setup` ハブ／スポーク状態機械（Anaconda 風）。I/O なし。ランタイムが入力と
//!     バックエンドの事象を渡し、返された効果を実行する。

use crate::setup_session::SetupStatus;

/** EN: Features the extension must advertise for the settings push. */
pub const REQUIRED_EXT_FEATURES: [&str; 2] = ["setup_session", "settings_apply"];

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HubItem {
    Family,
    Host,
    Browser,
    Settings,
    Autostart,
    Mcp,
    SaveAnswers,
    Begin,
}

pub const HUB_ITEMS: [HubItem; 8] = [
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
    Hub,
    Browser,
    Settings,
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
    RunInstall,
    Quit,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Choices {
    pub push_settings: bool,
    pub include_images: bool,
    pub autostart: bool,
    pub mcp_cursor: bool,
    pub save_answers: bool,
}

impl Default for Choices {
    fn default() -> Self {
        Self {
            push_settings: true,
            include_images: false,
            autostart: false,
            mcp_cursor: false,
            save_answers: false,
        }
    }
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Environment {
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
}

impl Model {
    pub fn new(env: Environment, choices: Choices) -> Self {
        Self {
            screen: Screen::Hub,
            cursor: 0,
            env,
            host: HostMode::Unknown,
            browser: BrowserPhase::Idle,
            ext: None,
            peer_connected: false,
            choices,
            log: Vec::new(),
            install_ok: None,
        }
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

    pub fn ready_to_begin(&self) -> bool {
        self.browser_approved()
    }

    /** EN: Handle one key. Returns effects for the runtime. */
    pub fn handle(&mut self, input: Input) -> Vec<Effect> {
        match self.screen {
            Screen::Hub => self.handle_hub(input),
            Screen::Browser => self.handle_browser(input),
            Screen::Settings => self.handle_settings(input),
            Screen::Running => Vec::new(),
            Screen::Done => vec![Effect::Quit],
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
            HubItem::Family | HubItem::Host => Vec::new(),
            HubItem::Browser => self.open_browser_spoke(),
            HubItem::Settings => {
                self.screen = Screen::Settings;
                Vec::new()
            }
            HubItem::Autostart => {
                self.choices.autostart = !self.choices.autostart;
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
            _ => Vec::new(),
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
        let Some(target) = self.ext.as_ref().and_then(|e| e.device_id.clone()) else {
            self.peer_connected = false;
            return;
        };
        self.peer_connected = connected_ids.iter().any(|id| id == &target);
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
        Model::new(Environment::default(), Choices::default())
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
        assert!(m.choices.autostart);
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
}
