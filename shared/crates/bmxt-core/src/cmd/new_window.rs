use crate::ir::{effects, msg_key, msgs, DispatchBundle, HostEffect};

const USAGE_KEYS: &[&str] = &[
    "cmd.newWindow.usage.line1",
    "cmd.newWindow.usage.line2",
    "cmd.newWindow.usage.line3",
];
const MAX_DEVICE_ID_BYTES: usize = 64;

fn usage() -> DispatchBundle {
    msgs(USAGE_KEYS.iter().map(|k| msg_key(k)).collect())
}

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

fn parse_as_group_ids(args: &[String]) -> Vec<i64> {
    let mut out = Vec::new();
    let mut i = 1;
    while i + 1 < args.len() {
        if args[i] == "--as-group" {
            if let Ok(id) = args[i + 1].parse::<i64>() {
                if id >= 0 {
                    out.push(id);
                }
            }
            i += 2;
            continue;
        }
        i += 1;
    }
    out
}

fn parse_device_id(args: &[String]) -> Result<String, ()> {
    let mut found = String::new();
    let mut i = 1usize;
    while i < args.len() {
        if args[i] == "--device" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Some(id) = sanitize_device_id(raw) else {
                return Err(());
            };
            if !found.is_empty() {
                return Err(());
            }
            found = id;
            i += 2;
            continue;
        }
        i += 1;
    }
    Ok(found)
}

fn parse_tab_ids(args: &[String]) -> Vec<i64> {
    let mut out = Vec::new();
    let mut i = 1;
    while i < args.len() {
        let token = args[i].as_str();
        if token == "--as-group" || token == "--device" {
            i += 2;
            continue;
        }
        if token.starts_with('-') {
            i += 1;
            continue;
        }
        if let Ok(id) = token.parse::<i64>() {
            if id >= 0 {
                out.push(id);
            }
        }
        i += 1;
    }
    out
}

/// EN: `new-window [--as-group <gid>…] [--device <id>] <tabId>…` or pipe `| new-window …`.
/// JA: `--as-group` はタブグループを単位のまま新ウィンドウへ移す（逐次 tabGroups.move）。
pub fn run(args: &[String]) -> DispatchBundle {
    if args.len() <= 1 {
        return usage();
    }
    let device_id = match parse_device_id(args) {
        Ok(id) => id,
        Err(()) => return usage(),
    };
    let group_ids = parse_as_group_ids(args);
    let tab_ids = parse_tab_ids(args);
    if tab_ids.is_empty() && group_ids.is_empty() {
        return usage();
    }
    effects(vec![HostEffect::TabsNewWindow {
        tab_ids,
        group_ids,
        device_id,
    }])
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_emit_new_window() {
        let bundle = run(&["new-window".into(), "1".into(), "2".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::TabsNewWindow {
                    tab_ids,
                    group_ids,
                    device_id,
                } => {
                    assert_eq!(tab_ids, &vec![1, 2]);
                    assert!(group_ids.is_empty());
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }

    #[test]
    fn as_group_emits_group_ids() {
        let bundle = run(&[
            "new-window".into(),
            "--as-group".into(),
            "10".into(),
            "--as-group".into(),
            "11".into(),
            "1".into(),
            "2".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::TabsNewWindow {
                    tab_ids,
                    group_ids,
                    device_id,
                } => {
                    assert_eq!(tab_ids, &vec![1, 2]);
                    assert_eq!(group_ids, &vec![10, 11]);
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected: {other:?}"),
            },
            other => panic!("unexpected: {other:?}"),
        }
    }
}
