use crate::cmd::helpers;
use crate::ir::{effects, msg_key, msg_param, msgs, ui, HostEffect, DispatchBundle, UiAction};
use crate::line_parse::unquote_token;

const USAGE_KEYS: &[&str] = &[
    "cmd.nav.usage.line1",
    "cmd.nav.usage.line2",
    "cmd.nav.usage.line3",
    "cmd.nav.usage.line4",
    "cmd.nav.usage.altToggle",
    "cmd.nav.usage.navTyping",
    "cmd.nav.usage.controls",
];

const MAX_DEVICE_ID_LEN: usize = 64;
const MAX_PATH_LEN: usize = 512;
const MAX_TEXT_LEN: usize = 8_000;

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

/// EN: Dotted child-index path (`0.1.2`; segments may be negative for shadow/iframe markers).
fn sanitize_path(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_PATH_LEN {
        return None;
    }
    let mut parts: Vec<&str> = Vec::new();
    for part in trimmed.split('.') {
        if part.is_empty() {
            return None;
        }
        if part.parse::<i64>().is_err() {
            return None;
        }
        parts.push(part);
    }
    if parts.is_empty() {
        return None;
    }
    Some(parts.join("."))
}

fn sanitize_text(raw: &str) -> Option<String> {
    let value = unquote_token(raw);
    let t = value.trim();
    if t.is_empty() || t.len() > MAX_TEXT_LEN {
        return None;
    }
    Some(t.to_string())
}

struct PathActionArgs {
    tab_id: i64,
    path: String,
    device_id: String,
    text: String,
}

fn parse_path_action_args(args: &[String], require_text: bool) -> Result<PathActionArgs, ()> {
    let mut tab_id: Option<i64> = None;
    let mut path: Option<String> = None;
    let mut device_id = String::new();
    let mut text = String::new();
    let mut i = 2usize;
    while i < args.len() {
        let tok = args[i].as_str();
        if tok == "--tab" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Ok(id) = raw.parse::<i64>() else {
                return Err(());
            };
            if id < 0 || tab_id.is_some() {
                return Err(());
            }
            tab_id = Some(id);
            i += 2;
            continue;
        }
        if tok == "--path" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Some(p) = sanitize_path(raw) else {
                return Err(());
            };
            if path.is_some() {
                return Err(());
            }
            path = Some(p);
            i += 2;
            continue;
        }
        if tok == "--device" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Some(id) = sanitize_device_id(raw) else {
                return Err(());
            };
            if !device_id.is_empty() {
                return Err(());
            }
            device_id = id;
            i += 2;
            continue;
        }
        if tok == "--text" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Some(t) = sanitize_text(raw) else {
                return Err(());
            };
            if !text.is_empty() {
                return Err(());
            }
            text = t;
            i += 2;
            continue;
        }
        return Err(());
    }
    let Some(tab_id) = tab_id else {
        return Err(());
    };
    let Some(path) = path else {
        return Err(());
    };
    if require_text && text.is_empty() {
        return Err(());
    }
    if !require_text && !text.is_empty() {
        return Err(());
    }
    Ok(PathActionArgs {
        tab_id,
        path,
        device_id,
        text,
    })
}

fn usage() -> DispatchBundle {
    let mut msgs_vec = Vec::new();
    for key in USAGE_KEYS {
        msgs_vec.push(msg_key(key));
    }
    msgs(msgs_vec)
}

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("nav", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    match first_lc.as_str() {
        "-enter" => ui(UiAction::NavArm),
        "-exit" => ui(UiAction::NavDisarm),
        "-windowclose" => {
            if args.iter().any(|a| a == "--confirmed") {
                effects(vec![HostEffect::CloseCurrentWindow])
            } else {
                ui(UiAction::NavConfirmClose {
                    target: "window".to_string(),
                })
            }
        }
        "-click" => match parse_path_action_args(args, false) {
            Ok(a) => effects(vec![HostEffect::NavClick {
                tab_id: a.tab_id,
                path: a.path,
                device_id: a.device_id,
            }]),
            Err(()) => usage(),
        },
        "-move" => match parse_path_action_args(args, false) {
            Ok(a) => effects(vec![HostEffect::NavMove {
                tab_id: a.tab_id,
                path: a.path,
                device_id: a.device_id,
            }]),
            Err(()) => usage(),
        },
        "-type" => match parse_path_action_args(args, true) {
            Ok(a) => effects(vec![HostEffect::NavType {
                tab_id: a.tab_id,
                path: a.path,
                text: a.text,
                device_id: a.device_id,
            }]),
            Err(()) => usage(),
        },
        _ => {
            let option = args.get(1).map(String::as_str).unwrap_or("");
            let mut msgs_vec = vec![msg_param("cmd.nav.error.internal", "option", option)];
            for key in USAGE_KEYS {
                msgs_vec.push(msg_key(key));
            }
            msgs(msgs_vec)
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    #[test]
    fn windowclose_emits_confirm_ui() {
        let bundle = run(&["nav".into(), "-windowclose".into()]);
        match bundle {
            DispatchBundle::Ui {
                action: UiAction::NavConfirmClose { target },
                ..
            } => assert_eq!(target, "window"),
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn windowclose_confirmed_emits_effect() {
        let bundle = run(&[
            "nav".into(),
            "-windowclose".into(),
            "--confirmed".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => {
                assert_eq!(effects.len(), 1);
                assert!(matches!(effects[0], HostEffect::CloseCurrentWindow));
            }
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn click_emits_effect_with_device() {
        let bundle = run(&[
            "nav".into(),
            "-click".into(),
            "--tab".into(),
            "3".into(),
            "--path".into(),
            "0.1.2".into(),
            "--device".into(),
            "peer_a".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::NavClick {
                    tab_id,
                    path,
                    device_id,
                } => {
                    assert_eq!(*tab_id, 3);
                    assert_eq!(path, "0.1.2");
                    assert_eq!(device_id, "peer_a");
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn type_requires_text() {
        let bundle = run(&[
            "nav".into(),
            "-type".into(),
            "--tab".into(),
            "1".into(),
            "--path".into(),
            "0".into(),
        ]);
        assert!(matches!(bundle, DispatchBundle::Msgs { .. }));
    }

    #[test]
    fn type_emits_effect() {
        let bundle = run(&[
            "nav".into(),
            "-type".into(),
            "--tab".into(),
            "1".into(),
            "--path".into(),
            "0.2".into(),
            "--text".into(),
            "hello".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::NavType {
                    tab_id,
                    path,
                    text,
                    device_id,
                } => {
                    assert_eq!(*tab_id, 1);
                    assert_eq!(path, "0.2");
                    assert_eq!(text, "hello");
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }
}
