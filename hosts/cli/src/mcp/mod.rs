//! EN: MCP stdio facade over resident `POST /v1/exec` (tools → BMXt grammar lines).
//! JA: 常駐 `POST /v1/exec` 上の MCP stdio ファサード（tools → BMXt 文法行）。
//!
//! Process stdout is reserved for MCP JSON-RPC. Diagnostics go to stderr only.

mod grammar;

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
    /// One BMXt grammar line (same as `bmxt exec -- '<line>'`). Max 200_000 UTF-8 bytes.
    line: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct EmptyParams {}

#[derive(Debug, Deserialize, JsonSchema)]
struct TabListParams {
    /// When true, append `--peers`.
    #[serde(default)]
    peers: bool,
    /// Optional peer device id (`--device <id>`).
    #[serde(default)]
    device: Option<String>,
    /// When true, append `-url`.
    #[serde(default)]
    url: bool,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct ListQueryParams {
    #[serde(default)]
    peers: bool,
    #[serde(default)]
    device: Option<String>,
    /// Optional single query token (no whitespace).
    #[serde(default)]
    query: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct SearchListParams {
    #[serde(default)]
    query: Option<String>,
    #[serde(default)]
    peers: bool,
    #[serde(default)]
    device: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct DomListParams {
    device: String,
    tab: u32,
    #[serde(default)]
    viewport: bool,
    #[serde(default)]
    html: bool,
    #[serde(default)]
    react: bool,
    /// EN: Scroll + re-capture until DOM fingerprint stable (lazy-load observe).
    #[serde(default)]
    scroll_scan: bool,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct TabActivateParams {
    tab_id: String,
    #[serde(default)]
    device: Option<String>,
    #[serde(default)]
    focus: bool,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct TabShotParams {
    device: String,
    tab: u32,
    /// JPEG quality 0..=100 (omit for default 60).
    #[serde(default)]
    quality: Option<u32>,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct TabSendParams {
    device: String,
    url: String,
    /// Optional tab group name (single token, no whitespace).
    #[serde(default)]
    group: Option<String>,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct OpenUrlParams {
    url: String,
}

#[derive(Debug, Deserialize, JsonSchema)]
struct BookmarkSendParams {
    device: String,
    url: String,
    /// One of: open, save, both.
    mode: String,
}

#[tool_router]
impl BmxtMcpServer {
    fn new() -> Self {
        Self {
            tool_router: Self::tool_router(),
        }
    }

    #[tool(
        name = "bmxt_run",
        description = "Run one BMXt grammar line against the resident door (POST /v1/exec). Escape hatch for pipes/compounds, spaced args, and discrete nav (`nav -click|-move|-type --tab … --path …`). Prefer typed tools when possible. NonInteractive: no `| browse`, handshake ask, or TUI. Do NOT use a bare Google Search SERP URL (`google.*/search?q=…`); for Google queries use dom_list → `nav -type` → `nav -click` instead. Returns stdout, stderr, exitStatus (0/1/2/127)."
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

    #[tool(
        name = "bmxt_help",
        description = "Run BMXt `help` via the resident door. Discover NonInteractive grammar. Requires resident on 127.0.0.1:17653."
    )]
    async fn bmxt_help(
        &self,
        Parameters(_params): Parameters<EmptyParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_line_str("help").await)
    }

    #[tool(
        name = "sync_status",
        description = "Read-only: `sync -status` — Family / connection status on the resident CLI."
    )]
    async fn sync_status(
        &self,
        Parameters(_params): Parameters<EmptyParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_line_str(&grammar::line_sync_status()).await)
    }

    #[tool(
        name = "sync_members",
        description = "Read-only: `sync -members` — list Family members known to the resident."
    )]
    async fn sync_members(
        &self,
        Parameters(_params): Parameters<EmptyParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_line_str(&grammar::line_sync_members()).await)
    }

    #[tool(
        name = "setting_list",
        description = "Read-only: `setting -list` — CLI UI settings scalars (locale, etc.)."
    )]
    async fn setting_list(
        &self,
        Parameters(_params): Parameters<EmptyParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_line_str(&grammar::line_setting_list()).await)
    }

    #[tool(
        name = "tab_list",
        description = "Read-only: `tab -list` with optional peers/device/url flags. Lists tabs via connected browser peers."
    )]
    async fn tab_list(
        &self,
        Parameters(params): Parameters<TabListParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_tab_list(
            params.peers,
            params.device.as_deref(),
            params.url,
        ))
        .await)
    }

    #[tool(
        name = "bookmark_list",
        description = "Read-only: `bookmark -list` with optional peers/device/query. Flat peer bookmark hits."
    )]
    async fn bookmark_list(
        &self,
        Parameters(params): Parameters<ListQueryParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_bookmark_list(
            params.peers,
            params.device.as_deref(),
            params.query.as_deref(),
        ))
        .await)
    }

    #[tool(
        name = "history_list",
        description = "Read-only: `history -list` with optional peers/device/query. Flat peer history hits."
    )]
    async fn history_list(
        &self,
        Parameters(params): Parameters<ListQueryParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_history_list(
            params.peers,
            params.device.as_deref(),
            params.query.as_deref(),
        ))
        .await)
    }

    #[tool(
        name = "search_list",
        description = "Read-only: `search -list` with optional query/peers/device."
    )]
    async fn search_list(
        &self,
        Parameters(params): Parameters<SearchListParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_search_list(
            params.query.as_deref(),
            params.peers,
            params.device.as_deref(),
        ))
        .await)
    }

    #[tool(
        name = "dom_list",
        description = "Read-only shared grammar: `dom -list --device <id> --tab <n>` with optional --viewport / --html / --react / --scroll-scan (lazy-load observe). Requires connected peer. Use this first to acquire element paths before `bmxt_run` `nav -type` / `nav -click` (required for Google Search: find the search box path, do not open SERP URLs)."
    )]
    async fn dom_list(
        &self,
        Parameters(params): Parameters<DomListParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_dom_list(
            &params.device,
            params.tab,
            params.viewport,
            params.html,
            params.react,
            params.scroll_scan,
        ))
        .await)
    }

    #[tool(
        name = "tab_activate",
        description = "Mutating: `tab -activate <tabId> [--device <id>] [--focus]`. Activates a tab on a peer browser."
    )]
    async fn tab_activate(
        &self,
        Parameters(params): Parameters<TabActivateParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_tab_activate(
            &params.tab_id,
            params.device.as_deref(),
            params.focus,
        ))
        .await)
    }

    #[tool(
        name = "tab_shot",
        description = "Read-only DOM schematic JPEG: `tab -shot --device <id> --tab <n> [--quality 0-100]`. Injects a view-map of viewport interactive elements (no captureVisibleTab). Returns image ContentBlock + meta text with `tab-shot-target:` lines (index, path, kind, href, label, box). Use those paths with bmxt_run nav -click|-type; optional dom_list for fuller inventory/scroll_scan. Requires a connected peer with tab_capture feature."
    )]
    async fn tab_shot(
        &self,
        Parameters(params): Parameters<TabShotParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_tab_shot_assembled(grammar::line_tab_shot(
            &params.device,
            params.tab,
            params.quality,
        ))
        .await)
    }

    #[tool(
        name = "tab_send",
        description = "Mutating: `tab -send <device> <url> [--group <name>]`. Open URL on a destination peer. Tokens must not contain whitespace; use bmxt_run for complex payloads. Forbidden for Google Search SERP URLs (`google.*/search?q=…`); open homepage only if needed, then dom_list → nav -type → nav -click."
    )]
    async fn tab_send(
        &self,
        Parameters(params): Parameters<TabSendParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_tab_send(
            &params.device,
            &params.url,
            params.group.as_deref(),
        ))
        .await)
    }

    #[tool(
        name = "open_url",
        description = "Mutating: bare `http(s)://…` grammar line (open via resident peer rules). Forbidden for Google Search: do not open `google.*/search?q=…` (or equivalent SERP deep links). For Google queries: reuse/activate a Google tab (or open only `https://www.google.com/`), then dom_list → bmxt_run `nav -type --tab … --path … --text …` → `nav -click` on submit."
    )]
    async fn open_url(
        &self,
        Parameters(params): Parameters<OpenUrlParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_open_url(&params.url)).await)
    }

    #[tool(
        name = "bookmark_send",
        description = "Mutating: `bookmark -send <device> --open|--save|--both <url>`. mode must be open, save, or both. Do not `--open` Google Search SERP URLs (`google.*/search?q=…`); for Google queries use dom_list → nav -type → nav -click."
    )]
    async fn bookmark_send(
        &self,
        Parameters(params): Parameters<BookmarkSendParams>,
    ) -> Result<CallToolResult, McpError> {
        Ok(run_assembled(grammar::line_bookmark_send(
            &params.device,
            &params.url,
            &params.mode,
        ))
        .await)
    }
}

#[tool_handler(
    name = "bmxt",
    version = "0.3.0",
    instructions = "BMXt MCP facade over resident POST /v1/exec. Keep one human-started resident `bmxt` / `bmxt repl` (Family joined, door 127.0.0.1:17653). This process is a client only — never start a second resident. Prefer typed tools (tab_list, tab_shot, sync_status, tab_send, …). Use bmxt_run for pipes, compounds, spaced args, and discrete nav. Visual loop: tab_shot (DOM schematic + tab-shot-target paths) → nav -click|-type with those paths → optional re-tab_shot; use dom_list when you need fuller inventory or scroll_scan. NonInteractive: no | browse, TUI, or handshake ask. Google Search soft rule: never open SERP URLs (`google.*/search?q=…`) via open_url, tab_send, bookmark_send --open, or bmxt_run bare URLs. Instead: activate/reuse a Google tab (homepage `https://www.google.com/` only if no tab exists) → tab_shot or dom_list for the search-box path → bmxt_run `nav -type --tab <id> --path <dotted> --text <query>` → bmxt_run `nav -click` on the submit control."
)]
impl ServerHandler for BmxtMcpServer {}

async fn run_assembled(assembled: Result<String, String>) -> CallToolResult {
    match assembled {
        Ok(line) => run_line_str(&line).await,
        Err(err) => CallToolResult::error(vec![ContentBlock::text(err)]),
    }
}

async fn run_tab_shot_assembled(assembled: Result<String, String>) -> CallToolResult {
    match assembled {
        Ok(line) => match validate_exec_line(&line) {
            Ok(line) => map_tab_shot_result(post_exec_line(&line).await),
            Err(err) => CallToolResult::error(vec![ContentBlock::text(err.to_string())]),
        },
        Err(err) => CallToolResult::error(vec![ContentBlock::text(err)]),
    }
}

async fn run_line_str(line: &str) -> CallToolResult {
    match validate_exec_line(line) {
        Ok(line) => map_exec_result(post_exec_line(&line).await),
        Err(err) => CallToolResult::error(vec![ContentBlock::text(err.to_string())]),
    }
}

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

/**
 * EN: Promote `tab-shot-data:` stdout into an image ContentBlock; keep meta as text.
 * JA: stdout の `tab-shot-data:` を image ContentBlock にし、meta は text に残す。
 */
fn map_tab_shot_result(result: anyhow::Result<CommandOutput>) -> CallToolResult {
    match result {
        Ok(output) => {
            if output.exit_status != 0 {
                return CallToolResult::error(vec![ContentBlock::text(format_command_output(
                    &output,
                ))]);
            }
            let mut meta_lines: Vec<String> = Vec::new();
            let mut image_data: Option<String> = None;
            let mut mime = "image/jpeg".to_string();
            for line in &output.stdout {
                if let Some(rest) = line.strip_prefix("tab-shot-data:") {
                    image_data = Some(rest.to_string());
                    continue;
                }
                if let Some(rest) = line.strip_prefix("tab-shot: ok ") {
                    meta_lines.push(format!("tab-shot: ok {rest}"));
                    for part in rest.split_whitespace() {
                        if let Some(m) = part.strip_prefix("mime=") {
                            if !m.is_empty() {
                                mime = m.to_string();
                            }
                        }
                    }
                    continue;
                }
                meta_lines.push(line.clone());
            }
            for line in &output.stderr {
                meta_lines.push(format!("stderr: {line}"));
            }
            let Some(data) = image_data else {
                return CallToolResult::error(vec![ContentBlock::text(format!(
                    "tab_shot: missing tab-shot-data in stdout\n{}",
                    format_command_output(&output)
                ))]);
            };
            if data.is_empty() {
                return CallToolResult::error(vec![ContentBlock::text(
                    "tab_shot: empty image payload".to_string(),
                )]);
            }
            let mut blocks = Vec::new();
            if !meta_lines.is_empty() {
                blocks.push(ContentBlock::text(meta_lines.join("\n")));
            }
            blocks.push(ContentBlock::image(data, mime));
            CallToolResult::success(blocks)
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
        // EN: Truncate huge base64 on generic formatters (humans / bmxt_run).
        // JA: 汎用整形では巨大 base64 を切り詰める（人間 / bmxt_run 向け）。
        for line in &output.stdout {
            if let Some(rest) = line.strip_prefix("tab-shot-data:") {
                let preview: String = rest.chars().take(64).collect();
                parts.push(format!(
                    "tab-shot-data:{preview}… ({} chars; use tab_shot tool for image)",
                    rest.len()
                ));
            } else {
                parts.push(line.clone());
            }
        }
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
