use crate::cmd::helpers;
use crate::ir::{effects, msg_key, msg_param, msgs, ui, DispatchBundle, HostEffect, UiAction};
use crate::line_parse::unquote_token;

const USAGE_KEYS: &[&str] = &[
    "cmd.snapshot.usage.line1",
    "cmd.snapshot.usage.line2",
    "cmd.snapshot.usage.line3",
];

const MAX_PATH_BYTES: usize = 192;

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

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("snapshot", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    if first_lc == "-save" {
        let line = args.iter().skip(2).cloned().collect::<Vec<_>>().join(" ");
        return ui(UiAction::SnapshotSave { line });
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
}
