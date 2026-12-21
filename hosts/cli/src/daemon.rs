//! EN: Connection-host daemon — door + WebRTC hub without REPL (todo §21).
//! JA: 接続ホスト daemon。REPL なしで door + WebRTC hub（todo §21）。
//!
//! Shell entry: `bmxt daemon -start` | `-close` (aliases without `-` also accepted).
//! Internal: `bmxt daemon run` (foreground worker spawned by `-start`).
//! Process inventory / stop-by-pid: `bmxt system -list` | `-close <pid>`.
//!
//! Stop path is OS-neutral: `POST /v1/daemon/shutdown` first; force-kill is a fallback
//! (Unix `kill`, Windows `TerminateProcess`).

use std::fs;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::Arc;
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use bmxt_core::ir::{EXIT_FAILURE, EXIT_MISUSE, EXIT_SUCCESS};

use crate::bus::BusClient;
use crate::config::CliConfig;
use crate::door::{self, DOOR_PORT};
use crate::msgs::t_cli;

const PID_FILE_NAME: &str = "daemon.pid";
const START_WAIT: Duration = Duration::from_secs(8);
const CLOSE_WAIT: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_millis(100);
const SHUTDOWN_HTTP_TIMEOUT: Duration = Duration::from_secs(2);

/**
 * EN: Parse `daemon` trailing tokens (`-start` / `start` / …).
 * JA: `daemon` 後続トークンを解釈する。
 */
pub fn parse_action(args: &[String]) -> Result<DaemonAction> {
    if args.len() != 1 {
        return Err(anyhow!(t_cli("cmd.cli.daemon.usage", &[])));
    }
    let raw = args[0].trim();
    match raw {
        "-start" | "start" => Ok(DaemonAction::Start),
        "-close" | "close" => Ok(DaemonAction::Close),
        "run" => Ok(DaemonAction::Run),
        _ => Err(anyhow!(t_cli("cmd.cli.daemon.usage", &[]))),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DaemonAction {
    Start,
    Close,
    /// EN: Foreground worker (spawned by Start; not for interactive use).
    Run,
}

pub fn pid_path() -> Result<PathBuf> {
    Ok(CliConfig::config_dir()?.join(PID_FILE_NAME))
}

/**
 * EN: True when pid file names a live process (Unix + Windows).
 * JA: pid ファイルが生存プロセスを指していれば true（Unix + Windows）。
 */
pub fn is_daemon_process_alive() -> bool {
    match read_pid() {
        Ok(Some(pid)) => process_alive(pid),
        _ => false,
    }
}

/**
 * EN: Dispatch start / close / run. Returns process exit code.
 * JA: start / close / run を振り分け、プロセス exit を返す。
 */
pub async fn run_action(cfg: &mut CliConfig, action: DaemonAction) -> Result<u8> {
    match action {
        DaemonAction::Start => {
            if let Err(err) = crate::security::vault::prepare_interactive(cfg) {
                eprintln!("{err:#}");
                return Ok(EXIT_MISUSE as u8);
            }
            cmd_start(cfg).await
        }
        DaemonAction::Close => cmd_close().await,
        DaemonAction::Run => {
            crate::security::vault::unlock_daemon_child(cfg)?;
            run_foreground(cfg).await?;
            Ok(EXIT_SUCCESS as u8)
        }
    }
}

/**
 * EN: Live pid from daemon.pid, if the process is still alive.
 * JA: daemon.pid の生存プロセス pid（いなければ None）。
 */
pub(crate) fn alive_pidfile_pid() -> Option<u32> {
    match read_pid() {
        Ok(Some(pid)) if process_alive(pid) => Some(pid),
        _ => None,
    }
}

pub(crate) fn process_alive(pid: u32) -> bool {
    process_alive_impl(pid)
}

pub(crate) fn force_kill(pid: u32) -> Result<()> {
    force_kill_impl(pid)
}

pub(crate) async fn post_daemon_shutdown() -> Result<()> {
    post_daemon_shutdown_impl().await
}

pub(crate) async fn door_reachable() -> bool {
    door_reachable_impl().await
}

/** EN: Result of starting the daemon (no terminal output; callers render it). */
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum StartOutcome {
    Started {
        pid: u32,
    },
    AlreadyRunning {
        pid: u32,
    },
    NeedFamily,
    /// EN: Another process (a REPL) holds the door.
    DoorBusy,
    Exited {
        status: String,
    },
    Timeout,
}

/**
 * EN: Spawn `bmxt daemon run` in the background and wait until its door answers. Prints nothing,
 *     so the setup wizard can call it while its TUI is on screen.
 * JA: `bmxt daemon run` をバックグラウンドで起動し、door が応答するまで待つ。何も出力しない
 *     ため、セットアップウィザードの TUI 表示中にも呼べる。
 */
pub(crate) async fn start_daemon(cfg: &CliConfig) -> Result<StartOutcome> {
    if !cfg.family_ready() {
        return Ok(StartOutcome::NeedFamily);
    }
    let keys_line = crate::security::vault::daemon_keys_line(cfg)?;
    if is_daemon_process_alive() {
        let pid = read_pid()?.unwrap_or(0);
        return Ok(StartOutcome::AlreadyRunning { pid });
    }
    // EN: Stale pid file while door held by a REPL — refuse to avoid fighting the bind.
    if door_reachable().await && !is_daemon_process_alive() {
        return Ok(StartOutcome::DoorBusy);
    }
    clear_stale_pid()?;

    let exe = std::env::current_exe().context("resolve bmxt executable")?;
    let log_path = CliConfig::config_dir()?.join("daemon.log");
    fs::create_dir_all(CliConfig::config_dir()?)?;
    let log_file = fs::OpenOptions::new()
        .create(true)
        .append(true)
        .open(&log_path)
        .with_context(|| format!("open {}", log_path.display()))?;
    let log_err = log_file.try_clone().context("clone daemon.log handle")?;

    let mut cmd = Command::new(&exe);
    // EN: Unlocked keys go over this pipe exactly once — never via arguments or environment.
    // JA: 解錠済みの鍵はこのパイプで一度だけ渡す。引数や環境変数は使わない。
    cmd.args(["daemon", "run"])
        .stdin(Stdio::piped())
        .stdout(Stdio::from(log_file))
        .stderr(Stdio::from(log_err));
    #[cfg(unix)]
    {
        use std::os::unix::process::CommandExt;
        // EN: Own process group: terminal Ctrl+C / hang-up of the starting REPL must not reach it.
        cmd.process_group(0);
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        // EN: Avoid a console flash for the background worker.
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;
        cmd.creation_flags(CREATE_NO_WINDOW);
    }
    let mut child = cmd.spawn().context("spawn bmxt daemon run")?;
    {
        use std::io::Write;
        let Some(mut stdin) = child.stdin.take() else {
            let _ = child.kill();
            return Err(anyhow!("daemon child has no stdin pipe"));
        };
        let written = stdin
            .write_all(keys_line.as_bytes())
            .and_then(|()| stdin.flush());
        drop(stdin);
        drop(keys_line);
        if let Err(err) = written {
            let _ = child.kill();
            return Err(anyhow!("hand keys to daemon: {err}"));
        }
    }

    let deadline = tokio::time::Instant::now() + START_WAIT;
    loop {
        if is_daemon_process_alive() && door_reachable().await {
            let pid = read_pid()?.unwrap_or(child.id());
            return Ok(StartOutcome::Started { pid });
        }
        if let Some(status) = child.try_wait().context("wait daemon child")? {
            let _ = fs::remove_file(pid_path()?);
            return Ok(StartOutcome::Exited {
                status: status.to_string(),
            });
        }
        if tokio::time::Instant::now() >= deadline {
            let _ = child.kill();
            let _ = fs::remove_file(pid_path()?);
            return Ok(StartOutcome::Timeout);
        }
        tokio::time::sleep(POLL).await;
    }
}

async fn cmd_start(cfg: &CliConfig) -> Result<u8> {
    let port = DOOR_PORT.to_string();
    match start_daemon(cfg).await? {
        StartOutcome::Started { pid } => {
            let pid = pid.to_string();
            println!(
                "{}",
                t_cli("cmd.cli.daemon.started", &[("pid", &pid), ("port", &port)])
            );
            Ok(EXIT_SUCCESS as u8)
        }
        StartOutcome::AlreadyRunning { pid } => {
            let pid = pid.to_string();
            println!(
                "{}",
                t_cli(
                    "cmd.cli.daemon.alreadyRunning",
                    &[("pid", &pid), ("port", &port)]
                )
            );
            Ok(EXIT_SUCCESS as u8)
        }
        StartOutcome::NeedFamily => {
            eprintln!("{}", t_cli("cmd.cli.daemon.needFamily", &[]));
            Ok(EXIT_MISUSE as u8)
        }
        StartOutcome::DoorBusy => {
            eprintln!("{}", t_cli("cmd.cli.daemon.doorBusy", &[]));
            Ok(EXIT_FAILURE as u8)
        }
        StartOutcome::Exited { status } => {
            eprintln!(
                "{}",
                t_cli("cmd.cli.daemon.startFailed", &[("status", &status)])
            );
            Ok(EXIT_FAILURE as u8)
        }
        StartOutcome::Timeout => {
            eprintln!("{}", t_cli("cmd.cli.daemon.startTimeout", &[]));
            Ok(EXIT_FAILURE as u8)
        }
    }
}

async fn cmd_close() -> Result<u8> {
    let Some(pid) = read_pid()? else {
        // EN: No pid — still try loopback shutdown in case a daemon is up without a file.
        if door_reachable().await {
            let _ = post_daemon_shutdown().await;
            let deadline = tokio::time::Instant::now() + CLOSE_WAIT;
            while door_reachable().await && tokio::time::Instant::now() < deadline {
                tokio::time::sleep(POLL).await;
            }
        }
        println!("{}", t_cli("cmd.cli.daemon.notRunning", &[]));
        return Ok(EXIT_SUCCESS as u8);
    };
    if !process_alive(pid) {
        clear_stale_pid()?;
        println!("{}", t_cli("cmd.cli.daemon.notRunning", &[]));
        return Ok(EXIT_SUCCESS as u8);
    }

    // EN: Prefer OS-neutral HTTP shutdown (works on Windows / macOS / Linux).
    let _ = post_daemon_shutdown().await;
    let deadline = tokio::time::Instant::now() + CLOSE_WAIT;
    while process_alive(pid) && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(POLL).await;
    }
    if process_alive(pid) {
        force_kill(pid)?;
        tokio::time::sleep(POLL).await;
    }
    let _ = fs::remove_file(pid_path()?);
    println!(
        "{}",
        t_cli("cmd.cli.daemon.closed", &[("pid", &pid.to_string())])
    );
    Ok(EXIT_SUCCESS as u8)
}

/**
 * EN: Foreground daemon loop — bind door, write pid, wait for shutdown, then exit.
 * JA: フォアグラウンド daemon ループ。door bind・pid 記録・停止待ち・終了。
 */
async fn run_foreground(cfg: &CliConfig) -> Result<()> {
    if !cfg.family_ready() {
        return Err(anyhow!(t_cli("cmd.cli.daemon.needFamily", &[])));
    }
    let shutdown = door::enable_daemon_shutdown();
    let (family_id, _) = cfg.require_family()?;
    // EN: Advertise daemon-terminal@… on the hub so extensions can tell door ownership.
    // JA: 拡張が door 所有者を判別できるよう、ハブ上では daemon-terminal@… を広告する。
    let hub_cfg = cfg.for_hub_role(crate::hub_label::HubConnectionRole::Daemon);
    let hub = Arc::new(
        BusClient::create_hub(
            hub_cfg.device_id.clone(),
            hub_cfg.display_name.clone(),
            family_id.to_string(),
        )
        .await,
    );
    if !door::try_spawn_door(hub_cfg, Arc::clone(&hub)).await {
        return Err(anyhow!(t_cli(
            "cmd.cli.daemon.bindFailed",
            &[("port", &DOOR_PORT.to_string())]
        )));
    }
    write_pid(std::process::id())?;
    eprintln!(
        "{}",
        t_cli(
            "cmd.cli.daemon.runReady",
            &[
                ("pid", &std::process::id().to_string()),
                ("port", &DOOR_PORT.to_string())
            ]
        )
    );

    wait_until_shutdown(shutdown).await;

    hub.close_all().await;
    let _ = fs::remove_file(pid_path()?);
    eprintln!("{}", t_cli("cmd.cli.daemon.runStopped", &[]));
    Ok(())
}

async fn wait_until_shutdown(shutdown: Arc<tokio::sync::Notify>) {
    #[cfg(unix)]
    {
        use tokio::signal::unix::{signal, SignalKind};
        let mut sigterm = signal(SignalKind::terminate()).ok();
        let mut sighup = signal(SignalKind::hangup()).ok();
        tokio::select! {
            _ = shutdown.notified() => {}
            _ = tokio::signal::ctrl_c() => {}
            _ = async {
                if let Some(ref mut s) = sigterm {
                    let _ = s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
            _ = async {
                if let Some(ref mut s) = sighup {
                    let _ = s.recv().await;
                } else {
                    std::future::pending::<()>().await;
                }
            } => {}
        }
    }
    #[cfg(not(unix))]
    {
        tokio::select! {
            _ = shutdown.notified() => {}
            _ = tokio::signal::ctrl_c() => {}
        }
    }
}

fn read_pid() -> Result<Option<u32>> {
    let path = pid_path()?;
    if !path.is_file() {
        return Ok(None);
    }
    let raw = fs::read_to_string(&path).with_context(|| format!("read {}", path.display()))?;
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Ok(None);
    }
    let pid: u32 = trimmed
        .parse()
        .map_err(|_| anyhow!("invalid daemon pid file"))?;
    Ok(Some(pid))
}

fn write_pid(pid: u32) -> Result<()> {
    let dir = CliConfig::config_dir()?;
    fs::create_dir_all(&dir)?;
    let path = pid_path()?;
    fs::write(&path, format!("{pid}\n")).with_context(|| format!("write {}", path.display()))?;
    Ok(())
}

fn clear_stale_pid() -> Result<()> {
    if let Some(pid) = read_pid()? {
        if !process_alive(pid) {
            let _ = fs::remove_file(pid_path()?);
        }
    }
    Ok(())
}

fn process_alive_impl(pid: u32) -> bool {
    #[cfg(unix)]
    {
        Command::new("kill")
            .args(["-0", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map(|s| s.success())
            .unwrap_or(false)
    }
    #[cfg(windows)]
    {
        windows_process_alive(pid)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = pid;
        false
    }
}

fn force_kill_impl(pid: u32) -> Result<()> {
    #[cfg(unix)]
    {
        let status = Command::new("kill")
            .args(["-KILL", &pid.to_string()])
            .status()
            .context("kill -KILL")?;
        if !status.success() {
            return Err(anyhow!("force kill pid {pid} failed"));
        }
        Ok(())
    }
    #[cfg(windows)]
    {
        windows_force_kill(pid)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = pid;
        Err(anyhow!("force kill unsupported on this OS"))
    }
}

#[cfg(windows)]
fn windows_process_alive(pid: u32) -> bool {
    // EN: STILL_ACTIVE lives in Foundation in windows-sys 0.59 (not Threading).
    // JA: windows-sys 0.59 では STILL_ACTIVE は Foundation（Threading ではない）。
    use windows_sys::Win32::Foundation::{CloseHandle, FALSE, STILL_ACTIVE};
    use windows_sys::Win32::System::Threading::{
        GetExitCodeProcess, OpenProcess, PROCESS_QUERY_LIMITED_INFORMATION,
    };

    unsafe {
        let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
        if handle.is_null() {
            return false;
        }
        let mut code: u32 = 0;
        let ok = GetExitCodeProcess(handle, &mut code);
        CloseHandle(handle);
        ok != FALSE && code == STILL_ACTIVE as u32
    }
}

#[cfg(windows)]
fn windows_force_kill(pid: u32) -> Result<()> {
    use windows_sys::Win32::Foundation::{CloseHandle, FALSE};
    use windows_sys::Win32::System::Threading::{OpenProcess, TerminateProcess, PROCESS_TERMINATE};

    unsafe {
        let handle = OpenProcess(PROCESS_TERMINATE, FALSE, pid);
        if handle.is_null() {
            return Err(anyhow!("OpenProcess(TERMINATE) failed for pid {pid}"));
        }
        let ok = TerminateProcess(handle, 1);
        CloseHandle(handle);
        if ok == FALSE {
            return Err(anyhow!("TerminateProcess failed for pid {pid}"));
        }
    }
    Ok(())
}

/**
 * EN: POST /v1/daemon/shutdown on the resident door (loopback; no Family seal).
 * JA: 常駐 door へ POST /v1/daemon/shutdown（loopback・Family 封印なし）。
 */
async fn post_daemon_shutdown_impl() -> Result<()> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    let mut stream = tokio::time::timeout(
        SHUTDOWN_HTTP_TIMEOUT,
        TcpStream::connect(format!("127.0.0.1:{DOOR_PORT}")),
    )
    .await
    .map_err(|_| anyhow!("connect timeout for daemon shutdown"))?
    .context("connect for daemon shutdown")?;

    let authorization = crate::door_auth::authorization_header_line();
    let request = format!(
        "POST /v1/daemon/shutdown HTTP/1.1\r\nHost: 127.0.0.1:{DOOR_PORT}\r\n{authorization}Content-Length: 0\r\nConnection: close\r\n\r\n"
    );
    stream.write_all(request.as_bytes()).await?;
    stream.flush().await?;

    let mut raw = Vec::new();
    let _ = tokio::time::timeout(SHUTDOWN_HTTP_TIMEOUT, stream.read_to_end(&mut raw)).await;
    let text = String::from_utf8_lossy(&raw);
    let status_line = text.lines().next().unwrap_or("");
    if status_line.contains(" 200 ") || status_line.ends_with(" 200") {
        return Ok(());
    }
    if status_line.contains(" 404 ") {
        return Err(anyhow!(
            "door does not accept daemon shutdown (not a daemon run)"
        ));
    }
    Err(anyhow!("daemon shutdown HTTP {status_line}"))
}

async fn door_reachable_impl() -> bool {
    tokio::time::timeout(
        Duration::from_secs(1),
        tokio::net::TcpStream::connect(format!("127.0.0.1:{DOOR_PORT}")),
    )
    .await
    .ok()
    .and_then(Result::ok)
    .is_some()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_hyphen_and_bare() {
        assert_eq!(
            parse_action(&["-start".into()]).unwrap(),
            DaemonAction::Start
        );
        assert_eq!(
            parse_action(&["close".into()]).unwrap(),
            DaemonAction::Close
        );
        assert!(parse_action(&["-list".into()]).is_err());
        assert!(parse_action(&[]).is_err());
        assert!(parse_action(&["-nope".into()]).is_err());
    }
}
