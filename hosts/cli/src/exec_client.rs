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

const EXEC_TIMEOUT: Duration = Duration::from_secs(120);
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

const EXEC_POLICY_READ_ONLY: &str = "read_only";
/// EN: Harmless line used to confirm the resident enforces `readOnly` before real work.
const READ_ONLY_PROBE_LINE: &str = "help";

/// EN: Set once the current resident proved it echoes `read_only`; cleared on any failure.
static READ_ONLY_VERIFIED: AtomicBool = AtomicBool::new(false);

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
 */
pub async fn post_exec_line(line: &str, read_only: bool) -> Result<CommandOutput> {
    if !read_only {
        let (output, _policy) = post_exec_raw(line, false).await?;
        return Ok(output);
    }
    // EN: An older resident ignores `readOnly` and would run the line, so prove support with a
    //     harmless probe before sending real work.
    // JA: 古い常駐は `readOnly` を無視して実行してしまうため、本命の前に無害な行で対応を確かめる。
    if !READ_ONLY_VERIFIED.load(Ordering::SeqCst) {
        let probe = post_exec_raw(READ_ONLY_PROBE_LINE, true).await;
        match probe {
            Ok((_, policy)) if is_read_only_policy(policy.as_deref()) => {
                READ_ONLY_VERIFIED.store(true, Ordering::SeqCst);
            }
            Ok(_) => return Err(resident_without_read_only()),
            Err(err) => return Err(err),
        }
    }
    match post_exec_raw(line, true).await {
        Ok((output, policy)) => {
            if is_read_only_policy(policy.as_deref()) {
                Ok(output)
            } else {
                READ_ONLY_VERIFIED.store(false, Ordering::SeqCst);
                Err(resident_without_read_only())
            }
        }
        Err(err) => {
            READ_ONLY_VERIFIED.store(false, Ordering::SeqCst);
            Err(err)
        }
    }
}

fn is_read_only_policy(policy: Option<&str>) -> bool {
    policy == Some(EXEC_POLICY_READ_ONLY)
}

fn resident_without_read_only() -> anyhow::Error {
    anyhow::Error::new(DoorRejected {
        message: t_cli("cmd.cli.exec.residentNoReadOnly", &[]),
    })
}

async fn post_exec_raw(line: &str, read_only: bool) -> Result<(CommandOutput, Option<String>)> {
    let url = format!("http://127.0.0.1:{DOOR_PORT}/v1/exec");
    let body = serde_json::json!({ "line": line, "readOnly": read_only });
    reqwest_like_post(&url, &body).await
}

/**
 * EN: Call resident `/v1/exec`, print channels, return process exit code.
 * JA: 常駐 `/v1/exec` を呼び、チャネルを印刷してプロセス exit を返す。
 */
pub async fn run_exec(line: &str) -> Result<ExitCode> {
    match post_exec_line(line, false).await {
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
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    let payload = serde_json::to_vec(body)?;
    let mut stream = tokio::time::timeout(EXEC_TIMEOUT, TcpStream::connect("127.0.0.1:17653"))
        .await
        .map_err(|_| anyhow!("connect timeout to resident door"))?
        .context("connect to resident door")?;

    let authorization = crate::door_auth::authorization_header_line();
    let request = format!(
        "POST /v1/exec HTTP/1.1\r\nHost: 127.0.0.1:{DOOR_PORT}\r\n{authorization}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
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

    let text = String::from_utf8_lossy(&raw);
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
    fn read_only_policy_requires_exact_echo() {
        assert!(is_read_only_policy(Some("read_only")));
        assert!(!is_read_only_policy(Some("full")));
        assert!(!is_read_only_policy(None));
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
}
