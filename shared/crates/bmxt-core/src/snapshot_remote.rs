//! EN: Snapshot operations shared by the local prompt and peers (todo §46). The receiver turns a
//!     `snapshot_query` / `snapshot_ops` wire op back into a local effect here, with the same
//!     checks the command parser applies.
//! JA: ローカルのプロンプトとピアで共通の snapshot 操作（todo §46）。受信側はここで
//!     `snapshot_query` / `snapshot_ops` の op をローカルの effect に戻し、コマンドと同じ検証を行う。

use crate::cmd::snapshot::{is_https_watch_url, is_safe_snapshot_path};
use crate::ir::HostEffect;
use crate::snapshot_rule::{
    are_snapshot_rule_selectors, is_snapshot_rule_id, is_snapshot_rule_scope,
    is_valid_snapshot_rule, snapshot_rule_scope_url, SnapshotRule,
};
use crate::snapshot_spec::{SNAPSHOT_RULE_ID_MAX_BYTES, SNAPSHOT_RULE_VERSION};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

const MAX_REQUEST_BYTES: usize = 64_000;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct SnapshotSelection {
    pub include: Vec<String>,
    #[serde(default)]
    pub exclude: Vec<String>,
}

pub fn ops_effect(
    op: &str,
    tab_id: i64,
    url: String,
    rule: String,
    rule_json: String,
    device_id: String,
) -> HostEffect {
    HostEffect::SnapshotOps {
        op: op.to_string(),
        tab_id,
        url,
        rule,
        rule_json,
        device_id,
    }
}

pub fn query_effect(
    op: &str,
    tab_id: i64,
    path: String,
    selection_json: String,
    device_id: String,
) -> HostEffect {
    HostEffect::SnapshotQuery {
        op: op.to_string(),
        tab_id,
        path,
        selection_json,
        device_id,
    }
}

/// EN: A rule draft that fits the rule file once it gets an id and a timestamp.
pub fn rule_draft(
    id: String,
    scope: String,
    url: String,
    include: Vec<String>,
    exclude: Vec<String>,
) -> Option<SnapshotRule> {
    let rule = SnapshotRule {
        version: SNAPSHOT_RULE_VERSION,
        id,
        scope,
        url,
        include,
        exclude,
        updated_at: String::new(),
    };
    let probe = SnapshotRule {
        id: "a".repeat(SNAPSHOT_RULE_ID_MAX_BYTES),
        updated_at: "0".repeat(24),
        ..rule.clone()
    };
    if is_valid_snapshot_rule(&probe) {
        Some(rule)
    } else {
        None
    }
}

/// EN: `snapshot -save [<tabId>]` without `--device`, as the effect a CLI forwards to a peer.
/// JA: `--device` なしの `snapshot -save` を、CLI がピアへ転送する effect に変える。
pub fn save_effect_from_ui(line: &str, rule: &str) -> Option<HostEffect> {
    let raw = line.trim();
    let tab_id = if raw.is_empty() {
        0
    } else {
        if !raw.chars().all(|c| c.is_ascii_digit()) {
            return None;
        }
        let id = raw.parse::<i64>().ok()?;
        if id <= 0 || !is_tab_id(id) {
            return None;
        }
        id
    };
    if !is_optional_rule_id(rule) {
        return None;
    }
    Some(ops_effect(
        "save",
        tab_id,
        String::new(),
        rule.to_string(),
        String::new(),
        String::new(),
    ))
}

fn is_tab_id(tab_id: i64) -> bool {
    (0..=i64::from(i32::MAX)).contains(&tab_id)
}

fn is_optional_rule_id(id: &str) -> bool {
    id.is_empty() || is_snapshot_rule_id(id)
}

fn selectors(list: Vec<String>, required: bool) -> Option<Vec<String>> {
    if !are_snapshot_rule_selectors(&list, required) {
        return None;
    }
    let mut out: Vec<String> = Vec::new();
    for item in list {
        let selector = item.trim().to_string();
        if !out.contains(&selector) {
            out.push(selector);
        }
    }
    Some(out)
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum QueryOp {
    WatchList,
    RuleList,
    Read {
        path: String,
    },
    RuleCandidates {
        tab_id: i64,
    },
    RulePreview {
        tab_id: i64,
        include: Vec<String>,
        exclude: Vec<String>,
    },
}

#[derive(Deserialize)]
#[serde(
    tag = "kind",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum ChangeOp {
    Save {
        tab_id: i64,
        rule: String,
    },
    Watch {
        tab_id: i64,
        rule: String,
    },
    Unwatch {
        tab_id: i64,
        url: String,
    },
    RuleSet {
        id: String,
        scope: String,
        url: String,
        include: Vec<String>,
        exclude: Vec<String>,
    },
    RuleDelete {
        id: String,
    },
    Scan {
        tab_id: i64,
        direction: String,
        #[serde(default)]
        max_steps: i64,
    },
}

fn local_query(op: &str, tab_id: i64, path: String, selection_json: String) -> HostEffect {
    query_effect(op, tab_id, path, selection_json, String::new())
}

fn local_ops(op: &str, tab_id: i64, url: String, rule: String, rule_json: String) -> HostEffect {
    ops_effect(op, tab_id, url, rule, rule_json, String::new())
}

fn query_from_wire(op: QueryOp) -> Option<HostEffect> {
    match op {
        QueryOp::WatchList => Some(local_query("watch_list", 0, String::new(), String::new())),
        QueryOp::RuleList => Some(local_query("rule_list", 0, String::new(), String::new())),
        QueryOp::Read { path } => {
            if !is_safe_snapshot_path(&path) {
                return None;
            }
            Some(local_query("read", 0, path, String::new()))
        }
        QueryOp::RuleCandidates { tab_id } => {
            if !is_tab_id(tab_id) {
                return None;
            }
            Some(local_query(
                "rule_candidates",
                tab_id,
                String::new(),
                String::new(),
            ))
        }
        QueryOp::RulePreview {
            tab_id,
            include,
            exclude,
        } => {
            if !is_tab_id(tab_id) {
                return None;
            }
            let selection = SnapshotSelection {
                include: selectors(include, true)?,
                exclude: selectors(exclude, false)?,
            };
            let selection_json = serde_json::to_string(&selection).ok()?;
            Some(local_query(
                "rule_preview",
                tab_id,
                String::new(),
                selection_json,
            ))
        }
    }
}

fn change_from_wire(op: ChangeOp) -> Option<HostEffect> {
    match op {
        ChangeOp::Save { tab_id, rule } => {
            if !is_tab_id(tab_id) || !is_optional_rule_id(&rule) {
                return None;
            }
            Some(local_ops(
                "save",
                tab_id,
                String::new(),
                rule,
                String::new(),
            ))
        }
        ChangeOp::Watch { tab_id, rule } => {
            if !is_tab_id(tab_id) || !is_optional_rule_id(&rule) {
                return None;
            }
            Some(local_ops(
                "watch",
                tab_id,
                String::new(),
                rule,
                String::new(),
            ))
        }
        ChangeOp::Unwatch { tab_id, url } => {
            if !is_tab_id(tab_id) {
                return None;
            }
            if !url.is_empty() && (tab_id != 0 || !is_https_watch_url(&url)) {
                return None;
            }
            Some(local_ops(
                "unwatch",
                tab_id,
                url,
                String::new(),
                String::new(),
            ))
        }
        ChangeOp::RuleSet {
            id,
            scope,
            url,
            include,
            exclude,
        } => {
            if !is_optional_rule_id(&id) || !is_snapshot_rule_scope(&scope) {
                return None;
            }
            let canonical = snapshot_rule_scope_url(&scope, &url)?;
            let draft = rule_draft(
                id,
                scope,
                canonical,
                selectors(include, true)?,
                selectors(exclude, false)?,
            )?;
            let rule_json = serde_json::to_string(&draft).ok()?;
            Some(local_ops("rule_set", 0, String::new(), draft.id, rule_json))
        }
        ChangeOp::RuleDelete { id } => {
            if !is_snapshot_rule_id(&id) {
                return None;
            }
            Some(local_ops(
                "rule_delete",
                0,
                String::new(),
                id,
                String::new(),
            ))
        }
        ChangeOp::Scan {
            tab_id,
            direction,
            max_steps,
        } => {
            if !is_tab_id(tab_id) {
                return None;
            }
            if direction != "up" && direction != "down" {
                return None;
            }
            if !(0..=10_000).contains(&max_steps) {
                return None;
            }
            let rule_json = serde_json::json!({
                "direction": direction,
                "maxSteps": max_steps,
            })
            .to_string();
            Some(local_ops(
                "scan",
                tab_id,
                direction,
                max_steps.to_string(),
                rule_json,
            ))
        }
    }
}

#[derive(Deserialize)]
struct Request {
    #[serde(rename = "type")]
    request_type: String,
    op: Value,
}

/// EN: `{ type: "snapshot_query" | "snapshot_ops", op }` → the local effect to run, or `None`.
pub fn local_effect_from_wire(payload_json: &str) -> Option<HostEffect> {
    if payload_json.len() > MAX_REQUEST_BYTES {
        return None;
    }
    let request: Request = serde_json::from_str(payload_json).ok()?;
    match request.request_type.as_str() {
        "snapshot_query" => query_from_wire(serde_json::from_value(request.op).ok()?),
        "snapshot_ops" => change_from_wire(serde_json::from_value(request.op).ok()?),
        _ => None,
    }
}

pub fn snapshot_remote_json(payload_json: &str) -> String {
    match local_effect_from_wire(payload_json) {
        Some(effect) => json!({ "ok": true, "effect": effect }).to_string(),
        None => json!({ "ok": false }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn effect(request_type: &str, op: Value) -> Option<HostEffect> {
        local_effect_from_wire(&json!({ "type": request_type, "op": op }).to_string())
    }

    #[test]
    fn maps_wire_ops_to_local_effects() {
        let read = effect("snapshot_query", json!({ "kind": "read", "path": "a.md" }));
        assert_eq!(
            read,
            Some(local_query("read", 0, "a.md".into(), String::new()))
        );
        let watch = effect(
            "snapshot_ops",
            json!({ "kind": "watch", "tabId": 7, "rule": "" }),
        );
        assert_eq!(
            watch,
            Some(local_ops(
                "watch",
                7,
                String::new(),
                String::new(),
                String::new()
            ))
        );
        let set = effect(
            "snapshot_ops",
            json!({ "kind": "rule_set", "id": "", "scope": "path", "url": "https://example.com/app/", "include": ["main"], "exclude": [] }),
        );
        let Some(HostEffect::SnapshotOps {
            rule_json,
            device_id,
            ..
        }) = set
        else {
            panic!("expected snapshot_ops");
        };
        assert_eq!(device_id, "");
        let rule: SnapshotRule = serde_json::from_str(&rule_json).unwrap();
        assert_eq!(rule.url, "https://example.com/app");
        let scan = effect(
            "snapshot_ops",
            json!({ "kind": "scan", "tabId": 4, "direction": "down", "maxSteps": 0 }),
        );
        assert_eq!(
            scan,
            Some(local_ops(
                "scan",
                4,
                "down".into(),
                "0".into(),
                serde_json::json!({ "direction": "down", "maxSteps": 0 }).to_string(),
            ))
        );
        assert_eq!(
            effect(
                "snapshot_ops",
                json!({ "kind": "scan", "tabId": 4, "direction": "side" })
            ),
            None
        );
    }

    #[test]
    fn rejects_bad_or_crossed_ops() {
        assert_eq!(
            effect(
                "snapshot_query",
                json!({ "kind": "read", "path": "../a.md" })
            ),
            None
        );
        assert_eq!(
            effect(
                "snapshot_query",
                json!({ "kind": "watch", "tabId": 1, "rule": "" })
            ),
            None
        );
        assert_eq!(
            effect(
                "snapshot_ops",
                json!({ "kind": "watch", "tabId": -1, "rule": "" })
            ),
            None
        );
        assert_eq!(
            effect(
                "snapshot_ops",
                json!({ "kind": "rule_delete", "id": "A/B" })
            ),
            None
        );
        assert_eq!(
            effect(
                "snapshot_query",
                json!({ "kind": "rule_preview", "tabId": 1, "include": ["a{}"], "exclude": [] })
            ),
            None
        );
    }

    #[test]
    fn save_ui_line_becomes_a_save_effect() {
        assert!(save_effect_from_ui("", "").is_some());
        assert!(save_effect_from_ui("12", "").is_some());
        assert_eq!(save_effect_from_ui("x", ""), None);
    }
}
