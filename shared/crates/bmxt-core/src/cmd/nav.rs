use crate::cmd::helpers;
use crate::ir::{effects, msg_key, msg_param, msgs, ui, DispatchBundle, HostEffect, UiAction};
use crate::line_parse::unquote_token;

const USAGE_KEYS: &[&str] = &[
    "cmd.nav.usage.line1",
    "cmd.nav.usage.lineRemote",
    "cmd.nav.usage.line2",
    "cmd.nav.usage.line3",
    "cmd.nav.usage.line4",
    "cmd.nav.usage.lineScroll",
    "cmd.nav.usage.altToggle",
    "cmd.nav.usage.navTyping",
    "cmd.nav.usage.controls",
];

const MAX_DEVICE_ID_BYTES: usize = 64;
const MAX_PATH_BYTES: usize = 512;
/// EN: Same as the wire limit `NAV_TEXT_MAX_BYTES`.
const MAX_TEXT_BYTES: usize = 24_000;
const MAX_SELECTOR_BYTES: usize = 512;
const DEFAULT_SCROLL_STEP_VH: i64 = 100;
const MIN_SCROLL_STEP_VH: i64 = 1;
const MAX_SCROLL_STEP_VH: i64 = 200;

fn sanitize_device_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_DEVICE_ID_BYTES {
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
    if trimmed.is_empty() || trimmed.len() > MAX_PATH_BYTES {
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
    if t.is_empty() || t.len() > MAX_TEXT_BYTES {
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

fn sanitize_selector(raw: &str) -> Option<String> {
    let value = unquote_token(raw);
    let trimmed = value.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_SELECTOR_BYTES {
        return None;
    }
    if trimmed.chars().any(char::is_control) {
        return None;
    }
    if trimmed.contains('{') || trimmed.contains('}') {
        return None;
    }
    Some(trimmed.to_string())
}

struct ScrollArgs {
    tab_id: i64,
    direction: String,
    selector: String,
    step_vh: i64,
    device_id: String,
}

fn parse_scroll_args(args: &[String]) -> Result<ScrollArgs, ()> {
    let mut tab_id: Option<i64> = None;
    let mut direction: Option<String> = None;
    let mut selector = String::new();
    let mut step_vh = DEFAULT_SCROLL_STEP_VH;
    let mut saw_step = false;
    let mut device_id = String::new();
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
        if tok == "--up" || tok == "--down" {
            if direction.is_some() {
                return Err(());
            }
            direction = Some(if tok == "--up" {
                "up".to_string()
            } else {
                "down".to_string()
            });
            i += 1;
            continue;
        }
        if tok == "--selector" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Some(value) = sanitize_selector(raw) else {
                return Err(());
            };
            if !selector.is_empty() {
                return Err(());
            }
            selector = value;
            i += 2;
            continue;
        }
        if tok == "--step" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Ok(n) = raw.parse::<i64>() else {
                return Err(());
            };
            if saw_step || n < MIN_SCROLL_STEP_VH || n > MAX_SCROLL_STEP_VH {
                return Err(());
            }
            step_vh = n;
            saw_step = true;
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
        return Err(());
    }
    let Some(tab_id) = tab_id else {
        return Err(());
    };
    let Some(direction) = direction else {
        return Err(());
    };
    Ok(ScrollArgs {
        tab_id,
        direction,
        selector,
        step_vh,
        device_id,
    })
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

/// EN: `nav -enter` (local) or `nav -enter --device <id> --tab <id>` (remote; both required).
fn parse_enter_args(args: &[String]) -> Result<Option<(String, i64)>, ()> {
    if args.len() == 2 {
        return Ok(None);
    }
    let mut device_id: Option<String> = None;
    let mut tab_id: Option<i64> = None;
    let mut i = 2usize;
    while i < args.len() {
        let tok = args[i].as_str();
        let Some(raw) = args.get(i + 1) else {
            return Err(());
        };
        match tok {
            "--device" => {
                if device_id.is_some() {
                    return Err(());
                }
                device_id = Some(sanitize_device_id(raw).ok_or(())?);
            }
            "--tab" => {
                if tab_id.is_some() {
                    return Err(());
                }
                let id = raw.parse::<i64>().map_err(|_| ())?;
                if id < 0 || id > i64::from(i32::MAX) {
                    return Err(());
                }
                tab_id = Some(id);
            }
            _ => return Err(()),
        }
        i += 2;
    }
    match (device_id, tab_id) {
        (Some(device_id), Some(tab_id)) => Ok(Some((device_id, tab_id))),
        _ => Err(()),
    }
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
        "-enter" => match parse_enter_args(args) {
            Ok(None) => ui(UiAction::NavArm),
            Ok(Some((device_id, tab_id))) => ui(UiAction::NavArmRemote { device_id, tab_id }),
            Err(()) => usage(),
        },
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
        "-scroll" => match parse_scroll_args(args) {
            Ok(a) => effects(vec![HostEffect::NavScroll {
                tab_id: a.tab_id,
                direction: a.direction,
                selector: a.selector,
                step_vh: a.step_vh,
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

    fn strs(args: &[&str]) -> Vec<String> {
        args.iter().map(|s| s.to_string()).collect()
    }

    #[test]
    fn enter_remote_requires_device_and_tab() {
        match run(&strs(&[
            "nav", "-enter", "--device", "dev-1", "--tab", "42",
        ])) {
            DispatchBundle::Ui {
                action: UiAction::NavArmRemote { device_id, tab_id },
                ..
            } => {
                assert_eq!(device_id, "dev-1");
                assert_eq!(tab_id, 42);
            }
            other => panic!("unexpected bundle: {other:?}"),
        }
        assert!(matches!(
            run(&strs(&["nav", "-enter"])),
            DispatchBundle::Ui {
                action: UiAction::NavArm,
                ..
            }
        ));
        for bad in [
            vec!["nav", "-enter", "--device", "dev-1"],
            vec!["nav", "-enter", "--tab", "3"],
            vec!["nav", "-enter", "--device", "bad id", "--tab", "3"],
            vec!["nav", "-enter", "--device", "d", "--tab", "-1"],
            vec!["nav", "-enter", "--device", "d", "--tab", "3", "--tab", "4"],
        ] {
            assert!(
                !matches!(run(&strs(&bad)), DispatchBundle::Ui { .. }),
                "expected usage for {bad:?}"
            );
        }
    }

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
        let bundle = run(&["nav".into(), "-windowclose".into(), "--confirmed".into()]);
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
    fn scroll_emits_effect() {
        let bundle = run(&[
            "nav".into(),
            "-scroll".into(),
            "--tab".into(),
            "4".into(),
            "--down".into(),
            "--selector".into(),
            "main [role=log]".into(),
            "--step".into(),
            "80".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::NavScroll {
                    tab_id,
                    direction,
                    selector,
                    step_vh,
                    device_id,
                } => {
                    assert_eq!(*tab_id, 4);
                    assert_eq!(direction, "down");
                    assert_eq!(selector, "main [role=log]");
                    assert_eq!(*step_vh, 80);
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn scroll_requires_direction_and_tab() {
        assert!(matches!(
            run(&["nav".into(), "-scroll".into(), "--tab".into(), "1".into()]),
            DispatchBundle::Msgs { .. }
        ));
        assert!(matches!(
            run(&["nav".into(), "-scroll".into(), "--down".into()]),
            DispatchBundle::Msgs { .. }
        ));
        assert!(matches!(
            run(&[
                "nav".into(),
                "-scroll".into(),
                "--tab".into(),
                "1".into(),
                "--up".into(),
                "--down".into(),
            ]),
            DispatchBundle::Msgs { .. }
        ));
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
