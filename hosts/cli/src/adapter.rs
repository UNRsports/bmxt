//! EN: CliHostAdapter — apply bmxt-core DispatchBundle via Family DataChannel / local CLI.
//! JA: CliHostAdapter。bmxt-core の DispatchBundle を Family DC / ローカル CLI で実行する。

use anyhow::{anyhow, Result};
use bmxt_core::command_output::CommandOutput;
use bmxt_core::compound::{
    plan_compound_line, should_run_after_operator, CompoundPlanResult, ParseSegmentError,
    EXIT_FAILURE, EXIT_MISUSE, EXIT_SUCCESS,
};
use bmxt_core::ir::{DispatchBundle, HostEffect, UiAction};
use bmxt_core::pipe_consumer::{classify_pipe_consumer, PipeConsumerClass};
use bmxt_core::run_line;
use bmxt_sync_wire::{
    BookmarkImportItem, SyncBookmarksOp, SyncNavControlOp, SyncRemoteSearchHit, SyncRemoteTabRow,
    SyncTabsOp,
};

use bmxt_ui_settings::UiSettings;

use crate::bookmark_send_payload::parse_bookmark_send_payload;
use crate::bus::{BusClient, PeerTaggedSearchHit, SearchProgress, SearchProgressPhase};
use crate::command_io::{CommandIo, InteractionMode};
use crate::config::CliConfig;
use crate::connect;
use crate::dom_nav_host;
use crate::handshake;
use crate::msgs::{expand_msgs, resolve_cli_locale, t_cli};
use crate::open_payload::parse_open_payload;
use crate::picker;
use crate::progress;
use crate::security::exec_policy::{refusal_for, refusal_message_key, ExecOrigin, ExecRefusal};
use crate::ui_settings_host;

/** EN: Cap Interactive URL picker rows so ratatui does not freeze on huge history. */
const MAX_URL_PICKER_ROWS: usize = 200;

pub struct CliHostAdapter<'a> {
    pub cfg: &'a mut CliConfig,
    pub client: Option<&'a BusClient>,
    /// EN: Legacy draft slot (cleared on `-set` / `-save` / `-cancel`; no longer used for edits).
    pub setting_draft: &'a mut Option<UiSettings>,
    /// EN: Interactive REPL vs NonInteractive `bmxt exec`.
    pub mode: InteractionMode,
    /// EN: Aggregated stdout/stderr for this `run_line`.
    pub io: CommandIo,
    /// EN: Refuse every `Access::Write` effect / UI action and every pipe consumer (MCP default).
    /// JA: `Access::Write` の effect / UI アクションとパイプ後段をすべて拒否する（MCP 既定）。
    pub read_only: bool,
    /// EN: REPL vs door (`/v1/exec`, MCP). Door refuses local-scope writes (§35 `exec_policy`).
    /// JA: REPL か door か。door からは local の書き換えを拒否する（§35 `exec_policy`）。
    pub origin: ExecOrigin,
}

/// EN: Manifest `kind` of a serializable effect / UI action, for refusal messages.
fn manifest_kind<T: serde::Serialize>(value: &T) -> String {
    serde_json::to_value(value)
        .ok()
        .and_then(|json| {
            json.get("kind")
                .and_then(|kind| kind.as_str().map(str::to_string))
        })
        .unwrap_or_else(|| "?".to_string())
}

pub struct RunOutcome {
    pub exit_status: i32,
    pub prompt_prefix: Option<String>,
    pub new_client: Option<BusClient>,
    pub output: CommandOutput,
}

impl RunOutcome {
    pub fn status(exit_status: i32) -> Self {
        Self {
            exit_status,
            prompt_prefix: None,
            new_client: None,
            output: CommandOutput {
                stdout: Vec::new(),
                stderr: Vec::new(),
                exit_status,
            },
        }
    }

    pub fn with_prefix(exit_status: i32, prefix: Option<String>) -> Self {
        Self {
            exit_status,
            prompt_prefix: prefix,
            new_client: None,
            output: CommandOutput {
                stdout: Vec::new(),
                stderr: Vec::new(),
                exit_status,
            },
        }
    }

    pub fn connected(client: BusClient) -> Self {
        Self {
            exit_status: EXIT_SUCCESS,
            prompt_prefix: None,
            new_client: Some(client),
            output: CommandOutput::success(Vec::new()),
        }
    }

    fn with_io(mut self, io: CommandIo) -> Self {
        self.output = io.into_output(self.exit_status);
        self
    }
}

impl<'a> CliHostAdapter<'a> {
    fn out(&mut self, line: impl Into<String>) {
        self.io.stdout_line(line);
    }

    fn err(&mut self, line: impl Into<String>) {
        self.io.stderr_line(line);
    }

    fn refuse_interactive(&mut self, detail_key: &str) -> RunOutcome {
        self.err(t_cli(detail_key, &[]));
        RunOutcome::status(EXIT_MISUSE)
    }

    fn refuse_read_only(&mut self, kind: &str) -> RunOutcome {
        self.refuse_policy(ExecRefusal::ReadOnly, kind)
    }

    fn refuse_policy(&mut self, refusal: ExecRefusal, kind: &str) -> RunOutcome {
        self.err(t_cli(refusal_message_key(refusal), &[("kind", kind)]));
        RunOutcome::status(EXIT_FAILURE)
    }

    fn effect_refusal(&self, effect: &HostEffect) -> Option<ExecRefusal> {
        refusal_for(self.origin, self.read_only, effect.access(), effect.scope())
    }

    fn ui_refusal(&self, action: &UiAction) -> Option<ExecRefusal> {
        refusal_for(self.origin, self.read_only, action.access(), action.scope())
    }

    /**
     * EN: Refuse `sync -*` when `setting sync` is off (§11.3c). Grammar stays; no side effects.
     * JA: `setting sync` が off のとき `sync -*` を拒否（§11.3c）。文法は残し副作用なし。
     */
    fn refuse_if_sync_off(&mut self) -> Result<Option<RunOutcome>> {
        let settings = ui_settings_host::load_committed()?;
        if settings.sync_enabled {
            return Ok(None);
        }
        self.err(t_cli("cmd.sync.error.syncOff", &[]));
        Ok(Some(RunOutcome::status(EXIT_MISUSE)))
    }

    /**
     * EN: Emit §29 compat ok/warn lines for a peer (warn-only; always continues).
     * JA: peer 向け §29 互換 ok/warn 行を出す（警告のみ・常に継続）。
     */
    fn emit_compat_lines(&mut self, peer_label: &str, verdict: &bmxt_sync_wire::CompatVerdict) {
        let peer = if peer_label.trim().is_empty() {
            "-"
        } else {
            peer_label.trim()
        };
        if verdict.ok {
            self.out(t_cli(
                "cmd.sync.compat.ok",
                &[
                    (
                        "wire",
                        &verdict
                            .peer_wire_protocol
                            .unwrap_or(bmxt_sync_wire::BMXT_WIRE_PROTOCOL)
                            .to_string(),
                    ),
                    (
                        "version",
                        verdict.peer_product_version.as_deref().unwrap_or("?"),
                    ),
                    ("peer", peer),
                ],
            ));
            return;
        }
        if verdict.legacy_peer {
            self.out(t_cli("cmd.sync.compat.warn.legacy", &[("peer", peer)]));
        }
        if verdict.wire_mismatch {
            self.out(t_cli(
                "cmd.sync.compat.warn.wire",
                &[
                    ("local", &bmxt_sync_wire::BMXT_WIRE_PROTOCOL.to_string()),
                    (
                        "peerWire",
                        &verdict
                            .peer_wire_protocol
                            .map(|w| w.to_string())
                            .unwrap_or_else(|| "?".into()),
                    ),
                    ("peer", peer),
                ],
            ));
        }
        if !verdict.missing_features.is_empty() {
            let features = verdict.missing_features.join(", ");
            self.out(t_cli(
                "cmd.sync.compat.warn.features",
                &[("features", features.as_str()), ("peer", peer)],
            ));
        }
    }

    fn refuse_bare_device(&mut self) -> RunOutcome {
        self.err(t_cli("cmd.cli.device.needIdOrPicker", &[]));
        RunOutcome::status(EXIT_MISUSE)
    }

    fn is_bare_device(device_scope: &str, device_id: &str) -> bool {
        device_scope == "device" && device_id.trim().is_empty()
    }

    /**
     * EN: For bare `--device` in Interactive picker, pick one connected peer (ratatui).
     * JA: Interactive の `| picker` で ID なし `--device` なら ratatui で1台選ぶ。
     */
    async fn resolve_source_device_id(
        &mut self,
        device_scope: &str,
        device_id: &str,
    ) -> Result<String> {
        if !Self::is_bare_device(device_scope, device_id) {
            return Ok(device_id.to_string());
        }
        let peers = self.require_client()?.list_connected().await;
        tokio::task::block_in_place(|| picker::pick_peer(&peers))
    }

    fn require_client(&self) -> Result<&'a BusClient> {
        self.client.ok_or_else(|| {
            anyhow!(
                "not connected — run `sync -offer` or `sync -accept` (Enter/:pick), or start with `bmxt sync-connect`"
            )
        })
    }

    pub async fn run_line(&mut self, line: &str) -> Result<RunOutcome> {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            let outcome = RunOutcome::status(EXIT_SUCCESS).with_io(std::mem::take(&mut self.io));
            return Ok(outcome);
        }

        match plan_compound_line(trimmed) {
            CompoundPlanResult::Err { error, .. } => {
                self.err(format_parse_error(error));
                Ok(RunOutcome::status(EXIT_MISUSE).with_io(std::mem::take(&mut self.io)))
            }
            CompoundPlanResult::Ok(plan) => {
                let mut last_status = EXIT_SUCCESS;
                let mut prompt_prefix = None;
                let mut new_client = None;
                for (index, pipe) in plan.pipes.iter().enumerate() {
                    if index > 0 {
                        let op = plan
                            .operators
                            .get(index - 1)
                            .map(String::as_str)
                            .unwrap_or(";");
                        if !should_run_after_operator(op, last_status) {
                            break;
                        }
                    }
                    let outcome = self.run_pipe(pipe).await?;
                    last_status = outcome.exit_status;
                    if outcome.prompt_prefix.is_some() {
                        prompt_prefix = outcome.prompt_prefix;
                    }
                    if outcome.new_client.is_some() {
                        new_client = outcome.new_client;
                    }
                }
                let mut outcome = RunOutcome::with_prefix(last_status, prompt_prefix)
                    .with_io(std::mem::take(&mut self.io));
                outcome.new_client = new_client;
                if self.mode == InteractionMode::Interactive {
                    // EN: Flush aggregated command I/O to this process FDs (REPL).
                    emit_command_output_to_os(&outcome.output);
                }
                Ok(outcome)
            }
        }
    }

    async fn run_pipe(&mut self, segments: &[String]) -> Result<RunOutcome> {
        if segments.is_empty() {
            return Ok(RunOutcome::status(EXIT_MISUSE));
        }
        if segments.len() == 1 {
            let line = segments[0].as_str();
            // EN: `dom -wizard` stays Interactive CLI-only; assembled line re-enters `run_line`.
            // JA: `dom -wizard` は Interactive の CLI 専用。組み立て行は `run_line` に再入場。
            if dom_nav_host::is_cli_dom_wizard_line(line) {
                return self.run_cli_dom_wizard().await;
            }
            return self.apply_bundle(run_line(line)).await;
        }

        let producer = &segments[0];
        let consumer_seg = segments[1..].join(" ");
        let Some(consumer) = classify_pipe_consumer(&consumer_seg) else {
            self.err(format!("error: unknown pipe consumer: {consumer_seg}"));
            return Ok(RunOutcome::status(EXIT_MISUSE));
        };
        // EN: Pipe consumers act directly (send / close / open / bookmark ops), bypassing effects.
        // JA: パイプ後段は effect を経ずに直接作用する（送信・閉じる・開く・ブックマーク操作）。
        if self.read_only && !matches!(consumer, PipeConsumerClass::Picker) {
            return Ok(self.refuse_read_only("pipe"));
        }

        let producer_bundle = run_line(producer);
        match consumer {
            PipeConsumerClass::Picker => {
                if !self.mode.allows_interactive_ui() {
                    return Ok(self.refuse_interactive("cmd.cli.exec.pickerForbidden"));
                }
                if is_setting_list_bundle(&producer_bundle) {
                    self.err(t_cli("cmd.cli.setting.pickerUnsupported", &[]));
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                }
                if let Some((kind, scope, device_id)) =
                    search_list_query_from_bundle(&producer_bundle)
                {
                    let device_id = self.resolve_source_device_id(&scope, &device_id).await?;
                    let hits = self.fetch_search_hits(kind, &scope, &device_id).await?;
                    return self.run_url_picker_and_open(hits).await;
                }
                let (scope, device_id, show_url) = tabs_list_query_from_bundle(&producer_bundle)?;
                let device_id = self.resolve_source_device_id(&scope, &device_id).await?;
                let rows = self.fetch_tabs_scope(&scope, &device_id, show_url).await?;
                self.run_picker_and_maybe_activate(rows, &scope, &device_id, show_url)
                    .await
            }
            PipeConsumerClass::BookmarkSend {
                device_id,
                mode,
                parent_id,
                group_title,
                ..
            } => {
                let urls = self.materialize_urls_from_bundle(&producer_bundle).await?;
                if urls.is_empty() {
                    self.err("error: no urls in pipe list for bookmark -send");
                    return Ok(RunOutcome::status(EXIT_FAILURE));
                }
                let mut payload_parts: Vec<String> = Vec::new();
                if let Some(pid) = parent_id {
                    if !pid.is_empty() {
                        payload_parts.push("--parent".into());
                        payload_parts.push(pid);
                    }
                }
                if let Some(gt) = group_title {
                    if !gt.is_empty() {
                        payload_parts.push("--group".into());
                        payload_parts.push(gt);
                    }
                }
                payload_parts.extend(urls);
                self.apply_sync_bookmark_send(&device_id, &mode, &payload_parts.join(" "))
                    .await
            }
            PipeConsumerClass::BookmarkRemove => {
                let ids = self
                    .materialize_bookmark_ids_from_bundle(&producer_bundle)
                    .await?;
                if ids.is_empty() {
                    self.err("error: no bookmark ids in pipe list for bookmark -remove");
                    return Ok(RunOutcome::status(EXIT_FAILURE));
                }
                self.apply_bookmarks_ops(SyncBookmarksOp::Remove { bookmark_ids: ids })
                    .await?;
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            PipeConsumerClass::BookmarkMove { parent_id, index } => {
                let ids = self
                    .materialize_bookmark_ids_from_bundle(&producer_bundle)
                    .await?;
                if ids.is_empty() || parent_id.trim().is_empty() {
                    self.err("error: bad args for pipe bookmark -move");
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                }
                self.apply_bookmarks_ops(SyncBookmarksOp::Move {
                    bookmark_ids: ids,
                    parent_id,
                    index: index.map(i64::from),
                })
                .await?;
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            PipeConsumerClass::BookmarkAdd { parent_id, .. } => {
                let urls = self.materialize_urls_from_bundle(&producer_bundle).await?;
                if urls.is_empty() {
                    self.err("error: no urls in pipe list for bookmark -add");
                    return Ok(RunOutcome::status(EXIT_FAILURE));
                }
                for url in urls {
                    self.apply_bookmarks_ops(SyncBookmarksOp::Create {
                        title: url.clone(),
                        url,
                        parent_id: parent_id.clone(),
                    })
                    .await?;
                }
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            PipeConsumerClass::HistoryDelete => {
                self.err(
                    "error: history delete is not supported on CLI (peer history delete is out of scope)",
                );
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            PipeConsumerClass::Close => {
                let rows = self.materialize_tab_rows(&producer_bundle).await?;
                let by_peer = tab_ids_by_peer(&rows);
                if by_peer.is_empty() {
                    self.err("error: no tab ids in pipe list for close");
                    return Ok(RunOutcome::status(EXIT_FAILURE));
                }
                let client = self.require_client()?;
                for (peer, tab_ids) in by_peer {
                    client
                        .tabs_ops_on(
                            &self.cfg.device_id,
                            &peer,
                            SyncTabsOp::CloseTabs { tab_ids },
                        )
                        .await?;
                }
                self.out("ok");
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            PipeConsumerClass::TabPin { pinned, device_id } => {
                let rows = self.materialize_tab_rows(&producer_bundle).await?;
                let mut by_peer = tab_ids_by_peer(&rows);
                let device = device_id.trim();
                if !device.is_empty() {
                    let remote = self.require_client()?.resolve_remote_id(device).await?;
                    by_peer.retain(|(peer, _)| *peer == remote);
                }
                if by_peer.is_empty() {
                    self.err("error: no tab ids in pipe list for tab -pin-on / -pin-off");
                    return Ok(RunOutcome::status(EXIT_FAILURE));
                }
                let client = self.require_client()?;
                for (peer, tab_ids) in by_peer {
                    client
                        .tabs_ops_on(
                            &self.cfg.device_id,
                            &peer,
                            SyncTabsOp::Pin { tab_ids, pinned },
                        )
                        .await?;
                }
                self.out("ok");
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            PipeConsumerClass::Open { .. } => {
                let rows = self.materialize_tab_rows(&producer_bundle).await?;
                let urls = urls_from_rows(&rows);
                if urls.is_empty() {
                    self.err("error: no urls in pipe list for open");
                    return Ok(RunOutcome::status(EXIT_FAILURE));
                }
                let opened = self
                    .require_client()?
                    .open_tabs(&self.cfg.device_id, urls, None)
                    .await?;
                self.out(format!("opened: {opened:?}"));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            other => {
                self.err(format!(
                    "error: pipe consumer not supported on CLI yet: {other:?}"
                ));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
        }
    }

    async fn apply_bundle(&mut self, bundle: DispatchBundle) -> Result<RunOutcome> {
        let exit_status = bundle.exit_status();
        match bundle {
            DispatchBundle::Lines { lines, .. } => {
                self.io.lines_for_exit(lines, exit_status);
                Ok(RunOutcome::status(exit_status))
            }
            DispatchBundle::Msgs {
                msgs,
                prompt_prefix,
                ..
            } => {
                self.io.lines_for_exit(expand_msgs(&msgs), exit_status);
                Ok(RunOutcome::with_prefix(exit_status, prompt_prefix))
            }
            DispatchBundle::Effects { effects, .. } => {
                // EN: Check the whole bundle first so nothing is applied when one entry is refused.
                // JA: 1 件でも拒否なら何も適用しないよう、先に全件を検査する。
                for effect in &effects {
                    if let Some(refusal) = self.effect_refusal(effect) {
                        let kind = manifest_kind(effect);
                        return Ok(self.refuse_policy(refusal, &kind));
                    }
                }
                for effect in &effects {
                    if effect_is_bare_device(effect) {
                        return Ok(self.refuse_bare_device());
                    }
                }
                for effect in effects {
                    if let Err(err) = self.apply_effect(effect).await {
                        return self.snapshot_failure_outcome(err);
                    }
                }
                Ok(RunOutcome::status(exit_status))
            }
            DispatchBundle::Ui { action, .. } => {
                if let Some(refusal) = self.ui_refusal(&action) {
                    let kind = manifest_kind(&action);
                    return Ok(self.refuse_policy(refusal, &kind));
                }
                self.apply_ui(action).await
            }
        }
    }

    async fn apply_effect(&mut self, effect: HostEffect) -> Result<()> {
        if let Some(refusal) = self.effect_refusal(&effect) {
            return Err(anyhow!(t_cli(
                refusal_message_key(refusal),
                &[("kind", manifest_kind(&effect).as_str())]
            )));
        }
        match effect {
            HostEffect::ClearLog => {
                self.out("--- clear ---");
                Ok(())
            }
            HostEffect::OpenUrlNewTab { url }
            | HostEffect::OpenUrlNewWindow { url }
            | HostEffect::OpenUrlIntoWindow { url, .. }
            | HostEffect::NavigateCurrentTab { url }
            | HostEffect::TabsMoveUrl { url }
            | HostEffect::OpenUrlIntoGroup { url, .. } => {
                let opened = self
                    .require_client()?
                    .open_tabs(&self.cfg.device_id, vec![url], None)
                    .await?;
                self.out(format!("opened: {opened:?}"));
                Ok(())
            }
            HostEffect::CloseTab { tab_id, device_id } => {
                self.apply_close_tabs_on(&device_id, vec![tab_id]).await
            }
            HostEffect::CloseGroup { group_id, device_id } => {
                self.apply_close_group_on(&device_id, group_id).await
            }
            HostEffect::CloseWindow {
                window_ids,
                device_id,
            } => self.apply_close_windows_on(&device_id, window_ids).await,
            HostEffect::CloseCurrentTab | HostEffect::CloseCurrentWindow => Err(anyhow!(
                "close current tab/window needs a browser host — use `tab -list | close` or `close --device <id> --tab <id>`"
            )),
            HostEffect::TabReload {
                tab_ids,
                device_id,
            } => {
                let device = device_id.trim();
                let client = self.require_client()?;
                if device.is_empty() {
                    client
                        .tabs_ops(&self.cfg.device_id, SyncTabsOp::Reload { tab_ids })
                        .await?;
                } else {
                    let remote = client.resolve_remote_id(device).await?;
                    client
                        .tabs_ops_on(
                            &self.cfg.device_id,
                            &remote,
                            SyncTabsOp::Reload { tab_ids },
                        )
                        .await?;
                }
                self.out("ok");
                Ok(())
            }
            HostEffect::TabPin {
                tab_ids,
                pinned,
                device_id,
            } => {
                let pinned = match pinned.trim() {
                    "true" => true,
                    "false" => false,
                    other => return Err(anyhow!("tab pin: invalid pinned value: {other}")),
                };
                if tab_ids.is_empty() {
                    return Err(anyhow!(
                        "tab -pin-on/-pin-off on CLI needs <tabId>… — use `tab -list --device <id>` to find ids"
                    ));
                }
                let device = device_id.trim();
                let client = self.require_client()?;
                let op = SyncTabsOp::Pin { tab_ids, pinned };
                if device.is_empty() {
                    client.tabs_ops(&self.cfg.device_id, op).await?;
                } else {
                    let remote = client.resolve_remote_id(device).await?;
                    client.tabs_ops_on(&self.cfg.device_id, &remote, op).await?;
                }
                self.out("ok");
                Ok(())
            }
            HostEffect::TabsMove {
                tab_ids,
                window_id,
                group_id,
                before_tab_id,
                device_id,
                ..
            } => {
                let device = device_id.trim();
                if device.is_empty() {
                    return Err(anyhow!(
                        "move without --device needs a browser host — use `move --device <id> …`"
                    ));
                }
                let client = self.require_client()?;
                let remote = client.resolve_remote_id(device).await?;
                let ungroup = group_id == 0;
                let dest_group = if group_id > 0 { Some(group_id) } else { None };
                let before = if before_tab_id >= 0 {
                    Some(before_tab_id)
                } else {
                    None
                };
                client
                    .tabs_ops_on(
                        &self.cfg.device_id,
                        &remote,
                        SyncTabsOp::Move {
                            tab_ids,
                            window_id,
                            index: -1,
                            before_tab_id: before,
                            group_id: if ungroup { None } else { dest_group },
                            ungroup,
                            group_after: !ungroup && dest_group.is_some(),
                        },
                    )
                    .await?;
                self.out("ok");
                Ok(())
            }
            HostEffect::TabGoBack { .. } | HostEffect::TabGoForward { .. } => Err(anyhow!(
                "back/forward: use the BMXt prompt, or extend CLI pipe support later"
            )),
            HostEffect::TabsActivate {
                tab_id,
                device_id,
                focus,
            } => {
                let device = device_id.trim();
                if device.is_empty() {
                    return Err(anyhow!(t_cli("cmd.cli.tabs.activateNeedDevice", &[])));
                }
                let remote = self.require_client()?.resolve_remote_id(device).await?;
                let focus_window = focus == "true";
                self.require_client()?
                    .tabs_ops_on(
                        &self.cfg.device_id,
                        &remote,
                        SyncTabsOp::Activate {
                            tab_id,
                            // EN: Peer resolves window via tabs.get; -1 is a placeholder.
                            window_id: -1,
                            focus_window,
                        },
                    )
                    .await?;
                self.out(t_cli(
                    "cmd.cli.tabs.activateOk",
                    &[
                        ("tabId", &tab_id.to_string()),
                        ("device", remote.as_str()),
                    ],
                ));
                Ok(())
            }
            HostEffect::TabsList {
                device_id,
                device_scope,
                show_url,
            } => {
                let show = show_url == "true";
                let rows = self
                    .fetch_tabs_scope(&device_scope, &device_id, show)
                    .await?;
                print_peer_tab_rows(&mut self.io, &rows, show);
                Ok(())
            }
            HostEffect::SearchList {
                dispatch_line,
                peer_dispatch_line,
                device_scope,
                device_id,
            } => {
                let line = if peer_dispatch_line.is_empty() {
                    dispatch_line
                } else {
                    peer_dispatch_line
                };
                let show_progress = self.mode.allows_interactive_ui();
                let filter = self
                    .resolve_search_remote_filter(&device_scope, &device_id)
                    .await?;
                let hits = self
                    .require_client()?
                    .search_query_with_progress(&self.cfg.device_id, line, filter, |p| {
                        if show_progress {
                            report_search_progress("search", &p);
                        }
                    })
                    .await?;
                self.print_search_hits(&hits);
                Ok(())
            }
            HostEffect::BookmarkList { .. } => {
                let hits = self.fetch_search_hits("bookmark", "peers", "").await?;
                self.print_search_hits(&hits);
                Ok(())
            }
            HostEffect::BookmarkCreate {
                url,
                title,
                parent_id,
                ..
            } => {
                self.apply_bookmarks_ops(SyncBookmarksOp::Create {
                    url,
                    title,
                    parent_id: nonempty_opt(parent_id),
                })
                .await
            }
            HostEffect::BookmarkCreateFolder { title, parent_id } => {
                self.apply_bookmarks_ops(SyncBookmarksOp::CreateFolder {
                    title,
                    parent_id: nonempty_opt(parent_id),
                })
                .await
            }
            HostEffect::BookmarkRemove { ids } => {
                let bookmark_ids = split_ids(&ids);
                if bookmark_ids.is_empty() {
                    return Err(anyhow!("bookmark -remove: no ids"));
                }
                self.apply_bookmarks_ops(SyncBookmarksOp::Remove { bookmark_ids })
                    .await
            }
            HostEffect::BookmarkMove {
                ids,
                parent_id,
                index,
            } => {
                let bookmark_ids = split_ids(&ids);
                if bookmark_ids.is_empty() || parent_id.trim().is_empty() {
                    return Err(anyhow!("bookmark -move: bad args"));
                }
                let index_val = index.trim().parse::<i64>().ok().filter(|n| *n >= 0);
                self.apply_bookmarks_ops(SyncBookmarksOp::Move {
                    bookmark_ids,
                    parent_id,
                    index: index_val,
                })
                .await
            }
            HostEffect::WindowFocus {
                window_id,
                device_id,
            } => {
                let device = device_id.trim();
                let client = self.require_client()?;
                if device.is_empty() {
                    return Err(anyhow!(
                        "window -focus without --device needs a browser host — use `window -focus <id> --device <id>`"
                    ));
                }
                let remote = client.resolve_remote_id(device).await?;
                client
                    .tabs_ops_on(
                        &self.cfg.device_id,
                        &remote,
                        SyncTabsOp::FocusWindow {
                            window_id,
                        },
                    )
                    .await?;
                self.out("ok");
                Ok(())
            }
            HostEffect::TabsNewBlank {
                window_id,
                device_id,
                focus,
            } => {
                let device = device_id.trim();
                let client = self.require_client()?;
                let window = if window_id >= 0 {
                    Some(window_id)
                } else {
                    None
                };
                let active = focus == "true";
                let op = SyncTabsOp::CreateTab {
                    window_id: window,
                    url: None,
                    active,
                };
                if device.is_empty() {
                    client.tabs_ops(&self.cfg.device_id, op).await?;
                } else {
                    let remote = client.resolve_remote_id(device).await?;
                    client
                        .tabs_ops_on(&self.cfg.device_id, &remote, op)
                        .await?;
                }
                self.out("ok");
                Ok(())
            }
            HostEffect::GroupAdd {
                group_id,
                tab_ids,
                device_id,
            } => {
                let device = device_id.trim();
                if device.is_empty() {
                    return Err(anyhow!(
                        "group add without --device needs a browser host — use `group add … --device <id>`"
                    ));
                }
                let client = self.require_client()?;
                let remote = client.resolve_remote_id(device).await?;
                client
                    .tabs_ops_on(
                        &self.cfg.device_id,
                        &remote,
                        SyncTabsOp::GroupAdd {
                            group_id,
                            tab_ids,
                        },
                    )
                    .await?;
                self.out("ok");
                Ok(())
            }
            HostEffect::GroupNew {
                tab_ids,
                title,
                color,
                device_id,
            } => {
                let device = device_id.trim();
                if device.is_empty() {
                    return Err(anyhow!(
                        "group new without --device needs a browser host — use `group new … --device <id>`"
                    ));
                }
                let client = self.require_client()?;
                let remote = client.resolve_remote_id(device).await?;
                client
                    .tabs_ops_on(
                        &self.cfg.device_id,
                        &remote,
                        SyncTabsOp::GroupNew {
                            tab_ids,
                            title,
                            color,
                        },
                    )
                    .await?;
                self.out("ok");
                Ok(())
            }
            HostEffect::TabsNewWindow {
                tab_ids,
                group_ids,
                device_id,
            } => {
                let device = device_id.trim();
                if device.is_empty() {
                    return Err(anyhow!(
                        "new-window without --device needs a browser host — use `new-window --device <id> …`"
                    ));
                }
                let client = self.require_client()?;
                let remote = client.resolve_remote_id(device).await?;
                client
                    .tabs_ops_on(
                        &self.cfg.device_id,
                        &remote,
                        SyncTabsOp::NewWindow {
                            tab_ids,
                            group_ids,
                        },
                    )
                    .await?;
                self.out("ok");
                Ok(())
            }
            HostEffect::BookmarkFolderAdd {
                folder_title,
                folder_parent_id,
                dup_mode,
                entries,
            } => {
                let title = folder_title.trim();
                if title.is_empty() {
                    return Err(anyhow!("bookmark -folder-add: empty folder title"));
                }
                let mut items: Vec<BookmarkImportItem> = Vec::new();
                for line in entries.lines() {
                    let trimmed = line.trim_end();
                    if trimmed.is_empty() {
                        continue;
                    }
                    let (url, item_title) = match trimmed.split_once('\t') {
                        Some((u, t)) => (u.trim(), t.trim()),
                        None => (trimmed.trim(), ""),
                    };
                    if url.is_empty() {
                        return Err(anyhow!("bookmark -folder-add: empty url"));
                    }
                    items.push(BookmarkImportItem {
                        url: url.to_string(),
                        title: item_title.to_string(),
                    });
                }
                if items.is_empty() {
                    return Err(anyhow!("bookmark -folder-add: no entries"));
                }
                let parent = nonempty_opt(folder_parent_id);
                let mode = dup_mode.trim().to_ascii_lowercase();
                self.apply_bookmarks_ops(SyncBookmarksOp::FolderAdd {
                    title: title.to_string(),
                    parent_id: parent,
                    dup_mode: mode,
                    entries: items,
                })
                .await
            }
            HostEffect::NavClick {
                tab_id,
                path,
                device_id,
            } => {
                self.apply_nav_path_action("click_path", tab_id, &path, &device_id, "")
                    .await
            }
            HostEffect::NavMove {
                tab_id,
                path,
                device_id,
            } => {
                self.apply_nav_path_action("move_path", tab_id, &path, &device_id, "")
                    .await
            }
            HostEffect::NavType {
                tab_id,
                path,
                text,
                device_id,
            } => {
                self.apply_nav_path_action("type_path", tab_id, &path, &device_id, &text)
                    .await
            }
            HostEffect::NavScroll {
                tab_id,
                direction,
                selector,
                step_vh,
                device_id,
            } => {
                self.apply_nav_scroll(tab_id, &direction, &selector, step_vh, &device_id)
                    .await
            }
            HostEffect::HistoryDeleteUrl { .. }
            | HostEffect::HistoryDeleteRange { .. } => Err(anyhow!(
                "history delete is not supported on CLI (peer history delete is out of scope)"
            )),
            HostEffect::ExitPane => Ok(()),
            HostEffect::OpenWelcomePage => {
                let locale = resolve_cli_locale(None);
                let version = env!("CARGO_PKG_VERSION");
                let url = format!(
                    "https://unrsports.github.io/bmxt/welcome.html?lang={locale}&v={version}"
                );
                self.out(format!("cli.version\t{version}"));
                self.out(url.clone());
                if self.mode.allows_interactive_ui() {
                    let _ = std::process::Command::new("xdg-open").arg(&url).spawn();
                }
                Ok(())
            }
            HostEffect::ProbeCapabilities => {
                self.out(format!("cli.version\t{}", env!("CARGO_PKG_VERSION")));
                self.out(format!(
                    "cli.wireProtocol\t{}",
                    bmxt_sync_wire::BMXT_WIRE_PROTOCOL
                ));
                self.out(format!("cli.deviceId\t{}", self.cfg.device_id));
                self.out(format!("cli.displayName\t{}", self.cfg.display_name));
                self.out(format!(
                    "cli.familyId\t{}",
                    self.cfg.family_id().unwrap_or("(none)")
                ));
                let client = self.require_client()?;
                let peers = client.list_connected().await;
                self.out(format!("cli.connectedPeers\t{}", peers.len()));
                let locale = resolve_cli_locale(None);
                for (id, name) in peers {
                    let label = if name.is_empty() {
                        id.as_str()
                    } else {
                        name.as_str()
                    };
                    if let Some(advert) = client.peer_compat_for(&id).await {
                        let verdict = bmxt_sync_wire::evaluate_compat(&advert);
                        self.emit_compat_lines(label, &verdict);
                    } else {
                        self.out(t_cli("cmd.sync.compat.pending", &[("peer", label)]));
                    }
                    match client
                        .probe_capabilities_on(&self.cfg.device_id, &id, &locale)
                        .await
                    {
                        Ok(lines) => {
                            self.out(format!("--- peer {label} ({id}) ---"));
                            for line in lines {
                                self.out(line);
                            }
                        }
                        Err(err) => {
                            self.err(format!("peer {label} ({id}): {err:#}"));
                        }
                    }
                }
                Ok(())
            }
            HostEffect::DomList {
                flavor,
                pattern,
                picker_mode: _,
                show_tag,
                device_id,
                tab_id,
                scope,
                scroll_scan,
                scroll_step_vh,
                scroll_max,
                scroll_stable,
                show_paths: _,
            } => {
                let device_id = device_id.trim();
                if device_id.is_empty() || tab_id < 0 {
                    return Err(anyhow!(t_cli("cmd.cli.dom.needDeviceTabOrWizard", &[])));
                }
                let client = self.require_client()?;
                let remote = client.resolve_remote_id(device_id).await?;
                let show_tag_bool = show_tag == "true";
                let scroll = scroll_scan == "true";
                let step = if scroll {
                    Some(u32::try_from(scroll_step_vh).unwrap_or(100))
                } else {
                    None
                };
                let max_steps = if scroll {
                    Some(u32::try_from(scroll_max).unwrap_or(8))
                } else {
                    None
                };
                let stable = if scroll {
                    Some(u32::try_from(scroll_stable).unwrap_or(2))
                } else {
                    None
                };
                // EN: Remote and MCP default to showing paths (todo §47).
                // JA: 遠隔と MCP は既定でパスを付ける（todo §47）。
                let paths = client.peer_supports(&remote, "dom_list_paths").await;
                let lines = client
                    .dom_list_on(
                        &self.cfg.device_id,
                        &remote,
                        tab_id,
                        &scope,
                        &flavor,
                        show_tag_bool,
                        &pattern,
                        scroll,
                        step,
                        max_steps,
                        stable,
                        paths,
                    )
                    .await?;
                for line in lines {
                    self.out(line);
                }
                Ok(())
            }
            HostEffect::TabsPull { .. } => Err(anyhow!(t_cli("cmd.cli.tabs.pullNeedsBrowser", &[]))),
            HostEffect::TabShot {
                tab_id,
                device_id,
                quality,
            } => {
                let device = device_id.trim();
                if device.is_empty() || tab_id < 0 {
                    return Err(anyhow!(t_cli("cmd.cli.tabs.shotNeedDeviceTab", &[])));
                }
                let quality_u32 = if (0..=100).contains(&quality) {
                    u32::try_from(quality).unwrap_or(60)
                } else {
                    60
                };
                let client = self.require_client()?;
                let remote = client.resolve_remote_id(device).await?;
                let (mime, data, inventory) = client
                    .tab_capture_on(&self.cfg.device_id, &remote, tab_id, quality_u32)
                    .await?;
                let mime_out = if mime.trim().is_empty() {
                    "image/jpeg"
                } else {
                    mime.trim()
                };
                let target_count = inventory
                    .lines()
                    .filter(|l| l.trim_start().starts_with("tab-shot-target:"))
                    .count();
                self.out(format!(
                    "tab-shot: ok source=dom-view-map mime={mime_out} quality={quality_u32} bytes={} device={remote} tab={tab_id} targets={target_count}",
                    data.len()
                ));
                for line in inventory.lines() {
                    let trimmed = line.trim();
                    if trimmed.starts_with("tab-shot-target:") {
                        self.out(trimmed.to_string());
                    }
                }
                self.out(format!("tab-shot-data:{data}"));
                Ok(())
            }
            HostEffect::SnapshotOpen { mode, store, path } => {
                self.apply_snapshot_open(&mode, &store, &path).await
            }
            HostEffect::SnapshotOps {
                op,
                tab_id,
                url,
                rule,
                rule_json,
                device_id,
            } => {
                let wire = crate::snapshot_remote::change_op(&op, tab_id, &url, &rule, &rule_json)
                    .ok_or_else(|| anyhow!(t_cli("cmd.snapshot.remote.rejected", &[])))?;
                let remote = self.resolve_snapshot_remote(&device_id).await?;
                let locale = crate::msgs::cli_locale();
                let reply = self
                    .require_client()?
                    .snapshot_ops_on(&self.cfg.device_id, &remote, wire, &locale)
                    .await?;
                self.emit_snapshot_reply(reply)
            }
            HostEffect::SnapshotQuery {
                op,
                tab_id,
                path,
                selection_json,
                device_id,
            } => {
                let wire = crate::snapshot_remote::query_op(&op, tab_id, &path, &selection_json)
                    .ok_or_else(|| anyhow!(t_cli("cmd.snapshot.remote.rejected", &[])))?;
                let remote = self.resolve_snapshot_remote(&device_id).await?;
                let locale = crate::msgs::cli_locale();
                let reply = self
                    .require_client()?
                    .snapshot_query_on(&self.cfg.device_id, &remote, wire, &locale)
                    .await?;
                self.emit_snapshot_reply(reply)
            }
            other => Err(anyhow!(
                "host effect not supported on CLI: {}",
                effect_kind(&other)
            )),
        }
    }

    /// EN: The named peer, or the only connected one when `--device` is omitted.
    /// JA: 指定されたピア。`--device` を省いたときは接続中の 1 台。
    async fn resolve_snapshot_remote(&self, device_id: &str) -> Result<String> {
        let client = self.require_client()?;
        let device = device_id.trim();
        if !device.is_empty() {
            return client.resolve_remote_id(device).await;
        }
        let peers = client.list_connected().await;
        match peers.as_slice() {
            [] => Err(anyhow!("no connected peers")),
            [(id, _)] => Ok(id.clone()),
            _ => Err(anyhow!(t_cli("cmd.snapshot.remote.needDevice", &[]))),
        }
    }

    fn emit_snapshot_reply(&mut self, reply: crate::bus::SnapshotReply) -> Result<()> {
        for line in crate::snapshot_remote::reply_lines(&reply.text) {
            self.out(line);
        }
        if !reply.ok {
            return Err(crate::snapshot_remote::SnapshotPeerFailure.into());
        }
        Ok(())
    }

    /// EN: Turn a peer snapshot failure into exit status 1 so its stdout lines are kept.
    fn snapshot_failure_outcome(&mut self, err: anyhow::Error) -> Result<RunOutcome> {
        if err
            .downcast_ref::<crate::snapshot_remote::SnapshotPeerFailure>()
            .is_none()
        {
            return Err(err);
        }
        self.err(err.to_string());
        Ok(RunOutcome::status(EXIT_FAILURE))
    }

    async fn apply_snapshot_open(&mut self, mode: &str, store: &str, path: &str) -> Result<()> {
        let config_dir = crate::config::CliConfig::config_dir()?;
        let doc = match crate::snapshot_open::load_cli_bridge_snapshot(&config_dir, store, path) {
            Ok(doc) => doc,
            Err(reason) if reason == "internal" => {
                return Err(anyhow!(t_cli("cmd.snapshot.open.cliInternal", &[])));
            }
            Err(_) => {
                return Err(anyhow!(t_cli(
                    "cmd.snapshot.open.notFound",
                    &[("store", store), ("path", path)]
                )));
            }
        };
        if mode == "file" {
            if self.mode.allows_interactive_ui() {
                if let Ok(abs) =
                    crate::snapshot_open::resolve_cli_bridge_snapshot_path(&config_dir, store, path)
                {
                    if crate::snapshot_open::xdg_open_path(&abs).is_ok() {
                        self.out(t_cli(
                            "cmd.snapshot.open.fileOpened",
                            &[("path", &abs.to_string_lossy())],
                        ));
                        return Ok(());
                    }
                }
            }
            for line in doc.markdown.lines() {
                self.out(line.to_string());
            }
            return Ok(());
        }
        if mode != "url" {
            return Err(anyhow!(t_cli(
                "cmd.snapshot.open.rejected",
                &[("path", path)]
            )));
        }
        let url = doc.url.trim();
        if url.is_empty() {
            return Err(anyhow!(t_cli(
                "cmd.snapshot.open.noUrl",
                &[("path", &doc.path)]
            )));
        }
        let opened = self
            .require_client()?
            .open_tabs(&self.cfg.device_id, vec![url.to_string()], None)
            .await?;
        self.out(format!("opened: {opened:?}"));
        Ok(())
    }

    async fn run_cli_dom_wizard(&mut self) -> Result<RunOutcome> {
        if !self.mode.allows_interactive_ui() {
            return Ok(self.refuse_interactive("cmd.cli.exec.pickerForbidden"));
        }
        let client = self.require_client()?;
        let plan = dom_nav_host::run_dom_wizard(client, &self.cfg.device_id).await?;
        // EN: Plan summary on stdout before list rows (CommandIo flushes stdout then stderr).
        // JA: 一覧より先に plan 要約を stdout へ（CommandIo は stdout のあと stderr）。
        self.out(t_cli(
            "cmd.cli.dom.planSummary",
            &[
                ("scope", plan.scope.as_str()),
                ("flavor", plan.flavor.as_str()),
                ("tabId", &plan.tab_id.to_string()),
            ],
        ));
        let line = dom_nav_host::format_dom_list_command_line(&plan);
        // EN: Box the recursive async call (wizard → run_line) to keep the future sized.
        // JA: wizard → run_line の再帰 async は Box で未来サイズを有限にする。
        Box::pin(self.run_line(&line)).await
    }

    async fn apply_ui(&mut self, action: UiAction) -> Result<RunOutcome> {
        match action {
            UiAction::ShowHelp => {
                // EN: Prefer msgs from `help` (avoid ShowHelp → help → ShowHelp loops).
                match run_line("help") {
                    DispatchBundle::Msgs {
                        msgs, exit_status, ..
                    } => {
                        self.io.lines_for_exit(expand_msgs(&msgs), exit_status);
                    }
                    other => {
                        let _ = other;
                        self.out("help");
                    }
                }
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SnapshotSave { line, rule } => {
                let Some(effect) = bmxt_core::snapshot_remote::save_effect_from_ui(&line, &rule)
                else {
                    self.err(t_cli("cmd.snapshot.error.badTabId", &[("tabId", &line)]));
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                };
                if let Err(err) = self.apply_effect(effect).await {
                    return self.snapshot_failure_outcome(err);
                }
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::ContinuationPrompt { prefix } => {
                Ok(RunOutcome::with_prefix(EXIT_SUCCESS, Some(prefix)))
            }
            UiAction::OpenPlainList {
                list_id,
                show_url,
                device_scope,
                device_id,
                ..
            } => {
                if list_id == "setting" {
                    let committed = ui_settings_host::load_committed()?;
                    self.io
                        .extend_stdout(ui_settings_host::format_setting_list_for_cli(
                            &committed, self.cfg,
                        ));
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                }
                if Self::is_bare_device(&device_scope, &device_id) {
                    return Ok(self.refuse_bare_device());
                }
                if list_id == "bookmark" || list_id == "history" {
                    let hits = self
                        .fetch_search_hits(&list_id, &device_scope, &device_id)
                        .await?;
                    self.print_search_hits(&hits);
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                }
                if list_id != "tabs" {
                    self.err(t_cli("cmd.cli.error.listLimited", &[("listId", &list_id)]));
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                }
                let show = show_url == "true";
                let rows = self
                    .fetch_tabs_scope(&device_scope, &device_id, show)
                    .await?;
                print_peer_tab_rows(&mut self.io, &rows, show);
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::OpenPicker {
                list_id,
                show_url,
                device_scope,
                device_id,
                ..
            } => {
                if !self.mode.allows_interactive_ui() {
                    return Ok(self.refuse_interactive("cmd.cli.exec.pickerForbidden"));
                }
                if list_id == "setting" {
                    self.err(t_cli("cmd.cli.setting.pickerUnsupported", &[]));
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                }
                if list_id == "close" {
                    return self.run_close_wizard_ui().await;
                }
                let device_id = self
                    .resolve_source_device_id(&device_scope, &device_id)
                    .await?;
                if list_id == "bookmark" || list_id == "history" {
                    let hits = self
                        .fetch_search_hits(&list_id, &device_scope, &device_id)
                        .await?;
                    return self.run_url_picker_and_open(hits).await;
                }
                if list_id != "tabs" {
                    self.err(t_cli(
                        "cmd.cli.error.pickerLimited",
                        &[("listId", &list_id)],
                    ));
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                }
                let show = show_url == "true";
                let rows = self
                    .fetch_tabs_scope(&device_scope, &device_id, show)
                    .await?;
                self.run_picker_and_maybe_activate(rows, &device_scope, &device_id, show)
                    .await
            }
            UiAction::SyncBookmarkSend {
                device_id,
                mode,
                payload,
            } => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                self.apply_sync_bookmark_send(&device_id, &mode, &payload)
                    .await
            }
            UiAction::SettingSet { key, value } => {
                if let Some(lines) =
                    ui_settings_host::try_apply_cli_sync_setting(self.cfg, &key, &value)?
                {
                    self.io.extend_stdout(lines);
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                }
                let (ok, stdout, stderr) =
                    ui_settings_host::apply_set_and_save(self.setting_draft, &key, &value)?;
                self.io.extend_stdout(stdout);
                self.io.extend_stderr(stderr);
                if ok {
                    let k = key.trim().to_ascii_lowercase();
                    let v = value.trim().to_ascii_lowercase();
                    let sync_off = k == "sync" && matches!(v.as_str(), "off" | "false" | "0");
                    if sync_off {
                        if let Some(client) = self.client {
                            let closed = client.disconnect_all_peers().await;
                            self.out(t_cli(
                                "setting.sync.disconnectedPeers",
                                &[("count", &closed.to_string())],
                            ));
                        }
                    }
                }
                Ok(RunOutcome::status(if ok {
                    EXIT_SUCCESS
                } else {
                    EXIT_MISUSE
                }))
            }
            UiAction::SettingSave => {
                // EN: Compat close alias — settings already persist on each `-set` / picker apply.
                *self.setting_draft = None;
                self.out(t_cli("setting.picker.closed", &[]));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SettingCancel => {
                *self.setting_draft = None;
                self.out(t_cli("setting.picker.closed", &[]));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SyncStatus => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                self.out(format!("deviceId:    {}", self.cfg.device_id));
                self.out(format!("displayName: {}", self.cfg.display_name));
                self.out(format!(
                    "familyId:    {}",
                    self.cfg.family_id().unwrap_or("(none)")
                ));
                self.out(format!(
                    "wireProtocol: {}",
                    bmxt_sync_wire::BMXT_WIRE_PROTOCOL
                ));
                self.out(format!("cli.version:  {}", env!("CARGO_PKG_VERSION")));
                match self.client {
                    None => {
                        self.out("peers:       (not connected — sync -offer / sync -accept)");
                    }
                    Some(client) => {
                        let peers = client.list_connected().await;
                        if peers.is_empty() {
                            self.out("peers:       (none connected)");
                        } else {
                            self.out("peers:");
                            for (id, name) in peers {
                                self.out(format!("  {name}\t{id}"));
                                if let Some(advert) = client.peer_compat_for(&id).await {
                                    let verdict = bmxt_sync_wire::evaluate_compat(&advert);
                                    self.emit_compat_lines(&name, &verdict);
                                } else {
                                    self.out(t_cli(
                                        "cmd.sync.compat.pending",
                                        &[("peer", name.as_str())],
                                    ));
                                }
                            }
                        }
                    }
                }
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SyncMembers => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                let Some(client) = self.client else {
                    self.out("(not connected)");
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                };
                let peers = client.list_connected().await;
                for (id, name) in peers {
                    self.out(format!("{name}\t{id}"));
                }
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SyncPing { device_id } => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                let client = self.require_client()?;
                let remote = client
                    .resolve_remote_id(&device_id)
                    .await
                    .map_err(|err| anyhow!("{err:#} — run `sync -status` / `sync -members`"))?;
                let ack = client.ping_one(&self.cfg.device_id, &remote).await?;
                self.out(format!("ack[{remote}]: {ack:?}"));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SyncOpen { device_id, payload } => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                self.apply_sync_open(&device_id, &payload).await
            }
            UiAction::SyncSetup => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                if !self.mode.allows_interactive_ui() {
                    return Ok(self.refuse_interactive("cmd.cli.exec.handshakeForbidden"));
                }
                self.cfg.ensure_family()?;
                let invite = handshake::print_invite(self.cfg)?;
                self.out(t_cli("cmd.cli.handshake.familyReady", &[]));
                crate::handshake_delivery::deliver_outbound_code(self.cfg, "invite", &invite)?;
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SyncPair { invite } => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                if invite.trim().is_empty() {
                    if !self.mode.allows_interactive_ui() {
                        return Ok(self.refuse_interactive("cmd.cli.exec.handshakeForbidden"));
                    }
                    return Ok(RunOutcome::with_prefix(
                        EXIT_SUCCESS,
                        Some("sync -pair ".to_string()),
                    ));
                }
                handshake::apply_invite(self.cfg, &invite)?;
                self.out(format!(
                    "Joined Family {}",
                    self.cfg.family_id().unwrap_or("")
                ));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::SyncConnect { device_id } => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                if self.client.is_none() {
                    self.err("not connected yet — run `sync -offer` or `sync -accept` (no device id needed for first peer)");
                    return Ok(RunOutcome::status(EXIT_MISUSE));
                }
                let connected = self.require_client()?.list_connected().await;
                if connected.iter().any(|(id, _)| id == &device_id) {
                    self.out(format!("already connected to {device_id}"));
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                }
                self.err(format!(
                    "not connected to {device_id}. Additional Family peers join via mesh when online"
                ));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            UiAction::SyncOffer => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                if !self.mode.allows_interactive_ui() {
                    return Ok(self.refuse_interactive("cmd.cli.exec.handshakeForbidden"));
                }
                if let Some(client) = self.client {
                    if !client.list_connected().await.is_empty() {
                        self.err(
                            "already connected — additional Family peers join via mesh when online",
                        );
                        return Ok(RunOutcome::status(EXIT_MISUSE));
                    }
                    connect::connect_as_offer_onto(self.cfg, client, "pending-peer".into()).await?;
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                }
                let client = connect::connect_as_offer(self.cfg, "pending-peer".into()).await?;
                Ok(RunOutcome::connected(client))
            }
            UiAction::SyncAnswer { code } | UiAction::SyncAccept { code } => {
                if let Some(out) = self.refuse_if_sync_off()? {
                    return Ok(out);
                }
                if !self.mode.allows_interactive_ui() {
                    return Ok(self.refuse_interactive("cmd.cli.exec.handshakeForbidden"));
                }
                if let Some(client) = self.client {
                    if !client.list_connected().await.is_empty() {
                        self.err(
                            "already connected — additional Family peers join via mesh when online",
                        );
                        return Ok(RunOutcome::status(EXIT_MISUSE));
                    }
                    connect::connect_as_answer_onto(self.cfg, client, &code).await?;
                    return Ok(RunOutcome::status(EXIT_SUCCESS));
                }
                let client = connect::connect_as_answer(self.cfg, &code).await?;
                Ok(RunOutcome::connected(client))
            }
            UiAction::ClosePicker { slot, .. } => {
                if slot == "setting" {
                    *self.setting_draft = None;
                    self.out(t_cli("setting.picker.closed", &[]));
                }
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::PickerPass => Ok(RunOutcome::status(EXIT_SUCCESS)),
            UiAction::NavArm => {
                if !self.mode.allows_interactive_ui() {
                    return Ok(self.refuse_interactive("cmd.cli.exec.pickerForbidden"));
                }
                let client = self.require_client()?;
                dom_nav_host::run_nav_enter_session(client, &self.cfg.device_id).await?;
                self.out(t_cli("cmd.cli.nav.sessionEnded", &[]));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::NavDisarm => {
                self.out(t_cli("cmd.cli.nav.disarmNoop", &[]));
                Ok(RunOutcome::status(EXIT_SUCCESS))
            }
            UiAction::NavConfirmClose { .. } => {
                self.err(t_cli("cmd.cli.nav.windowCloseHint", &[]));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            UiAction::SyncPeerGrant { .. } => {
                self.err(t_cli("security.grant.cliHint", &[]));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            UiAction::PasswordOp { .. } => {
                self.err(t_cli("security.password.cliHint", &[]));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            UiAction::SettingLogExport => {
                self.err(t_cli("cmd.cli.setting.logExportHint", &[]));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            UiAction::SyncAudit => {
                self.err(t_cli("security.audit.cliHint", &[]));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
            other => {
                self.err(t_cli(
                    "cmd.cli.error.uiUnsupported",
                    &[("kind", ui_kind(&other))],
                ));
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
        }
    }

    fn print_search_hits(&mut self, hits: &[PeerTaggedSearchHit]) {
        for tagged in hits.iter().take(50) {
            let hit = &tagged.hit;
            let id_part = hit
                .bookmark_id
                .as_ref()
                .map(|id| format!(" id={id}"))
                .unwrap_or_default();
            let peer = if tagged.peer_display_name.is_empty() {
                tagged.peer_device_id.as_str()
            } else {
                tagged.peer_display_name.as_str()
            };
            let location = search_hit_location_cli(hit);
            let loc_part = if location.is_empty() {
                String::new()
            } else {
                format!(" · {location}")
            };
            self.out(format!(
                "[{}@{}] {} — {}{}{}",
                hit.source, peer, hit.title, hit.url, id_part, loc_part
            ));
        }
        self.out(format!("({} hits)", hits.len()));
    }

    /**
     * EN: Resolve which connected peers to query (source inventory).
     *     `--device` → that peer only; `--peers` / local / empty → all.
     * JA: 取得元 peer を解決。`--device` はその1台、`--peers`/local/空は全接続。
     */
    async fn resolve_search_remote_filter(
        &self,
        device_scope: &str,
        device_id: &str,
    ) -> Result<Option<Vec<String>>> {
        match device_scope {
            "device" if !device_id.trim().is_empty() => {
                let remote = self
                    .require_client()?
                    .resolve_remote_id(device_id.trim())
                    .await?;
                Ok(Some(vec![remote]))
            }
            "device" => Err(anyhow!(t_cli("cmd.cli.device.needIdOrPicker", &[]))),
            "peers" | "local" | "" => Ok(None),
            other => Err(anyhow!("unknown device_scope for search: {other}")),
        }
    }

    async fn fetch_search_hits(
        &self,
        kind: &str,
        device_scope: &str,
        device_id: &str,
    ) -> Result<Vec<PeerTaggedSearchHit>> {
        let dispatch = match kind {
            "bookmark" => "search -list --bookmark",
            "history" => "search -list --history",
            other => {
                return Err(anyhow!("unsupported search list kind: {other}"));
            }
        };
        let show_progress = self.mode.allows_interactive_ui();
        let label = format!("search:{kind}");
        let filter = self
            .resolve_search_remote_filter(device_scope, device_id)
            .await?;
        self.require_client()?
            .search_query_with_progress(&self.cfg.device_id, dispatch.to_string(), filter, |p| {
                if !show_progress {
                    return;
                }
                report_search_progress(&label, &p);
            })
            .await
    }

    /**
     * EN: Resolve peer for close ops. Empty device_id → first_remote (legacy `close <tabId>`).
     * JA: close 用 peer 解決。空 device_id は first_remote（legacy）。
     */
    async fn resolve_close_remote(&self, device_id: &str) -> Result<String> {
        let client = self.require_client()?;
        let trimmed = device_id.trim();
        if trimmed.is_empty() {
            client
                .list_connected()
                .await
                .into_iter()
                .next()
                .map(|(id, _)| id)
                .ok_or_else(|| anyhow!("no connected peers"))
        } else {
            client.resolve_remote_id(trimmed).await
        }
    }

    async fn apply_close_tabs_on(&mut self, device_id: &str, tab_ids: Vec<i64>) -> Result<()> {
        if tab_ids.is_empty() {
            return Err(anyhow!("close: no tab ids"));
        }
        let remote = self.resolve_close_remote(device_id).await?;
        self.require_client()?
            .tabs_ops_on(
                &self.cfg.device_id,
                &remote,
                SyncTabsOp::CloseTabs { tab_ids },
            )
            .await?;
        self.out(t_cli("cmd.cli.close.ok", &[("device", remote.as_str())]));
        Ok(())
    }

    async fn apply_close_group_on(&mut self, device_id: &str, group_id: i64) -> Result<()> {
        if group_id < 0 {
            return Err(anyhow!("close: bad group id"));
        }
        let remote = self.resolve_close_remote(device_id).await?;
        let client = self.require_client()?;
        // EN: Prefer wire CloseGroup; on older peers fall back to inventory expand → CloseTabs.
        // JA: まず wire CloseGroup。未対応 peer は一覧展開 → CloseTabs。
        match client
            .tabs_ops_on(
                &self.cfg.device_id,
                &remote,
                SyncTabsOp::CloseGroup { group_id },
            )
            .await
        {
            Ok(()) => {
                self.out(t_cli("cmd.cli.close.ok", &[("device", remote.as_str())]));
                return Ok(());
            }
            Err(err) => {
                let detail = format!("{err:#}");
                if !detail.contains("unknown_op") && !detail.contains("empty_group") {
                    return Err(err);
                }
            }
        }
        let bundles = client.tabs_all(&self.cfg.device_id, false).await?;
        let mut tab_ids: Vec<i64> = Vec::new();
        for (id, _name, rows) in bundles {
            if id != remote {
                continue;
            }
            for row in rows {
                if let SyncRemoteTabRow::Tab {
                    tab_id,
                    group_id: Some(gid),
                    ..
                } = row
                {
                    if gid == group_id {
                        tab_ids.push(tab_id);
                    }
                }
            }
        }
        if tab_ids.is_empty() {
            return Err(anyhow!("close: group {group_id} has no tabs on {remote}"));
        }
        client
            .tabs_ops_on(
                &self.cfg.device_id,
                &remote,
                SyncTabsOp::CloseTabs { tab_ids },
            )
            .await?;
        self.out(t_cli("cmd.cli.close.ok", &[("device", remote.as_str())]));
        Ok(())
    }

    async fn apply_close_windows_on(
        &mut self,
        device_id: &str,
        window_ids: Vec<i64>,
    ) -> Result<()> {
        if window_ids.is_empty() {
            return Err(anyhow!("close: no window ids"));
        }
        let remote = self.resolve_close_remote(device_id).await?;
        self.require_client()?
            .tabs_ops_on(
                &self.cfg.device_id,
                &remote,
                SyncTabsOp::CloseWindows { window_ids },
            )
            .await?;
        self.out(t_cli("cmd.cli.close.ok", &[("device", remote.as_str())]));
        Ok(())
    }

    /**
     * EN: Interactive close wizard — assemble canonical line then `run_line` (no direct RPC).
     * JA: Interactive close ウィザード。canonical 行を組み立てて `run_line`（直接 RPC 禁止）。
     */
    async fn run_close_wizard_ui(&mut self) -> Result<RunOutcome> {
        if self.read_only {
            return Ok(self.refuse_read_only("close"));
        }
        let client = self.require_client()?;
        let peers = client.list_connected().await;
        let bundles = client.tabs_all(&self.cfg.device_id, true).await?;
        let mut all_rows: Vec<picker::PeerTabRow> = Vec::new();
        for (id, name, rows) in bundles {
            push_peer_section(&mut all_rows, &id, &name, rows);
        }
        let built = tokio::task::block_in_place(|| {
            picker::run_close_wizard(&peers, |peer_ids| {
                let wanted: std::collections::HashSet<&str> =
                    peer_ids.iter().map(String::as_str).collect();
                Ok(all_rows
                    .iter()
                    .filter(|row| wanted.contains(row.peer_device_id.as_str()))
                    .cloned()
                    .collect())
            })
        })?;
        let Some(line) = built else {
            self.out(t_cli("cmd.cli.picker.cancelled", &[]));
            return Ok(RunOutcome::status(EXIT_SUCCESS));
        };
        self.out(format!("# {line}"));
        // EN: Assembled close line must be Effects only — apply directly (no apply_bundle recursion).
        // JA: 組み立て close 行は Effects のみ想定。直接 apply_effect（apply_bundle 再帰回避）。
        let bundle = run_line(&line);
        let exit_status = bundle.exit_status();
        match bundle {
            DispatchBundle::Effects { effects, .. } => {
                for effect in effects {
                    self.apply_effect(effect).await?;
                }
                Ok(RunOutcome::status(exit_status))
            }
            other => {
                let _ = other;
                self.err("error: close wizard expected effects plan");
                Ok(RunOutcome::status(EXIT_MISUSE))
            }
        }
    }

    async fn apply_bookmarks_ops(&mut self, op: SyncBookmarksOp) -> Result<()> {
        self.require_client()?
            .bookmarks_ops(&self.cfg.device_id, op)
            .await?;
        self.out("ok");
        Ok(())
    }

    /**
     * EN: Discrete path nav via peer `nav_control` (`click_path` / `move_path` / `type_path`).
     * JA: 離散 path nav を peer `nav_control` で実行。
     */
    async fn apply_nav_path_action(
        &mut self,
        kind: &str,
        tab_id: i64,
        path_raw: &str,
        device_id: &str,
        text: &str,
    ) -> Result<()> {
        if tab_id < 0 {
            return Err(anyhow!("nav path action: bad tab id"));
        }
        let path = parse_dom_path_segments(path_raw)
            .ok_or_else(|| anyhow!("nav path action: bad path"))?;
        let device = device_id.trim();
        if device.is_empty() {
            return Err(anyhow!(
                "nav -click|-move|-type without --device needs a browser host — pass --device <id>"
            ));
        }
        let client = self.require_client()?;
        let remote = client.resolve_remote_id(device).await?;
        let op = match kind {
            "click_path" => SyncNavControlOp::ClickPath { path },
            "move_path" => SyncNavControlOp::MovePath { path },
            "type_path" => SyncNavControlOp::TypePath {
                path,
                text: text.to_string(),
            },
            _ => return Err(anyhow!("nav path action: unknown kind")),
        };
        client
            .nav_control_on(&self.cfg.device_id, &remote, tab_id, op)
            .await?;
        self.out("ok");
        Ok(())
    }

    /**
     * EN: `nav -scroll` via peer `nav_control` `scroll` (policyPassive).
     * JA: peer `nav_control` の `scroll`（policyPassive）で `nav -scroll` を実行する。
     */
    async fn apply_nav_scroll(
        &mut self,
        tab_id: i64,
        direction: &str,
        selector: &str,
        step_vh: i64,
        device_id: &str,
    ) -> Result<()> {
        if tab_id < 0 {
            return Err(anyhow!("nav -scroll: bad tab id"));
        }
        let device = device_id.trim();
        if device.is_empty() {
            return Err(anyhow!(t_cli("cmd.cli.nav.scrollNeedDevice", &[])));
        }
        let step = u32::try_from(step_vh).unwrap_or(100);
        let client = self.require_client()?;
        let remote = client.resolve_remote_id(device).await?;
        let detail = client
            .nav_control_on(
                &self.cfg.device_id,
                &remote,
                tab_id,
                SyncNavControlOp::Scroll {
                    direction: direction.to_string(),
                    selector: selector.to_string(),
                    step_vh: step,
                },
            )
            .await?;
        match detail {
            Some(text) if !text.is_empty() => self.out(text),
            _ => self.out("ok"),
        }
        Ok(())
    }

    /**
     * EN: `bookmark -send` / SyncBookmarkSend — open_tabs and/or bookmarks_import.
     * JA: `bookmark -send` / SyncBookmarkSend。open_tabs および／または bookmarks_import。
     */
    async fn apply_sync_bookmark_send(
        &mut self,
        device_id: &str,
        mode: &str,
        payload: &str,
    ) -> Result<RunOutcome> {
        let parsed = parse_bookmark_send_payload(payload);
        if parsed.urls.is_empty() {
            self.err(t_cli("cmd.sync.open.noUrls", &[]));
            return Ok(RunOutcome::status(EXIT_MISUSE));
        }
        let client = self.require_client()?;
        let remote = match client.resolve_remote_id(device_id).await {
            Ok(id) => id,
            Err(err) => {
                let detail = format!("{err:#}");
                if detail.contains("ambiguous") {
                    self.err(format!("error: {detail}"));
                } else {
                    self.err(t_cli("cmd.sync.open.notConnected", &[]));
                }
                return Ok(RunOutcome::status(EXIT_FAILURE));
            }
        };
        let Some((should_open, should_save)) = bmxt_core::send_payload::bookmark_send_steps(mode)
        else {
            self.err(t_cli(
                "cmd.cli.error.uiUnsupported",
                &[("kind", "sync_bookmark_send")],
            ));
            return Ok(RunOutcome::status(EXIT_MISUSE));
        };
        let mut ok = true;
        if should_open {
            let url_count = parsed.urls.len();
            match client
                .open_tabs_on(
                    &self.cfg.device_id,
                    &remote,
                    parsed.urls.clone(),
                    parsed.group_title.clone(),
                    None,
                )
                .await
            {
                Ok((opened, detail)) => {
                    let detail_text = detail.unwrap_or_default();
                    self.out(t_cli(
                        "cmd.sync.open.done",
                        &[(
                            "detail",
                            &format!(
                                "ok=true;peer={remote};requested={url_count};opened={};detail={detail_text}",
                                opened.len()
                            ),
                        )],
                    ));
                }
                Err(err) => {
                    ok = false;
                    self.err(format!("error: open failed: {err:#}"));
                }
            }
        }
        if should_save {
            let items: Vec<BookmarkImportItem> = parsed
                .urls
                .iter()
                .map(|url| BookmarkImportItem {
                    url: url.clone(),
                    title: url.clone(),
                })
                .collect();
            match client
                .bookmarks_import_on(
                    &self.cfg.device_id,
                    &remote,
                    parsed.parent_id.clone(),
                    items,
                )
                .await
            {
                Ok(created) => {
                    self.out(format!(
                        "bookmarks_import: ok=true;peer={remote};created={created}"
                    ));
                }
                Err(err) => {
                    ok = false;
                    self.err(format!("error: bookmarks_import failed: {err:#}"));
                }
            }
        }
        Ok(RunOutcome::status(if ok {
            EXIT_SUCCESS
        } else {
            EXIT_FAILURE
        }))
    }

    async fn run_url_picker_and_open(
        &mut self,
        hits: Vec<PeerTaggedSearchHit>,
    ) -> Result<RunOutcome> {
        let client = self.require_client()?.clone();
        let self_device_id = self.cfg.device_id.clone();
        let peers = client.list_connected().await;
        if peers.is_empty() {
            return Err(anyhow!("no connected peers"));
        }
        let open_peers: Vec<picker::UrlOpenPeer> = peers
            .into_iter()
            .map(|(device_id, display_name)| picker::UrlOpenPeer {
                device_id,
                display_name,
            })
            .collect();
        let total = hits.len();
        let capped: Vec<PeerTaggedSearchHit> = hits.into_iter().take(MAX_URL_PICKER_ROWS).collect();
        if total > capped.len() {
            self.err(t_cli(
                "cmd.cli.search.pickerCapped",
                &[
                    ("shown", &capped.len().to_string()),
                    ("total", &total.to_string()),
                ],
            ));
        }
        let rows: Vec<picker::PeerUrlHit> = capped
            .into_iter()
            .map(|tagged| {
                let peer = if tagged.peer_display_name.is_empty() {
                    tagged.peer_device_id.as_str()
                } else {
                    tagged.peer_display_name.as_str()
                };
                picker::PeerUrlHit {
                    source: format!("{}@{}", tagged.hit.source, peer),
                    title: tagged.hit.title,
                    url: tagged.hit.url,
                    bookmark_id: tagged.hit.bookmark_id,
                }
            })
            .collect();
        // EN: Command-base — Enter builds `tab -send …` and applies via core run_line.
        // JA: コマンド正本。Enter は行を組み立てて core run_line 経由で適用する。
        tokio::task::block_in_place(|| {
            let handle = tokio::runtime::Handle::current();
            picker::run_url_picker(rows, open_peers, |dest_peer_ids, sels| {
                let urls: Vec<String> = sels.iter().map(|s| s.url.clone()).collect();
                if urls.is_empty() || dest_peer_ids.is_empty() {
                    return Ok(());
                }
                handle.block_on(async {
                    for dest in dest_peer_ids {
                        let line = build_cli_tab_send_line(dest, &urls);
                        let bundle = run_line(&line);
                        apply_sync_open_bundle(&client, &self_device_id, &bundle).await?;
                    }
                    Ok(())
                })
            })
        })?;
        Ok(RunOutcome::status(EXIT_SUCCESS))
    }

    async fn materialize_urls_from_bundle(&self, bundle: &DispatchBundle) -> Result<Vec<String>> {
        if let Some((kind, scope, device_id)) = search_list_query_from_bundle(bundle) {
            if Self::is_bare_device(&scope, &device_id) {
                return Err(anyhow!(t_cli("cmd.cli.device.needIdOrPicker", &[])));
            }
            let hits = self.fetch_search_hits(kind, &scope, &device_id).await?;
            return Ok(hits
                .into_iter()
                .map(|t| t.hit.url)
                .filter(|u| !u.trim().is_empty())
                .collect());
        }
        if let Ok((scope, device_id, _)) = tabs_list_query_from_bundle(bundle) {
            if Self::is_bare_device(&scope, &device_id) {
                return Err(anyhow!(t_cli("cmd.cli.device.needIdOrPicker", &[])));
            }
        }
        let rows = self.materialize_tab_rows(bundle).await?;
        Ok(urls_from_rows(&rows))
    }

    async fn materialize_bookmark_ids_from_bundle(
        &self,
        bundle: &DispatchBundle,
    ) -> Result<Vec<String>> {
        let (kind, scope, device_id) = search_list_query_from_bundle(bundle).unwrap_or((
            "bookmark",
            "peers".into(),
            String::new(),
        ));
        if Self::is_bare_device(&scope, &device_id) {
            return Err(anyhow!(t_cli("cmd.cli.device.needIdOrPicker", &[])));
        }
        let hits = self.fetch_search_hits(kind, &scope, &device_id).await?;
        Ok(hits
            .into_iter()
            .filter_map(|t| t.hit.bookmark_id)
            .filter(|id| !id.trim().is_empty())
            .collect())
    }

    /**
     * EN: `tab -send` / SyncOpen — DataChannel open_tabs on the target peer.
     * JA: `tab -send` / SyncOpen。対象 peer へ DataChannel open_tabs。
     */
    async fn apply_sync_open(&mut self, device_id: &str, payload: &str) -> Result<RunOutcome> {
        let parsed = parse_open_payload(payload);
        if parsed.urls.is_empty() {
            self.err(t_cli("cmd.sync.open.noUrls", &[]));
            return Ok(RunOutcome::status(EXIT_MISUSE));
        }
        let client = self.require_client()?;
        let remote = match client.resolve_remote_id(device_id).await {
            Ok(id) => id,
            Err(err) => {
                let detail = format!("{err:#}");
                if detail.contains("ambiguous") {
                    self.err(format!("error: {detail}"));
                } else {
                    self.err(t_cli("cmd.sync.open.notConnected", &[]));
                }
                return Ok(RunOutcome::status(EXIT_FAILURE));
            }
        };
        let url_count = parsed.urls.len();
        let (opened, detail) = client
            .open_tabs_on(
                &self.cfg.device_id,
                &remote,
                parsed.urls,
                parsed.group_title,
                None,
            )
            .await?;
        let detail_text = detail.unwrap_or_default();
        self.out(t_cli(
            "cmd.sync.open.done",
            &[(
                "detail",
                &format!(
                    "ok=true;peer={remote};requested={url_count};opened={};detail={detail_text}",
                    opened.len()
                ),
            )],
        ));
        if parsed.close_after {
            // EN: CLI has no local browser tabs — --close cannot close sources here.
            // JA: CLI にローカルブラウザタブはないため --close で送信元を閉じられない。
            self.err(t_cli("cmd.cli.sync.open.closeSkipped", &[]));
        }
        Ok(RunOutcome::status(EXIT_SUCCESS))
    }

    async fn run_picker_and_maybe_activate(
        &mut self,
        rows: Vec<picker::PeerTabRow>,
        list_scope: &str,
        list_device_id: &str,
        show_url: bool,
    ) -> Result<RunOutcome> {
        if self.read_only {
            return Ok(self.refuse_read_only("tabs_activate"));
        }
        let include_focus = ask_browser_focus_confirm();
        let client = self.require_client()?.clone();
        let self_device_id = self.cfg.device_id.clone();
        let list_scope = list_scope.to_string();
        let list_device_id = list_device_id.to_string();
        let mut tabs_changed_rx = client.subscribe_tabs_changed();
        // EN: Command-base — Enter builds `tab -activate …` and applies via core run_line.
        // JA: コマンド正本。Enter は行を組み立てて core run_line 経由で適用する。
        tokio::task::block_in_place(|| {
            let handle = tokio::runtime::Handle::current();
            picker::run_tab_picker(
                rows,
                |sel| {
                    let line =
                        build_cli_tab_activate_line(&sel.peer_device_id, sel.tab_id, include_focus);
                    let bundle = run_line(&line);
                    let window_id = sel.window_id;
                    handle.block_on(async {
                        apply_tabs_activate_bundle(&client, &self_device_id, &bundle, window_id)
                            .await
                    })
                },
                || {
                    let mut saw_tab_signal = false;
                    loop {
                        match tabs_changed_rx.try_recv() {
                            Ok(notice) => {
                                if notice.targets_tab_picker() {
                                    saw_tab_signal = true;
                                }
                            }
                            Err(tokio::sync::broadcast::error::TryRecvError::Empty) => break,
                            Err(tokio::sync::broadcast::error::TryRecvError::Lagged(_)) => {
                                saw_tab_signal = true;
                            }
                            Err(tokio::sync::broadcast::error::TryRecvError::Closed) => break,
                        }
                    }
                    if !saw_tab_signal {
                        return picker::PickerRefresh::Idle;
                    }
                    match handle.block_on(async {
                        fetch_tabs_scope_for_client(
                            &client,
                            &self_device_id,
                            &list_scope,
                            &list_device_id,
                            show_url,
                        )
                        .await
                    }) {
                        Ok(new_rows) => picker::PickerRefresh::Updated(new_rows),
                        Err(err) => picker::PickerRefresh::Failed(format!("{err:#}")),
                    }
                },
            )
        })?;
        Ok(RunOutcome::status(EXIT_SUCCESS))
    }

    async fn materialize_tab_rows(
        &self,
        bundle: &DispatchBundle,
    ) -> Result<Vec<picker::PeerTabRow>> {
        match bundle {
            DispatchBundle::Ui {
                action:
                    UiAction::OpenPlainList {
                        list_id,
                        show_url,
                        device_scope,
                        device_id,
                        ..
                    }
                    | UiAction::OpenPicker {
                        list_id,
                        show_url,
                        device_scope,
                        device_id,
                        ..
                    },
                ..
            } if list_id == "tabs" => {
                self.fetch_tabs_scope(device_scope, device_id, show_url == "true")
                    .await
            }
            DispatchBundle::Effects { effects, .. } => {
                for effect in effects {
                    if let HostEffect::TabsList {
                        device_id,
                        device_scope,
                        show_url,
                    } = effect
                    {
                        return self
                            .fetch_tabs_scope(device_scope, device_id, show_url == "true")
                            .await;
                    }
                }
                Err(anyhow!("pipe producer did not yield a tabs list"))
            }
            other => Err(anyhow!(
                "pipe producer must be a tabs list plan, got {:?}",
                std::mem::discriminant(other)
            )),
        }
    }

    async fn fetch_tabs_scope(
        &self,
        device_scope: &str,
        device_id: &str,
        show_url: bool,
    ) -> Result<Vec<picker::PeerTabRow>> {
        fetch_tabs_scope_for_client(
            self.require_client()?,
            &self.cfg.device_id,
            device_scope,
            device_id,
            show_url,
        )
        .await
    }
}

/**
 * EN: Extract tabs list query (scope / device / showUrl) from a producer DispatchBundle.
 * JA: producer の DispatchBundle から tabs 一覧クエリ（scope / device / showUrl）を取り出す。
 */
fn report_search_progress(label: &str, p: &SearchProgress) {
    let peer_label = if p.peer_total <= 1 {
        p.peer_id.clone()
    } else {
        format!("{} ({}/{})", p.peer_id, p.peer_index + 1, p.peer_total)
    };
    match p.phase {
        SearchProgressPhase::Querying => {
            progress::report(label, None, &format!("peer={peer_label} querying…"));
        }
        SearchProgressPhase::Receiving => {
            let fraction = parse_chunk_fraction(p.detail.as_deref());
            let chunk = p
                .chunk_seq
                .map(|s| format!("chunk={}", s + 1))
                .unwrap_or_else(|| "chunk=?".into());
            progress::report(
                label,
                fraction,
                &format!("peer={peer_label} {chunk} hits={}", p.hits_so_far),
            );
        }
        SearchProgressPhase::Done => {
            progress::done(label, &format!("peer={peer_label} hits={}", p.hits_so_far));
        }
        SearchProgressPhase::Failed => {
            progress::report(
                label,
                Some(0.0),
                &format!(
                    "peer={peer_label} failed: {}",
                    p.detail.clone().unwrap_or_default()
                ),
            );
        }
    }
}

/** EN: Parse `chunk=3/10` from wire detail into 0..=1. */
fn parse_chunk_fraction(detail: Option<&str>) -> Option<f64> {
    let detail = detail?;
    for part in detail.split(';') {
        let part = part.trim();
        let Some(rest) = part.strip_prefix("chunk=") else {
            continue;
        };
        let mut it = rest.split('/');
        let cur: f64 = it.next()?.parse().ok()?;
        let total: f64 = it.next()?.parse().ok()?;
        if total > 0.0 {
            return Some((cur / total).clamp(0.0, 1.0));
        }
    }
    None
}

/**
 * EN: Extract bookmark/history list kind + source device scope from a producer bundle.
 * JA: producer bundle から bookmark/history の種類と取得元 device scope を取り出す。
 */
fn search_list_query_from_bundle(
    bundle: &DispatchBundle,
) -> Option<(&'static str, String, String)> {
    match bundle {
        DispatchBundle::Ui {
            action:
                UiAction::OpenPlainList {
                    list_id,
                    device_scope,
                    device_id,
                    ..
                }
                | UiAction::OpenPicker {
                    list_id,
                    device_scope,
                    device_id,
                    ..
                },
            ..
        } if list_id == "bookmark" || list_id == "history" => {
            let kind: &'static str = if list_id == "bookmark" {
                "bookmark"
            } else {
                "history"
            };
            // EN: CLI has no local inventory — bare/local → peers fan-out.
            let scope = if device_scope.is_empty() || device_scope == "local" {
                "peers".to_string()
            } else {
                device_scope.clone()
            };
            Some((kind, scope, device_id.clone()))
        }
        DispatchBundle::Effects { effects, .. } => {
            for effect in effects {
                if let HostEffect::SearchList {
                    dispatch_line,
                    peer_dispatch_line,
                    device_scope,
                    device_id,
                } = effect
                {
                    let line = if peer_dispatch_line.is_empty() {
                        dispatch_line.as_str()
                    } else {
                        peer_dispatch_line.as_str()
                    };
                    let kind = if line.contains("--bookmark") {
                        Some("bookmark")
                    } else if line.contains("--history") {
                        Some("history")
                    } else {
                        None
                    };
                    if let Some(kind) = kind {
                        let scope = if device_scope.is_empty() || device_scope == "local" {
                            "peers".to_string()
                        } else {
                            device_scope.clone()
                        };
                        return Some((kind, scope, device_id.clone()));
                    }
                }
                if let HostEffect::BookmarkList {
                    device_scope,
                    device_id,
                    ..
                } = effect
                {
                    let scope = if device_scope.is_empty() || device_scope == "local" {
                        "peers".to_string()
                    } else {
                        device_scope.clone()
                    };
                    return Some(("bookmark", scope, device_id.clone()));
                }
            }
            None
        }
        _ => None,
    }
}

fn split_ids(raw: &str) -> Vec<String> {
    raw.split_whitespace()
        .filter(|s| !s.is_empty())
        .map(|s| s.to_string())
        .collect()
}

fn parse_dom_path_segments(raw: &str) -> Option<Vec<i64>> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 512 {
        return None;
    }
    let mut out = Vec::new();
    for part in trimmed.split('.') {
        if part.is_empty() {
            return None;
        }
        let Ok(n) = part.parse::<i64>() else {
            return None;
        };
        out.push(n);
        if out.len() > 128 {
            return None;
        }
    }
    if out.is_empty() {
        None
    } else {
        Some(out)
    }
}

fn nonempty_opt(raw: String) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed.to_string())
    }
}

fn tabs_list_query_from_bundle(bundle: &DispatchBundle) -> Result<(String, String, bool)> {
    match bundle {
        DispatchBundle::Ui {
            action:
                UiAction::OpenPlainList {
                    list_id,
                    show_url,
                    device_scope,
                    device_id,
                    ..
                }
                | UiAction::OpenPicker {
                    list_id,
                    show_url,
                    device_scope,
                    device_id,
                    ..
                },
            ..
        } if list_id == "tabs" => Ok((device_scope.clone(), device_id.clone(), show_url == "true")),
        DispatchBundle::Effects { effects, .. } => {
            for effect in effects {
                if let HostEffect::TabsList {
                    device_id,
                    device_scope,
                    show_url,
                } = effect
                {
                    return Ok((device_scope.clone(), device_id.clone(), show_url == "true"));
                }
            }
            Err(anyhow!("pipe producer did not yield a tabs list query"))
        }
        other => Err(anyhow!(
            "pipe producer must be a tabs list plan, got {:?}",
            std::mem::discriminant(other)
        )),
    }
}

async fn fetch_tabs_scope_for_client(
    client: &BusClient,
    self_device_id: &str,
    device_scope: &str,
    device_id: &str,
    show_url: bool,
) -> Result<Vec<picker::PeerTabRow>> {
    match device_scope {
        "device" if !device_id.is_empty() => {
            let bundles = client.tabs_all(self_device_id, show_url).await?;
            let mut out = Vec::new();
            for (id, name, rows) in bundles {
                if id == device_id {
                    push_peer_section(&mut out, &id, &name, rows);
                }
            }
            if out.is_empty() {
                return Err(anyhow!("not connected to device {device_id}"));
            }
            Ok(out)
        }
        "peers" | "" | "local" => {
            // EN: CLI has no local browser inventory — peers/local → all connected browsers.
            let bundles = client.tabs_all(self_device_id, show_url).await?;
            let mut out = Vec::new();
            for (id, name, rows) in bundles {
                push_peer_section(&mut out, &id, &name, rows);
            }
            Ok(out)
        }
        other => Err(anyhow!("unknown device_scope: {other}")),
    }
}

fn push_peer_section(
    out: &mut Vec<picker::PeerTabRow>,
    peer_id: &str,
    peer_name: &str,
    rows: Vec<SyncRemoteTabRow>,
) {
    out.push(picker::PeerTabRow {
        peer_device_id: peer_id.to_string(),
        peer_display_name: peer_name.to_string(),
        row: SyncRemoteTabRow::Window {
            window_id: -1,
            title: format!("── {peer_name} ──"),
            focused: false,
        },
    });
    for row in rows {
        out.push(picker::PeerTabRow {
            peer_device_id: peer_id.to_string(),
            peer_display_name: peer_name.to_string(),
            row,
        });
    }
}

fn format_parse_error(error: ParseSegmentError) -> String {
    match error {
        ParseSegmentError::UnclosedQuote => "error: unclosed quote".into(),
        ParseSegmentError::DanglingOperator => "error: dangling compound operator".into(),
        ParseSegmentError::EmptySegment => "error: empty command segment".into(),
    }
}

/**
 * EN: One-shot y/N before tab picker — whether Enter includes `--focus`.
 * JA: tab picker 開始前の y/N。Enter 行に `--focus` を付けるか。
 */
fn ask_browser_focus_confirm() -> bool {
    use std::io::{self, Write};
    eprint!("{}", t_cli("cmd.cli.tabs.focusConfirm", &[]));
    let _ = io::stderr().flush();
    let mut line = String::new();
    if io::stdin().read_line(&mut line).is_err() {
        return false;
    }
    let trimmed = line.trim().to_ascii_lowercase();
    trimmed == "y" || trimmed == "yes"
}

fn build_cli_tab_activate_line(device_id: &str, tab_id: i64, focus: bool) -> String {
    if focus {
        format!("tab -activate {tab_id} --device {device_id} --focus")
    } else {
        format!("tab -activate {tab_id} --device {device_id}")
    }
}

/**
 * EN: Assemble `tab -send <device> <url…>` (http(s) only; mirrors open_payload token rules).
 * JA: `tab -send <device> <url…>` を組み立てる（http(s) のみ。open_payload のトークン規則に合わせる）。
 */
fn build_cli_tab_send_line(device_id: &str, urls: &[String]) -> String {
    const MAX_URLS: usize = 20;
    let mut parts: Vec<&str> = Vec::with_capacity(2 + urls.len().min(MAX_URLS));
    parts.push("tab");
    parts.push("-send");
    parts.push(device_id);
    for url in urls.iter().take(MAX_URLS) {
        let trimmed = url.trim();
        if trimmed.is_empty() || trimmed.contains(char::is_whitespace) {
            continue;
        }
        let lower = trimmed.to_ascii_lowercase();
        if !lower.starts_with("http://") && !lower.starts_with("https://") {
            continue;
        }
        parts.push(trimmed);
    }
    parts.join(" ")
}

/**
 * EN: Apply `tab -send` / SyncOpen bundle from core parse (picker must not bypass grammar).
 * JA: core が解釈した `tab -send` / SyncOpen bundle を適用（picker は文法を迂回しない）。
 */
async fn apply_sync_open_bundle(
    client: &crate::bus::BusClient,
    self_device_id: &str,
    bundle: &DispatchBundle,
) -> Result<()> {
    let DispatchBundle::Ui { action, .. } = bundle else {
        return Err(anyhow!("tab -send: expected SyncOpen ui bundle"));
    };
    let UiAction::SyncOpen { device_id, payload } = action else {
        return Err(anyhow!("tab -send: expected SyncOpen action"));
    };
    let parsed = parse_open_payload(payload);
    if parsed.urls.is_empty() {
        return Err(anyhow!(t_cli("cmd.sync.open.noUrls", &[])));
    }
    let remote = client.resolve_remote_id(device_id).await?;
    let (_opened, _detail) = client
        .open_tabs_on(
            self_device_id,
            &remote,
            parsed.urls,
            parsed.group_title,
            None,
        )
        .await?;
    Ok(())
}

/**
 * EN: Apply `tab -activate` bundle from core parse (picker must not bypass grammar).
 * JA: core が解釈した `tab -activate` bundle を適用（picker は文法を迂回しない）。
 */
async fn apply_tabs_activate_bundle(
    client: &crate::bus::BusClient,
    self_device_id: &str,
    bundle: &DispatchBundle,
    window_id_hint: i64,
) -> Result<()> {
    let DispatchBundle::Effects { effects, .. } = bundle else {
        return Err(anyhow!("tab -activate: expected effects bundle"));
    };
    for effect in effects {
        let HostEffect::TabsActivate {
            tab_id,
            device_id,
            focus,
        } = effect
        else {
            continue;
        };
        let device = device_id.trim();
        if device.is_empty() {
            return Err(anyhow!(t_cli("cmd.cli.tabs.activateNeedDevice", &[])));
        }
        let remote = client.resolve_remote_id(device).await?;
        let focus_window = focus == "true";
        client
            .tabs_ops_on(
                self_device_id,
                &remote,
                SyncTabsOp::Activate {
                    tab_id: *tab_id,
                    window_id: window_id_hint,
                    focus_window,
                },
            )
            .await?;
    }
    Ok(())
}

/** EN: Group tab ids by owning peer — tab ids are not globally unique across browsers. */
fn tab_ids_by_peer(rows: &[picker::PeerTabRow]) -> Vec<(String, Vec<i64>)> {
    let mut map: std::collections::BTreeMap<String, Vec<i64>> = std::collections::BTreeMap::new();
    for peer_row in rows {
        if let SyncRemoteTabRow::Tab { tab_id, .. } = &peer_row.row {
            map.entry(peer_row.peer_device_id.clone())
                .or_default()
                .push(*tab_id);
        }
    }
    map.into_iter().collect()
}

fn urls_from_rows(rows: &[picker::PeerTabRow]) -> Vec<String> {
    let mut urls = Vec::new();
    for peer_row in rows {
        if let SyncRemoteTabRow::Tab { url, .. } = &peer_row.row {
            if !url.is_empty() {
                urls.push(url.clone());
            }
        }
    }
    urls
}

fn print_peer_tab_rows(io: &mut CommandIo, rows: &[picker::PeerTabRow], show_url: bool) {
    for peer_row in rows {
        io.stdout_line(format_row(&peer_row.row, show_url));
    }
}

fn emit_command_output_to_os(output: &CommandOutput) {
    for line in &output.stdout {
        println!("{line}");
    }
    for line in &output.stderr {
        eprintln!("{line}");
    }
}

fn format_row(row: &SyncRemoteTabRow, show_url: bool) -> String {
    match row {
        SyncRemoteTabRow::Window {
            window_id,
            title,
            focused,
        } => format!(
            "window {window_id} {} {title}",
            if *focused { "*" } else { " " }
        ),
        SyncRemoteTabRow::Group {
            window_id,
            group_id,
            label,
            ..
        } => format!("  group {group_id:?} win={window_id} {label}"),
        SyncRemoteTabRow::Tab {
            tab_id,
            window_id,
            group_id,
            title,
            url,
            active,
            ..
        } => {
            let group_token = match group_id {
                Some(gid) => format!("group={gid}"),
                None => "group=-".to_string(),
            };
            if show_url {
                format!(
                    "    tab {tab_id} win={window_id} {group_token} {} {title} {url}",
                    if *active { "*" } else { " " }
                )
            } else {
                format!(
                    "    tab {tab_id} win={window_id} {group_token} {} {title}",
                    if *active { "*" } else { " " }
                )
            }
        }
    }
}

fn effect_kind(effect: &HostEffect) -> &'static str {
    match effect {
        HostEffect::ClearLog => "clear_log",
        HostEffect::CloseCurrentTab => "close_current_tab",
        HostEffect::CloseCurrentWindow => "close_current_window",
        HostEffect::CloseTab { .. } => "close_tab",
        HostEffect::CloseGroup { .. } => "close_group",
        HostEffect::CloseWindow { .. } => "close_window",
        HostEffect::DomList { .. } => "dom_list",
        HostEffect::TabShot { .. } => "tab_shot",
        HostEffect::ProbeCapabilities => "probe_capabilities",
        HostEffect::ExitPane => "exit_pane",
        HostEffect::GroupAdd { .. } => "group_add",
        HostEffect::GroupNew { .. } => "group_new",
        HostEffect::NavigateCurrentTab { .. } => "navigate_current_tab",
        HostEffect::OpenUrlIntoGroup { .. } => "open_url_into_group",
        HostEffect::OpenUrlIntoWindow { .. } => "open_url_into_window",
        HostEffect::OpenUrlNewTab { .. } => "open_url_new_tab",
        HostEffect::OpenUrlNewWindow { .. } => "open_url_new_window",
        HostEffect::OpenWelcomePage => "open_welcome_page",
        HostEffect::SearchBookmark { .. } => "search_bookmark",
        HostEffect::SearchHistory { .. } => "search_history",
        HostEffect::SearchList { .. } => "search_list",
        HostEffect::SearchPage { .. } => "search_page",
        HostEffect::SearchSnapshot { .. } => "search_snapshot",
        HostEffect::SnapshotOpen { .. } => "snapshot_open",
        HostEffect::SnapshotOps { .. } => "snapshot_ops",
        HostEffect::SnapshotQuery { .. } => "snapshot_query",
        HostEffect::SessionNew { .. } => "session_new",
        HostEffect::SessionNext => "session_next",
        HostEffect::SessionPrev => "session_prev",
        HostEffect::TabGoBack { .. } => "tab_go_back",
        HostEffect::TabGoForward { .. } => "tab_go_forward",
        HostEffect::TabReload { .. } => "tab_reload",
        HostEffect::TabPin { .. } => "tab_pin",
        HostEffect::TabsPull { .. } => "tabs_pull",
        HostEffect::TabsActivate { .. } => "tabs_activate",
        HostEffect::TabsList { .. } => "tabs_list",
        HostEffect::TabsMove { .. } => "tabs_move",
        HostEffect::TabsMoveUrl { .. } => "tabs_move_url",
        HostEffect::TabsNewWindow { .. } => "tabs_new_window",
        HostEffect::TabsNu => "tabs_nu",
        HostEffect::BookmarkCreate { .. } => "bookmark_create",
        HostEffect::BookmarkCreateFolder { .. } => "bookmark_create_folder",
        HostEffect::BookmarkFolderAdd { .. } => "bookmark_folder_add",
        HostEffect::BookmarkList { .. } => "bookmark_list",
        HostEffect::BookmarkMove { .. } => "bookmark_move",
        HostEffect::BookmarkRemove { .. } => "bookmark_remove",
        HostEffect::HistoryDeleteRange { .. } => "history_delete_range",
        HostEffect::HistoryDeleteUrl { .. } => "history_delete_url",
        HostEffect::TabsNewBlank { .. } => "tabs_new_blank",
        HostEffect::WindowFocus { .. } => "window_focus",
        HostEffect::NavClick { .. } => "nav_click",
        HostEffect::NavMove { .. } => "nav_move",
        HostEffect::NavType { .. } => "nav_type",
        HostEffect::NavScroll { .. } => "nav_scroll",
        _ => "other_host_effect",
    }
}

fn is_setting_list_bundle(bundle: &DispatchBundle) -> bool {
    matches!(
        bundle,
        DispatchBundle::Ui {
            action: UiAction::OpenPlainList { list_id, .. }
                | UiAction::OpenPicker { list_id, .. },
            ..
        } if list_id == "setting"
    )
}

fn effect_is_bare_device(effect: &HostEffect) -> bool {
    match effect {
        HostEffect::SearchList {
            device_scope,
            device_id,
            ..
        }
        | HostEffect::TabsList {
            device_scope,
            device_id,
            ..
        }
        | HostEffect::BookmarkList {
            device_scope,
            device_id,
            ..
        } => device_scope == "device" && device_id.trim().is_empty(),
        _ => false,
    }
}

fn search_hit_location_cli(hit: &SyncRemoteSearchHit) -> String {
    let sources: Vec<&str> = hit
        .source
        .split(',')
        .map(str::trim)
        .filter(|part| !part.is_empty())
        .collect();
    if sources.contains(&"snapshot") {
        let path = hit
            .path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
            .map(str::to_string)
            .unwrap_or_else(|| t_cli("search.hit.location.noPath", &[]));
        let channel = match hit.store.as_deref() {
            Some("bridge") => t_cli("search.hit.location.snapshotBridge", &[("path", &path)]),
            Some("internal") => t_cli("search.hit.location.snapshotInternal", &[("path", &path)]),
            _ => t_cli("search.hit.location.snapshot", &[("path", &path)]),
        };
        if let Some(absolute) = hit
            .absolute_path
            .as_deref()
            .map(str::trim)
            .filter(|value| !value.is_empty())
        {
            return format!("{absolute} · {channel}");
        }
        return channel;
    }

    let mut parts: Vec<String> = Vec::new();
    if let Some(absolute) = hit
        .absolute_path
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(absolute.to_string());
    } else if !hit.url.trim().is_empty() {
        parts.push(hit.url.trim().to_string());
    }
    if sources.contains(&"page") {
        if let Some(tab_id) = hit.tab_id {
            let tab = tab_id.to_string();
            parts.push(t_cli("search.hit.location.page", &[("tabId", &tab)]));
        } else {
            parts.push(t_cli("search.hit.location.pageUnknownTab", &[]));
        }
    }
    if sources.contains(&"bookmark") {
        parts.push(t_cli("search.hit.location.bookmark", &[]));
    }
    if sources.contains(&"history") {
        parts.push(t_cli("search.hit.location.history", &[]));
    }
    parts.join(" · ")
}

fn ui_kind(action: &UiAction) -> &'static str {
    match action {
        UiAction::ClosePicker { .. } => "close_picker",
        UiAction::ContinuationPrompt { .. } => "continuation_prompt",
        UiAction::GroupNewFromSelection => "group_new_from_selection",
        UiAction::JumpTarget { .. } => "jump_target",
        UiAction::NavArm => "nav_arm",
        UiAction::NavConfirmClose { .. } => "nav_confirm_close",
        UiAction::NavDisarm => "nav_disarm",
        UiAction::OpenPicker { .. } => "open_picker",
        UiAction::OpenPlainList { .. } => "open_plain_list",
        UiAction::PickerPass => "picker_pass",
        UiAction::SessionSettingName { .. } => "session_setting_name",
        UiAction::SessionSwitch { .. } => "session_switch",
        UiAction::SetMode { .. } => "set_mode",
        UiAction::SettingCancel => "setting_cancel",
        UiAction::SettingSave => "setting_save",
        UiAction::SettingSet { .. } => "setting_set",
        UiAction::ShowHelp => "show_help",
        UiAction::SnapshotRulePick { .. } => "snapshot_rule_pick",
        UiAction::SnapshotSave { .. } => "snapshot_save",
        UiAction::SyncAccept { .. } => "sync_accept",
        UiAction::SyncAnswer { .. } => "sync_answer",
        UiAction::SyncConnect { .. } => "sync_connect",
        UiAction::SyncMembers => "sync_members",
        UiAction::SyncAudit => "sync_audit",
        UiAction::SyncOffer => "sync_offer",
        UiAction::SyncOpen { .. } => "sync_open",
        UiAction::SyncPair { .. } => "sync_pair",
        UiAction::SyncPing { .. } => "sync_ping",
        UiAction::SyncSetup => "sync_setup",
        UiAction::SyncStatus => "sync_status",
        UiAction::BookmarkBackup => "bookmark_backup",
        UiAction::BookmarkRestore { .. } => "bookmark_restore",
        UiAction::HistoryBackup => "history_backup",
        UiAction::HistoryRestore { .. } => "history_restore",
        UiAction::SyncBookmarkSend { .. } => "sync_bookmark_send",
        UiAction::SyncPeerGrant { .. } => "sync_peer_grant",
        UiAction::PasswordOp { .. } => "password_op",
        _ => "other_ui_action",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dom_path_rejects_empty_and_non_numeric_segments() {
        assert_eq!(parse_dom_path_segments("0.1.2"), Some(vec![0, 1, 2]));
        assert_eq!(parse_dom_path_segments(""), None);
        assert_eq!(parse_dom_path_segments("0..1"), None);
        assert_eq!(parse_dom_path_segments("0.a"), None);
        assert_eq!(parse_dom_path_segments(&"1.".repeat(200)), None);
    }

    #[test]
    fn chunk_fraction_and_tab_lines() {
        assert_eq!(parse_chunk_fraction(Some("chunk=3/10")), Some(0.3));
        assert_eq!(parse_chunk_fraction(Some("chunk=0/0")), None);
        assert_eq!(parse_chunk_fraction(None), None);
        assert_eq!(
            build_cli_tab_activate_line("peer1", 4, true),
            "tab -activate 4 --device peer1 --focus"
        );
        assert_eq!(
            build_cli_tab_send_line(
                "peer1",
                &[
                    "https://example.com/".into(),
                    "javascript:alert(1)".into(),
                    "http://ok.test/ a".into()
                ]
            ),
            "tab -send peer1 https://example.com/"
        );
        assert_eq!(split_ids(" 1  2 "), vec!["1".to_string(), "2".to_string()]);
        assert_eq!(nonempty_opt("  ".into()), None);
    }
}
