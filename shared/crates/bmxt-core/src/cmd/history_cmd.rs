use crate::cmd::helpers::{self, normalize_token};
use crate::ir::{effects, msg_key, msgs, ui, HostEffect, DispatchBundle, UiAction};
use crate::line_parse::{parse_http_url_candidate, unquote_token};
use crate::time_bound::parse_time_bound_ms;

const USAGE_KEYS: &[&str] = &[
    "cmd.history.usage.line1",
    "cmd.history.usage.line2",
    "cmd.history.usage.line3",
    "cmd.history.usage.line4",
];

const MAX_URL_LEN: usize = 2048;
const MAX_URLS_CSV: usize = 32_000;
/** EN: URLs one `history -delete` removes (the host refuses more). */
const MAX_DELETE_URLS: usize = 200;

fn msgs_from_keys(keys: &[&str]) -> DispatchBundle {
    msgs(keys.iter().map(|k| msg_key(k)).collect())
}

fn usage() -> DispatchBundle {
    msgs_from_keys(USAGE_KEYS)
}

fn sanitize_url(raw: &str) -> Option<String> {
    let value = unquote_token(raw);
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_URL_LEN {
        return None;
    }
    parse_http_url_candidate(trimmed)
}

fn has_flag(args: &[String], flag: &str) -> bool {
    args.iter().any(|a| a == flag)
}

fn run_list(args: &[String]) -> DispatchBundle {
    let mut device_scope = "local".to_string();
    let mut device_id = String::new();
    let mut pattern_parts: Vec<String> = Vec::new();
    let mut i = 2usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token == "--peers" {
            if device_scope != "local" {
                return usage();
            }
            device_scope = "peers".to_string();
            i += 1;
            continue;
        }
        if token == "--device" {
            if device_scope != "local" {
                return usage();
            }
            // EN: Bare `--device` (no id) is a valid plan; host picks via `| picker` or misuse on plain.
            // JA: ID なし `--device` は合法 plan。plain はホストが misuse、`| picker` で番号選択。
            device_scope = "device".to_string();
            if let Some(id) =
                helpers::optional_device_id_after_device_flag(args.get(i + 1).map(String::as_str))
            {
                device_id = id;
                i += 2;
            } else {
                device_id = String::new();
                i += 1;
            }
            continue;
        }
        if args[i].starts_with('-') {
            return usage();
        }
        pattern_parts.push(args[i].clone());
        i += 1;
    }

    // EN: Cross-device history stays on search (flat). Local uses date-tree list.
    // JA: ピア横断は search のフラット一覧。ローカルは日付ツリー list。
    if device_scope == "peers" || device_scope == "device" {
        let mut peer_parts = vec![
            "search".to_string(),
            "-list".to_string(),
            "--history".to_string(),
        ];
        peer_parts.extend(pattern_parts.iter().cloned());
        let mut dispatch_parts = vec![
            "search".to_string(),
            "-list".to_string(),
            "--history".to_string(),
        ];
        if device_scope == "peers" {
            dispatch_parts.push("--peers".to_string());
        } else {
            dispatch_parts.push("--device".to_string());
            if !device_id.is_empty() {
                dispatch_parts.push(device_id.clone());
            }
        }
        dispatch_parts.extend(pattern_parts);
        return effects(vec![HostEffect::SearchList {
            dispatch_line: dispatch_parts.join(" "),
            peer_dispatch_line: peer_parts.join(" "),
            device_scope,
            device_id,
        }]);
    }

    ui(UiAction::OpenPlainList {
        list_id: "history".to_string(),
        line: args.join(" "),
        show_url: "false".to_string(),
        device_scope,
        device_id,
    })
}

fn run_delete(args: &[String]) -> DispatchBundle {
    if args.len() <= 2 {
        return usage();
    }
    let mut urls: Vec<String> = Vec::new();
    for token in args.iter().skip(2) {
        if token.starts_with('-') {
            return usage();
        }
        let Some(url) = sanitize_url(token) else {
            return usage();
        };
        if urls.len() >= MAX_DELETE_URLS {
            return usage();
        }
        urls.push(url);
    }
    let csv = urls.join("\n");
    if csv.len() > MAX_URLS_CSV {
        return usage();
    }
    effects(vec![HostEffect::HistoryDeleteUrl { urls: csv }])
}

fn run_delete_range(args: &[String]) -> DispatchBundle {
    let mut from_ms: Option<u64> = None;
    let mut to_ms: Option<u64> = None;
    let mut i = 2usize;
    while i < args.len() {
        if args[i] == "--from" || args[i] == "--to" {
            let Some(ms) = args.get(i + 1).and_then(|raw| parse_time_bound_ms(raw)) else {
                return usage();
            };
            if args[i] == "--from" {
                from_ms = Some(ms);
            } else {
                to_ms = Some(ms);
            }
            i += 2;
            continue;
        }
        return usage();
    }
    let (Some(start), Some(end)) = (from_ms, to_ms) else {
        return usage();
    };
    if end < start {
        return usage();
    }
    effects(vec![HostEffect::HistoryDeleteRange {
        start_ms: start.to_string(),
        end_ms: end.to_string(),
    }])
}

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("history", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    match first_lc.as_str() {
        "-list" => run_list(args),
        "-delete" => run_delete(args),
        "-delete-range" => run_delete_range(args),
        "-backup" => {
            if args.len() != 2 {
                return usage();
            }
            ui(UiAction::HistoryBackup)
        }
        "-restore" => {
            let as_bookmarks = if has_flag(&args[2..], "--as-bookmarks") {
                "1".to_string()
            } else {
                "0".to_string()
            };
            if args.len() > 3 || (args.len() == 3 && !has_flag(&args[2..], "--as-bookmarks")) {
                return usage();
            }
            ui(UiAction::HistoryRestore { as_bookmarks })
        }
        "help" => usage(),
        _ => helpers::unknown_option("history", &first_lc, USAGE_KEYS),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn list_local_emits_open_plain_list() {
        let bundle = run(&["history".into(), "-list".into(), "foo".into()]);
        match bundle {
            DispatchBundle::Ui {
                action:
                    UiAction::OpenPlainList {
                        list_id,
                        line,
                        ..
                    },
                ..
            } => {
                assert_eq!(list_id, "history");
                assert!(line.contains("history -list"));
                assert!(line.contains("foo"));
            }
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn list_peers_emits_search_history() {
        let bundle = run(&[
            "history".into(),
            "-list".into(),
            "--peers".into(),
            "foo".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SearchList {
                    peer_dispatch_line, ..
                } => {
                    assert!(peer_dispatch_line.contains("--history"));
                    assert!(peer_dispatch_line.contains("foo"));
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn list_bare_device_emits_search_list_with_empty_id() {
        let bundle = run(&["history".into(), "-list".into(), "--device".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::SearchList {
                    dispatch_line,
                    device_scope,
                    device_id,
                    ..
                } => {
                    assert_eq!(device_scope, "device");
                    assert!(device_id.is_empty());
                    assert!(dispatch_line.ends_with("--device") || dispatch_line.contains("--device "));
                    assert!(!dispatch_line.contains("--device  "));
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }

    fn range(from: &str, to: &str) -> DispatchBundle {
        run(&[
            "history".into(),
            "-delete-range".into(),
            "--from".into(),
            from.into(),
            "--to".into(),
            to.into(),
        ])
    }

    #[test]
    fn delete_range_emits_epoch_ms_and_checks_order() {
        match range("2026-11-20T00:00:00.000Z", "2026-11-20T23:59:59.999Z") {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::HistoryDeleteRange { start_ms, end_ms } => {
                    assert_eq!(start_ms, "1795132800000");
                    assert_eq!(end_ms, "1795219199999");
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
        assert!(matches!(range("2026-11-21", "2026-11-20"), DispatchBundle::Msgs { .. }));
        assert!(matches!(
            range("2026-11-20T09:00", "2026-11-20T10:00"),
            DispatchBundle::Msgs { .. }
        ));
    }

    #[test]
    fn delete_refuses_more_than_200_urls() {
        let mut args: Vec<String> = vec!["history".into(), "-delete".into()];
        for i in 0..=MAX_DELETE_URLS {
            args.push(format!("https://e{i}.example/"));
        }
        assert!(matches!(run(&args), DispatchBundle::Msgs { .. }));
    }
}
