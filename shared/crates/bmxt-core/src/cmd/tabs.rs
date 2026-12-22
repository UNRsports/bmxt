use crate::cmd::helpers::{self, normalize_token};
use crate::ir::{
    effects, msg_key, msg_param, msgs, msgs_with_prompt, ui, DispatchBundle, HostEffect, UiAction,
};
use crate::line_parse::{parse_http_url_candidate, unquote_words};

const USAGE_KEYS: &[&str] = &[
    "cmd.tabs.usage.line1",
    "cmd.tabs.usage.line2",
    "cmd.tabs.usage.line3",
    "cmd.tabs.usage.line4",
    "cmd.tabs.usage.line5",
    "cmd.tabs.usage.line6",
    "cmd.tabs.usage.line7",
    "cmd.tabs.usage.line8",
    "cmd.tabs.usage.line9",
    "cmd.tabs.usage.line10",
    "cmd.tabs.usage.line11",
];

/** EN: Host fills this param from live UI state before expand-msgs. */
const HOST_PAGE_ACTIVE_TOKEN: &str = "__HOST_PAGE_ACTIVE__";

const MAX_DEVICE_ID_BYTES: usize = 64;
const MAX_SEND_PAYLOAD_BYTES: usize = 24_576;
const TAB_SHOT_DEFAULT_QUALITY: i64 = 60;
const MAX_PULL_TABS: usize = 200;

fn norm_tabs_flag(arg: &str) -> Option<&'static str> {
    match normalize_token(arg).as_str() {
        "-list" => Some("-list"),
        "-exit" => Some("-exit"),
        "-setting" => Some("-setting"),
        "-activate" => Some("-activate"),
        "-shot" => Some("-shot"),
        "-new" => Some("-new"),
        "-pin-on" => Some("-pin-on"),
        "-pin-off" => Some("-pin-off"),
        "-moveurl" => Some("-moveurl"),
        "-nowurl" => Some("-nowurl"),
        "-send" => Some("-send"),
        "-pull" => Some("-pull"),
        _ => None,
    }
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

/// EN: Parsed `tab -list` plan fields (Rust SoT — host must not re-tokenize the line).
struct TabsListPlan {
    show_url: bool,
    device_scope: String,
    device_id: String,
}

/// EN: Validate and extract `tab -list` flags into a structured plan.
fn parse_tabs_list_args(args: &[String]) -> Result<TabsListPlan, ()> {
    let mut show_url = false;
    let mut device_scope = "local".to_string();
    let mut device_id = String::new();
    let mut i = 2usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token == "-url" {
            show_url = true;
            i += 1;
            continue;
        }
        if token == "--peers" {
            if device_scope != "local" {
                return Err(());
            }
            device_scope = "peers".to_string();
            i += 1;
            continue;
        }
        if token == "--device" {
            if device_scope != "local" {
                return Err(());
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
        return Err(());
    }
    Ok(TabsListPlan {
        show_url,
        device_scope,
        device_id,
    })
}

/// EN: Parsed `tab -activate <tabId> [--device <id>] [--focus]`.
struct TabsActivatePlan {
    tab_id: i64,
    device_id: String,
    focus: bool,
}

/// EN: Parsed `tab -new [--window <id>] [--device <id>]`.
///     `window_id == -1` means browser default window.
fn parse_tabs_new_args(args: &[String]) -> Result<(i64, String), ()> {
    let mut window_id: i64 = -1;
    let mut device_id = String::new();
    let mut i = 2usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token == "--window" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Ok(id) = raw.parse::<i64>() else {
                return Err(());
            };
            if id < 0 {
                return Err(());
            }
            window_id = id;
            i += 2;
            continue;
        }
        if token == "--device" {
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
    Ok((window_id, device_id))
}

/// EN: Parsed `tab -pin-on|-pin-off [<tabId>…] [--device <id>]`.
///     Empty `tab_ids` means the host's operation-target tab (same as `reload`).
/// JA: `tab_ids` が空なら操作先タブ（`reload` と同じ）。
struct TabsPinPlan {
    tab_ids: Vec<i64>,
    device_id: String,
}

fn parse_tabs_pin_args(args: &[String]) -> Result<TabsPinPlan, ()> {
    let mut tab_ids: Vec<i64> = Vec::new();
    let mut device_id = String::new();
    let mut i = 2usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token.is_empty() {
            i += 1;
            continue;
        }
        if token == "--device" {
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
        if token.starts_with('-') {
            return Err(());
        }
        match token.parse::<i64>() {
            Ok(id) if id >= 0 => {
                if !tab_ids.contains(&id) {
                    tab_ids.push(id);
                }
            }
            _ => return Err(()),
        }
        i += 1;
    }
    Ok(TabsPinPlan { tab_ids, device_id })
}

fn parse_tabs_activate_args(args: &[String]) -> Result<TabsActivatePlan, ()> {
    if args.len() < 3 {
        return Err(());
    }
    let tab_id = match args[2].parse::<i64>() {
        Ok(id) if id >= 0 => id,
        _ => return Err(()),
    };
    let mut device_id = String::new();
    let mut focus = false;
    let mut i = 3usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token == "--focus" {
            focus = true;
            i += 1;
            continue;
        }
        if token == "--device" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let Some(id) = sanitize_device_id(raw) else {
                return Err(());
            };
            device_id = id;
            i += 2;
            continue;
        }
        return Err(());
    }
    Ok(TabsActivatePlan {
        tab_id,
        device_id,
        focus,
    })
}

/// EN: Parsed `tab -shot --device <id> --tab <n> [--quality <0-100>]`.
///     `device_id` empty = local capture on the extension host.
struct TabsShotPlan {
    tab_id: i64,
    device_id: String,
    quality: i64,
}

/// EN: Require `--tab`; `--device` optional (CLI host rejects empty). Quality defaults to 60.
fn parse_tabs_shot_args(args: &[String]) -> Result<TabsShotPlan, ()> {
    let mut device_id = String::new();
    let mut tab_id: Option<i64> = None;
    let mut quality = TAB_SHOT_DEFAULT_QUALITY;
    let mut i = 2usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        if token == "--device" {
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
        if token == "--tab" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let parsed = match raw.parse::<i64>() {
                Ok(id) if id >= 0 => id,
                _ => return Err(()),
            };
            if tab_id.is_some() {
                return Err(());
            }
            tab_id = Some(parsed);
            i += 2;
            continue;
        }
        if token == "--quality" {
            let Some(raw) = args.get(i + 1) else {
                return Err(());
            };
            let parsed = match raw.parse::<i64>() {
                Ok(q) if (0..=100).contains(&q) => q,
                _ => return Err(()),
            };
            quality = parsed;
            i += 2;
            continue;
        }
        return Err(());
    }
    let Some(tab_id) = tab_id else {
        return Err(());
    };
    Ok(TabsShotPlan {
        tab_id,
        device_id,
        quality,
    })
}

/**
 * EN: Parsed `tab -pull --device <id> --tab <tabId…> [--window <id>] [--before <tabId>]
 *     [--group <groupId>|--ungroup] [--close]`. Peer tabs open on this browser; `-1` = unset.
 *     `close` is true only when `--close` is typed (BMXT-WIRE §9.1).
 * JA: peer のタブをこのブラウザに開く。`-1` は未指定。`close` は `--close` を入力したときだけ true
 *     （BMXT-WIRE §9.1）。
 */
struct TabsPullPlan {
    device_id: String,
    tab_ids: Vec<i64>,
    window_id: i64,
    before_tab_id: i64,
    group_id: i64,
    ungroup: bool,
    close: bool,
}

fn parse_non_negative_id(raw: Option<&String>) -> Result<i64, ()> {
    let Some(raw) = raw else {
        return Err(());
    };
    match raw.parse::<i64>() {
        Ok(id) if id >= 0 => Ok(id),
        _ => Err(()),
    }
}

fn set_once(slot: &mut i64, value: i64) -> Result<(), ()> {
    if *slot >= 0 {
        return Err(());
    }
    *slot = value;
    Ok(())
}

fn parse_tabs_pull_args(args: &[String]) -> Result<TabsPullPlan, ()> {
    let mut device_id = String::new();
    let mut tab_ids: Vec<i64> = Vec::new();
    let mut window_id: i64 = -1;
    let mut before_tab_id: i64 = -1;
    let mut group_id: i64 = -1;
    let mut ungroup = false;
    let mut close = false;
    let mut i = 2usize;
    while i < args.len() {
        let token = normalize_token(&args[i]);
        match token.as_str() {
            "--device" => {
                if !device_id.is_empty() {
                    return Err(());
                }
                let Some(id) = args.get(i + 1).and_then(|raw| sanitize_device_id(raw)) else {
                    return Err(());
                };
                device_id = id;
                i += 2;
            }
            "--tab" => {
                if !tab_ids.is_empty() {
                    return Err(());
                }
                i += 1;
                while i < args.len() && !args[i].starts_with("--") {
                    let id = parse_non_negative_id(args.get(i))?;
                    if !tab_ids.contains(&id) {
                        tab_ids.push(id);
                    }
                    i += 1;
                }
                if tab_ids.is_empty() || tab_ids.len() > MAX_PULL_TABS {
                    return Err(());
                }
            }
            "--window" => {
                set_once(&mut window_id, parse_non_negative_id(args.get(i + 1))?)?;
                i += 2;
            }
            "--before" => {
                set_once(&mut before_tab_id, parse_non_negative_id(args.get(i + 1))?)?;
                i += 2;
            }
            "--group" => {
                set_once(&mut group_id, parse_non_negative_id(args.get(i + 1))?)?;
                i += 2;
            }
            "--ungroup" => {
                ungroup = true;
                i += 1;
            }
            "--close" => {
                close = true;
                i += 1;
            }
            _ => return Err(()),
        }
    }
    if device_id.is_empty() || tab_ids.is_empty() || (ungroup && group_id >= 0) {
        return Err(());
    }
    Ok(TabsPullPlan {
        device_id,
        tab_ids,
        window_id,
        before_tab_id,
        group_id,
        ungroup,
        close,
    })
}

fn flag(value: bool) -> String {
    if value {
        "true".to_string()
    } else {
        "false".to_string()
    }
}

fn usage_msgs(extra: crate::ir::Msg) -> DispatchBundle {
    let mut msgs_vec = vec![extra];
    for key in USAGE_KEYS {
        msgs_vec.push(msg_key(key));
    }
    msgs(msgs_vec)
}

fn run_tabs_setting(args: &[String]) -> DispatchBundle {
    if args.len() == 2 {
        return msgs_with_prompt(
            vec![
                msg_key("tabs.setting.choose"),
                msg_param(
                    "tabs.setting.pageActiveCurrent",
                    "token",
                    HOST_PAGE_ACTIVE_TOKEN,
                ),
            ],
            "tab -setting ",
        );
    }
    if args.len() == 3 {
        if normalize_token(&args[2]) != "-page-active" {
            return usage_msgs(msg_param(
                "cmd.tabs.error.unknownOption",
                "option",
                &args[2],
            ));
        }
        return msgs_with_prompt(
            vec![
                msg_param("tabs.pageActive.choose", "options", "--auto | --manual"),
                msg_param(
                    "tabs.setting.pageActiveCurrent",
                    "token",
                    HOST_PAGE_ACTIVE_TOKEN,
                ),
            ],
            "tab -setting -page-active ",
        );
    }
    if args.len() == 4 && normalize_token(&args[2]) == "-page-active" {
        let mode = match normalize_token(&args[3]).as_str() {
            "--auto" => Some("auto"),
            "--manual" => Some("manual"),
            _ => None,
        };
        if let Some(mode) = mode {
            return ui(UiAction::SetMode {
                feature_id: "tabs".to_string(),
                mode: mode.to_string(),
            });
        }
    }
    usage_msgs(msg_key("cmd.tabs.error.invalidListUsage"))
}

pub fn run(args: &[String]) -> DispatchBundle {
    if let Err(bundle) = helpers::require_second_token("tab", args, USAGE_KEYS) {
        return bundle;
    }

    let sub = norm_tabs_flag(args.get(1).map(String::as_str).unwrap_or(""));
    let Some(sub) = sub else {
        return usage_msgs(msg_key("cmd.tabs.error.internalOutOfSync"));
    };

    match sub {
        // EN: Plain tab -list runs on the BMXt UI (same document as WebRTC sync).
        // JA: plain tab -list は WebRTC sync と同じ BMXt UI ドキュメントで実行する。
        "-list" => match parse_tabs_list_args(args) {
            Ok(plan) => ui(UiAction::OpenPlainList {
                list_id: "tabs".to_string(),
                line: args.join(" "),
                show_url: if plan.show_url {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
                device_scope: plan.device_scope,
                device_id: plan.device_id,
            }),
            Err(()) => usage_msgs(msg_key("cmd.tabs.error.invalidListUsage")),
        },
        "-exit" => {
            if args.len() != 3 || normalize_token(&args[2]) != "-list" {
                return usage_msgs(msg_key("cmd.tabs.error.exitListUsage"));
            }
            ui(UiAction::ClosePicker {
                slot: "tabs".to_string(),
            })
        }
        "-setting" => run_tabs_setting(args),
        "-activate" => match parse_tabs_activate_args(args) {
            Ok(plan) => effects(vec![HostEffect::TabsActivate {
                tab_id: plan.tab_id,
                device_id: plan.device_id,
                focus: if plan.focus {
                    "true".to_string()
                } else {
                    "false".to_string()
                },
            }]),
            Err(()) => usage_msgs(msg_key("cmd.tabs.error.activateUsage")),
        },
        "-shot" => match parse_tabs_shot_args(args) {
            Ok(plan) => effects(vec![HostEffect::TabShot {
                tab_id: plan.tab_id,
                device_id: plan.device_id,
                quality: plan.quality,
            }]),
            Err(()) => usage_msgs(msg_key("cmd.tabs.error.shotUsage")),
        },
        "-new" => match parse_tabs_new_args(args) {
            Ok((window_id, device_id)) => effects(vec![HostEffect::TabsNewBlank {
                window_id,
                device_id,
                focus: "true".to_string(),
            }]),
            Err(()) => usage_msgs(msg_key("cmd.tabs.error.newUsage")),
        },
        "-pin-on" | "-pin-off" => match parse_tabs_pin_args(args) {
            Ok(plan) => {
                let pinned = if sub == "-pin-on" { "true" } else { "false" };
                effects(vec![HostEffect::TabPin {
                    tab_ids: plan.tab_ids,
                    pinned: pinned.to_string(),
                    device_id: plan.device_id,
                }])
            }
            Err(()) => usage_msgs(msg_key("cmd.tabs.error.pinUsage")),
        },
        "-nowurl" => {
            if args.len() > 2 {
                return usage_msgs(msg_key("cmd.tabs.error.tooManyArgs"));
            }
            effects(vec![HostEffect::TabsNu])
        }
        "-moveurl" => {
            let url_part = args
                .iter()
                .skip(2)
                .cloned()
                .collect::<Vec<_>>()
                .join(" ")
                .trim()
                .to_string();
            if url_part.is_empty() {
                return usage_msgs(msg_key("cmd.tabs.error.usageMoveurl"));
            }
            let Some(url) = parse_http_url_candidate(&unquote_words(&url_part)) else {
                return usage_msgs(msg_key("cmd.tabs.error.usageMoveurl"));
            };
            effects(vec![HostEffect::TabsMoveUrl { url }])
        }
        "-send" => {
            if args.len() < 4 {
                return usage_msgs(msg_key("cmd.tabs.error.sendUsage"));
            }
            let device_id = match sanitize_device_id(&args[2]) {
                Some(id) => id,
                None => {
                    return usage_msgs(msg_key("cmd.tabs.error.invalidDeviceId"));
                }
            };
            let payload = args
                .iter()
                .skip(3)
                .cloned()
                .collect::<Vec<_>>()
                .join(" ")
                .trim()
                .to_string();
            if payload.is_empty() || payload.len() > MAX_SEND_PAYLOAD_BYTES {
                return usage_msgs(msg_key("cmd.tabs.error.sendUsage"));
            }
            // EN: Reuse SyncOpen host action (DataChannel open_tabs + optional --close).
            ui(UiAction::SyncOpen { device_id, payload })
        }
        "-pull" => match parse_tabs_pull_args(args) {
            Ok(plan) => effects(vec![HostEffect::TabsPull {
                device_id: plan.device_id,
                tab_ids: plan.tab_ids,
                window_id: plan.window_id,
                before_tab_id: plan.before_tab_id,
                group_id: plan.group_id,
                ungroup: flag(plan.ungroup),
                close: flag(plan.close),
            }]),
            Err(()) => usage_msgs(msg_key("cmd.tabs.error.pullUsage")),
        },
        _ => usage_msgs(msg_key("cmd.tabs.error.internalDispatchOutOfSync")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    fn is_usage_msgs(bundle: &DispatchBundle) -> bool {
        matches!(bundle, DispatchBundle::Msgs { .. })
    }

    #[test]
    fn list_accepts_bare_peers_and_device() {
        assert!(matches!(
            run(&["tab".into(), "-list".into()]),
            DispatchBundle::Ui {
                action: UiAction::OpenPlainList { .. },
                ..
            }
        ));
        assert!(matches!(
            run(&["tab".into(), "-list".into(), "--peers".into()]),
            DispatchBundle::Ui {
                action: UiAction::OpenPlainList { .. },
                ..
            }
        ));
        assert!(matches!(
            run(&[
                "tab".into(),
                "-list".into(),
                "--device".into(),
                "abc123".into()
            ]),
            DispatchBundle::Ui {
                action: UiAction::OpenPlainList { .. },
                ..
            }
        ));
    }

    #[test]
    fn list_bare_device_emits_open_plain_list_with_empty_id() {
        match run(&["tab".into(), "-list".into(), "--device".into()]) {
            DispatchBundle::Ui {
                action:
                    UiAction::OpenPlainList {
                        device_scope,
                        device_id,
                        ..
                    },
                ..
            } => {
                assert_eq!(device_scope, "device");
                assert!(device_id.is_empty());
            }
            other => panic!("expected OpenPlainList, got {other:?}"),
        }
    }

    #[test]
    fn list_rejects_device_peer_conflicts() {
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-list".into(),
            "--device".into(),
            "--peers".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-list".into(),
            "--device".into(),
            "x".into(),
            "--peers".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-list".into(),
            "--peers".into(),
            "--device".into(),
            "x".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-list".into(),
            "--foo".into()
        ])));
    }

    #[test]
    fn list_accepts_device_id_with_leading_dash() {
        match run(&[
            "tab".into(),
            "-list".into(),
            "-url".into(),
            "--device".into(),
            "-tDtGd8UJlYbEjru2OhRgw".into(),
        ]) {
            DispatchBundle::Ui {
                action:
                    UiAction::OpenPlainList {
                        device_scope,
                        device_id,
                        show_url,
                        ..
                    },
                ..
            } => {
                assert_eq!(device_scope, "device");
                assert_eq!(device_id, "-tDtGd8UJlYbEjru2OhRgw");
                assert_eq!(show_url, "true");
            }
            other => panic!("expected OpenPlainList, got {other:?}"),
        }
    }

    #[test]
    fn list_bare_device_then_url_keeps_empty_id() {
        match run(&[
            "tab".into(),
            "-list".into(),
            "--device".into(),
            "-url".into(),
        ]) {
            DispatchBundle::Ui {
                action:
                    UiAction::OpenPlainList {
                        device_scope,
                        device_id,
                        show_url,
                        ..
                    },
                ..
            } => {
                assert_eq!(device_scope, "device");
                assert!(device_id.is_empty());
                assert_eq!(show_url, "true");
            }
            other => panic!("expected OpenPlainList, got {other:?}"),
        }
    }

    fn expect_tab_pin(bundle: DispatchBundle) -> (Vec<i64>, String, String) {
        match bundle {
            DispatchBundle::Effects { effects, .. } => {
                assert_eq!(effects.len(), 1);
                match &effects[0] {
                    HostEffect::TabPin {
                        tab_ids,
                        pinned,
                        device_id,
                    } => (tab_ids.clone(), pinned.clone(), device_id.clone()),
                    other => panic!("expected TabPin, got {other:?}"),
                }
            }
            other => panic!("expected Effects, got {other:?}"),
        }
    }

    #[test]
    fn pin_on_bare_targets_operation_tab() {
        let (tab_ids, pinned, device_id) = expect_tab_pin(run(&["tab".into(), "-pin-on".into()]));
        assert!(tab_ids.is_empty());
        assert_eq!(pinned, "true");
        assert!(device_id.is_empty());
    }

    #[test]
    fn pin_off_parses_ids_and_device() {
        let (tab_ids, pinned, device_id) = expect_tab_pin(run(&[
            "tab".into(),
            "-pin-off".into(),
            "12".into(),
            "--device".into(),
            "peer_a".into(),
            "34".into(),
            "12".into(),
        ]));
        assert_eq!(tab_ids, vec![12, 34]);
        assert_eq!(pinned, "false");
        assert_eq!(device_id, "peer_a");
    }

    #[test]
    fn pin_rejects_bad_args() {
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-pin-on".into(),
            "-1".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-pin-on".into(),
            "abc".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-pin-off".into(),
            "--device".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-pin-off".into(),
            "--device".into(),
            "a".into(),
            "--device".into(),
            "b".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-pin-on".into(),
            "--focus".into()
        ])));
    }

    #[test]
    fn shot_requires_tab_and_parses_quality() {
        match run(&[
            "tab".into(),
            "-shot".into(),
            "--device".into(),
            "peer1".into(),
            "--tab".into(),
            "7".into(),
        ]) {
            DispatchBundle::Effects { effects, .. } => {
                assert_eq!(effects.len(), 1);
                match &effects[0] {
                    HostEffect::TabShot {
                        tab_id,
                        device_id,
                        quality,
                    } => {
                        assert_eq!(*tab_id, 7);
                        assert_eq!(device_id, "peer1");
                        assert_eq!(*quality, 60);
                    }
                    other => panic!("expected TabShot, got {other:?}"),
                }
            }
            other => panic!("expected Effects, got {other:?}"),
        }
        match run(&[
            "tab".into(),
            "-shot".into(),
            "--tab".into(),
            "2".into(),
            "--quality".into(),
            "40".into(),
        ]) {
            DispatchBundle::Effects { effects, .. } => match &effects[0] {
                HostEffect::TabShot {
                    tab_id,
                    device_id,
                    quality,
                } => {
                    assert_eq!(*tab_id, 2);
                    assert!(device_id.is_empty());
                    assert_eq!(*quality, 40);
                }
                other => panic!("expected TabShot, got {other:?}"),
            },
            other => panic!("expected Effects, got {other:?}"),
        }
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-shot".into(),
            "--device".into(),
            "peer1".into()
        ])));
        assert!(is_usage_msgs(&run(&[
            "tab".into(),
            "-shot".into(),
            "--tab".into(),
            "1".into(),
            "--quality".into(),
            "101".into()
        ])));
    }

    fn words(line: &str) -> Vec<String> {
        line.split_whitespace().map(String::from).collect()
    }

    fn expect_tabs_pull(line: &str) -> HostEffect {
        match run(&words(line)) {
            DispatchBundle::Effects { effects, .. } => {
                assert_eq!(effects.len(), 1);
                effects[0].clone()
            }
            other => panic!("expected Effects for {line}, got {other:?}"),
        }
    }

    #[test]
    fn pull_keeps_source_unless_close_is_typed() {
        assert_eq!(
            expect_tabs_pull("tab -pull --device peer1 --tab 42 43 42"),
            HostEffect::TabsPull {
                device_id: "peer1".into(),
                tab_ids: vec![42, 43],
                window_id: -1,
                before_tab_id: -1,
                group_id: -1,
                ungroup: "false".into(),
                close: "false".into(),
            }
        );
        assert_eq!(
            expect_tabs_pull(
                "tab -pull --tab 5 --device -tDtGd8UJLYBejru2OhRgw --window 10 --before 3 --group 7 --close"
            ),
            HostEffect::TabsPull {
                device_id: "-tDtGd8UJLYBejru2OhRgw".into(),
                tab_ids: vec![5],
                window_id: 10,
                before_tab_id: 3,
                group_id: 7,
                ungroup: "false".into(),
                close: "true".into(),
            }
        );
        match expect_tabs_pull("tab -pull --device p --tab 1 --ungroup") {
            HostEffect::TabsPull { ungroup, close, .. } => {
                assert_eq!(ungroup, "true");
                assert_eq!(close, "false");
            }
            other => panic!("expected TabsPull, got {other:?}"),
        }
    }

    #[test]
    fn pull_rejects_bad_args() {
        for line in [
            "tab -pull",
            "tab -pull --device p",
            "tab -pull --tab 1",
            "tab -pull --device p --tab",
            "tab -pull --device p --tab -1",
            "tab -pull --device p --tab 1 --tab 2",
            "tab -pull --device p --device q --tab 1",
            "tab -pull --device p --tab 1 --group 2 --ungroup",
            "tab -pull --device p --tab 1 --window",
            "tab -pull --device p --tab 1 --before x",
            "tab -pull --device p --tab 1 --window 1 --window 2",
            "tab -pull --device bad/id --tab 1",
            "tab -pull --device p --tab 1 extra",
        ] {
            assert!(is_usage_msgs(&run(&words(line))), "{line}");
        }
        let many = (0..=MAX_PULL_TABS)
            .map(|n| n.to_string())
            .collect::<Vec<_>>()
            .join(" ");
        assert!(is_usage_msgs(&run(&words(&format!(
            "tab -pull --device p --tab {many}"
        )))));
    }
}
