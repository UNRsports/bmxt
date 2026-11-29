//! EN: Local BMXt process inventory / stop by pid (`bmxt system -list` / `-close <pid>`).
//! JA: ローカル BMXt プロセス一覧・pid 指定停止（`bmxt system -list` / `-close <pid>`）。
//!
//! Clap host only (not bmxt-core grammar). Stops are limited to argv0=`bmxt` processes.

use std::fs;
use std::process::{Command, Stdio};
use std::time::Duration;

use anyhow::{anyhow, Result};
use bmxt_core::ir::{EXIT_FAILURE, EXIT_MISUSE, EXIT_SUCCESS};

use crate::daemon;
use crate::door::DOOR_PORT;
use crate::msgs::t_cli;

const CLOSE_WAIT: Duration = Duration::from_secs(5);
const POLL: Duration = Duration::from_millis(100);

/**
 * EN: Parse `system` trailing tokens (`-list` / `-close <pid>`).
 * JA: `system` 後続トークンを解釈する。
 */
pub fn parse_action(args: &[String]) -> Result<SystemAction> {
    if args.is_empty() {
        return Err(anyhow!(t_cli("cmd.cli.system.usage", &[])));
    }
    let head = args[0].trim();
    match head {
        "-list" | "list" => {
            if args.len() != 1 {
                return Err(anyhow!(t_cli("cmd.cli.system.usage", &[])));
            }
            Ok(SystemAction::List)
        }
        "-close" | "close" => {
            if args.len() != 2 {
                return Err(anyhow!(t_cli("cmd.cli.system.closeUsage", &[])));
            }
            let pid = parse_pid_token(&args[1])?;
            Ok(SystemAction::Close { pid })
        }
        _ => Err(anyhow!(t_cli("cmd.cli.system.usage", &[]))),
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum SystemAction {
    List,
    Close { pid: u32 },
}

fn parse_pid_token(raw: &str) -> Result<u32> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 16 {
        return Err(anyhow!(t_cli("cmd.cli.system.closeUsage", &[])));
    }
    if !trimmed.chars().all(|c| c.is_ascii_digit()) {
        return Err(anyhow!(t_cli("cmd.cli.system.closeUsage", &[])));
    }
    trimmed
        .parse::<u32>()
        .map_err(|_| anyhow!(t_cli("cmd.cli.system.closeUsage", &[])))
        .and_then(|pid| {
            if pid == 0 {
                Err(anyhow!(t_cli("cmd.cli.system.closeUsage", &[])))
            } else {
                Ok(pid)
            }
        })
}

/**
 * EN: Dispatch system -list / -close. Returns process exit code.
 * JA: system -list / -close を振り分け、プロセス exit を返す。
 */
pub async fn run_action(action: SystemAction) -> Result<u8> {
    match action {
        SystemAction::List => cmd_list().await,
        SystemAction::Close { pid } => cmd_close(pid).await,
    }
}

async fn cmd_list() -> Result<u8> {
    let pidfile_pid = daemon::alive_pidfile_pid();
    let door_up = daemon::door_reachable().await;
    match pidfile_pid {
        Some(pid) => {
            println!(
                "{}",
                t_cli(
                    "cmd.cli.system.listDaemonRunning",
                    &[
                        ("pid", &pid.to_string()),
                        ("port", &DOOR_PORT.to_string()),
                        (
                            "door",
                            if door_up {
                                "up"
                            } else {
                                "down"
                            }
                        ),
                    ]
                )
            );
        }
        None => {
            if door_up {
                println!(
                    "{}",
                    t_cli(
                        "cmd.cli.system.listDoorWithoutPid",
                        &[("port", &DOOR_PORT.to_string())]
                    )
                );
            } else {
                println!("{}", t_cli("cmd.cli.system.listDaemonNotRunning", &[]));
            }
        }
    }

    let related = list_related_bmxt_processes();
    println!("{}", t_cli("cmd.cli.system.listProcessesHeader", &[]));
    if related.is_empty() {
        println!("{}", t_cli("cmd.cli.system.listNoRelated", &[]));
        return Ok(EXIT_SUCCESS as u8);
    }
    for proc in &related {
        let marker = if pidfile_pid == Some(proc.pid) {
            t_cli("cmd.cli.system.listProcessMarkerPidfile", &[])
        } else {
            String::new()
        };
        println!(
            "{}",
            t_cli(
                "cmd.cli.system.listProcessRow",
                &[
                    ("pid", &proc.pid.to_string()),
                    ("role", proc.role),
                    ("marker", &marker),
                    ("cmdline", &proc.cmdline),
                ]
            )
        );
    }
    Ok(EXIT_SUCCESS as u8)
}

async fn cmd_close(pid: u32) -> Result<u8> {
    if pid == std::process::id() {
        eprintln!("{}", t_cli("cmd.cli.system.closeSelf", &[]));
        return Ok(EXIT_MISUSE as u8);
    }
    let related = list_related_bmxt_processes();
    let Some(target) = related.iter().find(|p| p.pid == pid) else {
        eprintln!(
            "{}",
            t_cli(
                "cmd.cli.system.closeNotBmxt",
                &[("pid", &pid.to_string())]
            )
        );
        return Ok(EXIT_MISUSE as u8);
    };
    if !daemon::process_alive(pid) {
        println!(
            "{}",
            t_cli(
                "cmd.cli.system.closeAlreadyGone",
                &[("pid", &pid.to_string())]
            )
        );
        return Ok(EXIT_SUCCESS as u8);
    }

    let role = target.role;
    let cmdline = target.cmdline.clone();
    let is_pidfile_daemon = daemon::alive_pidfile_pid() == Some(pid);

    if role == "daemon" || is_pidfile_daemon {
        let _ = daemon::post_daemon_shutdown().await;
        wait_until_dead(pid).await;
        if daemon::process_alive(pid) {
            daemon::force_kill(pid)?;
            tokio::time::sleep(POLL).await;
        }
        if is_pidfile_daemon {
            let _ = fs::remove_file(daemon::pid_path()?);
        }
    } else {
        request_terminate(pid)?;
        wait_until_dead(pid).await;
        if daemon::process_alive(pid) {
            daemon::force_kill(pid)?;
            tokio::time::sleep(POLL).await;
        }
    }

    if daemon::process_alive(pid) {
        eprintln!(
            "{}",
            t_cli(
                "cmd.cli.system.closeFailed",
                &[("pid", &pid.to_string()), ("cmdline", &cmdline)]
            )
        );
        return Ok(EXIT_FAILURE as u8);
    }
    println!(
        "{}",
        t_cli(
            "cmd.cli.system.closed",
            &[
                ("pid", &pid.to_string()),
                ("role", role),
                ("cmdline", &cmdline),
            ]
        )
    );
    Ok(EXIT_SUCCESS as u8)
}

async fn wait_until_dead(pid: u32) {
    let deadline = tokio::time::Instant::now() + CLOSE_WAIT;
    while daemon::process_alive(pid) && tokio::time::Instant::now() < deadline {
        tokio::time::sleep(POLL).await;
    }
}

fn request_terminate(pid: u32) -> Result<()> {
    #[cfg(unix)]
    {
        let status = Command::new("kill")
            .args(["-TERM", &pid.to_string()])
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .status()
            .map_err(|e| anyhow!("kill -TERM: {e}"))?;
        if !status.success() {
            return Err(anyhow!("kill -TERM pid {pid} failed"));
        }
        Ok(())
    }
    #[cfg(windows)]
    {
        // EN: Windows has no portable graceful signal for console-less workers — force path.
        // JA: Windows では console 無し worker 向けの汎用 graceful が無いため強制終了経路。
        daemon::force_kill(pid)
    }
    #[cfg(not(any(unix, windows)))]
    {
        let _ = pid;
        Err(anyhow!("terminate unsupported on this OS"))
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct RelatedBmxtProcess {
    pid: u32,
    role: &'static str,
    cmdline: String,
}

/**
 * EN: Classify argv after the binary (daemon run / mcp / exec / …).
 * JA: バイナリ後続 argv から役割を分類する（daemon run / mcp / exec など）。
 */
fn classify_bmxt_role(argv: &[String]) -> &'static str {
    let tokens: Vec<String> = argv
        .iter()
        .skip(1)
        .map(|t| t.trim().to_ascii_lowercase())
        .filter(|t| !t.is_empty())
        .collect();
    match tokens.as_slice() {
        [] => "repl",
        [a, ..] if a == "repl" => "repl",
        [a, ..] if a == "mcp" => "mcp",
        [a, ..] if a == "exec" => "exec",
        [a, b, ..] if a == "daemon" && b == "run" => "daemon",
        [a, ..] if a == "daemon" => "daemon-ctl",
        [a, ..] if a == "system" => "system-ctl",
        [a, ..] if a == "status" => "status",
        [a, ..] if a.starts_with("sync-") => "sync",
        [a, ..] if a == "tui" || a == "tab-list" => "other",
        _ => "other",
    }
}

fn is_bmxt_executable_name(name: &str) -> bool {
    let base = name
        .rsplit(['/', '\\'])
        .next()
        .unwrap_or(name)
        .trim();
    let lower = base.to_ascii_lowercase();
    lower == "bmxt" || lower == "bmxt.exe"
}

fn argv0_is_bmxt(argv0: &str) -> bool {
    is_bmxt_executable_name(argv0)
}

fn list_related_bmxt_processes() -> Vec<RelatedBmxtProcess> {
    let self_pid = std::process::id();
    let mut rows = list_bmxt_argv_snapshots();
    rows.sort_by_key(|r| r.0);
    let mut out = Vec::new();
    for (pid, argv) in rows {
        // EN: Never list this `system -list` / `-close` process — it looks like a leftover.
        // JA: この `system -list` / `-close` 自身は載せない（残留プロセスに見えるため）。
        if pid == self_pid {
            continue;
        }
        if argv.is_empty() || !argv0_is_bmxt(&argv[0]) {
            continue;
        }
        let role = classify_bmxt_role(&argv);
        let cmdline = argv.join(" ");
        out.push(RelatedBmxtProcess {
            pid,
            role,
            cmdline,
        });
    }
    out
}

fn list_bmxt_argv_snapshots() -> Vec<(u32, Vec<String>)> {
    #[cfg(target_os = "linux")]
    {
        list_bmxt_argv_linux()
    }
    #[cfg(all(unix, not(target_os = "linux")))]
    {
        list_bmxt_argv_unix_ps()
    }
    #[cfg(windows)]
    {
        list_bmxt_argv_windows()
    }
    #[cfg(not(any(unix, windows)))]
    {
        Vec::new()
    }
}

#[cfg(target_os = "linux")]
fn list_bmxt_argv_linux() -> Vec<(u32, Vec<String>)> {
    let mut out = Vec::new();
    let Ok(entries) = fs::read_dir("/proc") else {
        return out;
    };
    for entry in entries.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        let Ok(pid) = name.parse::<u32>() else {
            continue;
        };
        let cmdline_path = entry.path().join("cmdline");
        let Ok(raw) = fs::read(&cmdline_path) else {
            continue;
        };
        if raw.is_empty() {
            continue;
        }
        let argv: Vec<String> = raw
            .split(|b| *b == 0)
            .filter(|p| !p.is_empty())
            .map(|p| String::from_utf8_lossy(p).into_owned())
            .collect();
        if argv.is_empty() || !argv0_is_bmxt(&argv[0]) {
            continue;
        }
        out.push((pid, argv));
    }
    out
}

#[cfg(all(unix, not(target_os = "linux")))]
fn list_bmxt_argv_unix_ps() -> Vec<(u32, Vec<String>)> {
    let output = Command::new("ps")
        .args(["-axo", "pid=,args="])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output();
    let Ok(output) = output else {
        return Vec::new();
    };
    if !output.status.success() {
        return Vec::new();
    }
    let text = String::from_utf8_lossy(&output.stdout);
    let mut out = Vec::new();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let Some((pid_str, args_str)) = trimmed.split_once(char::is_whitespace) else {
            continue;
        };
        let Ok(pid) = pid_str.trim().parse::<u32>() else {
            continue;
        };
        let argv: Vec<String> = args_str
            .split_whitespace()
            .map(|s| s.to_string())
            .collect();
        if argv.is_empty() || !argv0_is_bmxt(&argv[0]) {
            continue;
        }
        out.push((pid, argv));
    }
    out
}

#[cfg(windows)]
fn list_bmxt_argv_windows() -> Vec<(u32, Vec<String>)> {
    let output = Command::new("powershell")
        .args([
            "-NoProfile",
            "-NonInteractive",
            "-Command",
            "Get-CimInstance Win32_Process -Filter \"Name = 'bmxt.exe'\" | ForEach-Object { '{0}\t{1}' -f $_.ProcessId, $_.CommandLine }",
        ])
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .output();
    if let Ok(output) = output {
        if output.status.success() {
            let text = String::from_utf8_lossy(&output.stdout);
            let mut out = Vec::new();
            for line in text.lines() {
                let trimmed = line.trim();
                if trimmed.is_empty() {
                    continue;
                }
                let Some((pid_str, cmd)) = trimmed.split_once('\t') else {
                    continue;
                };
                let Ok(pid) = pid_str.trim().parse::<u32>() else {
                    continue;
                };
                let cmd = cmd.trim();
                if cmd.is_empty() {
                    out.push((pid, vec!["bmxt.exe".to_string()]));
                    continue;
                }
                let argv: Vec<String> = cmd
                    .split_whitespace()
                    .map(|s| s.to_string())
                    .collect();
                if argv.is_empty() || !argv0_is_bmxt(&argv[0]) {
                    continue;
                }
                out.push((pid, argv));
            }
            if !out.is_empty() {
                return out;
            }
        }
    }
    windows_list_bmxt_by_image_name()
}

#[cfg(windows)]
fn windows_list_bmxt_by_image_name() -> Vec<(u32, Vec<String>)> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::System::Diagnostics::ToolHelp::{
        CreateToolhelp32Snapshot, Process32FirstW, Process32NextW, PROCESSENTRY32W,
        TH32CS_SNAPPROCESS,
    };

    let mut out = Vec::new();
    unsafe {
        let snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
        if snap == INVALID_HANDLE_VALUE {
            return out;
        }
        let mut entry = std::mem::zeroed::<PROCESSENTRY32W>();
        entry.dwSize = std::mem::size_of::<PROCESSENTRY32W>() as u32;
        if Process32FirstW(snap, &mut entry) != 0 {
            loop {
                let name = String::from_utf16_lossy(
                    &entry.szExeFile[..entry
                        .szExeFile
                        .iter()
                        .position(|&c| c == 0)
                        .unwrap_or(entry.szExeFile.len())],
                );
                if is_bmxt_executable_name(&name) {
                    out.push((entry.th32ProcessID, vec![name]));
                }
                if Process32NextW(snap, &mut entry) == 0 {
                    break;
                }
            }
        }
        CloseHandle(snap);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parse_list_and_close() {
        assert_eq!(
            parse_action(&["-list".into()]).unwrap(),
            SystemAction::List
        );
        assert_eq!(
            parse_action(&["close".into(), "42".into()]).unwrap(),
            SystemAction::Close { pid: 42 }
        );
        assert!(parse_action(&[]).is_err());
        assert!(parse_action(&["-close".into()]).is_err());
        assert!(parse_action(&["-close".into(), "nope".into()]).is_err());
        assert!(parse_action(&["-list".into(), "extra".into()]).is_err());
    }

    #[test]
    fn classify_roles_from_argv() {
        assert_eq!(
            classify_bmxt_role(&["bmxt".into(), "daemon".into(), "run".into()]),
            "daemon"
        );
        assert_eq!(
            classify_bmxt_role(&["/tmp/bmxt".into(), "mcp".into()]),
            "mcp"
        );
        assert_eq!(
            classify_bmxt_role(&["bmxt.exe".into(), "exec".into(), "--".into()]),
            "exec"
        );
        assert_eq!(
            classify_bmxt_role(&["bmxt".into(), "system".into(), "-list".into()]),
            "system-ctl"
        );
        assert_eq!(classify_bmxt_role(&["bmxt".into()]), "repl");
        assert!(argv0_is_bmxt("/home/jun/dev/bmxt/target/debug/bmxt"));
        assert!(!argv0_is_bmxt("/home/jun/dev/bmxt/bmxt.code-workspace"));
    }
}
