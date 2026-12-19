use crate::ir::{effects, msgs, ui, HostEffect, DispatchBundle, Msg, UiAction};
use crate::line_parse::unquote_token;

const GROUP_COLORS: &[&str] = &[
    "grey", "blue", "red", "yellow", "green", "pink", "purple", "cyan", "orange",
];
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

fn take_device_flag(args: &[String], start: usize) -> Result<(String, Vec<i64>), ()> {
    let mut device_id = String::new();
    let mut tab_ids: Vec<i64> = Vec::new();
    let mut i = start;
    while i < args.len() {
        let tok = args[i].as_str();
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
        if tok.starts_with('-') {
            return Err(());
        }
        match tok.parse::<i64>() {
            Ok(id) if id >= 0 => {
                if !tab_ids.contains(&id) {
                    tab_ids.push(id);
                }
            }
            _ => return Err(()),
        }
        i += 1;
    }
    Ok((device_id, tab_ids))
}

pub fn run(args: &[String]) -> DispatchBundle {
    let second = args
        .get(1)
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if second == "new" {
        return run_group_new(args);
    }

    if second == "add" {
        let group_id = args
            .get(2)
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|n| *n >= 0);
        let Some(gid) = group_id else {
            return usage();
        };
        let (device_id, tab_ids) = match take_device_flag(args, 3) {
            Ok(v) => v,
            Err(()) => return usage(),
        };
        if tab_ids.is_empty() {
            return usage();
        }
        return effects(vec![HostEffect::GroupAdd {
            group_id: gid,
            tab_ids,
            device_id,
        }]);
    }

    if second == "rename" {
        let group_id = args
            .get(2)
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|n| *n >= 0);
        let Some(gid) = group_id else {
            return usage();
        };
        let title = args.get(3).map(|s| unquote_token(s)).unwrap_or_default();
        if args.len() > 4 {
            return usage();
        }
        return effects(vec![HostEffect::GroupRename {
            group_id: gid,
            title,
        }]);
    }

    if second == "ungroup" {
        let group_id = args
            .get(2)
            .and_then(|s| s.parse::<i64>().ok())
            .filter(|n| *n >= 0);
        let Some(gid) = group_id else {
            return usage();
        };
        if args.len() > 3 {
            return usage();
        }
        return effects(vec![HostEffect::GroupUngroup { group_id: gid }]);
    }

    usage()
}

fn usage() -> DispatchBundle {
    msgs(vec![Msg {
        key: "cmd.group.usage.line".to_string(),
        params: None,
    }])
}

fn run_group_new(args: &[String]) -> DispatchBundle {
    let mut tab_ids: Vec<i64> = Vec::new();
    let mut title = String::new();
    let mut color = String::new();
    let mut device_id = String::new();
    let mut i = 2usize;
    while i < args.len() {
        let tok = args[i].as_str();
        if tok == "--title" {
            let Some(value) = args.get(i + 1) else {
                return usage();
            };
            title = unquote_token(value);
            i += 2;
            continue;
        }
        if tok == "--color" {
            let Some(value) = args.get(i + 1) else {
                return usage();
            };
            let normalized = value.to_ascii_lowercase();
            if !GROUP_COLORS.iter().any(|c| *c == normalized) {
                return usage();
            }
            color = normalized;
            i += 2;
            continue;
        }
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
        if tok.starts_with('-') {
            return usage();
        }
        match tok.parse::<i64>() {
            Ok(id) if id >= 0 => {
                if !tab_ids.contains(&id) {
                    tab_ids.push(id);
                }
            }
            _ => return usage(),
        }
        i += 1;
    }
    if tab_ids.is_empty() {
        if !device_id.is_empty() {
            return usage();
        }
        return ui(UiAction::GroupNewFromSelection);
    }
    effects(vec![HostEffect::GroupNew {
        tab_ids,
        title,
        color,
        device_id,
    }])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rename_and_new_unquote_picker_title() {
        let args = crate::line_parse::tokenize("group rename 7 '仕事 メモ'");
        match run(&args) {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::GroupRename { group_id, title } => {
                    assert_eq!(*group_id, 7);
                    assert_eq!(title, "仕事 メモ");
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
        let args = crate::line_parse::tokenize("group new 1 2 --title '仕事' --color blue");
        match run(&args) {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::GroupNew { title, .. } => assert_eq!(title, "仕事"),
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn new_with_title_and_color() {
        let bundle = run(&[
            "group".into(),
            "new".into(),
            "1".into(),
            "2".into(),
            "--title".into(),
            "Work".into(),
            "--color".into(),
            "blue".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::GroupNew {
                    tab_ids,
                    title,
                    color,
                    device_id,
                } => {
                    assert_eq!(tab_ids, &vec![1, 2]);
                    assert_eq!(title, "Work");
                    assert_eq!(color, "blue");
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn rename_emits_effect() {
        let bundle = run(&[
            "group".into(),
            "rename".into(),
            "5".into(),
            "Alpha".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::GroupRename { group_id, title } => {
                    assert_eq!(*group_id, 5);
                    assert_eq!(title, "Alpha");
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn ungroup_emits_effect() {
        let bundle = run(&["group".into(), "ungroup".into(), "8".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::GroupUngroup { group_id } => assert_eq!(*group_id, 8),
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }
}
