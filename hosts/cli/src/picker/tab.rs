//! EN: Tab list picker — live picker (`run_tab_picker`) and one-shot (`pick_tab_once`).
//! JA: タブ一覧 picker。picker 用 live と wizard 用 oneshot。

use anyhow::{anyhow, Result};
use bmxt_sync_wire::SyncRemoteTabRow;
use crossterm::event::{self, Event, KeyCode, KeyEventKind};
use ratatui::prelude::*;
use ratatui::widgets::{Block, Borders, List, ListItem, ListState, Paragraph};

use crate::msgs::t_cli;
use crate::picker::terminal;

/** EN: Tab list row tagged with the Family peer that owns the Chrome/Firefox inventory. */
#[derive(Debug, Clone)]
pub struct PeerTabRow {
    pub peer_device_id: String,
    pub peer_display_name: String,
    pub row: SyncRemoteTabRow,
}

#[derive(Debug, Clone)]
pub struct PickerSelection {
    /** EN: Family device that owns this tab (required for tabs_ops routing). */
    pub peer_device_id: String,
    pub tab_id: i64,
    pub window_id: i64,
    pub title: String,
    pub url: String,
}

/**
 * EN: Interactive list. Enter activates via `on_activate` but keeps the picker open.
 *     Esc/q closes explicitly (`Ok(())`). Window/group rows are not selectable.
 *     `on_maybe_refresh` may return a new row snapshot (Family `tabs_changed`).
 * JA: 対話一覧。Enter で activate（picker は開いたまま）。Esc/q で明示的に閉じる。
 */
#[derive(Debug)]
pub enum PickerRefresh {
    Idle,
    Updated(Vec<PeerTabRow>),
    Failed(String),
}

pub fn run_tab_picker<F, R>(
    initial_rows: Vec<PeerTabRow>,
    mut on_activate: F,
    mut on_maybe_refresh: R,
) -> Result<()>
where
    F: FnMut(&PickerSelection) -> Result<()>,
    R: FnMut() -> PickerRefresh,
{
    let mut entries: Vec<PickerEntry> = initial_rows
        .iter()
        .filter_map(PickerEntry::from_peer_row)
        .collect();
    if entries.is_empty() {
        println!("(empty list)");
        return Ok(());
    }

    let mut terminal = terminal::enter()?;
    let result = (|| -> Result<()> {
        let mut state = ListState::default();
        state.select(Some(0));
        let mut filter = String::new();
        let mut searching = false;
        let mut status = t_cli("cmd.cli.picker.help", &[]);

        loop {
            match on_maybe_refresh() {
                PickerRefresh::Idle => {}
                PickerRefresh::Updated(new_rows) => {
                    let keep = selected_tab_key(&entries, &state, &filter);
                    entries = new_rows
                        .iter()
                        .filter_map(PickerEntry::from_peer_row)
                        .collect();
                    restore_selection(&mut state, &entries, &filter, keep.as_ref());
                    status = t_cli("cmd.cli.picker.refreshed", &[]);
                }
                PickerRefresh::Failed(detail) => {
                    status = format!("refresh error: {detail} · q/Esc close");
                }
            }

            let filtered = filtered_indices(&entries, &filter);
            clamp_selection(&mut state, filtered.len());

            terminal.draw(|frame| {
                let chunks = Layout::default()
                    .direction(Direction::Vertical)
                    .constraints([Constraint::Min(3), Constraint::Length(3)])
                    .split(frame.area());
                let items: Vec<ListItem> = filtered
                    .iter()
                    .map(|idx| ListItem::new(entries[*idx].label.as_str()))
                    .collect();
                let list = List::new(items)
                    .block(
                        Block::default()
                            .borders(Borders::ALL)
                            .title("BMXt tab picker"),
                    )
                    .highlight_symbol("▶ ");
                frame.render_stateful_widget(list, chunks[0], &mut state);
                let footer = if searching {
                    format!("/{filter}_")
                } else {
                    status.clone()
                };
                frame.render_widget(
                    Paragraph::new(footer).block(Block::default().borders(Borders::ALL)),
                    chunks[1],
                );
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
            if searching {
                match key.code {
                    KeyCode::Esc => {
                        searching = false;
                        filter.clear();
                    }
                    KeyCode::Enter => searching = false,
                    KeyCode::Backspace => {
                        filter.pop();
                    }
                    KeyCode::Char(c) => filter.push(c),
                    _ => {}
                }
                continue;
            }
            match key.code {
                KeyCode::Char('q') | KeyCode::Esc => return Ok(()),
                KeyCode::Char('/') => {
                    searching = true;
                    filter.clear();
                }
                KeyCode::Down | KeyCode::Char('j') => {
                    let i = state.selected().unwrap_or(0);
                    if i + 1 < filtered.len() {
                        state.select(Some(i + 1));
                    }
                }
                KeyCode::Up | KeyCode::Char('k') => {
                    let i = state.selected().unwrap_or(0);
                    if i > 0 {
                        state.select(Some(i - 1));
                    }
                }
                KeyCode::Enter => {
                    if let Some(fi) = state.selected() {
                        if let Some(entry_idx) = filtered.get(fi) {
                            if let Some(tab) = &entries[*entry_idx].tab {
                                match on_activate(tab) {
                                    Ok(()) => {
                                        status = if tab.url.is_empty() {
                                            format!(
                                                "activated {} — {} · q/Esc close",
                                                tab.tab_id, tab.title
                                            )
                                        } else {
                                            format!(
                                                "activated {} — {} {} · q/Esc close",
                                                tab.tab_id, tab.title, tab.url
                                            )
                                        };
                                    }
                                    Err(err) => {
                                        status = format!("error: {err} · q/Esc close");
                                    }
                                }
                            }
                        }
                    }
                }
                _ => {}
            }
        }
    })();
    terminal::leave();
    result
}

/**
 * EN: One-shot tab pick for wizards — Enter returns selection and closes (no activate).
 * JA: wizard 用タブ選択。Enter で選択を返して閉じる（activate しない）。
 */
pub fn pick_tab_once(rows: Vec<PeerTabRow>) -> Result<PickerSelection> {
    let entries: Vec<PickerEntry> = rows.iter().filter_map(PickerEntry::from_peer_row).collect();
    let selectable: Vec<&PickerEntry> = entries.iter().filter(|e| e.tab.is_some()).collect();
    if selectable.is_empty() {
        return Err(anyhow!(t_cli("cmd.cli.dom.noTabs", &[])));
    }
    if selectable.len() == 1 {
        let tab = selectable[0].tab.clone().expect("selectable has tab");
        eprintln!(
            "{}",
            t_cli(
                "cmd.cli.device.autoSelected",
                &[("peer", tab.title.as_str())]
            )
        );
        return Ok(tab);
    }

    let mut terminal = terminal::enter()?;
    let result = (|| -> Result<PickerSelection> {
        let mut state = ListState::default();
        // EN: Prefer active tab (`*`) when present; else first selectable row.
        let start_entry = entries
            .iter()
            .enumerate()
            .find(|(_, e)| e.tab.is_some() && e.label.contains('*'))
            .map(|(i, _)| i)
            .or_else(|| {
                entries
                    .iter()
                    .enumerate()
                    .find(|(_, e)| e.tab.is_some())
                    .map(|(i, _)| i)
            })
            .unwrap_or(0);
        let filtered0 = filtered_indices(&entries, "");
        let start_fi = filtered0
            .iter()
            .position(|i| *i == start_entry)
            .unwrap_or(0);
        state.select(Some(start_fi));
        let mut filter = String::new();
        let mut searching = false;
        let mut status = t_cli("cmd.cli.picker.oneshotHelp", &[]);

        loop {
            let filtered = filtered_indices(&entries, &filter);
            clamp_selection(&mut state, filtered.len());

            terminal.draw(|frame| {
                let chunks = Layout::default()
                    .direction(Direction::Vertical)
                    .constraints([Constraint::Min(3), Constraint::Length(3)])
                    .split(frame.area());
                let items: Vec<ListItem> = filtered
                    .iter()
                    .map(|idx| ListItem::new(entries[*idx].label.as_str()))
                    .collect();
                let list = List::new(items)
                    .block(
                        Block::default()
                            .borders(Borders::ALL)
                            .title(t_cli("cmd.cli.picker.tabOneshotTitle", &[])),
                    )
                    .highlight_symbol("▶ ");
                frame.render_stateful_widget(list, chunks[0], &mut state);
                let footer = if searching {
                    format!("/{filter}_")
                } else {
                    status.clone()
                };
                frame.render_widget(
                    Paragraph::new(footer).block(Block::default().borders(Borders::ALL)),
                    chunks[1],
                );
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
            if searching {
                match key.code {
                    KeyCode::Esc => {
                        searching = false;
                        filter.clear();
                    }
                    KeyCode::Enter => searching = false,
                    KeyCode::Backspace => {
                        filter.pop();
                    }
                    KeyCode::Char(c) => filter.push(c),
                    _ => {}
                }
                continue;
            }
            match key.code {
                KeyCode::Char('q') | KeyCode::Esc => {
                    return Err(anyhow!(t_cli("cmd.cli.picker.cancelled", &[])));
                }
                KeyCode::Char('/') => {
                    searching = true;
                    filter.clear();
                }
                KeyCode::Down | KeyCode::Char('j') => {
                    let i = state.selected().unwrap_or(0);
                    if i + 1 < filtered.len() {
                        state.select(Some(i + 1));
                    }
                }
                KeyCode::Up | KeyCode::Char('k') => {
                    let i = state.selected().unwrap_or(0);
                    if i > 0 {
                        state.select(Some(i - 1));
                    }
                }
                KeyCode::Enter => {
                    if let Some(fi) = state.selected() {
                        if let Some(entry_idx) = filtered.get(fi) {
                            if let Some(tab) = &entries[*entry_idx].tab {
                                return Ok(tab.clone());
                            }
                            status = t_cli("cmd.cli.picker.tabNotSelectable", &[]);
                        }
                    }
                }
                _ => {}
            }
        }
    })();
    terminal::leave();
    result
}

fn filtered_indices(entries: &[PickerEntry], filter: &str) -> Vec<usize> {
    entries
        .iter()
        .enumerate()
        .filter(|(_, e)| {
            if filter.is_empty() {
                true
            } else {
                e.label.to_lowercase().contains(&filter.to_lowercase())
            }
        })
        .map(|(i, _)| i)
        .collect()
}

fn selected_tab_key(
    entries: &[PickerEntry],
    state: &ListState,
    filter: &str,
) -> Option<(String, i64)> {
    let filtered = filtered_indices(entries, filter);
    let fi = state.selected()?;
    let entry_idx = *filtered.get(fi)?;
    let tab = entries.get(entry_idx)?.tab.as_ref()?;
    Some((tab.peer_device_id.clone(), tab.tab_id))
}

fn restore_selection(
    state: &mut ListState,
    entries: &[PickerEntry],
    filter: &str,
    keep: Option<&(String, i64)>,
) {
    let filtered = filtered_indices(entries, filter);
    if filtered.is_empty() {
        state.select(None);
        return;
    }
    if let Some((peer, tab_id)) = keep {
        for (fi, entry_idx) in filtered.iter().enumerate() {
            if let Some(tab) = &entries[*entry_idx].tab {
                if &tab.peer_device_id == peer && tab.tab_id == *tab_id {
                    state.select(Some(fi));
                    return;
                }
            }
        }
    }
    state.select(Some(0));
}

fn clamp_selection(state: &mut ListState, filtered_len: usize) {
    if let Some(sel) = state.selected() {
        if filtered_len == 0 {
            state.select(None);
        } else if sel >= filtered_len {
            state.select(Some(filtered_len - 1));
        }
    } else if filtered_len > 0 {
        state.select(Some(0));
    }
}

struct PickerEntry {
    label: String,
    tab: Option<PickerSelection>,
}

impl PickerEntry {
    fn from_peer_row(peer_row: &PeerTabRow) -> Option<Self> {
        let peer = peer_row.peer_device_id.as_str();
        match &peer_row.row {
            SyncRemoteTabRow::Window {
                window_id,
                title,
                focused,
            } => Some(Self {
                label: format!("W {window_id} {} {title}", if *focused { "*" } else { " " }),
                tab: None,
            }),
            SyncRemoteTabRow::Group {
                window_id,
                group_id,
                label,
                ..
            } => Some(Self {
                label: format!("  G {group_id:?} win={window_id} {label}"),
                tab: None,
            }),
            SyncRemoteTabRow::Tab {
                tab_id,
                window_id,
                title,
                url,
                active,
                ..
            } => Some(Self {
                label: format!(
                    "    T {tab_id} {} [{}] {title}  {url}",
                    if *active { "*" } else { " " },
                    peer_row.peer_display_name
                ),
                tab: Some(PickerSelection {
                    peer_device_id: peer.to_string(),
                    tab_id: *tab_id,
                    window_id: *window_id,
                    title: title.clone(),
                    url: url.clone(),
                }),
            }),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn pick_tab_once_refuses_an_empty_list() {
        let err = pick_tab_once(Vec::new()).expect_err("empty");
        assert!(!err.to_string().is_empty());
    }

    #[test]
    fn pick_tab_once_accepts_the_only_tab() {
        let row = PeerTabRow {
            peer_device_id: "peer1".into(),
            peer_display_name: "desk".into(),
            row: SyncRemoteTabRow::Tab {
                tab_id: 7,
                window_id: 1,
                group_id: None,
                title: "Example".into(),
                url: "https://example.com/".into(),
                active: true,
                fav_icon_url: None,
                pinned: None,
            },
        };
        let picked = pick_tab_once(vec![row]).expect("one tab");
        assert_eq!(picked.tab_id, 7);
        assert_eq!(picked.peer_device_id, "peer1");
    }
}
