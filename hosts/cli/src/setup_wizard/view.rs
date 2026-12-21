//! EN: ratatui rendering for `bmxt setup` (hub / spokes / progress). Text via `t_cli` (EN + JA).
//! JA: `bmxt setup` の ratatui 描画（ハブ／スポーク／進捗）。文言は `t_cli`（EN + JA）。

use std::io::{self, Write};

use crossterm::cursor::MoveTo;
use crossterm::queue;
use crossterm::style::Print;
use ratatui::prelude::*;
use ratatui::widgets::{Block, Borders, List, ListItem, ListState, Paragraph, Wrap};
use unicode_width::{UnicodeWidthChar, UnicodeWidthStr};

use super::model::{
    language_name, AddPushState, AutostartChoice, BrowserPhase, ExtensionInfo, HostChoice,
    HostMode, HubItem, Model, PushOutcome, Screen, HOST_CHOICES, HUB_ITEMS, LANGUAGES,
};
use crate::msgs::t_cli;

/// EN: Shared `id` so terminals treat every wrapped row as one hyperlink.
/// JA: 折り返した各行を 1 つのリンクとして扱わせるための共通 `id`。
const SETUP_LINK_ID: &str = "bmxt-setup-url";

/// EN: A hyperlink drawn after the ratatui frame: full URI + the screen rows that show it.
/// JA: ratatui の描画後に重ねるリンク。完全な URI と、それを表示している画面上の各行。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkOverlay {
    pub uri: String,
    pub rows: Vec<LinkRow>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct LinkRow {
    pub x: u16,
    pub y: u16,
    pub text: String,
}

/**
 * EN: Spokes are framed by top and bottom rules only, so copying a wrapped value never picks up
 *     a side border character.
 * JA: 各画面の枠は上下の横線のみ。折り返した値を手でコピーしても左右の枠線が混ざらない。
 */
fn frame_block() -> Block<'static> {
    Block::default().borders(Borders::TOP | Borders::BOTTOM)
}

/**
 * EN: Split `text` into rows of at most `width` display columns (character-level, CJK aware).
 * JA: `text` を表示幅 `width` 以下の行に分割する（文字単位・全角対応）。
 */
fn chunk_by_width(text: &str, width: usize) -> Vec<String> {
    let mut rows: Vec<String> = Vec::new();
    if width == 0 {
        return rows;
    }
    let mut current = String::new();
    let mut used: usize = 0;
    for ch in text.chars() {
        let w = ch.width().unwrap_or(0);
        if used + w > width && !current.is_empty() {
            rows.push(std::mem::take(&mut current));
            used = 0;
        }
        current.push(ch);
        used += w;
    }
    if !current.is_empty() {
        rows.push(current);
    }
    rows
}

/**
 * EN: The URI inside OSC 8 must be plain printable ASCII (no ESC / BEL / C1 injection).
 * JA: OSC 8 内の URI は表示可能な ASCII のみ（ESC / BEL / C1 の混入を防ぐ）。
 */
fn is_safe_link_uri(uri: &str) -> bool {
    !uri.is_empty() && uri.chars().all(|c| c.is_ascii_graphic())
}

/**
 * EN: Visible link text may be any language but must not contain control characters.
 * JA: 表示文字列は多言語可。ただし制御文字は不可。
 */
fn is_safe_link_label(text: &str) -> bool {
    !text.is_empty() && !text.chars().any(|c| c.is_control())
}

/**
 * EN: Legacy Windows consoles print unknown escapes literally; Windows Terminal sets `WT_SESSION`.
 *     Other terminals ignore OSC 8 when unsupported.
 * JA: 旧来の Windows コンソールは未知のエスケープをそのまま表示する。Windows Terminal は
 *     `WT_SESSION` を設定する。その他の端末は OSC 8 非対応なら無視する。
 */
fn hyperlinks_enabled() -> bool {
    if cfg!(windows) {
        return std::env::var_os("WT_SESSION").is_some();
    }
    match std::env::var("TERM") {
        Ok(term) => term != "dumb",
        Err(_) => true,
    }
}

/**
 * EN: Re-print each link row (the "open the setup page" label) wrapped in OSC 8 with the same
 *     `id` + full URI, so clicking any of them opens the whole URL. Rewrites the same characters
 *     ratatui already drew.
 * JA: リンク行（「セットアップページを開く」）を、同じ `id` と完全な URI を持つ OSC 8 で囲んで
 *     書き直す。どの行をクリックしても URL 全体が開く。ratatui が描いたのと同じ文字を上書き
 *     するだけ。
 */
pub fn write_link_overlay<W: Write>(out: &mut W, overlay: &LinkOverlay) -> io::Result<()> {
    if !hyperlinks_enabled() {
        return Ok(());
    }
    write_link_rows(out, overlay)
}

fn write_link_rows<W: Write>(out: &mut W, overlay: &LinkOverlay) -> io::Result<()> {
    if !is_safe_link_uri(&overlay.uri) {
        return Ok(());
    }
    for row in &overlay.rows {
        if !is_safe_link_label(&row.text) {
            return Ok(());
        }
    }
    for row in &overlay.rows {
        let open = format!("\x1b]8;id={SETUP_LINK_ID};{}\x1b\\", overlay.uri);
        let close = "\x1b]8;;\x1b\\";
        queue!(
            out,
            MoveTo(row.x, row.y),
            Print(open),
            Print(&row.text),
            Print(close)
        )?;
    }
    out.flush()
}

fn mark(on: bool) -> &'static str {
    if on {
        "[x]"
    } else {
        "[ ]"
    }
}

fn hub_status(model: &Model, item: HubItem) -> (String, Style) {
    let ok = Style::default().fg(Color::Green);
    let todo = Style::default().fg(Color::Yellow);
    let plain = Style::default();
    match item {
        HubItem::Language => (language_name(&model.active_locale()).to_string(), ok),
        HubItem::Family => {
            if model.env.family_existing {
                (
                    t_cli(
                        "cmd.cli.setup.tui.familyExisting",
                        &[("id", model.env.family_short.as_str())],
                    ),
                    ok,
                )
            } else {
                (t_cli("cmd.cli.setup.tui.familyNew", &[]), plain)
            }
        }
        HubItem::Host if model.host_error.is_some() => {
            let reason = model.host_error.clone().unwrap_or_default();
            (
                t_cli(
                    "cmd.cli.setup.tui.hostFailed",
                    &[("reason", reason.as_str())],
                ),
                Style::default().fg(Color::Red),
            )
        }
        HubItem::Host if model.host_chosen && model.host == HostMode::Unknown => {
            (t_cli("cmd.cli.setup.tui.hostPreparing", &[]), todo)
        }
        HubItem::Host => match &model.host {
            HostMode::Unknown => {
                if model.env.daemon_running {
                    (t_cli("cmd.cli.setup.tui.hostDaemon", &[]), plain)
                } else {
                    (t_cli("cmd.cli.setup.tui.hostUnknown", &[]), plain)
                }
            }
            HostMode::ThisProcess => (t_cli("cmd.cli.setup.tui.hostThis", &[]), ok),
            HostMode::Resident { daemon: true } => (t_cli("cmd.cli.setup.tui.hostDaemon", &[]), ok),
            HostMode::Resident { daemon: false } => {
                (t_cli("cmd.cli.setup.tui.hostResident", &[]), ok)
            }
        },
        HubItem::Browser if model.joined_via_fallback() => {
            (t_cli("cmd.cli.setup.tui.browserJoinedFallback", &[]), ok)
        }
        HubItem::Browser => match &model.browser {
            BrowserPhase::Idle | BrowserPhase::Starting => {
                (t_cli("cmd.cli.setup.tui.browserNotYet", &[]), todo)
            }
            BrowserPhase::Waiting { .. } => (t_cli("cmd.cli.setup.tui.browserWaiting", &[]), todo),
            BrowserPhase::Pending { .. } => (t_cli("cmd.cli.setup.tui.browserPending", &[]), todo),
            BrowserPhase::Approved => {
                let (browser, version) = match &model.ext {
                    Some(ext) => (ext.browser.clone(), ext.version.clone()),
                    None => (String::new(), String::new()),
                };
                (
                    t_cli(
                        "cmd.cli.setup.tui.browserApproved",
                        &[("browser", browser.as_str()), ("version", version.as_str())],
                    ),
                    ok,
                )
            }
            BrowserPhase::Failed { reason } => (
                t_cli(
                    "cmd.cli.setup.tui.browserFailed",
                    &[("reason", reason.as_str())],
                ),
                Style::default().fg(Color::Red),
            ),
        },
        HubItem::AddBrowser => {
            if model.add_browser_blocked() {
                (t_cli("cmd.cli.setup.tui.addBrowserBlocked", &[]), todo)
            } else if !model.linked.is_empty() {
                let count = model.linked.len().to_string();
                (
                    t_cli(
                        "cmd.cli.setup.tui.addBrowserCount",
                        &[("count", count.as_str())],
                    ),
                    ok,
                )
            } else if model.add.phase != BrowserPhase::Idle {
                (t_cli("cmd.cli.setup.tui.addBrowserInProgress", &[]), todo)
            } else {
                (t_cli("cmd.cli.setup.tui.addBrowserNone", &[]), plain)
            }
        }
        HubItem::Settings => {
            let key = if !model.choices.push_settings {
                "cmd.cli.setup.tui.settingsSkip"
            } else if model.choices.include_images {
                "cmd.cli.setup.tui.settingsPushImages"
            } else {
                "cmd.cli.setup.tui.settingsPush"
            };
            (t_cli(key, &[]), plain)
        }
        HubItem::Autostart => {
            let key = match model.choices.autostart {
                AutostartChoice::Unchanged => "cmd.cli.setup.tui.autostartUnchanged",
                AutostartChoice::Register => "cmd.cli.setup.tui.autostartRegister",
                AutostartChoice::Remove => "cmd.cli.setup.tui.autostartRemove",
            };
            (t_cli(key, &[]), plain)
        }
        HubItem::Mcp => (mark(model.choices.mcp_cursor).to_string(), plain),
        HubItem::SaveAnswers => (mark(model.choices.save_answers).to_string(), plain),
        HubItem::Begin => {
            if model.ready_to_begin() {
                (t_cli("cmd.cli.setup.tui.beginReady", &[]), ok)
            } else {
                (t_cli("cmd.cli.setup.tui.beginBlocked", &[]), todo)
            }
        }
    }
}

fn hub_label(item: HubItem) -> String {
    let key = match item {
        HubItem::Language => "cmd.cli.setup.tui.language",
        HubItem::Family => "cmd.cli.setup.tui.family",
        HubItem::Host => "cmd.cli.setup.tui.host",
        HubItem::Browser => "cmd.cli.setup.tui.browser",
        HubItem::AddBrowser => "cmd.cli.setup.tui.addBrowser",
        HubItem::Settings => "cmd.cli.setup.tui.settings",
        HubItem::Autostart => "cmd.cli.setup.tui.autostart",
        HubItem::Mcp => "cmd.cli.setup.tui.mcp",
        HubItem::SaveAnswers => "cmd.cli.setup.tui.saveAnswers",
        HubItem::Begin => "cmd.cli.setup.tui.begin",
    };
    t_cli(key, &[])
}

/** EN: Warnings shown under the hub (existing state that setup will touch). */
pub fn warnings(model: &Model) -> Vec<String> {
    let mut out = vec![t_cli("cmd.cli.setup.tui.warnOverwrite", &[])];
    if model.env.family_existing {
        out.push(t_cli("cmd.cli.setup.tui.warnFamilyExisting", &[]));
    }
    if model.env.daemon_running {
        out.push(t_cli("cmd.cli.setup.tui.warnDaemon", &[]));
    }
    if model.choices.push_settings && model.env.cli_settings_custom > 0 {
        let count = model.env.cli_settings_custom.to_string();
        out.push(t_cli(
            "cmd.cli.setup.tui.warnCliCustom",
            &[("count", count.as_str())],
        ));
    }
    if let Some(ext) = &model.ext {
        if ext.settings_customized && model.choices.push_settings {
            out.push(t_cli("cmd.cli.setup.tui.warnExtCustom", &[]));
        }
        let missing = ext.missing_features();
        if !missing.is_empty() {
            let joined = missing.join(", ");
            out.push(t_cli(
                "cmd.cli.setup.tui.warnExtOld",
                &[
                    ("version", ext.version.as_str()),
                    ("missing", joined.as_str()),
                ],
            ));
        }
    }
    if model.choices.autostart == AutostartChoice::Register && model.env.autostart_existing {
        out.push(t_cli("cmd.cli.setup.tui.warnAutostartExisting", &[]));
    }
    if model.choices.mcp_cursor && model.env.mcp_existing {
        out.push(t_cli("cmd.cli.setup.tui.warnMcpExisting", &[]));
    }
    out
}

/**
 * EN: First screen: pick the UI language. The prompt is bilingual because the reader may not
 *     understand the current locale yet; language names are shown in their own script.
 * JA: 最初の画面で UI 言語を選ぶ。現在の言語を読めない可能性があるため案内は 2 言語併記。
 *     言語名はそれぞれの言語で表示する。
 */
fn render_language(frame: &mut Frame, area: Rect, model: &Model) {
    let block = frame_block().title(t_cli("cmd.cli.setup.tui.languageTitle", &[]));
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(2), Constraint::Min(1)])
        .split(inner);
    frame.render_widget(
        Paragraph::new(t_cli("cmd.cli.setup.tui.languagePrompt", &[])).wrap(Wrap { trim: false }),
        chunks[0],
    );
    let items: Vec<ListItem> = LANGUAGES
        .iter()
        .map(|(_, name)| ListItem::new(Line::from(*name)))
        .collect();
    let mut state = ListState::default();
    state.select(Some(model.language_cursor));
    let list = List::new(items)
        .highlight_symbol("> ")
        .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
    frame.render_stateful_widget(list, chunks[1], &mut state);
}

/**
 * EN: Second screen: keep the browser connected via an always-on daemon or via the REPL hub.
 * JA: 2 番目の画面。常時稼働の daemon で接続を保つか、REPL のハブで保つかを選ぶ。
 */
fn render_host_choice(frame: &mut Frame, area: Rect, model: &Model) {
    let block = frame_block().title(t_cli("cmd.cli.setup.tui.hostChoiceTitle", &[]));
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let mut prompt = vec![Line::from(t_cli("cmd.cli.setup.tui.hostChoicePrompt", &[]))];
    if model.env.daemon_running {
        prompt.push(Line::from(Span::styled(
            t_cli("cmd.cli.setup.tui.hostChoiceDaemonRunning", &[]),
            Style::default().fg(Color::Green),
        )));
    }
    let prompt_height = (prompt.len() as u16).saturating_add(1);
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([Constraint::Length(prompt_height), Constraint::Min(1)])
        .split(inner);
    frame.render_widget(Paragraph::new(prompt).wrap(Wrap { trim: false }), chunks[0]);
    let mut lines: Vec<Line> = Vec::new();
    for (index, choice) in HOST_CHOICES.iter().enumerate() {
        let (label_key, desc_key) = match choice {
            HostChoice::Daemon => (
                "cmd.cli.setup.tui.hostChoiceDaemon",
                "cmd.cli.setup.tui.hostChoiceDaemonDesc",
            ),
            HostChoice::Repl => (
                "cmd.cli.setup.tui.hostChoiceRepl",
                "cmd.cli.setup.tui.hostChoiceReplDesc",
            ),
        };
        let selected = index == model.host_cursor;
        let label_style = if selected {
            Style::default().add_modifier(Modifier::REVERSED)
        } else {
            Style::default()
        };
        let marker = if selected { "> " } else { "  " };
        lines.push(Line::from(Span::styled(
            format!("{marker}{}", t_cli(label_key, &[])),
            label_style,
        )));
        lines.push(Line::from(Span::styled(
            format!("    {}", t_cli(desc_key, &[])),
            Style::default().fg(Color::DarkGray),
        )));
        lines.push(Line::from(""));
    }
    frame.render_widget(Paragraph::new(lines).wrap(Wrap { trim: false }), chunks[1]);
}

/** EN: How to start / stop the daemon — shown once the host is chosen. */
pub fn memo_lines(model: &Model) -> Vec<String> {
    if !model.host_chosen || matches!(model.screen, Screen::Language | Screen::HostChoice) {
        return Vec::new();
    }
    vec![t_cli("cmd.cli.setup.tui.memoDaemon", &[])]
}

/** EN: Pad `text` with spaces to `width` display columns (CJK counts as 2). */
fn pad_to_width(text: &str, width: usize) -> String {
    let used = UnicodeWidthStr::width(text);
    let mut out = text.to_string();
    for _ in used..width {
        out.push(' ');
    }
    out
}

fn render_hub(frame: &mut Frame, area: Rect, model: &Model) {
    let label_width = HUB_ITEMS
        .iter()
        .map(|item| UnicodeWidthStr::width(hub_label(*item).as_str()))
        .max()
        .unwrap_or(0)
        + 2;
    let items: Vec<ListItem> = HUB_ITEMS
        .iter()
        .map(|item| {
            let (status, style) = hub_status(model, *item);
            // EN: With an existing Family, adding a browser is the main task — emphasize it.
            let label_style = if *item == HubItem::AddBrowser && model.env.family_existing {
                Style::default()
                    .fg(Color::Cyan)
                    .add_modifier(Modifier::BOLD)
            } else {
                Style::default()
            };
            ListItem::new(Line::from(vec![
                Span::styled(pad_to_width(&hub_label(*item), label_width), label_style),
                Span::styled(status, style),
            ]))
        })
        .collect();
    let mut state = ListState::default();
    state.select(Some(model.cursor));
    let list = List::new(items)
        .block(frame_block())
        .highlight_symbol("> ")
        .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
    frame.render_stateful_widget(list, area, &mut state);
}

/**
 * EN: Waiting screen: every row is split by display width (no ratatui wrap) so the label rows
 *     have known positions for the hyperlink overlay. The manual-copy URL stays plain text:
 *     some terminals cannot select text inside an OSC 8 link.
 * JA: 待機画面: 各行を表示幅で自前に分割する（ratatui の折り返しは使わない）。ラベル行の位置が
 *     確定し、リンクを重ねられる。手動コピー用の URL は単純なテキストのまま（OSC 8 リンク内の
 *     文字を選択できない端末があるため）。
 */
fn render_browser_waiting(
    frame: &mut Frame,
    area: Rect,
    url: &str,
    title_key: &str,
) -> Option<LinkOverlay> {
    let block = frame_block().title(t_cli(title_key, &[]));
    let inner = block.inner(area);
    frame.render_widget(block, area);
    let width = inner.width as usize;
    if width == 0 || inner.height == 0 {
        return None;
    }
    let link_style = Style::default()
        .fg(Color::Cyan)
        .add_modifier(Modifier::BOLD | Modifier::UNDERLINED);
    let mut lines: Vec<Line> = Vec::new();
    let mut link_lines: Vec<(usize, String)> = Vec::new();
    for row in chunk_by_width(&t_cli("cmd.cli.setup.tui.browserUrl", &[]), width) {
        lines.push(Line::from(row));
    }
    lines.push(Line::from(""));
    for row in chunk_by_width(&t_cli("cmd.cli.setup.tui.browserLinkLabel", &[]), width) {
        link_lines.push((lines.len(), row.clone()));
        lines.push(Line::from(Span::styled(row, link_style)));
    }
    lines.push(Line::from(""));
    for row in chunk_by_width(&t_cli("cmd.cli.setup.tui.browserUrlFallback", &[]), width) {
        lines.push(Line::from(Span::styled(
            row,
            Style::default().fg(Color::DarkGray),
        )));
    }
    for row in chunk_by_width(url, width) {
        lines.push(Line::from(row));
    }
    lines.push(Line::from(""));
    for row in chunk_by_width(&t_cli("cmd.cli.setup.tui.browserOpenHint", &[]), width) {
        lines.push(Line::from(row));
    }
    frame.render_widget(Paragraph::new(lines), inner);

    let mut rows: Vec<LinkRow> = Vec::new();
    for (index, text) in link_lines {
        if index >= inner.height as usize {
            break;
        }
        rows.push(LinkRow {
            x: inner.x,
            y: inner.y + index as u16,
            text,
        });
    }
    if rows.is_empty() {
        return None;
    }
    Some(LinkOverlay {
        uri: url.to_string(),
        rows,
    })
}

fn render_browser(frame: &mut Frame, area: Rect, model: &Model) -> Option<LinkOverlay> {
    if let BrowserPhase::Waiting { url } = &model.browser {
        return render_browser_waiting(frame, area, url, "cmd.cli.setup.tui.browser");
    }
    let mut lines: Vec<Line> = Vec::new();
    match &model.browser {
        BrowserPhase::Idle | BrowserPhase::Starting => {
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserStarting", &[])));
        }
        BrowserPhase::Waiting { .. } => {}
        BrowserPhase::Pending { sas } => {
            if let Some(ext) = &model.ext {
                lines.push(Line::from(t_cli(
                    "cmd.cli.setup.tui.browserClaimer",
                    &[
                        ("browser", ext.browser.as_str()),
                        ("version", ext.version.as_str()),
                    ],
                )));
            }
            lines.push(Line::from(""));
            lines.push(Line::from(Span::styled(
                t_cli("cmd.cli.setup.tui.browserSas", &[("sas", sas.as_str())]),
                Style::default()
                    .add_modifier(Modifier::BOLD)
                    .fg(Color::Cyan),
            )));
            lines.push(Line::from(""));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserSasHint", &[])));
        }
        BrowserPhase::Approved => {
            lines.push(Line::from(t_cli(
                "cmd.cli.setup.tui.browserApprovedHint",
                &[],
            )));
        }
        BrowserPhase::Failed { reason } => {
            lines.push(Line::from(t_cli(
                "cmd.cli.setup.tui.browserFailed",
                &[("reason", reason.as_str())],
            )));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserRetryHint", &[])));
        }
    }
    let para = Paragraph::new(lines)
        .wrap(Wrap { trim: false })
        .block(frame_block().title(t_cli("cmd.cli.setup.tui.browser", &[])));
    frame.render_widget(para, area);
    None
}

fn outcome_text(outcome: &PushOutcome) -> String {
    match outcome {
        PushOutcome::Sent => t_cli("cmd.cli.setup.tui.addOutcomeSent", &[]),
        PushOutcome::Declined => t_cli("cmd.cli.setup.tui.addOutcomeDeclined", &[]),
        PushOutcome::Unsupported => t_cli("cmd.cli.setup.tui.addOutcomeUnsupported", &[]),
        PushOutcome::Failed(error) => t_cli(
            "cmd.cli.setup.tui.addOutcomeFailed",
            &[("error", error.as_str())],
        ),
    }
}

fn ext_names(ext: Option<&ExtensionInfo>) -> (String, String) {
    match ext {
        Some(ext) => (ext.browser.clone(), ext.version.clone()),
        None => (String::new(), String::new()),
    }
}

/**
 * EN: Add-browser spoke: same claim screens as the browser spoke, then the per-browser push
 *     question and the list of browsers added in this run.
 * JA: ブラウザ追加スポーク。受付画面はブラウザ拡張機能スポークと同じで、承認後はその
 *     ブラウザへの設定送信の確認と、この実行で追加したブラウザの一覧を出す。
 */
fn render_add(frame: &mut Frame, area: Rect, model: &Model) -> Option<LinkOverlay> {
    let title_key = "cmd.cli.setup.tui.addBrowser";
    if let BrowserPhase::Waiting { url } = &model.add.phase {
        return render_browser_waiting(frame, area, url, title_key);
    }
    let (browser, version) = ext_names(model.add.ext.as_ref());
    let mut lines: Vec<Line> = Vec::new();
    match &model.add.phase {
        BrowserPhase::Idle | BrowserPhase::Starting | BrowserPhase::Waiting { .. } => {
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserStarting", &[])));
        }
        BrowserPhase::Pending { sas } => {
            if model.add.ext.is_some() {
                lines.push(Line::from(t_cli(
                    "cmd.cli.setup.tui.browserClaimer",
                    &[("browser", browser.as_str()), ("version", version.as_str())],
                )));
            }
            lines.push(Line::from(""));
            lines.push(Line::from(Span::styled(
                t_cli("cmd.cli.setup.tui.browserSas", &[("sas", sas.as_str())]),
                Style::default()
                    .add_modifier(Modifier::BOLD)
                    .fg(Color::Cyan),
            )));
            lines.push(Line::from(""));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserSasHint", &[])));
        }
        BrowserPhase::Approved => {
            lines.push(Line::from(Span::styled(
                t_cli(
                    "cmd.cli.setup.tui.addJoined",
                    &[("browser", browser.as_str()), ("version", version.as_str())],
                ),
                Style::default().fg(Color::Green),
            )));
            lines.push(Line::from(""));
            match &model.add.push {
                Some(AddPushState::Ask) => {
                    lines.push(Line::from(t_cli("cmd.cli.setup.tui.addPushAsk", &[])));
                    if model
                        .add
                        .ext
                        .as_ref()
                        .is_some_and(|e| e.settings_customized)
                    {
                        lines.push(Line::from(Span::styled(
                            format!("! {}", t_cli("cmd.cli.setup.tui.warnExtCustom", &[])),
                            Style::default().fg(Color::Yellow),
                        )));
                    }
                    lines.push(Line::from(t_cli(
                        "cmd.cli.setup.tui.addPushImages",
                        &[("mark", mark(model.add.include_images))],
                    )));
                    lines.push(Line::from(""));
                    lines.push(Line::from(t_cli("cmd.cli.setup.tui.addPushAskHint", &[])));
                }
                Some(AddPushState::Pushing) => {
                    lines.push(Line::from(t_cli("cmd.cli.setup.tui.addPushing", &[])));
                }
                Some(AddPushState::Finished(outcome)) => {
                    lines.push(Line::from(outcome_text(outcome)));
                    lines.push(Line::from(""));
                    lines.push(Line::from(t_cli("cmd.cli.setup.tui.addLinkedHeader", &[])));
                    for linked in &model.linked {
                        let id = linked.ext.device_id.clone().unwrap_or_default();
                        let short: String = id.chars().take(12).collect();
                        let result = outcome_text(&linked.outcome);
                        lines.push(Line::from(t_cli(
                            "cmd.cli.setup.tui.addLinkedRow",
                            &[
                                ("browser", linked.ext.browser.as_str()),
                                ("version", linked.ext.version.as_str()),
                                ("id", short.as_str()),
                                ("result", result.as_str()),
                            ],
                        )));
                    }
                    lines.push(Line::from(""));
                    lines.push(Line::from(t_cli("cmd.cli.setup.tui.addFinishedHint", &[])));
                }
                None => {}
            }
        }
        BrowserPhase::Failed { reason } => {
            lines.push(Line::from(t_cli(
                "cmd.cli.setup.tui.browserFailed",
                &[("reason", reason.as_str())],
            )));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserRetryHint", &[])));
        }
    }
    let para = Paragraph::new(lines)
        .wrap(Wrap { trim: false })
        .block(frame_block().title(t_cli(title_key, &[])));
    frame.render_widget(para, area);
    None
}

fn render_fallback(frame: &mut Frame, area: Rect, model: &Model) {
    let mut lines: Vec<Line> = vec![
        Line::from(t_cli("cmd.cli.setup.tui.fallbackIntro", &[])),
        Line::from(""),
    ];
    match &model.fallback {
        Some(info) => {
            lines.push(Line::from(Span::styled(
                info.invite.clone(),
                Style::default().add_modifier(Modifier::BOLD),
            )));
            lines.push(Line::from(""));
            lines.push(Line::from(t_cli(
                "cmd.cli.setup.tui.fallbackPasteHint",
                &[],
            )));
            match &info.ticket_path {
                Some(path) => lines.push(Line::from(t_cli(
                    "cmd.cli.setup.tui.fallbackTicketWritten",
                    &[("path", path.as_str())],
                ))),
                None => lines.push(Line::from(t_cli(
                    "cmd.cli.setup.tui.fallbackTicketHint",
                    &[],
                ))),
            }
            lines.push(Line::from(t_cli(
                "cmd.cli.setup.tui.fallbackSecretWarn",
                &[],
            )));
            lines.push(Line::from(""));
            match &model.fallback_peer {
                Some(id) => lines.push(Line::from(Span::styled(
                    t_cli("cmd.cli.setup.tui.fallbackJoined", &[("id", id.as_str())]),
                    Style::default().fg(Color::Green),
                ))),
                None => lines.push(Line::from(t_cli("cmd.cli.setup.tui.fallbackWaiting", &[]))),
            }
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.fallbackNoPush", &[])));
        }
        None => lines.push(Line::from(t_cli(
            "cmd.cli.setup.tui.fallbackUnavailable",
            &[],
        ))),
    }
    let para = Paragraph::new(lines)
        .wrap(Wrap { trim: false })
        .block(frame_block().title(t_cli("cmd.cli.setup.tui.fallbackTitle", &[])));
    frame.render_widget(para, area);
}

fn render_settings(frame: &mut Frame, area: Rect, model: &Model) {
    let lines = vec![
        Line::from(t_cli(
            "cmd.cli.setup.tui.settingsPushToggle",
            &[("mark", mark(model.choices.push_settings))],
        )),
        Line::from(t_cli(
            "cmd.cli.setup.tui.settingsImagesToggle",
            &[("mark", mark(model.choices.include_images))],
        )),
        Line::from(""),
        Line::from(t_cli("cmd.cli.setup.tui.settingsNote", &[])),
    ];
    let para = Paragraph::new(lines)
        .wrap(Wrap { trim: false })
        .block(frame_block().title(t_cli("cmd.cli.setup.tui.settings", &[])));
    frame.render_widget(para, area);
}

fn render_log(frame: &mut Frame, area: Rect, model: &Model, title_key: &str) {
    let visible = area.height.saturating_sub(2) as usize;
    let start = model.log.len().saturating_sub(visible);
    let lines: Vec<Line> = model.log[start..]
        .iter()
        .map(|l| Line::from(l.clone()))
        .collect();
    let para = Paragraph::new(lines)
        .wrap(Wrap { trim: false })
        .block(frame_block().title(t_cli(title_key, &[])));
    frame.render_widget(para, area);
}

fn footer_key(model: &Model) -> &'static str {
    match model.screen {
        Screen::Language => "cmd.cli.setup.tui.keysLanguage",
        Screen::HostChoice => "cmd.cli.setup.tui.keysHostChoice",
        Screen::Hub => "cmd.cli.setup.tui.keysHub",
        Screen::Browser => "cmd.cli.setup.tui.keysBrowser",
        Screen::AddBrowser => "cmd.cli.setup.tui.keysAddBrowser",
        Screen::Settings => "cmd.cli.setup.tui.keysSettings",
        Screen::Fallback => "cmd.cli.setup.tui.keysFallback",
        Screen::Running => "cmd.cli.setup.tui.keysRunning",
        Screen::Done => "cmd.cli.setup.tui.keysDone",
    }
}

/**
 * EN: Draw one frame. Returns the hyperlink to overlay after the frame (setup URL only).
 * JA: 1 フレームを描画する。描画後に重ねるリンク（セットアップ URL のみ）を返す。
 */
pub fn render(frame: &mut Frame, model: &Model) -> Option<LinkOverlay> {
    let warn_lines = if matches!(
        model.screen,
        Screen::Language | Screen::HostChoice | Screen::AddBrowser
    ) {
        Vec::new()
    } else {
        warnings(model)
    };
    let memo = memo_lines(model);
    let warn_height = ((warn_lines.len() + memo.len()) as u16)
        .saturating_add(2)
        .min(12);
    let chunks = Layout::default()
        .direction(Direction::Vertical)
        .constraints([
            Constraint::Length(1),
            Constraint::Min(8),
            Constraint::Length(warn_height),
            Constraint::Length(1),
        ])
        .split(frame.area());
    frame.render_widget(
        Paragraph::new(Span::styled(
            t_cli("cmd.cli.setup.page.title", &[]),
            Style::default().add_modifier(Modifier::BOLD),
        )),
        chunks[0],
    );
    let mut overlay: Option<LinkOverlay> = None;
    match model.screen {
        Screen::Language => render_language(frame, chunks[1], model),
        Screen::HostChoice => render_host_choice(frame, chunks[1], model),
        Screen::Hub => render_hub(frame, chunks[1], model),
        Screen::Browser => overlay = render_browser(frame, chunks[1], model),
        Screen::AddBrowser => overlay = render_add(frame, chunks[1], model),
        Screen::Settings => render_settings(frame, chunks[1], model),
        Screen::Fallback => render_fallback(frame, chunks[1], model),
        Screen::Running => render_log(frame, chunks[1], model, "cmd.cli.setup.tui.runTitle"),
        Screen::Done => render_log(frame, chunks[1], model, "cmd.cli.setup.tui.doneTitle"),
    }
    let mut warn: Vec<Line> = warn_lines
        .into_iter()
        .map(|w| {
            Line::from(Span::styled(
                format!("! {w}"),
                Style::default().fg(Color::Yellow),
            ))
        })
        .collect();
    for line in memo {
        warn.push(Line::from(Span::styled(
            format!("i {line}"),
            Style::default().fg(Color::Cyan),
        )));
    }
    frame.render_widget(
        Paragraph::new(warn)
            .wrap(Wrap { trim: false })
            .block(Block::default().borders(Borders::TOP)),
        chunks[2],
    );
    frame.render_widget(
        Paragraph::new(Span::styled(
            t_cli(footer_key(model), &[]),
            Style::default().fg(Color::DarkGray),
        )),
        chunks[3],
    );
    overlay
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunk_by_width_splits_ascii_and_cjk_by_columns() {
        assert_eq!(chunk_by_width("abcdefg", 3), vec!["abc", "def", "g"]);
        assert_eq!(chunk_by_width("あいう", 4), vec!["あい", "う"]);
        assert_eq!(chunk_by_width("aあb", 2), vec!["a", "あ", "b"]);
        assert!(chunk_by_width("abc", 0).is_empty());
    }

    #[test]
    fn link_rows_share_id_and_full_uri() {
        let overlay = LinkOverlay {
            uri: "http://127.0.0.1:17653/setup#c=abcDEF".into(),
            rows: vec![
                LinkRow {
                    x: 0,
                    y: 3,
                    text: "http://127.0.0.1:17653/se".into(),
                },
                LinkRow {
                    x: 0,
                    y: 4,
                    text: "tup#c=abcDEF".into(),
                },
            ],
        };
        let mut out: Vec<u8> = Vec::new();
        write_link_rows(&mut out, &overlay).expect("write");
        let text = String::from_utf8(out).expect("utf8");
        let open = format!("\x1b]8;id={SETUP_LINK_ID};http://127.0.0.1:17653/setup#c=abcDEF\x1b\\");
        assert_eq!(text.matches(open.as_str()).count(), 2);
        assert_eq!(text.matches("\x1b]8;;\x1b\\").count(), 2);
        assert!(text.contains("tup#c=abcDEF"));
    }

    #[test]
    fn pad_to_width_counts_cjk_as_two_columns() {
        assert_eq!(pad_to_width("言語", 6), "言語  ");
        assert_eq!(pad_to_width("Family", 8), "Family  ");
        assert_eq!(pad_to_width("長いラベル", 4), "長いラベル");
    }

    #[test]
    fn link_label_may_be_japanese_but_not_control() {
        assert!(is_safe_link_label("▶ セットアップページを開く"));
        assert!(!is_safe_link_label("open\x1b]8;;"));
        assert!(!is_safe_link_uri("http://x/あ"));
    }

    #[test]
    fn link_overlay_refuses_control_characters() {
        let overlay = LinkOverlay {
            uri: "http://x/\x1b]0;pwned\x07".into(),
            rows: vec![LinkRow {
                x: 0,
                y: 0,
                text: "http://x/".into(),
            }],
        };
        let mut out: Vec<u8> = Vec::new();
        write_link_rows(&mut out, &overlay).expect("write");
        assert!(out.is_empty());
    }

    #[test]
    fn waiting_screen_reports_url_rows_without_side_borders() {
        let backend = ratatui::backend::TestBackend::new(24, 20);
        let mut terminal = Terminal::new(backend).expect("terminal");
        let url = "http://127.0.0.1:17653/setup#c=qwJ65QT-aFik0cDzoqhBXUl1lu2gTjICr2dWUF2Dg8I";
        let mut overlay = None;
        terminal
            .draw(|f| {
                overlay = render_browser_waiting(f, f.area(), url, "cmd.cli.setup.tui.browser")
            })
            .expect("draw");
        let overlay = overlay.expect("overlay");
        assert_eq!(overlay.uri, url);
        let label = t_cli("cmd.cli.setup.tui.browserLinkLabel", &[]);
        let label_rows = chunk_by_width(&label, 24);
        let link_texts: Vec<&str> = overlay.rows.iter().map(|r| r.text.as_str()).collect();
        let label_texts: Vec<&str> = label_rows.iter().map(|r| r.as_str()).collect();
        assert_eq!(link_texts, label_texts, "only the label rows are links");
        let buffer = terminal.backend().buffer();
        let url_rows = chunk_by_width(url, 24);
        let mut found = 0;
        for y in 0..20u16 {
            let mut drawn = String::new();
            for x in 0..24u16 {
                drawn.push_str(buffer[(x, y)].symbol());
            }
            if url_rows.iter().any(|r| drawn.trim_end() == r.as_str()) {
                assert!(
                    !overlay.rows.iter().any(|r| r.y == y),
                    "URL rows stay plain text"
                );
                found += 1;
            }
        }
        assert_eq!(
            found,
            url_rows.len(),
            "URL rows start at column 0 (no left border)"
        );
        for y in 0..20u16 {
            assert_ne!(buffer[(0, y)].symbol(), "│");
            assert_ne!(buffer[(23, y)].symbol(), "│");
        }
    }

    #[test]
    fn add_browser_screen_asks_then_lists_added_browsers() {
        use crate::setup_wizard::model::{LinkedBrowser, PushOutcome};
        let mut model = Model::new(Default::default(), Default::default());
        model.screen = Screen::AddBrowser;
        model.add.phase = BrowserPhase::Approved;
        model.add.ext = Some(ExtensionInfo {
            browser: "chrome".into(),
            version: "0.97.0".into(),
            device_id: Some("ext-1".into()),
            ..ExtensionInfo::default()
        });
        model.add.push = Some(AddPushState::Ask);
        let text_of = |model: &Model| {
            let backend = ratatui::backend::TestBackend::new(100, 24);
            let mut terminal = Terminal::new(backend).expect("terminal");
            terminal
                .draw(|f| {
                    render(f, model);
                })
                .expect("draw");
            let buffer = terminal.backend().buffer().clone();
            let mut text = String::new();
            for y in 0..24u16 {
                for x in 0..100u16 {
                    text.push_str(buffer[(x, y)].symbol());
                }
                text.push('\n');
            }
            text.chars().filter(|c| *c != ' ').collect::<String>()
        };
        let compact = |key: &str| {
            t_cli(key, &[])
                .chars()
                .filter(|c| *c != ' ')
                .collect::<String>()
        };
        let asking = text_of(&model);
        assert!(asking.contains(&compact("cmd.cli.setup.tui.addPushAskHint")));
        model.linked.push(LinkedBrowser {
            ext: model.add.ext.clone().expect("ext"),
            outcome: PushOutcome::Sent,
        });
        model.add.push = Some(AddPushState::Finished(PushOutcome::Sent));
        let finished = text_of(&model);
        assert!(finished.contains(&compact("cmd.cli.setup.tui.addLinkedHeader")));
        assert!(finished.contains("chrome0.97.0"));
        assert!(finished.contains(&compact("cmd.cli.setup.tui.addFinishedHint")));
    }

    #[test]
    fn language_screen_lists_native_names_with_cursor() {
        let backend = ratatui::backend::TestBackend::new(60, 8);
        let mut terminal = Terminal::new(backend).expect("terminal");
        let model = Model::new(Default::default(), Default::default());
        assert_eq!(model.screen, Screen::Language);
        terminal
            .draw(|f| render_language(f, f.area(), &model))
            .expect("draw");
        let buffer = terminal.backend().buffer();
        let mut text = String::new();
        for y in 0..8u16 {
            for x in 0..60u16 {
                text.push_str(buffer[(x, y)].symbol());
            }
            text.push('\n');
        }
        let compact: String = text.chars().filter(|c| *c != ' ').collect();
        assert!(compact.contains("日本語"));
        assert!(
            compact.contains(">English"),
            "cursor follows env locale (default en)"
        );
    }
}
