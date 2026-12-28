use crate::cmd::helpers;
use crate::ir::{effects, msg_key, msg_param, msgs, ui, DispatchBundle, HostEffect, UiAction};
use crate::line_parse::unquote_token;
use crate::snapshot_rule::{
    is_snapshot_rule_id, is_snapshot_rule_scope, is_snapshot_rule_selector, is_valid_snapshot_rule,
    snapshot_rule_scope_url, SnapshotRule,
};
use crate::snapshot_spec::{SNAPSHOT_RULE_MAX_SELECTORS, SNAPSHOT_RULE_VERSION};

const USAGE_KEYS: &[&str] = &[
    "cmd.snapshot.usage.line1",
    "cmd.snapshot.usage.line2",
    "cmd.snapshot.usage.line3",
    "cmd.snapshot.usage.line4",
    "cmd.snapshot.usage.line5",
    "cmd.snapshot.usage.line6",
    "cmd.snapshot.usage.line7",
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

fn is_safe_snapshot_path(path: &str) -> bool {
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
        Ok(id) if id > 0 => Ok(id),
        _ => Err(usage_error("cmd.snapshot.error.badTabId", "tabId", &raw)),
    }
}

fn is_https_watch_url(url: &str) -> bool {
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

fn watch_effect(op: &str, tab_id: i64, url: String) -> DispatchBundle {
    watch_effect_with_rule(op, tab_id, url, String::new())
}

fn watch_effect_with_rule(op: &str, tab_id: i64, url: String, rule: String) -> DispatchBundle {
    effects(vec![HostEffect::SnapshotWatch {
        op: op.to_string(),
        tab_id,
        url,
        rule,
    }])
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

fn rule_effect(op: &str, id: String, rule_json: String) -> DispatchBundle {
    effects(vec![HostEffect::SnapshotRule {
        op: op.to_string(),
        id,
        rule_json,
    }])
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
    let rule = SnapshotRule {
        version: SNAPSHOT_RULE_VERSION,
        id: id.unwrap_or_default(),
        scope,
        url: canonical,
        include,
        exclude,
        updated_at: String::new(),
    };
    // Check the whole file size with the longest id and timestamp it may get.
    let probe = SnapshotRule {
        id: "a".repeat(crate::snapshot_spec::SNAPSHOT_RULE_ID_MAX_BYTES),
        updated_at: "0".repeat(24),
        ..rule.clone()
    };
    if !is_valid_snapshot_rule(&probe) {
        return Err(usage_error(
            "cmd.snapshot.error.ruleTooLarge",
            "option",
            "-rule-set",
        ));
    }
    Ok(rule)
}

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("snapshot", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    if first_lc == "-save" {
        if args.iter().skip(2).any(|token| token == "--rule") {
            return match parse_tab_and_rule(args) {
                Ok((tab_id, rule)) => {
                    let line = if tab_id > 0 {
                        tab_id.to_string()
                    } else {
                        String::new()
                    };
                    ui(UiAction::SnapshotSave { line, rule })
                }
                Err(bundle) => bundle,
            };
        }
        let line = args.iter().skip(2).cloned().collect::<Vec<_>>().join(" ");
        return ui(UiAction::SnapshotSave {
            line,
            rule: String::new(),
        });
    }

    if first_lc == "-watch" {
        return match parse_tab_and_rule(args) {
            Ok((tab_id, rule)) => watch_effect_with_rule("watch", tab_id, String::new(), rule),
            Err(bundle) => bundle,
        };
    }

    if first_lc == "-rule-pick" {
        return match parse_optional_tab_id(args) {
            Ok(tab_id) => ui(UiAction::SnapshotRulePick { tab_id }),
            Err(bundle) => bundle,
        };
    }

    if first_lc == "-rule-set" {
        return match parse_rule_set(args) {
            Ok(rule) => {
                let rule_json = serde_json::to_string(&rule).unwrap_or_default();
                rule_effect("set", rule.id, rule_json)
            }
            Err(bundle) => bundle,
        };
    }

    if first_lc == "-rule-list" {
        if args.len() > 2 {
            return usage();
        }
        return rule_effect("list", String::new(), String::new());
    }

    if first_lc == "-rule-delete" {
        if args.len() != 4 || args[2] != "--id" {
            return usage();
        }
        return match parse_rule_id(&args[3]) {
            Ok(id) => rule_effect("delete", id, String::new()),
            Err(bundle) => bundle,
        };
    }

    if first_lc == "-unwatch" {
        return match parse_unwatch_args(args) {
            Ok((tab_id, url)) => watch_effect("unwatch", tab_id, url),
            Err(bundle) => bundle,
        };
    }

    if first_lc == "-watch-list" {
        if args.len() > 2 {
            return usage();
        }
        return watch_effect("list", 0, String::new());
    }

    if first_lc == "--open-url" || first_lc == "--open-file" {
        match parse_open_args(args) {
            Ok((store, path)) => {
                let mode = if first_lc == "--open-file" {
                    "file".to_string()
                } else {
                    "url".to_string()
                };
                effects(vec![HostEffect::SnapshotOpen { mode, store, path }])
            }
            Err(bundle) => bundle,
        }
    } else {
        let option = args.get(1).map(String::as_str).unwrap_or("");
        usage_error("cmd.snapshot.error.internal", "option", option)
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
    fn watch_emits_snapshot_watch() {
        let bundle = run(&args(&["snapshot", "-watch", "42"]));
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SnapshotWatch {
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
                HostEffect::SnapshotWatch {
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
                HostEffect::SnapshotWatch { tab_id, rule, .. } => {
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
                HostEffect::SnapshotRule { op, rule_json, .. } => {
                    assert_eq!(op, "set");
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
