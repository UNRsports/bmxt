//! EN: `bmxt exec` client — POST /v1/exec on the resident door, emit OS FDs + exit.
//! JA: `bmxt exec` クライアント。常駐 door へ POST /v1/exec し OS FD と exit を出す。

use std::io::{self, Read};
use std::process::ExitCode;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use bmxt_core::command_output::CommandOutput;
use bmxt_core::ir::EXIT_FAILURE;
use serde::Deserialize;

use crate::door::DOOR_PORT;
use crate::msgs::t_cli;
use crate::security;
use crate::security::exec_policy::door_policy_echo;

/// EN: Longer than a held change can take: hold TTL (60 s) + picker pause (300 s) + reply margin.
const EXEC_TIMEOUT: Duration = Duration::from_secs(420);
/// EN: Max grammar line UTF-8 bytes (CONTRACT §14). Shared with MCP facade.
pub const MAX_LINE_BYTES: usize = 200_000;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct ExecResponseBody {
    stdout: Vec<String>,
    stderr: Vec<String>,
    exit_status: i32,
    /// EN: Echoed by residents that understand `readOnly`; absent on older builds.
    #[serde(default)]
    policy: Option<String>,
}

/// EN: Harmless line used to confirm the resident enforces the §35 door policy before real work.
const POLICY_PROBE_LINE: &str = "help";

/// EN: Set once the current resident proved it echoes the expected policy; cleared on any failure.
static READ_ONLY_VERIFIED: AtomicBool = AtomicBool::new(false);
static PEER_ONLY_VERIFIED: AtomicBool = AtomicBool::new(false);

fn verified_flag(read_only: bool) -> &'static AtomicBool {
    if read_only {
        &READ_ONLY_VERIFIED
    } else {
        &PEER_ONLY_VERIFIED
    }
}

/**
 * EN: Resolve the grammar line from `--` argv or a single stdin line.
 * JA: `--` 引数または stdin 1 行から文法行を解決する。
 */
pub fn resolve_exec_line(args: &[String]) -> Result<String> {
    if !args.is_empty() {
        let joined = args.join(" ");
        return validate_exec_line(joined.trim());
    }
    let mut buf = String::new();
    io::stdin()
        .read_to_string(&mut buf)
        .context("read stdin for bmxt exec")?;
    let line = buf.lines().next().unwrap_or("").trim();
    validate_exec_line(line)
}

/**
 * EN: Validate a grammar line for `/v1/exec` / MCP `bmxt_run` (non-empty, size cap).
 * JA: `/v1/exec` / MCP `bmxt_run` 向け文法行の検証（空禁止・サイズ上限）。
 */
pub fn validate_exec_line(line: &str) -> Result<String> {
    let trimmed = line.trim();
    if trimmed.is_empty() {
        return Err(anyhow!(t_cli("cmd.cli.exec.emptyLine", &[])));
    }
    if trimmed.len() > MAX_LINE_BYTES {
        return Err(anyhow!(t_cli("cmd.cli.exec.lineTooLong", &[])));
    }
    Ok(trimmed.to_string())
}

/**
 * EN: Call resident `/v1/exec` and return the completion buffer (no FD emission).
 * JA: 常駐 `/v1/exec` を呼び完了バッファを返す（FD 出力なし）。
 *
 * Used by `bmxt exec` (then print + exit) and `bmxt mcp` (map to tool result).
 * Does not write to process stdout — safe for MCP stdio servers.
 * `reason` is shown (as untrusted text) on the receiving browser's approval prompt.
 */
pub async fn post_exec_line(
    line: &str,
    read_only: bool,
    reason: Option<&str>,
) -> Result<CommandOutput> {
    // EN: An older resident ignores `readOnly` / runs local-scope writes from the door, so prove
    //     it echoes the expected policy with a harmless probe before sending real work.
    // JA: 古い常駐は `readOnly` や door からの local 書き換えを素通しするため、本命の前に
    //     無害な行で期待どおりの policy を返すか確かめる。
    let flag = verified_flag(read_only);
    if !flag.load(Ordering::SeqCst) {
        let probe = post_exec_raw(POLICY_PROBE_LINE, read_only, None).await;
        match probe {
            Ok((_, policy)) if is_expected_policy(read_only, policy.as_deref()) => {
                flag.store(true, Ordering::SeqCst);
            }
            Ok(_) => return Err(resident_outdated()),
            Err(err) => return Err(err),
        }
    }
    match post_exec_raw(line, read_only, reason).await {
        Ok((output, policy)) => {
            if is_expected_policy(read_only, policy.as_deref()) {
                Ok(output)
            } else {
                flag.store(false, Ordering::SeqCst);
                Err(resident_outdated())
            }
        }
        Err(err) => {
            flag.store(false, Ordering::SeqCst);
            Err(err)
        }
    }
}

fn is_expected_policy(read_only: bool, policy: Option<&str>) -> bool {
    policy == Some(door_policy_echo(read_only))
}

fn resident_outdated() -> anyhow::Error {
    anyhow::Error::new(DoorRejected {
        message: t_cli("cmd.cli.exec.residentNoReadOnly", &[]),
    })
}

async fn post_exec_raw(
    line: &str,
    read_only: bool,
    reason: Option<&str>,
) -> Result<(CommandOutput, Option<String>)> {
    let url = format!("http://127.0.0.1:{DOOR_PORT}/v1/exec");
    let body = match reason {
        Some(text) => serde_json::json!({ "line": line, "readOnly": read_only, "reason": text }),
        None => serde_json::json!({ "line": line, "readOnly": read_only }),
    };
    reqwest_like_post(&url, &body).await
}

/**
 * EN: Call resident `/v1/exec`, print channels, return process exit code.
 * JA: 常駐 `/v1/exec` を呼び、チャネルを印刷してプロセス exit を返す。
 */
pub async fn run_exec(line: &str) -> Result<ExitCode> {
    match post_exec_line(line, false, None).await {
        Ok(output) => {
            emit_command_output(&output);
            Ok(exit_code_from_status(output.exit_status))
        }
        Err(err) => {
            eprintln!("{}", exec_failure_text(&err));
            Ok(ExitCode::from(EXIT_FAILURE as u8))
        }
    }
}

/**
 * EN: The resident door answered but refused the request (401 / 403) — it is running.
 * JA: 常駐 door は応答したがリクエストを拒否した（401 / 403）。常駐は動いている。
 */
#[derive(Debug)]
pub struct DoorRejected {
    message: String,
}

impl std::fmt::Display for DoorRejected {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for DoorRejected {}

/**
 * EN: User-facing text for a failed `/v1/exec` call. "Resident missing" only when the door
 *     did not refuse the request itself.
 * JA: `/v1/exec` 失敗時の表示文。door 自身が拒否した場合は「常駐なし」の案内を出さない。
 */
pub fn exec_failure_text(err: &anyhow::Error) -> String {
    if err.downcast_ref::<DoorRejected>().is_some() {
        return format!("error: {err:#}");
    }
    let missing = t_cli("cmd.cli.exec.residentMissing", &[]);
    format!("{missing}\nerror: {err:#}")
}

fn emit_command_output(output: &CommandOutput) {
    for line in &output.stdout {
        println!("{line}");
    }
    for line in &output.stderr {
        eprintln!("{line}");
    }
}

fn exit_code_from_status(status: i32) -> ExitCode {
    if (0..=255).contains(&status) {
        ExitCode::from(status as u8)
    } else {
        ExitCode::from(EXIT_FAILURE as u8)
    }
}

/**
 * EN: Minimal HTTP/1.1 JSON POST without adding reqwest (loopback only).
 * JA: reqwest を増やさず loopback 向け最小 HTTP/1.1 JSON POST。
 */
async fn reqwest_like_post(
    _url: &str,
    body: &serde_json::Value,
) -> Result<(CommandOutput, Option<String>)> {
    post_exec_at(&format!("127.0.0.1:{DOOR_PORT}"), body).await
}

/** EN: POST one exec request to `addr`. Production uses the fixed door; tests point this at a fake door. */
async fn post_exec_at(
    addr: &str,
    body: &serde_json::Value,
) -> Result<(CommandOutput, Option<String>)> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    let payload = serde_json::to_vec(body)?;
    let mut stream = tokio::time::timeout(EXEC_TIMEOUT, TcpStream::connect(addr))
        .await
        .map_err(|_| anyhow!("connect timeout to resident door"))?
        .context("connect to resident door")?;

    let authorization = security::door_auth::authorization_header_line();
    let request = format!(
        "POST /v1/exec HTTP/1.1\r\nHost: {addr}\r\n{authorization}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    stream.write_all(request.as_bytes()).await?;
    stream.write_all(&payload).await?;
    stream.flush().await?;

    let mut raw = Vec::new();
    tokio::time::timeout(EXEC_TIMEOUT, stream.read_to_end(&mut raw))
        .await
        .map_err(|_| anyhow!("read timeout from resident door"))?
        .context("read exec response")?;

    parse_exec_http(&raw)
}

/** EN: Turn a resident HTTP reply into command output, or the error the caller should show. */
fn parse_exec_http(raw: &[u8]) -> Result<(CommandOutput, Option<String>)> {
    let text = String::from_utf8_lossy(raw);
    let Some((_, header_body)) = text.split_once("\r\n\r\n") else {
        return Err(anyhow!("invalid HTTP response from resident"));
    };
    let status_line = text.lines().next().unwrap_or("");
    if !status_line.contains(" 200 ") && !status_line.ends_with(" 200") {
        // EN: Still try to parse JSON error body for stderr-friendly message.
        let mut message = format!("resident exec HTTP {status_line}");
        if let Ok(err_body) = serde_json::from_str::<serde_json::Value>(header_body.trim()) {
            if let Some(msg) = err_body.get("error").and_then(|v| v.as_str()) {
                message = msg.to_string();
            }
        }
        let status_code = status_line.split_whitespace().nth(1).unwrap_or("");
        if status_code == "401" || status_code == "403" {
            return Err(anyhow::Error::new(DoorRejected { message }));
        }
        return Err(anyhow!("{message}"));
    }
    let parsed: ExecResponseBody =
        serde_json::from_str(header_body.trim()).context("parse exec JSON response")?;
    Ok((
        CommandOutput {
            stdout: parsed.stdout,
            stderr: parsed.stderr,
            exit_status: parsed.exit_status,
        },
        parsed.policy,
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn resolve_joins_argv() {
        let line = resolve_exec_line(&["tab".into(), "-list".into()]).unwrap();
        assert_eq!(line, "tab -list");
    }

    #[test]
    fn failure_text_skips_resident_missing_when_door_refused() {
        let rejected = anyhow::Error::new(DoorRejected {
            message: "token required".into(),
        });
        assert_eq!(exec_failure_text(&rejected), "error: token required");

        let unreachable = anyhow!("connect to resident door");
        let missing = t_cli("cmd.cli.exec.residentMissing", &[]);
        assert_eq!(
            exec_failure_text(&unreachable),
            format!("{missing}\nerror: connect to resident door")
        );
    }

    #[test]
    fn resolve_rejects_blank_argv() {
        assert!(resolve_exec_line(&["".into(), "  ".into()]).is_err());
    }

    #[test]
    fn policy_requires_exact_echo() {
        assert!(is_expected_policy(true, Some("read_only")));
        assert!(!is_expected_policy(true, Some("full")));
        assert!(!is_expected_policy(true, None));
        assert!(is_expected_policy(false, Some("peer_only")));
        assert!(!is_expected_policy(false, Some("full")));
        assert!(!is_expected_policy(false, Some("read_only")));
        assert!(!is_expected_policy(false, None));
    }

    #[test]
    fn response_without_policy_parses_as_none() {
        let body: ExecResponseBody =
            serde_json::from_str(r#"{"stdout":[],"stderr":[],"exitStatus":0}"#).unwrap();
        assert!(body.policy.is_none());
    }

    #[test]
    fn validate_rejects_empty() {
        assert!(validate_exec_line("   ").is_err());
    }

    #[test]
    fn validate_rejects_an_oversized_line() {
        let line = "x".repeat(MAX_LINE_BYTES + 1);
        assert!(validate_exec_line(&line).is_err());
    }

    #[test]
    fn parse_exec_rejects_truncated_and_forbidden() {
        assert!(super::parse_exec_http(b"HTTP/1.1 200 OK\r\n").is_err());
        let denied =
            super::parse_exec_http(b"HTTP/1.1 403 Forbidden\r\n\r\n{\"error\":\"token required\"}")
                .expect_err("forbidden");
        assert_eq!(exec_failure_text(&denied), "error: token required");
        let (output, policy) = super::parse_exec_http(
            b"HTTP/1.1 200 OK\r\n\r\n{\"stdout\":[\"ok\"],\"stderr\":[],\"exitStatus\":0,\"policy\":\"read_only\"}",
        )
        .expect("parsed");
        assert_eq!(output.stdout, vec!["ok".to_string()]);
        assert_eq!(policy.as_deref(), Some("read_only"));
    }

    #[test]
    fn fake_door_exec_round_trip() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime");
        let result = runtime.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
                .await
                .expect("bind");
            let addr = listener.local_addr().expect("addr").to_string();
            tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.expect("accept");
                let mut buf = vec![0u8; 8192];
                let _ = tokio::io::AsyncReadExt::read(&mut socket, &mut buf).await;
                let response = b"HTTP/1.1 200 OK\r\n\r\n{\"stdout\":[\"help\"],\"stderr\":[],\"exitStatus\":0,\"policy\":\"full\"}";
                let _ = tokio::io::AsyncWriteExt::write_all(&mut socket, response).await;
            });
            super::post_exec_at(&addr, &serde_json::json!({"line":"help"})).await
        });
        let (output, policy) = result.expect("exec");
        assert_eq!(output.stdout, vec!["help".to_string()]);
        assert_eq!(policy.as_deref(), Some("full"));
    }

    #[test]
    fn fake_door_exec_maps_refusal() {
        let runtime = tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime");
        let denied = runtime.block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
                .await
                .expect("bind");
            let addr = listener.local_addr().expect("addr").to_string();
            tokio::spawn(async move {
                let (mut socket, _) = listener.accept().await.expect("accept");
                let mut buf = vec![0u8; 8192];
                let _ = tokio::io::AsyncReadExt::read(&mut socket, &mut buf).await;
                let response = b"HTTP/1.1 403 Forbidden\r\n\r\n{\"error\":\"token required\"}";
                let _ = tokio::io::AsyncWriteExt::write_all(&mut socket, response).await;
            });
            super::post_exec_at(&addr, &serde_json::json!({"line":"help"})).await
        });
        let err = denied.expect_err("forbidden");
        assert_eq!(exec_failure_text(&err), "error: token required");
    }
}
