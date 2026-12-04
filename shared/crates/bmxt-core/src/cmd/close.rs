use crate::cmd::helpers::normalize_token;
use crate::ir::{effects, msgs, ui, HostEffect, DispatchBundle, Msg, UiAction};

const MAX_DEVICE_ID_LEN: usize = 64;

fn usage() -> DispatchBundle {
    msgs(vec![Msg {
        key: "cmd.close.usage".to_string(),
        params: None,
    }])
}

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

fn parse_nonneg_ids(args: &[String], start: usize) -> Option<(Vec<i64>, usize)> {
    let mut ids: Vec<i64> = Vec::new();
    let mut i = start;
    while i < args.len() {
        let tok = args[i].as_str();
        if tok.starts_with('-') {
            break;
        }
        match tok.parse::<i64>() {
            Ok(id) if id >= 0 => {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
            _ => return None,
        }
        i += 1;
    }
    if ids.is_empty() {
        return None;
    }
    Some((ids, i))
}

fn push_close_effects(
    out: &mut Vec<HostEffect>,
    device_id: &str,
    tab_ids: &[i64],
    group_ids: &[i64],
    window_ids: &[i64],
) {
    for tab_id in tab_ids {
        out.push(HostEffect::CloseTab {
            tab_id: *tab_id,
            device_id: device_id.to_string(),
        });
    }
    for group_id in group_ids {
        out.push(HostEffect::CloseGroup {
            group_id: *group_id,
            device_id: device_id.to_string(),
        });
    }
    if !window_ids.is_empty() {
        out.push(HostEffect::CloseWindow {
            window_ids: window_ids.to_vec(),
            device_id: device_id.to_string(),
        });
    }
}

/**
 * EN: Device-scoped blocks: `--device <id> (--tab id… | --group id… | --window id…)*` (repeatable).
 * JA: `--device <id>` ブロック。`--tab` / `--group` / `--window` をその peer に束ね、繰り返し可。
 */
fn try_device_scoped(args: &[String]) -> Option<DispatchBundle> {
    if !args.iter().any(|a| normalize_token(a) == "--device") {
        return None;
    }

    let mut effects_out: Vec<HostEffect> = Vec::new();
    let mut i = 1usize;
    let mut saw_device = false;

    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token != "--device" {
            return Some(usage());
        }
        saw_device = true;
        let Some(raw_id) = args.get(i + 1) else {
            // EN: Bare `--device` (no id) → Interactive wizard plan.
            // JA: ID なし `--device` は Interactive ウィザード用 plan。
            if args.len() == 2 {
                return Some(ui(UiAction::OpenPicker {
                    list_id: "close".to_string(),
                    line: args.join(" "),
                    show_url: "false".to_string(),
                    device_scope: "device".to_string(),
                    device_id: String::new(),
                }));
            }
            return Some(usage());
        };
        let Some(device_id) = sanitize_device_id(raw_id) else {
            return Some(usage());
        };
        i += 2;

        let mut tab_ids: Vec<i64> = Vec::new();
        let mut group_ids: Vec<i64> = Vec::new();
        let mut window_ids: Vec<i64> = Vec::new();

        while i < args.len() {
            let flag = normalize_token(&args[i]);
            if flag == "--device" {
                break;
            }
            if flag == "--tab" {
                i += 1;
                let Some((ids, next)) = parse_nonneg_ids(args, i) else {
                    return Some(usage());
                };
                for id in ids {
                    if !tab_ids.contains(&id) {
                        tab_ids.push(id);
                    }
                }
                i = next;
                continue;
            }
            if flag == "--group" {
                i += 1;
                let Some((ids, next)) = parse_nonneg_ids(args, i) else {
                    return Some(usage());
                };
                for id in ids {
                    if !group_ids.contains(&id) {
                        group_ids.push(id);
                    }
                }
                i = next;
                continue;
            }
            if flag == "--window" {
                i += 1;
                let Some((ids, next)) = parse_nonneg_ids(args, i) else {
                    return Some(usage());
                };
                for id in ids {
                    if !window_ids.contains(&id) {
                        window_ids.push(id);
                    }
                }
                i = next;
                continue;
            }
            return Some(usage());
        }

        if tab_ids.is_empty() && group_ids.is_empty() && window_ids.is_empty() {
            return Some(usage());
        }
        push_close_effects(
            &mut effects_out,
            &device_id,
            &tab_ids,
            &group_ids,
            &window_ids,
        );
    }

    if !saw_device || effects_out.is_empty() {
        return Some(usage());
    }
    Some(effects(effects_out))
}

fn try_close_windows(args: &[String]) -> Option<DispatchBundle> {
    let mut i = 1usize;
    let mut found = false;
    let mut window_ids: Vec<i64> = Vec::new();
    while i < args.len() {
        if args[i] == "--window" {
            found = true;
            i += 1;
            let Some((ids, next)) = parse_nonneg_ids(args, i) else {
                return Some(usage());
            };
            for id in ids {
                if !window_ids.contains(&id) {
                    window_ids.push(id);
                }
            }
            i = next;
            continue;
        }
        if args[i] == "--group" || args[i] == "--tab" || args[i] == "--device" {
            if found {
                return Some(usage());
            }
            return None;
        }
        if found {
            return Some(usage());
        }
        i += 1;
    }
    if !found {
        return None;
    }
    if window_ids.is_empty() {
        return Some(usage());
    }
    Some(effects(vec![HostEffect::CloseWindow {
        window_ids,
        device_id: String::new(),
    }]))
}

fn try_close_group(args: &[String]) -> Option<DispatchBundle> {
    let mut i = 1usize;
    while i < args.len() {
        if args[i] == "--group" {
            i += 1;
            let Some((ids, next)) = parse_nonneg_ids(args, i) else {
                return Some(usage());
            };
            if next != args.len() {
                return Some(usage());
            }
            let mut out: Vec<HostEffect> = Vec::new();
            for group_id in ids {
                out.push(HostEffect::CloseGroup {
                    group_id,
                    device_id: String::new(),
                });
            }
            return Some(effects(out));
        }
        if args[i] == "--window" || args[i] == "--tab" || args[i] == "--device" {
            return None;
        }
        i += 1;
    }
    None
}

pub fn run(args: &[String]) -> DispatchBundle {
    if args.iter().any(|a| a == "--confirmed") {
        return effects(vec![HostEffect::CloseCurrentTab]);
    }

    if let Some(bundle) = try_device_scoped(args) {
        return bundle;
    }
    if let Some(bundle) = try_close_windows(args) {
        return bundle;
    }
    if let Some(bundle) = try_close_group(args) {
        return bundle;
    }

    if args.len() <= 1 {
        return ui(UiAction::NavConfirmClose {
            target: "tab".to_string(),
        });
    }

    let id_str = args.get(1).map(String::as_str).unwrap_or("");
    if id_str.starts_with('-') {
        return usage();
    }
    let id = id_str.parse::<i64>();
    match id {
        Ok(tab_id) if tab_id >= 0 => {
            if args.len() != 2 {
                return usage();
            }
            effects(vec![HostEffect::CloseTab {
                tab_id,
                device_id: String::new(),
            }])
        }
        _ => usage(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    #[test]
    fn bare_emits_confirm_ui() {
        let bundle = run(&["close".into()]);
        match bundle {
            DispatchBundle::Ui {
                action: UiAction::NavConfirmClose { target },
                ..
            } => assert_eq!(target, "tab"),
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn confirmed_emits_close_current() {
        let bundle = run(&["close".into(), "--confirmed".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => {
                assert!(matches!(effects[0], HostEffect::CloseCurrentTab));
            }
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn numeric_id_emits_close_tab() {
        let bundle = run(&["close".into(), "42".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::CloseTab { tab_id, device_id } => {
                    assert_eq!(*tab_id, 42);
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn window_flag_emits_close_window() {
        let bundle = run(&[
            "close".into(),
            "--window".into(),
            "3".into(),
            "7".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::CloseWindow {
                    window_ids,
                    device_id,
                } => {
                    assert_eq!(window_ids, &vec![3, 7]);
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn group_flag_emits_close_group() {
        let bundle = run(&["close".into(), "--group".into(), "9".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::CloseGroup {
                    group_id,
                    device_id,
                } => {
                    assert_eq!(*group_id, 9);
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn device_scoped_tabs_and_groups() {
        let bundle = run(&[
            "close".into(),
            "--device".into(),
            "peerA".into(),
            "--tab".into(),
            "1".into(),
            "2".into(),
            "--group".into(),
            "9".into(),
            "--device".into(),
            "peerB".into(),
            "--tab".into(),
            "10".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => {
                assert_eq!(effects.len(), 4);
                match &effects[0] {
                    HostEffect::CloseTab { tab_id, device_id } => {
                        assert_eq!(*tab_id, 1);
                        assert_eq!(device_id, "peerA");
                    }
                    other => panic!("unexpected: {other:?}"),
                }
                match &effects[1] {
                    HostEffect::CloseTab { tab_id, device_id } => {
                        assert_eq!(*tab_id, 2);
                        assert_eq!(device_id, "peerA");
                    }
                    other => panic!("unexpected: {other:?}"),
                }
                match &effects[2] {
                    HostEffect::CloseGroup {
                        group_id,
                        device_id,
                    } => {
                        assert_eq!(*group_id, 9);
                        assert_eq!(device_id, "peerA");
                    }
                    other => panic!("unexpected: {other:?}"),
                }
                match &effects[3] {
                    HostEffect::CloseTab { tab_id, device_id } => {
                        assert_eq!(*tab_id, 10);
                        assert_eq!(device_id, "peerB");
                    }
                    other => panic!("unexpected: {other:?}"),
                }
            }
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn tab_without_device_is_misuse() {
        let bundle = run(&["close".into(), "--tab".into(), "1".into()]);
        match bundle {
            DispatchBundle::Msgs { .. } => {}
            other => panic!("expected usage msgs, got {other:?}"),
        }
    }

    #[test]
    fn bare_device_emits_close_picker() {
        let bundle = run(&["close".into(), "--device".into()]);
        match bundle {
            DispatchBundle::Ui {
                action: UiAction::OpenPicker { list_id, .. },
                ..
            } => assert_eq!(list_id, "close"),
            other => panic!("unexpected bundle: {other:?}"),
        }
    }
}
