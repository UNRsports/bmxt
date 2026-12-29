use crate::cmd::helpers;
use crate::ir::{effects, msg_key, msg_param, msgs, ui, DispatchBundle, HostEffect, UiAction};
use crate::line_parse::unquote_token;
use crate::snapshot_remote::{self, SnapshotSelection};
use crate::snapshot_rule::{
    is_snapshot_rule_id, is_snapshot_rule_scope, is_snapshot_rule_selector,
    snapshot_rule_scope_url, SnapshotRule,
};
use crate::snapshot_spec::SNAPSHOT_RULE_MAX_SELECTORS;

const USAGE_KEYS: &[&str] = &[
    "cmd.snapshot.usage.line1",
    "cmd.snapshot.usage.line2",
    "cmd.snapshot.usage.line3",
    "cmd.snapshot.usage.line4",
    "cmd.snapshot.usage.line5",
    "cmd.snapshot.usage.line6",
    "cmd.snapshot.usage.line7",
    "cmd.snapshot.usage.line8",
    "cmd.snapshot.usage.line9",
    "cmd.snapshot.usage.lineScan",
];

const MAX_PATH_BYTES: usize = 192;
const MAX_WATCH_URL_BYTES: usize = crate::snapshot_spec::SNAPSHOT_WATCH_URL_MAX_BYTES;

fn usage_error(key: &str, param: &str, value: &str) -> DispatchBundle {
    let mut msgs_vec = vec![msg_param(key, param, value)];
    for usage in USAGE_KEYS {
        msgs_vec.push(msg_key(usage));
    }
    msgs(msgs_vec)
}

fn usage() -> DispatchBundle {
    msgs(USAGE_KEYS.iter().map(|k| msg_key(k)).collect())
}

pub fn is_safe_snapshot_path(path: &str) -> bool {
    if path.is_empty() || path.len() > MAX_PATH_BYTES {
        return false;
    }
    if path.starts_with('/') || path.contains('\\') || path.contains("..") {
        return false;
    }
    path.chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '_' || c == '-' || c == '/')
}

fn parse_open_args(args: &[String]) -> Result<(String, String), DispatchBundle> {
    let mut store: Option<String> = None;
    let mut path: Option<String> = None;
    let mut i = 2usize;
    while i < args.len() {
        let token = args[i].as_str();
        if token == "--store" {
            if i + 1 >= args.len() {
                return Err(usage());
            }
            store = Some(unquote_token(&args[i + 1]).trim().to_ascii_lowercase());
            i += 2;
            continue;
        }
        if token == "--path" {
            if i + 1 >= args.len() {
                return Err(usage());
            }
            path = Some(unquote_token(&args[i + 1]).trim().to_string());
            i += 2;
            continue;
        }
        return Err(usage_error(
            "cmd.snapshot.error.unknownOption",
            "option",
            token,
        ));
    }
    let Some(store_value) = store else {
        return Err(usage_error(
            "cmd.snapshot.error.missingStore",
            "option",
            "--store",
        ));
    };
    if store_value != "internal" && store_value != "bridge" {
        return Err(usage_error(
            "cmd.snapshot.error.badStore",
            "store",
            &store_value,
        ));
    }
    let Some(path_value) = path else {
        return Err(usage_error(
            "cmd.snapshot.error.missingPath",
            "option",
            "--path",
        ));
    };
    if !is_safe_snapshot_path(&path_value) {
        return Err(usage_error(
            "cmd.snapshot.error.badPath",
            "path",
            &path_value,
        ));
    }
    Ok((store_value, path_value))
}

fn parse_optional_tab_id(args: &[String]) -> Result<i64, DispatchBundle> {
    if args.len() <= 2 {
        return Ok(0);
    }
    if args.len() > 3 {
        return Err(usage());
    }
    let raw = unquote_token(&args[2]).trim().to_string();
    if raw.is_empty() || !raw.chars().all(|c| c.is_ascii_digit()) {
        return Err(usage_error("cmd.snapshot.error.badTabId", "tabId", &raw));
    }
    match raw.parse::<i64>() {
        Ok(id) if id > 0 && id <= i64::from(i32::MAX) => Ok(id),
        _ => Err(usage_error("cmd.snapshot.error.badTabId", "tabId", &raw)),
    }
}

pub fn is_https_watch_url(url: &str) -> bool {
    if url.len() < 9 || url.len() > MAX_WATCH_URL_BYTES {
        return false;
    }
    if url.chars().any(|c| c.is_whitespace()) {
        return false;
    }
    url.get(..8)
        .map(|prefix| prefix.eq_ignore_ascii_case("https://"))
        .unwrap_or(false)
}

const MAX_SCAN_STEPS: i64 = 10_000;

/// EN: `[<tabId>] --up|--down [--max <n>]`. `max` 0 means no step cap.
/// JA: `[<tabId>] --up|--down [--max <n>]`。`max` 0 は回数上限なし。
fn parse_scan_args(args: &[String]) -> Result<(i64, String, i64), DispatchBundle> {
    let mut tab_id: Option<i64> = None;
    let mut direction: Option<String> = None;
    let mut max_steps: i64 = 0;
    let mut saw_max = false;
    let mut i = 2usize;
    while i < args.len() {
        let token = args[i].as_str();
        if token == "--up" || token == "--down" {
            if direction.is_some() {
                return Err(usage());
            }
            direction = Some(if token == "--up" {
                "up".to_string()
            } else {
                "down".to_string()
            });
            i += 1;
            continue;
        }
        if token == "--max" {
            let Some(raw) = args.get(i + 1) else {
                return Err(usage());
            };
            if saw_max || !raw.chars().all(|c| c.is_ascii_digit()) {
                return Err(usage_error("cmd.snapshot.error.badScanMax", "max", raw));
            }
            let Ok(n) = raw.parse::<i64>() else {
                return Err(usage_error("cmd.snapshot.error.badScanMax", "max", raw));
            };
            if n < 1 || n > MAX_SCAN_STEPS {
                return Err(usage_error("cmd.snapshot.error.badScanMax", "max", raw));
            }
            max_steps = n;
            saw_max = true;
            i += 2;
            continue;
        }
        if tab_id.is_some() {
            return Err(usage());
        }
        let raw = unquote_token(token).trim().to_string();
        if raw.is_empty() || !raw.chars().all(|c| c.is_ascii_digit()) {
            return Err(usage_error("cmd.snapshot.error.badTabId", "tabId", &raw));
        }
        match raw.parse::<i64>() {
            Ok(id) if id > 0 && id <= i64::from(i32::MAX) => tab_id = Some(id),
            _ => return Err(usage_error("cmd.snapshot.error.badTabId", "tabId", &raw)),
        }
        i += 1;
    }
    let Some(direction) = direction else {
        return Err(usage());
    };
    Ok((tab_id.unwrap_or(0), direction, max_steps))
}

fn parse_unwatch_args(args: &[String]) -> Result<(i64, String), DispatchBundle> {
    if args.len() <= 2 {
        return Ok((0, String::new()));
    }
    if args.get(2).map(String::as_str) == Some("--url") {
        if args.len() != 4 {
            return Err(usage());
        }
        let url = unquote_token(&args[3]).trim().to_string();
        if !is_https_watch_url(&url) {
            return Err(usage_error("cmd.snapshot.error.badWatchUrl", "url", &url));
        }
        return Ok((0, url));
    }
    let tab_id = parse_optional_tab_id(args)?;
    Ok((tab_id, String::new()))
}

/// EN: Remove one `--device <id>` and return the remaining tokens.
///     Values of other flags are skipped, so a selector equal to `--device` stays a selector.
/// JA: `--device <id>` を 1 つ取り除く。他のフラグの値は飛ばす。
fn take_device(args: &[String]) -> Result<(String, Vec<String>), DispatchBundle> {
    let mut device: Option<String> = None;
    let mut rest: Vec<String> = args.iter().take(2).cloned().collect();
    let mut i = 2usize;
    while i < args.len() {
        let token = args[i].as_str();
        if token == "--device" {
            let Some(raw) = args.get(i + 1) else {
                return Err(usage());
            };
            let value = unquote_token(raw);
            let Some(id) = helpers::optional_device_id_after_device_flag(Some(&value)) else {
                return Err(usage_error(
                    "cmd.snapshot.error.badDevice",
                    "device",
                    &value,
                ));
            };
            set_once(&mut device, id)?;
            i += 2;
            continue;
        }
        rest.push(args[i].clone());
        if matches!(
            token,
            "--rule"
                | "--url"
                | "--id"
                | "--scope"
                | "--include"
                | "--exclude"
                | "--path"
                | "--max"
        ) {
            if let Some(value) = args.get(i + 1) {
                rest.push(value.clone());
                i += 2;
                continue;
            }
        }
        i += 1;
    }
    Ok((device.unwrap_or_default(), rest))
}

fn ops_effect(
    op: &str,
    tab_id: i64,
    url: String,
    rule: String,
    device_id: String,
) -> DispatchBundle {
    effects(vec![snapshot_remote::ops_effect(
        op,
        tab_id,
        url,
        rule,
        String::new(),
        device_id,
    )])
}

fn query_effect(op: &str, tab_id: i64, path: String, device_id: String) -> DispatchBundle {
    effects(vec![snapshot_remote::query_effect(
        op,
        tab_id,
        path,
        String::new(),
        device_id,
    )])
}

fn parse_rule_id(token: &str) -> Result<String, DispatchBundle> {
    let id = unquote_token(token).trim().to_string();
    if !is_snapshot_rule_id(&id) {
        return Err(usage_error("cmd.snapshot.error.badRuleId", "id", &id));
    }
    Ok(id)
}

/// EN: `[<tabId>] [--rule <id>]` in either order.
/// JA: `[<tabId>] [--rule <id>]`。順序は問わない。
fn parse_tab_and_rule(args: &[String]) -> Result<(i64, String), DispatchBundle> {
    let mut tab_token: Option<&String> = None;
    let mut rule: Option<String> = None;
    let mut i = 2usize;
    while i < args.len() {
        if args[i] == "--rule" {
            if rule.is_some() || i + 1 >= args.len() {
                return Err(usage());
            }
            rule = Some(parse_rule_id(&args[i + 1])?);
            i += 2;
            continue;
        }
        if tab_token.is_some() {
            return Err(usage());
        }
        tab_token = Some(&args[i]);
        i += 1;
    }
    let tab_id = match tab_token {
        Some(token) => parse_optional_tab_id(&[args[0].clone(), args[1].clone(), token.clone()])?,
        None => 0,
    };
    Ok((tab_id, rule.unwrap_or_default()))
}

fn set_once(slot: &mut Option<String>, value: String) -> Result<(), DispatchBundle> {
    if slot.is_some() {
        return Err(usage());
    }
    *slot = Some(value);
    Ok(())
}

fn push_selector(list: &mut Vec<String>, value: String) -> Result<(), DispatchBundle> {
    let selector = value.trim().to_string();
    if !is_snapshot_rule_selector(&selector) || list.len() >= SNAPSHOT_RULE_MAX_SELECTORS {
        return Err(usage_error(
            "cmd.snapshot.error.badRuleSelector",
            "selector",
            &selector,
        ));
    }
    if !list.contains(&selector) {
        list.push(selector);
    }
    Ok(())
}

fn parse_rule_set(args: &[String]) -> Result<SnapshotRule, DispatchBundle> {
    let mut id: Option<String> = None;
    let mut scope: Option<String> = None;
    let mut url: Option<String> = None;
    let mut include = Vec::new();
    let mut exclude = Vec::new();
    let mut i = 2usize;
    while i < args.len() {
        let flag = args[i].as_str();
        if !matches!(
            flag,
            "--id" | "--scope" | "--url" | "--include" | "--exclude"
        ) {
            return Err(usage_error(
                "cmd.snapshot.error.unknownOption",
                "option",
                flag,
            ));
        }
        let Some(raw) = args.get(i + 1) else {
            return Err(usage());
        };
        let value = unquote_token(raw);
        match flag {
            "--id" => set_once(&mut id, parse_rule_id(raw)?)?,
            "--scope" => set_once(&mut scope, value.trim().to_string())?,
            "--url" => set_once(&mut url, value.trim().to_string())?,
            "--include" => push_selector(&mut include, value)?,
            _ => push_selector(&mut exclude, value)?,
        }
        i += 2;
    }
    let (Some(scope), Some(url)) = (scope, url) else {
        return Err(usage());
    };
    if include.is_empty() {
        return Err(usage());
    }
    if !is_snapshot_rule_scope(&scope) {
        return Err(usage_error(
            "cmd.snapshot.error.badRuleScope",
            "scope",
            &scope,
        ));
    }
    let Some(canonical) = snapshot_rule_scope_url(&scope, &url) else {
        return Err(usage_error("cmd.snapshot.error.badWatchUrl", "url", &url));
    };
    snapshot_remote::rule_draft(id.unwrap_or_default(), scope, canonical, include, exclude)
        .ok_or_else(|| usage_error("cmd.snapshot.error.ruleTooLarge", "option", "-rule-set"))
}

fn parse_read_path(args: &[String]) -> Result<String, DispatchBundle> {
    if args.len() <= 2 {
        return Err(usage_error(
            "cmd.snapshot.error.missingPath",
            "option",
            "--path",
        ));
    }
    if args[2] != "--path" {
        return Err(usage_error(
            "cmd.snapshot.error.unknownOption",
            "option",
            &args[2],
        ));
    }
    if args.len() != 4 {
        return Err(usage());
    }
    let path = unquote_token(&args[3]).trim().to_string();
    if !is_safe_snapshot_path(&path) {
        return Err(usage_error("cmd.snapshot.error.badPath", "path", &path));
    }
    Ok(path)
}

/// EN: `[<tabId>] --include <selector> [--exclude <selector>]`.
fn parse_rule_preview(args: &[String]) -> Result<(i64, SnapshotSelection), DispatchBundle> {
    let mut tab_token: Option<&String> = None;
    let mut include = Vec::new();
    let mut exclude = Vec::new();
    let mut i = 2usize;
    while i < args.len() {
        let token = args[i].as_str();
        if token == "--include" || token == "--exclude" {
            let Some(raw) = args.get(i + 1) else {
                return Err(usage());
            };
            let value = unquote_token(raw);
            if token == "--include" {
                push_selector(&mut include, value)?;
            } else {
                push_selector(&mut exclude, value)?;
            }
            i += 2;
            continue;
        }
        if token.starts_with('-') {
            return Err(usage_error(
                "cmd.snapshot.error.unknownOption",
                "option",
                token,
            ));
        }
        if tab_token.is_some() {
            return Err(usage());
        }
        tab_token = Some(&args[i]);
        i += 1;
    }
    if include.is_empty() {
        return Err(usage());
    }
    let tab_id = match tab_token {
        Some(token) => parse_optional_tab_id(&[args[0].clone(), args[1].clone(), token.clone()])?,
        None => 0,
    };
    Ok((tab_id, SnapshotSelection { include, exclude }))
}

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("snapshot", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    if first_lc == "-rule-pick" {
        return match parse_optional_tab_id(args) {
            Ok(tab_id) => ui(UiAction::SnapshotRulePick { tab_id }),
            Err(bundle) => bundle,
        };
    }

    if first_lc == "--open-url" || first_lc == "--open-file" {
        return match parse_open_args(args) {
            Ok((store, path)) => {
                let mode = if first_lc == "--open-file" {
                    "file".to_string()
                } else {
                    "url".to_string()
                };
                effects(vec![HostEffect::SnapshotOpen { mode, store, path }])
            }
            Err(bundle) => bundle,
        };
    }

    if !matches!(
        first_lc.as_str(),
        "-save"
            | "-watch"
            | "-unwatch"
            | "-watch-list"
            | "-scan"
            | "-read"
            | "-rule-candidates"
            | "-rule-preview"
            | "-rule-set"
            | "-rule-list"
            | "-rule-delete"
    ) {
        let option = args.get(1).map(String::as_str).unwrap_or("");
        return usage_error("cmd.snapshot.error.internal", "option", option);
    }

    let (device, rest) = match take_device(args) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };
    match run_on_device(&first_lc, &rest, device) {
        Ok(bundle) => bundle,
        Err(bundle) => bundle,
    }
}

fn run_on_device(
    head: &str,
    args: &[String],
    device: String,
) -> Result<DispatchBundle, DispatchBundle> {
    match head {
        "-save" => {
            if !device.is_empty() {
                let (tab_id, rule) = parse_tab_and_rule(args)?;
                return Ok(ops_effect("save", tab_id, String::new(), rule, device));
            }
            if args.iter().skip(2).any(|token| token == "--rule") {
                let (tab_id, rule) = parse_tab_and_rule(args)?;
                let line = if tab_id > 0 {
                    tab_id.to_string()
                } else {
                    String::new()
                };
                return Ok(ui(UiAction::SnapshotSave { line, rule }));
            }
            let line = args.iter().skip(2).cloned().collect::<Vec<_>>().join(" ");
            Ok(ui(UiAction::SnapshotSave {
                line,
                rule: String::new(),
            }))
        }
        "-watch" => {
            let (tab_id, rule) = parse_tab_and_rule(args)?;
            Ok(ops_effect("watch", tab_id, String::new(), rule, device))
        }
        "-unwatch" => {
            let (tab_id, url) = parse_unwatch_args(args)?;
            Ok(ops_effect("unwatch", tab_id, url, String::new(), device))
        }
        "-scan" => {
            let (tab_id, direction, max_steps) = parse_scan_args(args)?;
            let rule_json = serde_json::json!({
                "direction": direction,
                "maxSteps": max_steps,
            })
            .to_string();
            Ok(effects(vec![snapshot_remote::ops_effect(
                "scan",
                tab_id,
                direction,
                max_steps.to_string(),
                rule_json,
                device,
            )]))
        }
        "-watch-list" | "-rule-list" => {
            if args.len() > 2 {
                return Err(usage());
            }
            let op = if head == "-watch-list" {
                "watch_list"
            } else {
                "rule_list"
            };
            Ok(query_effect(op, 0, String::new(), device))
        }
        "-read" => {
            let path = parse_read_path(args)?;
            Ok(query_effect("read", 0, path, device))
        }
        "-rule-candidates" => {
            let tab_id = parse_optional_tab_id(args)?;
            Ok(query_effect(
                "rule_candidates",
                tab_id,
                String::new(),
                device,
            ))
        }
        "-rule-preview" => {
            let (tab_id, selection) = parse_rule_preview(args)?;
            let selection_json = serde_json::to_string(&selection).unwrap_or_default();
            Ok(effects(vec![snapshot_remote::query_effect(
                "rule_preview",
                tab_id,
                String::new(),
                selection_json,
                device,
            )]))
        }
        "-rule-set" => {
            let rule = parse_rule_set(args)?;
            let rule_json = serde_json::to_string(&rule).unwrap_or_default();
            Ok(effects(vec![snapshot_remote::ops_effect(
                "rule_set",
                0,
                String::new(),
                rule.id,
                rule_json,
                device,
            )]))
        }
        "-rule-delete" => {
            if args.len() != 4 || args[2] != "--id" {
                return Err(usage());
            }
            let id = parse_rule_id(&args[3])?;
            Ok(ops_effect("rule_delete", 0, String::new(), id, device))
        }
        other => Err(usage_error("cmd.snapshot.error.internal", "option", other)),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    fn args(parts: &[&str]) -> Vec<String> {
        parts.iter().map(|part| (*part).to_string()).collect()
    }

    #[test]
    fn open_file_emits_snapshot_open() {
        let bundle = run(&args(&[
            "snapshot",
            "--open-file",
            "--store",
            "internal",
            "--path",
            "note.md",
        ]));
        match bundle {
            DispatchBundle::Effects { effects, .. } => {
                assert_eq!(effects.len(), 1);
                match &effects[0] {
                    HostEffect::SnapshotOpen { mode, store, path } => {
                        assert_eq!(mode, "file");
                        assert_eq!(store, "internal");
                        assert_eq!(path, "note.md");
                    }
                    other => panic!("unexpected effect {other:?}"),
                }
            }
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn open_url_rejects_parent_path() {
        let bundle = run(&args(&[
            "snapshot",
            "--open-url",
            "--store",
            "bridge",
            "--path",
            "../secret.md",
        ]));
        match bundle {
            DispatchBundle::Msgs { exit_status, .. } => {
                assert_eq!(exit_status, 2);
            }
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn scan_emits_snapshot_ops() {
        let bundle = run(&args(&["snapshot", "-scan", "9", "--up", "--max", "3"]));
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps {
                    op,
                    tab_id,
                    url,
                    rule,
                    ..
                } => {
                    assert_eq!(op, "scan");
                    assert_eq!(*tab_id, 9);
                    assert_eq!(url, "up");
                    assert_eq!(rule, "3");
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
        assert!(matches!(
            run(&args(&["snapshot", "-scan", "--down"])),
            DispatchBundle::Effects { .. }
        ));
        assert!(matches!(
            run(&args(&["snapshot", "-scan", "9"])),
            DispatchBundle::Msgs { .. }
        ));
    }

    #[test]
    fn watch_emits_snapshot_watch() {
        let bundle = run(&args(&["snapshot", "-watch", "42"]));
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps {
                    op, tab_id, url, ..
                } => {
                    assert_eq!(op, "watch");
                    assert_eq!(*tab_id, 42);
                    assert_eq!(url, "");
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn unwatch_url_emits_snapshot_watch() {
        let bundle = run(&args(&[
            "snapshot",
            "-unwatch",
            "--url",
            "https://example.com/chat/1",
        ]));
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps {
                    op, tab_id, url, ..
                } => {
                    assert_eq!(op, "unwatch");
                    assert_eq!(*tab_id, 0);
                    assert_eq!(url, "https://example.com/chat/1");
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn watch_accepts_a_rule() {
        let bundle = run(&args(&[
            "snapshot",
            "-watch",
            "42",
            "--rule",
            "example-com-1a2b3c4d",
        ]));
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps { tab_id, rule, .. } => {
                    assert_eq!(*tab_id, 42);
                    assert_eq!(rule, "example-com-1a2b3c4d");
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn rule_set_keeps_quoted_selectors() {
        let line = "snapshot -rule-set --scope path --url https://example.com/app/ --include 'main > [role=\"log\"]' --exclude '#side'";
        let bundle = crate::dispatch::run_line(line);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps { op, rule_json, .. } => {
                    assert_eq!(op, "rule_set");
                    let rule: SnapshotRule = serde_json::from_str(rule_json).unwrap();
                    assert_eq!(rule.url, "https://example.com/app");
                    assert_eq!(rule.include, vec!["main > [role=\"log\"]"]);
                    assert_eq!(rule.exclude, vec!["#side"]);
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn rule_set_rejects_an_unknown_scope() {
        let bundle = crate::dispatch::run_line(
            "snapshot -rule-set --scope all --url https://example.com/ --include main",
        );
        assert!(matches!(
            bundle,
            DispatchBundle::Msgs { exit_status: 2, .. }
        ));
    }

    #[test]
    fn device_targets_a_peer() {
        let bundle = crate::dispatch::run_line("snapshot -watch --device abc 42 --rule r1");
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps {
                    op,
                    tab_id,
                    rule,
                    device_id,
                    ..
                } => {
                    assert_eq!(op, "watch");
                    assert_eq!(*tab_id, 42);
                    assert_eq!(rule, "r1");
                    assert_eq!(device_id, "abc");
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
        let bundle = crate::dispatch::run_line("snapshot -save 5 --device abc");
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotOps { op, tab_id, .. } => {
                    assert_eq!(op, "save");
                    assert_eq!(*tab_id, 5);
                }
                other => panic!("unexpected effect {other:?}"),
            },
            other => panic!("unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn queries_are_reads() {
        for line in [
            "snapshot -watch-list",
            "snapshot -rule-list --device abc",
            "snapshot -read --path note.md --device abc",
            "snapshot -rule-candidates 3 --device abc",
            "snapshot -rule-preview 3 --include 'main > div' --exclude '#side' --device abc",
        ] {
            match crate::dispatch::run_line(line) {
                DispatchBundle::Effects { effects, .. } => {
                    assert!(
                        matches!(effects[0], HostEffect::SnapshotQuery { .. }),
                        "{line}"
                    );
                    assert_eq!(effects[0].access(), crate::ir::Access::Read, "{line}");
                }
                other => panic!("{line}: unexpected bundle {other:?}"),
            }
        }
    }

    #[test]
    fn rejects_bad_device_and_query_args() {
        for line in [
            "snapshot -watch 1 --device",
            "snapshot -watch 1 --device a --device b",
            "snapshot -read",
            "snapshot -read --path ../x.md",
            "snapshot -rule-preview 3",
            "snapshot -rule-pick 3 --device abc",
        ] {
            assert!(
                matches!(
                    crate::dispatch::run_line(line),
                    DispatchBundle::Msgs { exit_status: 2, .. }
                ),
                "{line}"
            );
        }
    }

    #[test]
    fn watch_list_rejects_extra_args() {
        let bundle = run(&args(&["snapshot", "-watch-list", "now"]));
        match bundle {
            DispatchBundle::Msgs { exit_status, .. } => {
                assert_eq!(exit_status, 2);
            }
            other => panic!("unexpected bundle {other:?}"),
        }
    }
}
