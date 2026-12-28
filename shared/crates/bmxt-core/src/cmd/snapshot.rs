use crate::cmd::helpers;
use crate::ir::{effects, msg_key, msg_param, msgs, ui, DispatchBundle, HostEffect, UiAction};
use crate::line_parse::unquote_token;

const USAGE_KEYS: &[&str] = &[
    "cmd.snapshot.usage.line1",
    "cmd.snapshot.usage.line2",
    "cmd.snapshot.usage.line3",
    "cmd.snapshot.usage.line4",
    "cmd.snapshot.usage.line5",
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
    effects(vec![HostEffect::SnapshotWatch {
        op: op.to_string(),
        tab_id,
        url,
    }])
}

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("snapshot", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    if first_lc == "-save" {
        let line = args.iter().skip(2).cloned().collect::<Vec<_>>().join(" ");
        return ui(UiAction::SnapshotSave { line });
    }

    if first_lc == "-watch" {
        return match parse_optional_tab_id(args) {
            Ok(tab_id) => watch_effect("watch", tab_id, String::new()),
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
                HostEffect::SnapshotWatch { op, tab_id, url } => {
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
                HostEffect::SnapshotWatch { op, tab_id, url } => {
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
