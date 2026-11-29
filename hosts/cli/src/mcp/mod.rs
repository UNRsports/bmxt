//! EN: MCP stdio facade over resident `POST /v1/exec` (tools → BMXt grammar lines).
//! JA: 常駐 `POST /v1/exec` 上の MCP stdio ファサード（tools → BMXt 文法行）。
//!
//! Process stdout is reserved for MCP JSON-RPC. Diagnostics go to stderr only.

use bmxt_core::command_output::CommandOutput;
use rmcp::handler::server::wrapper::Parameters;
use rmcp::model::{CallToolResult, ContentBlock};
use rmcp::schemars;
use rmcp::tool;
use rmcp::tool_handler;
use rmcp::tool_router;
use rmcp::{ErrorData as McpError, ServerHandler, ServiceExt};
use schemars::JsonSchema;
use serde::Deserialize;

use crate::exec_client::{post_exec_line, validate_exec_line};

/**
 * EN: Run MCP stdio server until the client disconnects (EOF / cancel).
 * JA: クライアント切断（EOF / cancel）まで MCP stdio サーバを動かす。
 *
 * Must not write non-MCP bytes to stdout.
 */
pub async fn run_mcp_stdio() -> anyhow::Result<()> {
    let server = BmxtMcpServer::new();
    let running = server.serve(rmcp::transport::stdio()).await?;
    let _quit = running.waiting().await?;
    Ok(())
}

#[derive(Clone)]
struct BmxtMcpServer {
    // EN: Held for `#[tool_router]` / `#[tool_handler]` wiring (read via generated code).
    #[allow(dead_code)]
    tool_router: rmcp::handler::server::router::tool::ToolRouter<Self>,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct RunParams {
    /// EN: One BMXt grammar line (same as `bmxt exec -- '<line>'`). Max 200_000 UTF-8 bytes.
    /// JA: BMXt 文法 1 行（`bmxt exec -- '<line>'` と同じ）。最大 200_000 UTF-8 バイト。
    line: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct HelpParams {}

#[tool_router]
impl BmxtMcpServer {
    fn new() -> Self {
        Self {
            tool_router: Self::tool_router(),
        }
    }

    /**
     * EN: Run one NonInteractive BMXt grammar line via the resident door.
     * JA: 常駐 door 経由で NonInteractive の BMXt 文法行を 1 本実行する。
     */
    #[tool(
        name = "bmxt_run",
        description = "Run one BMXt grammar line against the resident bmxt door (POST /v1/exec). Requires a resident `bmxt` / `bmxt repl` with Family joined and the loopback listener on 127.0.0.1:17653. NonInteractive: no `| browse`, handshake ask, or TUI. Returns stdout, stderr, and exitStatus (0/1/2/127)."
    )]
    async fn bmxt_run(
        &self,
        Parameters(params): Parameters<RunParams>,
    ) -> Result<CallToolResult, McpError> {
        let line = match validate_exec_line(&params.line) {
            Ok(line) => line,
            Err(err) => {
                return Ok(CallToolResult::error(vec![ContentBlock::text(err.to_string())]));
            }
        };
        Ok(map_exec_result(post_exec_line(&line).await))
    }

    /**
     * EN: Local `help` grammar via the resident door (peer not required once door is up).
     * JA: 常駐 door 経由のローカル `help`（door 起動後は peer 不要）。
     */
    #[tool(
        name = "bmxt_help",
        description = "Run BMXt `help` via the resident door (same as bmxt_run with line \"help\"). Useful to discover NonInteractive grammar. Requires resident bmxt listening on 127.0.0.1:17653."
    )]
    async fn bmxt_help(
        &self,
        Parameters(_params): Parameters<HelpParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(map_exec_result(post_exec_line("help").await))
    }
}

#[tool_handler(
    name = "bmxt",
    version = "0.2.0",
    instructions = "BMXt MCP facade. A human must keep one resident `bmxt` / `bmxt repl` running (Family joined, door on 127.0.0.1:17653). This process is an MCP stdio client of that door — never start a second resident. Prefer bmxt_run with a full quoted grammar line (e.g. tab -list --peers). Interactive features (| browse, TUI, handshake ask) are refused."
)]
impl ServerHandler for BmxtMcpServer {}

fn map_exec_result(result: anyhow::Result<CommandOutput>) -> CallToolResult {
    match result {
        Ok(output) => {
            let text = format_command_output(&output);
            if output.exit_status == 0 {
                CallToolResult::success(vec![ContentBlock::text(text)])
            } else {
                CallToolResult::error(vec![ContentBlock::text(text)])
            }
        }
        Err(err) => {
            let missing = crate::msgs::t_cli("cmd.cli.exec.residentMissing", &[]);
            CallToolResult::error(vec![ContentBlock::text(format!(
                "{missing}\nerror: {err:#}"
            ))])
        }
    }
}

fn format_command_output(output: &CommandOutput) -> String {
    let mut parts: Vec<String> = Vec::new();
    parts.push(format!("exitStatus: {}", output.exit_status));
    parts.push("--- stdout ---".to_string());
    if output.stdout.is_empty() {
        parts.push("(empty)".to_string());
    } else {
        parts.extend(output.stdout.iter().cloned());
    }
    parts.push("--- stderr ---".to_string());
    if output.stderr.is_empty() {
        parts.push("(empty)".to_string());
    } else {
        parts.extend(output.stderr.iter().cloned());
    }
    parts.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_includes_channels_and_exit() {
        let text = format_command_output(&CommandOutput {
            stdout: vec!["ok".into()],
            stderr: vec!["warn".into()],
            exit_status: 0,
        });
        assert!(text.contains("exitStatus: 0"));
        assert!(text.contains("ok"));
        assert!(text.contains("warn"));
    }

    #[test]
    fn map_nonzero_exit_is_tool_error() {
        let result = map_exec_result(Ok(CommandOutput {
            stdout: vec![],
            stderr: vec!["usage".into()],
            exit_status: 2,
        }));
        assert_eq!(result.is_error, Some(true));
    }

    #[test]
    fn map_zero_exit_is_success() {
        let result = map_exec_result(Ok(CommandOutput {
            stdout: vec!["hi".into()],
            stderr: vec![],
            exit_status: 0,
        }));
        assert_ne!(result.is_error, Some(true));
    }
}
