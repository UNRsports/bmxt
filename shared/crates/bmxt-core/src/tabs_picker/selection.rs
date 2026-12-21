//! EN: Tab picker after a selection (todo §38.K-6): move insert slot, the first tab outside the
//!     moving set, local / peer classification of the selection, Family send destination.
//! JA: タブ picker の選択後（todo §38.K-6）: 移動の挿入位置 · 移動中でない次のタブ · 選択の
//!     ローカル / peer 分類 · Family 送信先。

use serde::Deserialize;
use serde_json::{Map, Value};

/** EN: Row fields the decisions read (the extension sends only these). */
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionRow {
    pub kind: String,
    pub window_id: i64,
    #[serde(default)]
    pub group_id: Option<i64>,
    #[serde(default)]
    pub tab_id: Option<i64>,
    #[serde(default)]
    pub device_id: Option<String>,
    #[serde(default)]
    pub remote: bool,
    #[serde(default)]
    pub peer_tab_id: Option<i64>,
    #[serde(default)]
    pub peer_window_id: Option<i64>,
}

impl SelectionRow {
    fn tab(&self) -> Option<i64> {
        if self.kind == "tab" {
            self.tab_id
        } else {
            None
        }
    }
}

/** EN: Selection request (`op` = `insertSlot` / `beforeOutsideMovers` / `classify` / `familyDest` / `pullDest`). */
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SelectionRequest {
    pub op: String,
    #[serde(default)]
    pub visible: Vec<i64>,
    #[serde(default)]
    pub dest_hi: i64,
    #[serde(default)]
    pub header_dest: bool,
    #[serde(default)]
    pub before_tab_id: Option<i64>,
    #[serde(default)]
    pub moving: Vec<i64>,
    #[serde(default)]
    pub tab_ids: Vec<i64>,
    #[serde(default)]
    pub window_ids: Vec<i64>,
}

fn obj(entries: Vec<(&str, Value)>) -> Value {
    let mut map = Map::new();
    for (key, value) in entries {
        map.insert(key.to_string(), value);
    }
    Value::Object(map)
}

fn opt(value: Option<i64>) -> Value {
    match value {
        Some(v) => Value::from(v),
        None => Value::Null,
    }
}

fn index_of_tab(rows: &[SelectionRow], tab_id: i64) -> Option<usize> {
    rows.iter().position(|row| row.tab() == Some(tab_id))
}

fn dest_row_index(rows: &[SelectionRow], visible: &[i64], dest_hi: i64) -> Option<usize> {
    let hi = usize::try_from(dest_hi).ok()?;
    let index = usize::try_from(*visible.get(hi)?).ok()?;
    if index < rows.len() {
        Some(index)
    } else {
        None
    }
}

fn slot(
    window_id: i64,
    before_tab_id: Option<i64>,
    group_id: Option<i64>,
    ungroup: bool,
    marker: (usize, &str),
) -> Value {
    obj(vec![
        ("windowId", Value::from(window_id)),
        ("beforeTabId", opt(before_tab_id)),
        ("groupId", opt(group_id)),
        ("ungroup", Value::Bool(ungroup)),
        (
            "marker",
            obj(vec![
                ("rowIndex", Value::from(marker.0)),
                ("place", Value::from(marker.1)),
            ]),
        ),
    ])
}

fn next_tab_after_in_window(rows: &[SelectionRow], after_tab_id: i64) -> Option<i64> {
    let mut seen = false;
    for row in rows {
        if row.kind == "window" {
            if seen {
                return None;
            }
            continue;
        }
        let Some(tab_id) = row.tab() else {
            continue;
        };
        if seen {
            return Some(tab_id);
        }
        if tab_id == after_tab_id {
            seen = true;
        }
    }
    None
}

fn marker_on(rows: &[SelectionRow], visible: &[i64], tab_id: i64) -> Option<usize> {
    let index = index_of_tab(rows, tab_id)?;
    let visible_index = i64::try_from(index).ok()?;
    if visible.contains(&visible_index) {
        Some(index)
    } else {
        None
    }
}

/** EN: Where a move lands for the highlighted destination row (`None` = not a destination). */
pub fn move_insert_slot(rows: &[SelectionRow], req: &SelectionRequest) -> Option<Value> {
    if rows.is_empty() || req.visible.is_empty() {
        return None;
    }
    let dest_index = dest_row_index(rows, &req.visible, req.dest_hi)?;
    let dest = &rows[dest_index];
    let real_group = dest.group_id.filter(|g| *g >= 0);
    match dest.kind.as_str() {
        "tab" => {
            if req.header_dest {
                return None;
            }
            Some(slot(
                dest.window_id,
                dest.tab_id,
                real_group,
                real_group.is_none(),
                (dest_index, "before"),
            ))
        }
        "group" => {
            let group_id = real_group?;
            let in_group = |row: &&SelectionRow| {
                row.kind == "tab"
                    && row.window_id == dest.window_id
                    && row.group_id == Some(group_id)
            };
            if req.header_dest {
                let Some(last) = rows.iter().rev().find(in_group).and_then(|r| r.tab_id) else {
                    return Some(slot(
                        dest.window_id,
                        None,
                        Some(group_id),
                        false,
                        (dest_index, "after"),
                    ));
                };
                let marker = marker_on(rows, &req.visible, last).unwrap_or(dest_index);
                return Some(slot(
                    dest.window_id,
                    next_tab_after_in_window(rows, last),
                    Some(group_id),
                    false,
                    (marker, "after"),
                ));
            }
            match rows.iter().find(in_group).and_then(|r| r.tab_id) {
                Some(first) => {
                    let marker = match marker_on(rows, &req.visible, first) {
                        Some(index) => (index, "before"),
                        None => (dest_index, "after"),
                    };
                    Some(slot(
                        dest.window_id,
                        Some(first),
                        Some(group_id),
                        false,
                        marker,
                    ))
                }
                None => Some(slot(
                    dest.window_id,
                    None,
                    Some(group_id),
                    false,
                    (dest_index, "after"),
                )),
            }
        }
        "window" => {
            let last = rows
                .iter()
                .rev()
                .find(|row| row.kind == "tab" && row.window_id == dest.window_id)
                .and_then(|row| row.tab_id);
            let marker = last
                .and_then(|tab_id| marker_on(rows, &req.visible, tab_id))
                .unwrap_or(dest_index);
            Some(slot(dest.window_id, None, None, false, (marker, "after")))
        }
        _ => None,
    }
}

/** EN: `before_tab_id`, or the next tab in its window that is not being moved. */
pub fn before_tab_outside_movers(rows: &[SelectionRow], req: &SelectionRequest) -> Option<i64> {
    let before = req.before_tab_id?;
    let moving: Vec<i64> = req.moving.iter().copied().filter(|id| *id >= 0).collect();
    if !moving.contains(&before) {
        return Some(before);
    }
    let start = index_of_tab(rows, before)?;
    let window_id = rows[start].window_id;
    if window_id < 0 {
        return None;
    }
    for row in &rows[start + 1..] {
        if row.kind == "window" {
            break;
        }
        if row.kind != "tab" || row.window_id != window_id {
            continue;
        }
        if let Some(tab_id) = row.tab_id {
            if !moving.contains(&tab_id) {
                return Some(tab_id);
            }
        }
    }
    None
}

fn ids(values: &[i64]) -> Value {
    Value::Array(values.iter().map(|v| Value::from(*v)).collect())
}

/** EN: Selected tabs / marked windows → `local`, one peer (`remote`), `mixed` or `empty`. */
pub fn classify_selection(rows: &[SelectionRow], req: &SelectionRequest) -> Value {
    let mut device_keys: Vec<String> = Vec::new();
    let mut remote_device: Option<String> = None;
    let (mut peer_tabs, mut local_tabs, mut peer_windows, mut local_windows) =
        (Vec::new(), Vec::new(), Vec::new(), Vec::new());
    let mut note = |key: String| {
        if !device_keys.contains(&key) {
            device_keys.push(key);
        }
    };
    for tab_id in &req.tab_ids {
        let Some(row) = rows.iter().find(|row| row.tab() == Some(*tab_id)) else {
            continue;
        };
        match (row.remote, &row.device_id, row.peer_tab_id) {
            (true, Some(device_id), Some(peer)) => {
                note(format!("remote:{device_id}"));
                remote_device = Some(device_id.clone());
                peer_tabs.push(peer);
            }
            _ => {
                note(String::from("local"));
                local_tabs.push(*tab_id);
            }
        }
    }
    for window_id in &req.window_ids {
        let Some(row) = rows
            .iter()
            .find(|row| row.kind == "window" && row.window_id == *window_id)
        else {
            continue;
        };
        match (row.remote, &row.device_id, row.peer_window_id) {
            (true, Some(device_id), Some(peer)) => {
                note(format!("remote:{device_id}"));
                remote_device = Some(device_id.clone());
                peer_windows.push(peer);
            }
            _ => {
                note(String::from("local"));
                local_windows.push(*window_id);
            }
        }
    }
    match (device_keys.len(), remote_device) {
        (0, _) => obj(vec![("kind", Value::from("empty"))]),
        (1, Some(device_id)) => obj(vec![
            ("kind", Value::from("remote")),
            ("deviceId", Value::String(device_id)),
            ("tabIds", ids(&req.tab_ids)),
            ("windowIds", ids(&req.window_ids)),
            ("peerTabIds", ids(&peer_tabs)),
            ("peerWindowIds", ids(&peer_windows)),
        ]),
        (1, None) => obj(vec![
            ("kind", Value::from("local")),
            ("tabIds", ids(&local_tabs)),
            ("windowIds", ids(&local_windows)),
        ]),
        _ => obj(vec![("kind", Value::from("mixed"))]),
    }
}

/** EN: Family send destination for the highlighted remote row. */
pub fn family_send_destination(rows: &[SelectionRow], req: &SelectionRequest) -> Option<Value> {
    let row = &rows[dest_row_index(rows, &req.visible, req.dest_hi)?];
    if !row.remote || !matches!(row.kind.as_str(), "window" | "group" | "tab") {
        return None;
    }
    let device_id = row.device_id.clone()?;
    Some(obj(vec![
        ("deviceId", Value::String(device_id)),
        ("peerWindowId", opt(row.peer_window_id)),
    ]))
}

/**
 * EN: Family pull: selected tabs all on one peer, destination row local → the arguments of
 *     `tab -pull` (peer tab ids + local insert slot). Whether to close is not part of this answer;
 *     the picker adds `--close` only when the user typed `move --close` (wire §9.1).
 * JA: Family 取り込み: 選択タブがすべて同じ peer、移動先行がローカル → `tab -pull` の引数
 *     （peer の tabId とローカルの挿入位置）。閉じるかどうかはこの答えに含めない。
 *     picker は利用者が `move --close` と入力したときだけ `--close` を付ける（wire §9.1）。
 */
pub fn family_pull_destination(rows: &[SelectionRow], req: &SelectionRequest) -> Option<Value> {
    if req.tab_ids.is_empty() || !req.window_ids.is_empty() {
        return None;
    }
    let dest = &rows[dest_row_index(rows, &req.visible, req.dest_hi)?];
    if dest.remote {
        return None;
    }
    let mut device: Option<&String> = None;
    let mut peer_tabs: Vec<i64> = Vec::new();
    for tab_id in &req.tab_ids {
        let row = rows.iter().find(|row| row.tab() == Some(*tab_id))?;
        if !row.remote {
            return None;
        }
        let device_id = row.device_id.as_ref()?;
        let peer = row.peer_tab_id?;
        match device {
            Some(seen) if seen != device_id => return None,
            _ => device = Some(device_id),
        }
        peer_tabs.push(peer);
    }
    let device_id = device?.clone();
    let slot = move_insert_slot(rows, req)?;
    let Value::Object(slot) = slot else {
        return None;
    };
    Some(obj(vec![
        ("deviceId", Value::String(device_id)),
        ("tabIds", ids(&req.tab_ids)),
        ("peerTabIds", ids(&peer_tabs)),
        (
            "windowId",
            slot.get("windowId").cloned().unwrap_or(Value::Null),
        ),
        (
            "beforeTabId",
            slot.get("beforeTabId").cloned().unwrap_or(Value::Null),
        ),
        (
            "groupId",
            slot.get("groupId").cloned().unwrap_or(Value::Null),
        ),
        (
            "ungroup",
            slot.get("ungroup").cloned().unwrap_or(Value::Bool(false)),
        ),
    ]))
}

/** EN: JSON reply for `rows_json` + `request_json`; `{"error":"invalid_input"}` when unreadable. */
pub fn selection_json(rows_json: &str, request_json: &str) -> String {
    let rows: Vec<SelectionRow> = match serde_json::from_str(rows_json) {
        Ok(rows) => rows,
        Err(_) => return String::from(r#"{"error":"invalid_input"}"#),
    };
    let req: SelectionRequest = match serde_json::from_str(request_json) {
        Ok(req) => req,
        Err(_) => return String::from(r#"{"error":"invalid_input"}"#),
    };
    let reply = match req.op.as_str() {
        "insertSlot" => move_insert_slot(&rows, &req).unwrap_or(Value::Null),
        "beforeOutsideMovers" => opt(before_tab_outside_movers(&rows, &req)),
        "classify" => classify_selection(&rows, &req),
        "familyDest" => family_send_destination(&rows, &req).unwrap_or(Value::Null),
        "pullDest" => family_pull_destination(&rows, &req).unwrap_or(Value::Null),
        _ => return String::from(r#"{"error":"invalid_input"}"#),
    };
    obj(vec![("value", reply)]).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROWS: &str = r#"[
        {"kind":"window","windowId":1},
        {"kind":"group","windowId":1,"groupId":7},
        {"kind":"tab","windowId":1,"tabId":10,"groupId":7},
        {"kind":"tab","windowId":1,"tabId":11,"groupId":7},
        {"kind":"tab","windowId":1,"tabId":12,"groupId":-1},
        {"kind":"window","windowId":2,"remote":true,"deviceId":"p","peerWindowId":20},
        {"kind":"tab","windowId":2,"tabId":13,"remote":true,"deviceId":"p","peerTabId":30,"peerWindowId":20}
    ]"#;

    fn run(request: &str) -> String {
        selection_json(ROWS, request)
    }

    #[test]
    fn insert_slots() {
        assert_eq!(
            run(r#"{"op":"insertSlot","visible":[0,1,2,3,4],"destHi":4}"#),
            r#"{"value":{"beforeTabId":12,"groupId":null,"marker":{"place":"before","rowIndex":4},"ungroup":true,"windowId":1}}"#
        );
        assert_eq!(
            run(r#"{"op":"insertSlot","visible":[0,1,2,3,4],"destHi":1}"#),
            r#"{"value":{"beforeTabId":10,"groupId":7,"marker":{"place":"before","rowIndex":2},"ungroup":false,"windowId":1}}"#
        );
        assert_eq!(
            run(r#"{"op":"insertSlot","visible":[0,1],"destHi":1,"headerDest":true}"#),
            r#"{"value":{"beforeTabId":12,"groupId":7,"marker":{"place":"after","rowIndex":1},"ungroup":false,"windowId":1}}"#
        );
        assert_eq!(
            run(r#"{"op":"insertSlot","visible":[0,4],"destHi":0}"#),
            r#"{"value":{"beforeTabId":null,"groupId":null,"marker":{"place":"after","rowIndex":4},"ungroup":false,"windowId":1}}"#
        );
        assert_eq!(
            run(r#"{"op":"insertSlot","visible":[0],"destHi":3}"#),
            r#"{"value":null}"#
        );
    }

    #[test]
    fn movers_classify_and_family_dest() {
        assert_eq!(
            run(r#"{"op":"beforeOutsideMovers","beforeTabId":10,"moving":[10,11]}"#),
            r#"{"value":12}"#
        );
        assert_eq!(
            run(r#"{"op":"classify","tabIds":[10,13]}"#),
            r#"{"value":{"kind":"mixed"}}"#
        );
        assert_eq!(
            run(r#"{"op":"classify","tabIds":[13],"windowIds":[2]}"#),
            r#"{"value":{"deviceId":"p","kind":"remote","peerTabIds":[30],"peerWindowIds":[20],"tabIds":[13],"windowIds":[2]}}"#
        );
        assert_eq!(
            run(r#"{"op":"classify","tabIds":[99]}"#),
            r#"{"value":{"kind":"empty"}}"#
        );
        assert_eq!(
            run(r#"{"op":"familyDest","visible":[6],"destHi":0}"#),
            r#"{"value":{"deviceId":"p","peerWindowId":20}}"#
        );
        assert_eq!(selection_json("x", "{}"), r#"{"error":"invalid_input"}"#);
    }

    #[test]
    fn family_pull_lands_on_local_slot() {
        assert_eq!(
            run(r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":4,"tabIds":[13]}"#),
            r#"{"value":{"beforeTabId":12,"deviceId":"p","groupId":null,"peerTabIds":[30],"tabIds":[13],"ungroup":true,"windowId":1}}"#
        );
        assert_eq!(
            run(r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":1,"tabIds":[13]}"#),
            r#"{"value":{"beforeTabId":10,"deviceId":"p","groupId":7,"peerTabIds":[30],"tabIds":[13],"ungroup":false,"windowId":1}}"#
        );
        // EN: Remote destination, local selection, mixed selection, window marks → not a pull.
        for request in [
            r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":5,"tabIds":[13]}"#,
            r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":0,"tabIds":[12]}"#,
            r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":0,"tabIds":[12,13]}"#,
            r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":0,"tabIds":[13],"windowIds":[2]}"#,
            r#"{"op":"pullDest","visible":[0,1,2,3,4,5,6],"destHi":0,"tabIds":[]}"#,
        ] {
            assert_eq!(run(request), r#"{"value":null}"#, "{request}");
        }
    }
}
