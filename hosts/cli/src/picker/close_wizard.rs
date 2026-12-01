//! EN: Interactive close wizard — multi-mark peers, then tabs/groups; assembles canonical `close` line.
//! JA: close ウィザード。peer → tab/group を複数マークし、canonical `close` 行を組み立てる。

use anyhow::{anyhow, Result};
use bmxt_sync_wire::SyncRemoteTabRow;
use crossterm::event::{self, Event, KeyCode, KeyEventKind};
use ratatui::prelude::*;
use ratatui::widgets::{Block, Borders, List, ListItem, ListState, Paragraph};
use std::collections::{BTreeMap, BTreeSet, HashSet};

use crate::msgs::t_cli;
use crate::picker::tab::PeerTabRow;
use crate::picker::terminal;

#[derive(Debug, Clone)]
enum MarkKind {
    Tab { peer: String, tab_id: i64 },
    Group { peer: String, group_id: i64 },
}

struct Row {
    label: String,
    mark: Option<MarkKind>,
}

/**
 * EN: Two-step wizard. Returns assembled `close --device …` line, or None if cancelled.
 * JA: 2 段階ウィザード。組み立て行、またはキャンセル時 None。
 */
pub fn run_close_wizard(
    peers: &[(String, String)],
    load_rows: impl Fn(&[String]) -> Result<Vec<PeerTabRow>>,
) -> Result<Option<String>> {
    if peers.is_empty() {
        return Err(anyhow!(t_cli("cmd.cli.device.noPeers", &[])));
    }

    let peer_choices: Vec<(String, String)> = peers
        .iter()
        .map(|(id, name)| {
            let label = if name.is_empty() {
                id.clone()
            } else {
                format!("{name}  ({id})")
            };
            (id.clone(), label)
        })
        .collect();

    let Some(selected_peers) = pick_peers_multi(&peer_choices)? else {
        return Ok(None);
    };
    if selected_peers.is_empty() {
        return Ok(None);
    }

    let rows = load_rows(&selected_peers)?;
    let entries = rows_to_entries(&rows);
    if entries.is_empty() {
        println!("(empty list)");
        return Ok(None);
    }

    let Some(marks) = pick_targets_multi(&entries)? else {
        return Ok(None);
    };
    if marks.is_empty() {
        return Ok(None);
    }

    Ok(Some(assemble_close_line(&marks)))
}

fn rows_to_entries(rows: &[PeerTabRow]) -> Vec<Row> {
    let mut out = Vec::new();
    for peer_row in rows {
        match &peer_row.row {
            SyncRemoteTabRow::Window {
                window_id,
                title,
                focused,
            } => {
                out.push(Row {
                    label: format!(
                        "W {window_id} {} [{}] {title}",
                        if *focused { "*" } else { " " },
                        peer_row.peer_display_name
                    ),
                    mark: None,
                });
            }
            SyncRemoteTabRow::Group {
                window_id,
                group_id,
                label,
                ..
            } => {
                let mark = group_id.map(|gid| MarkKind::Group {
                    peer: peer_row.peer_device_id.clone(),
                    group_id: gid,
                });
                out.push(Row {
                    label: format!(
                        "  G {group_id:?} win={window_id} [{}] {label}",
                        peer_row.peer_display_name
                    ),
                    mark,
                });
            }
            SyncRemoteTabRow::Tab {
                tab_id,
                window_id: _,
                title,
                url,
                active,
                ..
            } => {
                out.push(Row {
                    label: format!(
                        "    T {tab_id} {} [{}] {title}  {url}",
                        if *active { "*" } else { " " },
                        peer_row.peer_display_name
                    ),
                    mark: Some(MarkKind::Tab {
                        peer: peer_row.peer_device_id.clone(),
                        tab_id: *tab_id,
                    }),
                });
            }
        }
    }
    out
}

fn assemble_close_line(marks: &[MarkKind]) -> String {
    let mut by_peer: BTreeMap<String, (BTreeSet<i64>, BTreeSet<i64>)> = BTreeMap::new();
    for mark in marks {
        match mark {
            MarkKind::Tab { peer, tab_id } => {
                by_peer
                    .entry(peer.clone())
                    .or_default()
                    .0
                    .insert(*tab_id);
            }
            MarkKind::Group { peer, group_id } => {
                by_peer
                    .entry(peer.clone())
                    .or_default()
                    .1
                    .insert(*group_id);
            }
        }
    }
    let mut parts = vec!["close".to_string()];
    for (peer, (tabs, groups)) in by_peer {
        parts.push("--device".to_string());
        parts.push(peer);
        if !tabs.is_empty() {
            parts.push("--tab".to_string());
            for id in tabs {
                parts.push(id.to_string());
            }
        }
        if !groups.is_empty() {
            parts.push("--group".to_string());
            for id in groups {
                parts.push(id.to_string());
            }
        }
    }
    parts.join(" ")
}

fn pick_peers_multi(choices: &[(String, String)]) -> Result<Option<Vec<String>>> {
    let mut terminal = terminal::enter()?;
    let result = (|| -> Result<Option<Vec<String>>> {
        let mut state = ListState::default();
        state.select(Some(0));
        let mut marked: HashSet<usize> = HashSet::new();
        let mut status = t_cli("cmd.cli.closeWizard.peerHelp", &[]);
        loop {
            terminal.draw(|frame| {
                let area = frame.area();
                let chunks = Layout::default()
                    .direction(Direction::Vertical)
                    .constraints([Constraint::Min(3), Constraint::Length(2)])
                    .split(area);
                let items: Vec<ListItem> = choices
                    .iter()
                    .enumerate()
                    .map(|(i, (_, label))| {
                        let mark = if marked.contains(&i) { "[x]" } else { "[ ]" };
                        ListItem::new(format!("{mark} {label}"))
                    })
                    .collect();
                let list = List::new(items)
                    .block(
                        Block::default()
                            .borders(Borders::ALL)
                            .title(t_cli("cmd.cli.closeWizard.peerTitle", &[])),
                    )
                    .highlight_symbol("> ");
                frame.render_stateful_widget(list, chunks[0], &mut state);
                frame.render_widget(Paragraph::new(status.as_str()), chunks[1]);
            })?;

            if !event::poll(std::time::Duration::from_millis(200))? {
                continue;
            }
            let Event::Key(key) = event::read()? else {
                continue;
            };
            if key.kind != KeyEventKind::Press {
                continue;
            }
            match key.code {
                KeyCode::Char('q') | KeyCode::Esc => return Ok(None),
                KeyCode::Up | KeyCode::Char('k') => {
                    let i = state.selected().unwrap_or(0);
                    state.select(Some(i.saturating_sub(1)));
                }
                KeyCode::Down | KeyCode::Char('j') => {
                    let i = state.selected().unwrap_or(0);
                    let next = (i + 1).min(choices.len().saturating_sub(1));
                    state.select(Some(next));
                }
                KeyCode::Char(' ') => {
                    if let Some(i) = state.selected() {
                        if !marked.remove(&i) {
                            marked.insert(i);
                        }
                        status = t_cli(
                            "cmd.cli.closeWizard.peersMarked",
                            &[("count", &marked.len().to_string())],
                        );
                    }
                }
                KeyCode::Enter => {
                    let idxs: Vec<usize> = if marked.is_empty() {
                        state.selected().into_iter().collect()
                    } else {
                        let mut v: Vec<usize> = marked.iter().copied().collect();
                        v.sort_unstable();
                        v
                    };
                    if idxs.is_empty() {
                        status = t_cli("cmd.cli.closeWizard.noneSelected", &[]);
                        continue;
                    }
                    let ids: Vec<String> = idxs
                        .into_iter()
                        .filter_map(|i| choices.get(i).map(|(id, _)| id.clone()))
                        .collect();
                    return Ok(Some(ids));
                }
                _ => {}
            }
        }
    })();
    let _ = terminal;
    terminal::leave();
    result
}

fn pick_targets_multi(entries: &[Row]) -> Result<Option<Vec<MarkKind>>> {
    let mut terminal = terminal::enter()?;
    let result = (|| -> Result<Option<Vec<MarkKind>>> {
        let mut state = ListState::default();
        state.select(Some(0));
        let mut marked: HashSet<usize> = HashSet::new();
        let mut status = t_cli("cmd.cli.closeWizard.targetHelp", &[]);
        loop {
            terminal.draw(|frame| {
                let area = frame.area();
                let chunks = Layout::default()
                    .direction(Direction::Vertical)
                    .constraints([Constraint::Min(3), Constraint::Length(2)])
                    .split(area);
                let items: Vec<ListItem> = entries
                    .iter()
                    .enumerate()
                    .map(|(i, row)| {
                        let mark = if marked.contains(&i) { "[x]" } else { "[ ]" };
                        ListItem::new(format!("{mark} {}", row.label))
                    })
                    .collect();
                let list = List::new(items)
                    .block(
                        Block::default()
                            .borders(Borders::ALL)
                            .title(t_cli("cmd.cli.closeWizard.targetTitle", &[])),
                    )
                    .highlight_symbol("> ");
                frame.render_stateful_widget(list, chunks[0], &mut state);
                frame.render_widget(Paragraph::new(status.as_str()), chunks[1]);
            })?;

            if !event::poll(std::time::Duration::from_millis(200))? {
                continue;
            }
            let Event::Key(key) = event::read()? else {
                continue;
            };
            if key.kind != KeyEventKind::Press {
                continue;
            }
            match key.code {
                KeyCode::Char('q') | KeyCode::Esc => return Ok(None),
                KeyCode::Up | KeyCode::Char('k') => {
                    let i = state.selected().unwrap_or(0);
                    state.select(Some(i.saturating_sub(1)));
                }
                KeyCode::Down | KeyCode::Char('j') => {
                    let i = state.selected().unwrap_or(0);
                    let next = (i + 1).min(entries.len().saturating_sub(1));
                    state.select(Some(next));
                }
                KeyCode::Char(' ') => {
                    if let Some(i) = state.selected() {
                        if entries.get(i).and_then(|r| r.mark.as_ref()).is_none() {
                            status = t_cli("cmd.cli.closeWizard.notSelectable", &[]);
                            continue;
                        }
                        if !marked.remove(&i) {
                            marked.insert(i);
                        }
                        status = t_cli(
                            "cmd.cli.closeWizard.targetsMarked",
                            &[("count", &marked.len().to_string())],
                        );
                    }
                }
                KeyCode::Enter => {
                    let idxs: Vec<usize> = if marked.is_empty() {
                        state.selected().into_iter().collect()
                    } else {
                        let mut v: Vec<usize> = marked.iter().copied().collect();
                        v.sort_unstable();
                        v
                    };
                    let mut out = Vec::new();
                    for i in idxs {
                        if let Some(Some(m)) = entries.get(i).map(|r| r.mark.clone()) {
                            out.push(m);
                        }
                    }
                    if out.is_empty() {
                        status = t_cli("cmd.cli.closeWizard.noneSelected", &[]);
                        continue;
                    }
                    return Ok(Some(out));
                }
                _ => {}
            }
        }
    })();
    let _ = terminal;
    terminal::leave();
    result
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn assemble_orders_by_peer() {
        let line = assemble_close_line(&[
            MarkKind::Tab {
                peer: "b".into(),
                tab_id: 2,
            },
            MarkKind::Group {
                peer: "a".into(),
                group_id: 9,
            },
            MarkKind::Tab {
                peer: "a".into(),
                tab_id: 1,
            },
        ]);
        assert_eq!(
            line,
            "close --device a --tab 1 --group 9 --device b --tab 2"
        );
    }
}
