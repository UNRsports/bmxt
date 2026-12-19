use crate::ir::{effects, msgs, ui, DispatchBundle, HostEffect, Msg, UiAction};
use crate::line_parse::unquote_token;

const MAX_DEVICE_ID_LEN: usize = 64;

fn sanitize_device_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_DEVICE_ID_LEN {
        return None;
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return None;
    }
    Some(trimmed.to_string())
}

/// EN: `window rename <windowId> <name>` | `window -focus <windowId> [--device <id>]`.
pub fn run(args: &[String]) -> DispatchBundle {
    let second = args
        .get(1)
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();
    if second == "rename" {
        return run_rename(args);
    }
    if second == "-focus" {
        return run_focus(args);
    }
    usage()
}

fn run_rename(args: &[String]) -> DispatchBundle {
    let window_id = args
        .get(2)
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|n| *n >= 0);
    let Some(wid) = window_id else {
        return usage();
    };
    let name = args.get(3).map(|s| unquote_token(s)).unwrap_or_default();
    if args.len() > 4 {
        return usage();
    }
    ui(UiAction::WindowRename {
        window_id: wid,
        name,
    })
}

fn run_focus(args: &[String]) -> DispatchBundle {
    let window_id = args
        .get(2)
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|n| *n >= 0);
    let Some(wid) = window_id else {
        return usage();
    };
    let mut device_id = String::new();
    let mut i = 3usize;
    while i < args.len() {
        let tok = args[i].as_str();
        if tok == "--device" {
            let Some(raw) = args.get(i + 1) else {
                return usage();
            };
            let Some(id) = sanitize_device_id(raw) else {
                return usage();
            };
            if !device_id.is_empty() {
                return usage();
            }
            device_id = id;
            i += 2;
            continue;
        }
        return usage();
    }
    effects(vec![HostEffect::WindowFocus {
        window_id: wid,
        device_id,
    }])
}

fn usage() -> DispatchBundle {
    msgs(vec![Msg {
        key: "cmd.window.usage.line".to_string(),
        params: None,
    }])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rename_emits_ui() {
        let bundle = run(&[
            "window".into(),
            "rename".into(),
            "12".into(),
            "Main".into(),
        ]);
        match bundle {
            DispatchBundle::Ui {
                action: UiAction::WindowRename { window_id, name },
                ..
            } => {
                assert_eq!(window_id, 12);
                assert_eq!(name, "Main");
            }
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn focus_emits_effect() {
        let bundle = run(&[
            "window".into(),
            "-focus".into(),
            "9".into(),
            "--device".into(),
            "peer_a".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::WindowFocus {
                    window_id,
                    device_id,
                } => {
                    assert_eq!(*window_id, 9);
                    assert_eq!(device_id, "peer_a");
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }
}
