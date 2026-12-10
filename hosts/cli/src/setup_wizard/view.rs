//! EN: ratatui rendering for `bmxt setup` (hub / spokes / progress). Text via `t_cli` (EN + JA).
//! JA: `bmxt setup` の ratatui 描画（ハブ／スポーク／進捗）。文言は `t_cli`（EN + JA）。

use ratatui::prelude::*;
use ratatui::widgets::{Block, Borders, List, ListItem, ListState, Paragraph, Wrap};

use super::model::{AutostartChoice, BrowserPhase, HostMode, HubItem, Model, Screen, HUB_ITEMS};
use crate::msgs::t_cli;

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
        HubItem::Family => {
            if model.env.family_existing {
                (
                    t_cli("cmd.cli.setup.tui.familyExisting", &[("id", model.env.family_short.as_str())]),
                    ok,
                )
            } else {
                (t_cli("cmd.cli.setup.tui.familyNew", &[]), plain)
            }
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
            HostMode::Resident { daemon: false } => (t_cli("cmd.cli.setup.tui.hostResident", &[]), ok),
        },
        HubItem::Browser if model.joined_via_fallback() => {
            (t_cli("cmd.cli.setup.tui.browserJoinedFallback", &[]), ok)
        }
        HubItem::Browser => match &model.browser {
            BrowserPhase::Idle | BrowserPhase::Starting => (t_cli("cmd.cli.setup.tui.browserNotYet", &[]), todo),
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
                t_cli("cmd.cli.setup.tui.browserFailed", &[("reason", reason.as_str())]),
                Style::default().fg(Color::Red),
            ),
        },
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
        HubItem::Family => "cmd.cli.setup.tui.family",
        HubItem::Host => "cmd.cli.setup.tui.host",
        HubItem::Browser => "cmd.cli.setup.tui.browser",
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
        out.push(t_cli("cmd.cli.setup.tui.warnCliCustom", &[("count", count.as_str())]));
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
                &[("version", ext.version.as_str()), ("missing", joined.as_str())],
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

fn render_hub(frame: &mut Frame, area: Rect, model: &Model) {
    let items: Vec<ListItem> = HUB_ITEMS
        .iter()
        .map(|item| {
            let (status, style) = hub_status(model, *item);
            ListItem::new(Line::from(vec![
                Span::raw(format!("{:<28}", hub_label(*item))),
                Span::styled(status, style),
            ]))
        })
        .collect();
    let mut state = ListState::default();
    state.select(Some(model.cursor));
    let list = List::new(items)
        .block(Block::default().borders(Borders::ALL))
        .highlight_symbol("> ")
        .highlight_style(Style::default().add_modifier(Modifier::REVERSED));
    frame.render_stateful_widget(list, area, &mut state);
}

fn render_browser(frame: &mut Frame, area: Rect, model: &Model) {
    let mut lines: Vec<Line> = Vec::new();
    match &model.browser {
        BrowserPhase::Idle | BrowserPhase::Starting => {
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserStarting", &[])));
        }
        BrowserPhase::Waiting { url } => {
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserUrl", &[])));
            lines.push(Line::from(Span::styled(
                url.clone(),
                Style::default().add_modifier(Modifier::BOLD),
            )));
            lines.push(Line::from(""));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserOpenHint", &[])));
        }
        BrowserPhase::Pending { sas } => {
            if let Some(ext) = &model.ext {
                lines.push(Line::from(t_cli(
                    "cmd.cli.setup.tui.browserClaimer",
                    &[("browser", ext.browser.as_str()), ("version", ext.version.as_str())],
                )));
            }
            lines.push(Line::from(""));
            lines.push(Line::from(Span::styled(
                t_cli("cmd.cli.setup.tui.browserSas", &[("sas", sas.as_str())]),
                Style::default().add_modifier(Modifier::BOLD).fg(Color::Cyan),
            )));
            lines.push(Line::from(""));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserSasHint", &[])));
        }
        BrowserPhase::Approved => {
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.browserApprovedHint", &[])));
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
        .block(
            Block::default()
                .borders(Borders::ALL)
                .title(t_cli("cmd.cli.setup.tui.browser", &[])),
        );
    frame.render_widget(para, area);
}

fn render_fallback(frame: &mut Frame, area: Rect, model: &Model) {
    let mut lines: Vec<Line> = vec![Line::from(t_cli("cmd.cli.setup.tui.fallbackIntro", &[])), Line::from("")];
    match &model.fallback {
        Some(info) => {
            lines.push(Line::from(Span::styled(
                info.invite.clone(),
                Style::default().add_modifier(Modifier::BOLD),
            )));
            lines.push(Line::from(""));
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.fallbackPasteHint", &[])));
            match &info.ticket_path {
                Some(path) => lines.push(Line::from(t_cli(
                    "cmd.cli.setup.tui.fallbackTicketWritten",
                    &[("path", path.as_str())],
                ))),
                None => lines.push(Line::from(t_cli("cmd.cli.setup.tui.fallbackTicketHint", &[]))),
            }
            lines.push(Line::from(t_cli("cmd.cli.setup.tui.fallbackSecretWarn", &[])));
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
        None => lines.push(Line::from(t_cli("cmd.cli.setup.tui.fallbackUnavailable", &[]))),
    }
    let para = Paragraph::new(lines).wrap(Wrap { trim: false }).block(
        Block::default()
            .borders(Borders::ALL)
            .title(t_cli("cmd.cli.setup.tui.fallbackTitle", &[])),
    );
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
    let para = Paragraph::new(lines).wrap(Wrap { trim: false }).block(
        Block::default()
            .borders(Borders::ALL)
            .title(t_cli("cmd.cli.setup.tui.settings", &[])),
    );
    frame.render_widget(para, area);
}

fn render_log(frame: &mut Frame, area: Rect, model: &Model, title_key: &str) {
    let visible = area.height.saturating_sub(2) as usize;
    let start = model.log.len().saturating_sub(visible);
    let lines: Vec<Line> = model.log[start..].iter().map(|l| Line::from(l.clone())).collect();
    let para = Paragraph::new(lines).wrap(Wrap { trim: false }).block(
        Block::default()
            .borders(Borders::ALL)
            .title(t_cli(title_key, &[])),
    );
    frame.render_widget(para, area);
}

fn footer_key(model: &Model) -> &'static str {
    match model.screen {
        Screen::Hub => "cmd.cli.setup.tui.keysHub",
        Screen::Browser => "cmd.cli.setup.tui.keysBrowser",
        Screen::Settings => "cmd.cli.setup.tui.keysSettings",
        Screen::Fallback => "cmd.cli.setup.tui.keysFallback",
        Screen::Running => "cmd.cli.setup.tui.keysRunning",
        Screen::Done => "cmd.cli.setup.tui.keysDone",
    }
}

pub fn render(frame: &mut Frame, model: &Model) {
    let warn_lines = warnings(model);
    let warn_height = (warn_lines.len() as u16).saturating_add(2).min(10);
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
    match model.screen {
        Screen::Hub => render_hub(frame, chunks[1], model),
        Screen::Browser => render_browser(frame, chunks[1], model),
        Screen::Settings => render_settings(frame, chunks[1], model),
        Screen::Fallback => render_fallback(frame, chunks[1], model),
        Screen::Running => render_log(frame, chunks[1], model, "cmd.cli.setup.tui.runTitle"),
        Screen::Done => render_log(frame, chunks[1], model, "cmd.cli.setup.tui.doneTitle"),
    }
    let warn: Vec<Line> = warn_lines
        .into_iter()
        .map(|w| Line::from(Span::styled(format!("! {w}"), Style::default().fg(Color::Yellow))))
        .collect();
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
}
