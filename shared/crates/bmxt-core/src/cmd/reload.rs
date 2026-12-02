use crate::ir::{effects, msg_key, msgs, HostEffect, DispatchBundle};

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

/**
 * EN: Bare `reload` → active tab. Numeric ids → pipe/programmatic targets.
 *     Optional `--device <id>` scopes HostEffect to a Family peer.
 * JA: 裸 `reload` はアクティブタブ。数値 id はパイプ／プログラマティック。
 *     任意の `--device <id>` で Family peer へスコープする。
 */
pub fn run(args: &[String]) -> DispatchBundle {
    match parse_reload_args(args) {
        Ok((tab_ids, device_id)) => effects(vec![HostEffect::TabReload {
            tab_ids,
            device_id,
        }]),
        Err(()) => msgs(vec![
            msg_key("cmd.reload.error.badArgs"),
            msg_key("cmd.reload.usage"),
        ]),
    }
}

fn parse_reload_args(args: &[String]) -> Result<(Vec<i64>, String), ()> {
    let mut ids = Vec::new();
    let mut device_id = String::new();
    let mut i = 1usize;
    while i < args.len() {
        let tok = args[i].trim();
        if tok.is_empty() {
            i += 1;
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
        if tok.starts_with('-') {
            return Err(());
        }
        match tok.parse::<i64>() {
            Ok(id) if id >= 0 => {
                if !ids.contains(&id) {
                    ids.push(id);
                }
            }
            _ => return Err(()),
        }
        i += 1;
    }
    Ok((ids, device_id))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    #[test]
    fn bare_emits_empty_tab_ids() {
        let bundle = run(&["reload".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::TabReload { tab_ids, device_id } => {
                    assert!(tab_ids.is_empty());
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn parses_numeric_ids() {
        let bundle = run(&["reload".into(), "12".into(), "34".into()]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::TabReload { tab_ids, device_id } => {
                    assert_eq!(tab_ids, &vec![12, 34]);
                    assert!(device_id.is_empty());
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }

    #[test]
    fn parses_device_and_ids() {
        let bundle = run(&[
            "reload".into(),
            "--device".into(),
            "peer_a".into(),
            "12".into(),
            "34".into(),
        ]);
        match bundle {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::TabReload { tab_ids, device_id } => {
                    assert_eq!(tab_ids, &vec![12, 34]);
                    assert_eq!(device_id, "peer_a");
                }
                other => panic!("unexpected effect: {other:?}"),
            },
            other => panic!("unexpected bundle: {other:?}"),
        }
    }
}
