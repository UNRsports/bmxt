//! EN: `bmxt setup` — Anaconda-style hub/spoke setup wizard (todo §33.6). Boots the connection
//!     host (or attaches to the resident), opens the time-limited claim window, verifies the
//!     browser by SAS, pushes UI settings over WebRTC, and runs optional spokes.
//! JA: `bmxt setup` — Anaconda 風ハブ／スポーク型セットアップ（todo §33.6）。接続ホストを起動
//!     （または常駐へ接続）し、時限式の引き換え受付を開き、SAS でブラウザを確認し、WebRTC で
//!     UI 設定を送り、任意スポークを実行する。

mod answers;
mod extras;
mod model;
mod view;

use std::io::IsTerminal;
use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use crossterm::event::{self, Event, KeyCode, KeyEventKind};

use crate::bus::BusClient;
use crate::config::CliConfig;
use crate::hub_rpc::{self, HubRpcRequest};
use crate::msgs::t_cli;
use crate::picker::terminal;
use crate::setup_session::SetupStatus;

use model::{AutostartChoice, Effect, Environment, HostChoice, HostMode, Input, Model, Screen};

const TICK: Duration = Duration::from_millis(200);
const STATUS_POLL: Duration = Duration::from_millis(1000);
const PEER_WAIT: Duration = Duration::from_secs(120);

pub struct SetupArgs {
    pub answers: Option<PathBuf>,
}

/**
 * EN: Connection host already owned by a running REPL (so the wizard does not boot a second hub).
 * JA: 起動中の REPL が既に持っている接続ホスト（ウィザードが 2 つ目のハブを起動しないため）。
 */
pub enum ReplHost {
    /// EN: The REPL process owns the door + hub.
    Local(Arc<BusClient>),
    /// EN: Another resident (daemon or another REPL) owns the door.
    Resident { daemon: bool },
}

/** EN: Where setup RPCs go — this process's own door, or the resident door owner. */
enum Backend {
    /// EN: Own hub plus this process's unlocked config (the vault on disk stays locked).
    Local(Arc<BusClient>, Box<CliConfig>),
    Resident,
}

impl Backend {
    async fn rpc(&self, method: &str, params: serde_json::Value) -> Result<serde_json::Value> {
        match self {
            Backend::Local(hub, cfg) => {
                let resp = hub_rpc::dispatch_local(
                    hub,
                    cfg,
                    HubRpcRequest {
                        method: method.to_string(),
                        params,
                    },
                )
                .await;
                if !resp.ok {
                    return Err(anyhow!(resp
                        .error
                        .unwrap_or_else(|| format!("{method} failed"))));
                }
                Ok(resp.result.unwrap_or(serde_json::Value::Null))
            }
            Backend::Resident => hub_rpc::call(method, params).await,
        }
    }

    async fn status(&self) -> Result<SetupStatus> {
        let value = self.rpc("setup_status", serde_json::Value::Null).await?;
        Ok(serde_json::from_value(value)?)
    }

    async fn connected_ids(&self) -> Result<Vec<String>> {
        let value = self.rpc("list_connected", serde_json::Value::Null).await?;
        let mut out = Vec::new();
        if let Some(rows) = value.as_array() {
            for row in rows {
                if let Some(id) = row.get("deviceId").and_then(|v| v.as_str()) {
                    out.push(id.to_string());
                }
            }
        }
        Ok(out)
    }
}

fn count_custom_cli_settings() -> usize {
    let Ok(current) = crate::ui_settings_host::load_committed() else {
        return 0;
    };
    let defaults = bmxt_ui_settings::default_ui_settings();
    let mut count = 0;
    if current.locale != defaults.locale {
        count += 1;
    }
    if current.appearance != defaults.appearance {
        count += 1;
    }
    if current.ime_candidate_help != defaults.ime_candidate_help {
        count += 1;
    }
    if current.prompt_fire != defaults.prompt_fire {
        count += 1;
    }
    if current.sync_enabled != defaults.sync_enabled {
        count += 1;
    }
    if current.sync_auto_reconnect != defaults.sync_auto_reconnect {
        count += 1;
    }
    if current.search_legend_mode != defaults.search_legend_mode {
        count += 1;
    }
    count
}

/**
 * EN: Open `url` in the default browser. Fixed launcher + single URL argument (no shell).
 * JA: 既定ブラウザで `url` を開く。固定ランチャと URL 引数 1 個（シェル不使用）。
 */
fn open_in_default_browser(url: &str) -> Result<()> {
    if !url.starts_with("http://127.0.0.1:") {
        return Err(anyhow!("refusing to open non-door URL"));
    }
    let mut command = if cfg!(target_os = "macos") {
        std::process::Command::new("open")
    } else if cfg!(windows) {
        let mut c = std::process::Command::new("rundll32");
        c.arg("url.dll,FileProtocolHandler");
        c
    } else {
        std::process::Command::new("xdg-open")
    };
    command
        .arg(url)
        .stdin(std::process::Stdio::null())
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .spawn()
        .map_err(|e| anyhow!("open browser: {e}"))?;
    Ok(())
}

/**
 * EN: Resolve the connection host before the TUI (door logs go to stderr during boot).
 * JA: TUI 前に接続ホストを確定する（起動時の door ログは stderr に出るため）。
 */
struct BootedHost {
    backend: Backend,
    host: HostMode,
    keepalive: Option<Arc<BusClient>>,
    notes: Vec<String>,
}

/**
 * EN: Resolve the connection host. `Daemon` starts the daemon when none runs; `Repl` (and `None`
 *     from answer files) uses a running daemon, else this process's door. A REPL caller keeps its
 *     own host; a mismatch with the choice only adds a note (switching needs a restart).
 * JA: 接続ホストを決める。`Daemon` は未稼働なら daemon を起動する。`Repl`（回答ファイルの
 *     `None` も）は稼働中の daemon、なければこのプロセスの door を使う。REPL から呼ばれた場合は
 *     REPL のホストのまま使い、選択と食い違うときは補足だけ出す（切り替えには再起動が必要）。
 */
/**
 * EN: REPL owns the door but the user chose the daemon: free the door, start the daemon, then
 *     close the REPL hub (browsers reconnect to the daemon). On failure the door is restored.
 *     `Ok(None)` = the door could not be released (keep the REPL hub).
 * JA: REPL が door を持つが daemon が選ばれた場合: door を解放して daemon を起動し、REPL のハブを
 *     閉じる（ブラウザは daemon に再接続する）。失敗時は door を戻す。`Ok(None)` は door を
 *     解放できなかった場合（REPL のハブのまま）。
 */
async fn hand_off_to_daemon(cfg: &CliConfig, hub: &Arc<BusClient>) -> Result<Option<BootedHost>> {
    if !crate::door::release_door().await {
        return Ok(None);
    }
    use crate::daemon::StartOutcome;
    let failure = match crate::daemon::start_daemon(cfg).await {
        Ok(StartOutcome::Started { pid }) | Ok(StartOutcome::AlreadyRunning { pid }) => {
            hub.close_all().await;
            let pid = pid.to_string();
            return Ok(Some(BootedHost {
                backend: Backend::Resident,
                host: HostMode::Resident { daemon: true },
                keepalive: None,
                notes: vec![t_cli(
                    "cmd.cli.setup.tui.hostNoteReplHandedOff",
                    &[("pid", pid.as_str())],
                )],
            }));
        }
        Ok(StartOutcome::NeedFamily) => t_cli("cmd.cli.daemon.needFamily", &[]),
        Ok(StartOutcome::DoorBusy) => t_cli("cmd.cli.daemon.doorBusy", &[]),
        Ok(StartOutcome::Exited { status }) => {
            t_cli("cmd.cli.daemon.startFailed", &[("status", status.as_str())])
        }
        Ok(StartOutcome::Timeout) => t_cli("cmd.cli.daemon.startTimeout", &[]),
        Err(err) => format!("{err:#}"),
    };
    let hub_cfg = cfg.for_hub_role(crate::hub_label::HubConnectionRole::DirectCli);
    crate::door::try_spawn_door(hub_cfg, Arc::clone(hub)).await;
    Err(anyhow!(failure))
}

async fn boot_host(
    cfg: &mut CliConfig,
    repl_host: Option<&ReplHost>,
    choice: Option<HostChoice>,
) -> Result<BootedHost> {
    let mut notes: Vec<String> = Vec::new();
    match repl_host {
        Some(ReplHost::Local(hub)) => {
            if choice == Some(HostChoice::Daemon) {
                if let Some(booted) = hand_off_to_daemon(cfg, hub).await? {
                    return Ok(booted);
                }
                notes.push(t_cli("cmd.cli.setup.tui.hostNoteReplOwnsDoor", &[]));
            }
            return Ok(BootedHost {
                backend: Backend::Local(Arc::clone(hub), Box::new(cfg.clone())),
                host: HostMode::ThisProcess,
                keepalive: Some(Arc::clone(hub)),
                notes,
            });
        }
        Some(ReplHost::Resident { daemon }) => {
            if *daemon && choice == Some(HostChoice::Repl) {
                notes.push(t_cli("cmd.cli.setup.tui.hostNoteDaemonRunning", &[]));
            }
            if !*daemon && choice == Some(HostChoice::Daemon) {
                notes.push(t_cli("cmd.cli.setup.tui.hostNoteDoorBusy", &[]));
            }
            return Ok(BootedHost {
                backend: Backend::Resident,
                host: HostMode::Resident { daemon: *daemon },
                keepalive: None,
                notes,
            });
        }
        None => {}
    }
    if !cfg.family_ready() {
        if crate::daemon::is_daemon_process_alive() {
            return Err(anyhow!(t_cli("cmd.cli.setup.tui.errDaemonNoFamily", &[])));
        }
        cfg.ensure_family()?;
        notes.push(t_cli("cmd.cli.setup.tui.familyCreated", &[]));
    }
    if choice == Some(HostChoice::Daemon) {
        use crate::daemon::StartOutcome;
        let outcome = crate::daemon::start_daemon(cfg).await?;
        match outcome {
            StartOutcome::Started { pid } => {
                let pid = pid.to_string();
                notes.push(t_cli(
                    "cmd.cli.setup.tui.hostNoteDaemonStarted",
                    &[("pid", pid.as_str())],
                ));
            }
            StartOutcome::AlreadyRunning { .. } => {
                notes.push(t_cli("cmd.cli.setup.tui.hostNoteDaemonAlready", &[]));
            }
            StartOutcome::DoorBusy => {
                notes.push(t_cli("cmd.cli.setup.tui.hostNoteDoorBusy", &[]));
                return Ok(BootedHost {
                    backend: Backend::Resident,
                    host: HostMode::Resident { daemon: false },
                    keepalive: None,
                    notes,
                });
            }
            StartOutcome::NeedFamily => {
                return Err(anyhow!(t_cli("cmd.cli.daemon.needFamily", &[])));
            }
            StartOutcome::Exited { status } => {
                return Err(anyhow!(t_cli(
                    "cmd.cli.daemon.startFailed",
                    &[("status", status.as_str())]
                )));
            }
            StartOutcome::Timeout => {
                return Err(anyhow!(t_cli("cmd.cli.daemon.startTimeout", &[])));
            }
        }
        return Ok(BootedHost {
            backend: Backend::Resident,
            host: HostMode::Resident { daemon: true },
            keepalive: None,
            notes,
        });
    }
    let boot = crate::ensure_hub(cfg, None).await?;
    if boot.daemon_attached {
        if !boot.daemon_door_up {
            return Err(anyhow!(t_cli("cmd.cli.setup.tui.errDaemonNoFamily", &[])));
        }
        if choice == Some(HostChoice::Repl) {
            notes.push(t_cli("cmd.cli.setup.tui.hostNoteDaemonRunning", &[]));
        }
        return Ok(BootedHost {
            backend: Backend::Resident,
            host: HostMode::Resident { daemon: true },
            keepalive: boot.hub,
            notes,
        });
    }
    if boot.door_listening {
        if let Some(hub) = boot.hub.clone() {
            if choice == Some(HostChoice::Repl) {
                notes.push(t_cli("cmd.cli.setup.tui.hostNoteReplAfter", &[]));
            }
            return Ok(BootedHost {
                backend: Backend::Local(Arc::clone(&hub), Box::new(cfg.clone())),
                host: HostMode::ThisProcess,
                keepalive: Some(hub),
                notes,
            });
        }
    }
    if crate::daemon::door_reachable().await {
        return Ok(BootedHost {
            backend: Backend::Resident,
            host: HostMode::Resident { daemon: false },
            keepalive: boot.hub,
            notes,
        });
    }
    Err(anyhow!(t_cli("cmd.cli.setup.tui.errNoDoor", &[])))
}

fn map_key(code: KeyCode) -> Option<Input> {
    match code {
        KeyCode::Up => Some(Input::Up),
        KeyCode::Down => Some(Input::Down),
        KeyCode::Enter => Some(Input::Enter),
        KeyCode::Esc => Some(Input::Back),
        KeyCode::Char(c) => Some(Input::Char(c.to_ascii_lowercase())),
        _ => None,
    }
}

struct Runtime {
    /// EN: `None` until the host choice is resolved (`BootHost`).
    backend: Option<Backend>,
    /// EN: Keeps this process's hub alive while the wizard owns the door.
    hub_keepalive: Option<Arc<BusClient>>,
    repl_host: Option<ReplHost>,
    open_browser_auto: bool,
    captured: Arc<Mutex<Vec<String>>>,
    /// EN: Family invite for the fallback screen (contains the seed — never logged).
    invite: Option<String>,
    ticket_dir: PathBuf,
}

impl Runtime {
    fn drain_captured(&self, model: &mut Model) {
        let lines: Vec<String> = match self.captured.lock() {
            Ok(mut guard) => guard.drain(..).collect(),
            Err(_) => Vec::new(),
        };
        for line in lines {
            model.push_log(line.trim_end().to_string());
        }
    }

    fn backend_or_log(&self, model: &mut Model) -> Option<&Backend> {
        if self.backend.is_none() {
            let reason = model
                .host_error
                .clone()
                .unwrap_or_else(|| t_cli("cmd.cli.setup.tui.hostPreparing", &[]));
            model.on_browser_failed(reason);
        }
        self.backend.as_ref()
    }

    async fn start_browser(&self, model: &mut Model) {
        let Some(backend) = self.backend_or_log(model) else {
            return;
        };
        match backend.rpc("setup_begin", serde_json::Value::Null).await {
            Ok(value) => {
                let url = value
                    .get("url")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let host = model.host.clone();
                model.on_browser_started(url.clone(), host);
                if self.open_browser_auto {
                    if let Err(err) = open_in_default_browser(&url) {
                        model.push_log(format!("{err:#}"));
                    }
                }
            }
            Err(err) => model.on_browser_failed(format!("{err:#}")),
        }
    }

    fn show_fallback(&self, model: &mut Model) {
        match &self.invite {
            Some(invite) => model.on_fallback_ready(invite.clone()),
            None => model.push_log(t_cli("cmd.cli.setup.tui.fallbackUnavailable", &[])),
        }
    }

    fn write_ticket(&self, model: &mut Model) {
        let Some(invite) = self.invite.as_deref() else {
            return;
        };
        match crate::handshake_delivery::write_ticket_file(&self.ticket_dir, "invite", invite) {
            Ok(path) => model.on_ticket_written(path.display().to_string()),
            Err(err) => {
                let text = format!("{err:#}");
                model.push_log(t_cli(
                    "cmd.cli.setup.tui.fallbackTicketFailed",
                    &[("error", text.as_str())],
                ));
            }
        }
    }

    async fn approve(&self, model: &mut Model, accept: bool) {
        let Some(backend) = self.backend_or_log(model) else {
            return;
        };
        let params = serde_json::json!({ "accept": accept });
        match backend.rpc("setup_approve", params).await {
            Ok(value) => {
                if let Ok(status) = serde_json::from_value::<SetupStatus>(value) {
                    model.on_status(&status);
                }
            }
            Err(err) => model.on_browser_failed(format!("{err:#}")),
        }
    }

    /**
     * EN: Wait for `remote`'s prompt window to connect, then push the CLI UI settings to it.
     *     Progress and the result are logged; `Err` carries the message for the caller.
     * JA: `remote` のプロンプト窓の接続を待ってから CLI の UI 設定を送る。経過と結果はログに
     *     残し、`Err` には呼び出し側向けのメッセージを入れる。
     */
    async fn push_settings_to(
        &self,
        model: &mut Model,
        term: &mut terminal::PickerTerminal,
        remote: &str,
        include_images: bool,
    ) -> std::result::Result<(), String> {
        model.push_log(t_cli("cmd.cli.setup.tui.runWaitPeer", &[]));
        let deadline = Instant::now() + PEER_WAIT;
        let mut connected = false;
        let Some(backend) = self.backend.as_ref() else {
            return Err(t_cli("cmd.cli.setup.tui.hostPreparing", &[]));
        };
        while Instant::now() < deadline {
            if let Ok(ids) = backend.connected_ids().await {
                if ids.iter().any(|id| id == remote) {
                    connected = true;
                    break;
                }
            }
            let _ = draw_frame(term, model);
            tokio::time::sleep(STATUS_POLL).await;
            self.poll(model).await;
            self.drain_captured(model);
        }
        if !connected {
            let text = t_cli("cmd.cli.setup.tui.runPeerTimeout", &[]);
            model.push_log(text.clone());
            return Err(text);
        }
        model.push_log(t_cli("cmd.cli.setup.tui.runPushing", &[]));
        let _ = draw_frame(term, model);
        let params = serde_json::json!({
            "remote": remote,
            "includeImages": include_images,
        });
        match backend.rpc("setup_push_settings", params).await {
            Ok(report) => {
                let bytes = report
                    .get("bytes")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0)
                    .to_string();
                let images = report
                    .get("images")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0)
                    .to_string();
                model.push_log(t_cli(
                    "cmd.cli.setup.tui.runPushed",
                    &[("bytes", bytes.as_str()), ("images", images.as_str())],
                ));
                if let Some(detail) = report.get("detail").and_then(|v| v.as_str()) {
                    if detail == "external_write_failed_switched_internal" {
                        model.push_log(t_cli("cmd.cli.setup.tui.runPushSwitchedInternal", &[]));
                    } else {
                        let safe: String = detail
                            .chars()
                            .filter(|c| !c.is_control())
                            .take(200)
                            .collect();
                        model.push_log(t_cli(
                            "cmd.cli.setup.tui.runPushDetail",
                            &[("detail", safe.as_str())],
                        ));
                    }
                }
                Ok(())
            }
            Err(err) => {
                let text = format!("{err:#}");
                model.push_log(t_cli(
                    "cmd.cli.setup.tui.runPushFailed",
                    &[("error", text.as_str())],
                ));
                Err(text)
            }
        }
    }

    async fn poll(&self, model: &mut Model) {
        let Some(backend) = self.backend.as_ref() else {
            return;
        };
        if let Ok(status) = backend.status().await {
            model.on_status(&status);
        }
        if let Ok(ids) = backend.connected_ids().await {
            model.on_peers(&ids);
        }
    }

    /**
     * EN: Resolve the connection host for `choice` and refresh the invite (the Family may have
     *     just been created). Notes and errors go to the wizard log; nothing is printed.
     * JA: `choice` に応じて接続ホストを決め、招待コードを作り直す（Family が今作られた場合が
     *     ある）。補足とエラーはウィザードのログへ。端末へは何も出力しない。
     */
    async fn boot(&mut self, cfg: &mut CliConfig, model: &mut Model, choice: Option<HostChoice>) {
        match boot_host(cfg, self.repl_host.as_ref(), choice).await {
            Ok(boot) => {
                self.backend = Some(boot.backend);
                if boot.keepalive.is_some() {
                    self.hub_keepalive = boot.keepalive;
                }
                for note in boot.notes {
                    model.push_log(note);
                }
                model.on_host_ready(boot.host);
                self.invite = crate::handshake::print_invite(cfg).ok();
            }
            Err(err) => {
                let text = format!("{err:#}");
                model.push_log(t_cli(
                    "cmd.cli.setup.tui.hostFailed",
                    &[("reason", text.as_str())],
                ));
                model.on_host_failed(text);
            }
        }
    }

    /**
     * EN: Execute the install plan: wait for the prompt window, push settings, optional spokes.
     * JA: 実行計画: プロンプト窓の接続待ち、設定 push、任意スポーク。
     */
    async fn run_install(&self, model: &mut Model, term: &mut terminal::PickerTerminal) -> bool {
        let mut all_ok = true;
        if model.choices.push_settings {
            if model.joined_via_fallback() {
                model.push_log(t_cli("cmd.cli.setup.tui.runPushSkippedFallback", &[]));
            } else if !model.browser_approved() {
                // EN: Only browsers from the add-browser flow joined; each chose its own push.
            } else if !model.push_supported() {
                model.push_log(t_cli("cmd.cli.setup.tui.runPushSkipped", &[]));
            } else {
                let remote = model
                    .ext
                    .as_ref()
                    .and_then(|e| e.device_id.clone())
                    .unwrap_or_default();
                let include_images = model.choices.include_images;
                if self
                    .push_settings_to(model, term, &remote, include_images)
                    .await
                    .is_err()
                {
                    all_ok = false;
                }
            }
        }
        match model.choices.autostart {
            AutostartChoice::Unchanged => {}
            AutostartChoice::Register => match extras::register_autostart() {
                Ok(path) => model.push_log(t_cli(
                    "cmd.cli.setup.tui.runAutostartOk",
                    &[("path", path.as_str())],
                )),
                Err(err) => {
                    let text = format!("{err:#}");
                    model.push_log(t_cli(
                        "cmd.cli.setup.tui.runAutostartFailed",
                        &[("error", text.as_str())],
                    ));
                    all_ok = false;
                }
            },
            AutostartChoice::Remove => match extras::unregister_autostart() {
                Ok(path) => model.push_log(t_cli(
                    "cmd.cli.setup.tui.runAutostartRemoved",
                    &[("path", path.as_str())],
                )),
                Err(err) => {
                    let text = format!("{err:#}");
                    model.push_log(t_cli(
                        "cmd.cli.setup.tui.runAutostartRemoveFailed",
                        &[("error", text.as_str())],
                    ));
                    all_ok = false;
                }
            },
        }
        if model.choices.mcp_cursor {
            match extras::write_cursor_mcp_config() {
                Ok(path) => model.push_log(t_cli(
                    "cmd.cli.setup.tui.runMcpOk",
                    &[("path", path.as_str())],
                )),
                Err(err) => {
                    let text = format!("{err:#}");
                    model.push_log(t_cli(
                        "cmd.cli.setup.tui.runMcpFailed",
                        &[("error", text.as_str())],
                    ));
                    all_ok = false;
                }
            }
        }
        if model.choices.save_answers {
            let saved = answers::default_answers_path().and_then(|path| {
                let doc = answers::answers_from_choices(&model.choices, self.open_browser_auto);
                answers::save_answers(&path, &doc)?;
                Ok(path)
            });
            match saved {
                Ok(path) => {
                    let text = path.display().to_string();
                    model.push_log(t_cli(
                        "cmd.cli.setup.tui.runAnswersOk",
                        &[("path", text.as_str())],
                    ));
                }
                Err(err) => {
                    let text = format!("{err:#}");
                    model.push_log(t_cli(
                        "cmd.cli.setup.tui.runAnswersFailed",
                        &[("error", text.as_str())],
                    ));
                    all_ok = false;
                }
            }
        }
        all_ok
    }
}

/**
 * EN: Entry for `bmxt setup [--answers <file>]`.
 * JA: `bmxt setup [--answers <file>]` の入口。
 */
pub async fn run(cfg: &mut CliConfig, args: SetupArgs) -> Result<ExitCode> {
    run_with_host(cfg, args, None).await
}

/**
 * EN: Entry for `setup` typed in the REPL. Reuses the REPL's connection host. The caller must
 *     reinstall its log printer afterwards (the wizard captures `repl_log` while running).
 * JA: REPL で入力した `setup` の入口。REPL の接続ホストを再利用する。ウィザード実行中は
 *     `repl_log` を横取りするため、呼び出し側は終了後にログ出力を入れ直すこと。
 */
pub async fn run_in_repl(cfg: &mut CliConfig, args: SetupArgs, host: ReplHost) -> Result<ExitCode> {
    run_with_host(cfg, args, Some(host)).await
}

async fn run_with_host(
    cfg: &mut CliConfig,
    args: SetupArgs,
    repl_host: Option<ReplHost>,
) -> Result<ExitCode> {
    if !std::io::stdin().is_terminal() || !std::io::stdout().is_terminal() {
        return Err(anyhow!(t_cli("cmd.cli.setup.tui.errNotTty", &[])));
    }
    let loaded_answers = match &args.answers {
        Some(path) => Some(answers::load_answers(path)?),
        None => None,
    };
    let family_existing = cfg.family_ready();
    let daemon_running = crate::daemon::is_daemon_process_alive();

    let env = Environment {
        locale: crate::msgs::cli_locale(),
        family_existing,
        family_short: cfg
            .family_id()
            .map(|id| id.chars().take(8).collect())
            .unwrap_or_default(),
        daemon_running,
        cli_settings_custom: count_custom_cli_settings(),
        autostart_existing: extras::autostart_exists(),
        mcp_existing: extras::mcp_entry_exists(),
    };
    let choices = loaded_answers
        .as_ref()
        .map(answers::answers_to_choices)
        .unwrap_or_default();
    let mut model = Model::new(env, choices);
    if let Some(loaded) = loaded_answers.as_ref() {
        model.skip_language_screen();
        if let Some(code) = loaded.locale.clone() {
            apply_locale(&mut model, &code);
        }
    }

    let captured: Arc<Mutex<Vec<String>>> = Arc::new(Mutex::new(Vec::new()));
    let sink = Arc::clone(&captured);
    crate::repl_log::install(move |line| {
        if let Ok(mut guard) = sink.lock() {
            guard.push(line);
        }
    });
    let ticket_dir = match cfg.handshake_ticket_dir.as_deref() {
        Some(dir) if !dir.trim().is_empty() => PathBuf::from(dir),
        _ => crate::handshake_delivery::default_ticket_dir()?,
    };
    let mut runtime = Runtime {
        backend: None,
        hub_keepalive: None,
        repl_host,
        open_browser_auto: loaded_answers
            .as_ref()
            .map(|a| a.open_browser)
            .unwrap_or(false),
        captured,
        invite: None,
        ticket_dir,
    };
    if loaded_answers.is_some() {
        let choice = model.choices.host;
        runtime.boot(cfg, &mut model, choice).await;
    }

    let mut term = terminal::enter()?;
    let result = event_loop(
        &mut runtime,
        cfg,
        &mut model,
        &mut term,
        loaded_answers.is_some(),
    )
    .await;
    terminal::leave();
    crate::repl_log::uninstall();

    if model.install_ok.is_none() {
        if let Some(backend) = runtime.backend.as_ref() {
            let _ = backend.rpc("setup_cancel", serde_json::Value::Null).await;
        }
        println!("{}", t_cli("cmd.cli.setup.tui.cancelled", &[]));
    }
    for line in &model.log {
        println!("{line}");
    }
    if model.host_chosen {
        println!("{}", t_cli("cmd.cli.setup.tui.memoDaemon", &[]));
    }
    result?;
    match model.install_ok {
        Some(true) => Ok(ExitCode::SUCCESS),
        Some(false) => Ok(ExitCode::from(1)),
        None => Ok(ExitCode::from(130)),
    }
}

/**
 * EN: Switch the wizard language now and save it as the CLI UI locale, so the settings push
 *     carries the same language to the browser.
 * JA: ウィザードの言語を即時に切り替え、CLI の UI 設定の locale として保存する。設定送信で
 *     ブラウザにも同じ言語が渡る。
 */
fn apply_locale(model: &mut Model, code: &str) {
    crate::msgs::set_runtime_locale(code);
    let saved = crate::ui_settings_host::load_committed().and_then(|mut settings| {
        settings.locale = code.to_string();
        crate::ui_settings_host::save_committed(&settings)
    });
    if let Err(err) = saved {
        let text = format!("{err:#}");
        model.push_log(t_cli(
            "cmd.cli.setup.tui.languageSaveFailed",
            &[("error", text.as_str())],
        ));
    }
    model.env.cli_settings_custom = count_custom_cli_settings();
}

/**
 * EN: Draw the frame, then overlay the setup URL as an OSC 8 hyperlink (spans wrapped rows).
 * JA: フレームを描画し、セットアップ URL を OSC 8 のリンクとして重ねる（折り返した行にまたがる）。
 */
fn draw_frame(term: &mut terminal::PickerTerminal, model: &Model) -> std::io::Result<()> {
    let mut overlay: Option<view::LinkOverlay> = None;
    term.draw(|f| {
        overlay = view::render(f, model);
    })?;
    if let Some(link) = overlay {
        view::write_link_overlay(term.backend_mut(), &link)?;
    }
    Ok(())
}

async fn event_loop(
    runtime: &mut Runtime,
    cfg: &mut CliConfig,
    model: &mut Model,
    term: &mut terminal::PickerTerminal,
    unattended_choices: bool,
) -> Result<()> {
    let mut last_poll = Instant::now() - STATUS_POLL;
    let mut auto_started = false;
    let mut auto_installed = false;
    loop {
        runtime.drain_captured(model);
        draw_frame(term, model)?;

        let mut effects: Vec<Effect> = Vec::new();
        if unattended_choices && !auto_started {
            auto_started = true;
            effects.extend(model.open_browser_spoke());
        }
        if event::poll(TICK)? {
            if let Event::Key(key) = event::read()? {
                if key.kind == KeyEventKind::Press {
                    if let Some(input) = map_key(key.code) {
                        effects.extend(model.handle(input));
                    }
                }
            }
        }
        if last_poll.elapsed() >= STATUS_POLL && model.screen != Screen::Done {
            last_poll = Instant::now();
            runtime.poll(model).await;
        }
        if unattended_choices
            && !auto_installed
            && model.ready_to_begin()
            && model.screen != Screen::Running
        {
            auto_installed = true;
            model.screen = Screen::Running;
            effects.push(Effect::RunInstall);
        }
        for effect in effects {
            match effect {
                Effect::Quit => return Ok(()),
                Effect::StartBrowser => runtime.start_browser(model).await,
                Effect::BootHost(choice) => {
                    model.host = HostMode::Unknown;
                    let _ = draw_frame(term, model);
                    runtime.boot(cfg, model, Some(choice)).await;
                }
                Effect::OpenUrl(url) => {
                    if let Err(err) = open_in_default_browser(&url) {
                        model.push_log(format!("{err:#}"));
                    }
                }
                Effect::Approve(accept) => runtime.approve(model, accept).await,
                Effect::SetLocale(code) => apply_locale(model, &code),
                Effect::PushAdded {
                    remote,
                    include_images,
                } => {
                    let result = runtime
                        .push_settings_to(model, term, &remote, include_images)
                        .await;
                    model.on_add_push_result(result);
                }
                Effect::ShowFallback => runtime.show_fallback(model),
                Effect::WriteTicket => runtime.write_ticket(model),
                Effect::RunInstall => {
                    let ok = runtime.run_install(model, term).await;
                    model.on_install_finished(ok);
                    let done_key = if ok {
                        "cmd.cli.setup.tui.doneOk"
                    } else {
                        "cmd.cli.setup.tui.doneFailed"
                    };
                    model.push_log(t_cli(done_key, &[]));
                }
            }
        }
    }
}
