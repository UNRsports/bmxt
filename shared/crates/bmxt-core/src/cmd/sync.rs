use crate::cmd::helpers;
use crate::ir::{msg_key, msg_param, msgs, ui, DispatchBundle, Msg, UiAction};
use crate::line_parse::unquote_words;

const USAGE_KEYS: &[&str] = &[
    "cmd.sync.usage.line0",
    "cmd.sync.usage.line1",
    "cmd.sync.usage.line2",
    "cmd.sync.usage.line3",
    "cmd.sync.usage.line3b",
    "cmd.sync.usage.line3c",
    "cmd.sync.usage.line4",
    "cmd.sync.usage.line5",
    "cmd.sync.usage.line6",
    "cmd.sync.usage.line7",
    "cmd.sync.usage.line8",
    "cmd.sync.usage.line9",
    "cmd.sync.usage.line10",
    "cmd.sync.usage.line11",
];

/** EN: `SetMode` feature id handled by the TS host (`sync -remote-nav`). */
const REMOTE_NAV_FEATURE_ID: &str = "sync_remote_nav";

const MAX_INVITE_BYTES: usize = 8192;
const MAX_RTC_CODE_BYTES: usize = 48_000;
const MAX_DEVICE_ID_BYTES: usize = 64;
/// EN: Same as the wire limit of `peer_announce.displayName`.
const MAX_DISPLAY_NAME_BYTES: usize = 192;

fn compact_token(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_whitespace()).collect()
}

fn usage_bundle(extra: Vec<Msg>) -> DispatchBundle {
    let mut msgs_vec = extra;
    for key in USAGE_KEYS {
        msgs_vec.push(msg_key(key));
    }
    msgs_vec.push(msg_key("cmd.sync.runHint"));
    msgs(msgs_vec)
}

/**
 * EN: `sync -allow|-deny <deviceId> [--dom] [--capture] [--all]` → `(device_id, kinds)`.
 *     `kinds` is `dom` | `capture` | `all`. `-allow` needs a flag; `-deny` defaults to `all`.
 * JA: `sync -allow|-deny` の引数を `(device_id, kinds)` に解く。`-allow` はフラグ必須。
 */
fn parse_peer_grant(args: &[String], is_allow: bool) -> Option<(String, &'static str)> {
    let device_id = sanitize_device_id(args.get(2)?)?;
    let mut dom = false;
    let mut capture = false;
    for raw in args.iter().skip(3) {
        match helpers::normalize_token(raw).as_str() {
            "--dom" => dom = true,
            "--capture" => capture = true,
            "--all" => {
                dom = true;
                capture = true;
            }
            _ => return None,
        }
    }
    let kinds = match (dom, capture) {
        (true, true) => "all",
        (true, false) => "dom",
        (false, true) => "capture",
        (false, false) => {
            if is_allow {
                return None;
            }
            "all"
        }
    };
    Some((device_id, kinds))
}

fn rest_join(args: &[String], from: usize) -> String {
    args.iter()
        .skip(from)
        .cloned()
        .collect::<Vec<_>>()
        .join(" ")
        .trim()
        .to_string()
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

fn sanitize_rtc_code(raw: &str) -> Option<String> {
    let compact = compact_token(raw);
    if compact.len() < 16 || compact.len() > MAX_RTC_CODE_BYTES {
        return None;
    }
    if !compact.starts_with("bmxt-rtc1.") {
        return None;
    }
    Some(compact)
}

fn sanitize_invite(raw: &str) -> Option<String> {
    let compact = compact_token(raw);
    if compact.is_empty() {
        return Some(String::new());
    }
    if compact.len() > MAX_INVITE_BYTES {
        return None;
    }
    Some(compact)
}

pub fn run(args: &[String]) -> DispatchBundle {
    let sub = match helpers::require_second_token("sync", args, USAGE_KEYS) {
        Ok(s) => s,
        Err(bundle) => return bundle,
    };

    match sub.as_str() {
        "-setup" => {
            if args.len() > 2 {
                return usage_bundle(vec![msg_key("cmd.sync.error.tooManyArgs")]);
            }
            ui(UiAction::SyncSetup)
        }
        "-status" => {
            if args.len() > 2 {
                return usage_bundle(vec![msg_key("cmd.sync.error.tooManyArgs")]);
            }
            ui(UiAction::SyncStatus)
        }
        "-pair" => {
            let invite = match sanitize_invite(&rest_join(args, 2)) {
                Some(v) => v,
                None => {
                    return usage_bundle(vec![msg_key("cmd.sync.error.inviteTooLong")]);
                }
            };
            ui(UiAction::SyncPair { invite })
        }
        "-members" => {
            if args.len() > 2 {
                return usage_bundle(vec![msg_key("cmd.sync.error.tooManyArgs")]);
            }
            ui(UiAction::SyncMembers)
        }
        "-connect" => {
            let raw = rest_join(args, 2);
            let device_id = match sanitize_device_id(&raw) {
                Some(id) => id,
                None => {
                    return usage_bundle(vec![msg_key("cmd.sync.error.invalidDeviceId")]);
                }
            };
            ui(UiAction::SyncConnect { device_id })
        }
        "-offer" => {
            if args.len() > 2 {
                return usage_bundle(vec![msg_key("cmd.sync.error.tooManyArgs")]);
            }
            ui(UiAction::SyncOffer)
        }
        "-answer" => {
            let code = match sanitize_rtc_code(&rest_join(args, 2)) {
                Some(c) => c,
                None => {
                    return usage_bundle(vec![msg_key("cmd.sync.error.invalidRtcCode")]);
                }
            };
            ui(UiAction::SyncAnswer { code })
        }
        "-accept" => {
            let code = match sanitize_rtc_code(&rest_join(args, 2)) {
                Some(c) => c,
                None => {
                    return usage_bundle(vec![msg_key("cmd.sync.error.invalidRtcCode")]);
                }
            };
            ui(UiAction::SyncAccept { code })
        }
        "-open" => {
            // EN: Tab send moved to `tab -send` — keep a pointer for muscle memory.
            usage_bundle(vec![msg_key("cmd.sync.error.openMovedToTabSend")])
        }
        "-ping" => {
            let raw = rest_join(args, 2);
            let device_id = match sanitize_device_id(&raw) {
                Some(id) => id,
                None => {
                    return usage_bundle(vec![msg_key("cmd.sync.error.invalidDeviceId")]);
                }
            };
            ui(UiAction::SyncPing { device_id })
        }
        "-remote-nav" => {
            let mode = match args.len() {
                2 => Some("status"),
                3 => match helpers::normalize_token(&args[2]).as_str() {
                    "--on" => Some("on"),
                    "--off" => Some("off"),
                    _ => None,
                },
                _ => None,
            };
            match mode {
                Some(mode) => ui(UiAction::SetMode {
                    feature_id: REMOTE_NAV_FEATURE_ID.to_string(),
                    mode: mode.to_string(),
                }),
                None => usage_bundle(vec![msg_key("cmd.sync.error.remoteNavUsage")]),
            }
        }
        "-allow" | "-deny" => {
            let is_allow = helpers::normalize_token(&args[1]) == "-allow";
            match parse_peer_grant(args, is_allow) {
                Some((device_id, kinds)) => ui(UiAction::SyncPeerGrant {
                    device_id,
                    action: if is_allow { "allow" } else { "deny" }.to_string(),
                    kinds: kinds.to_string(),
                }),
                None => usage_bundle(vec![msg_key("cmd.sync.error.grantUsage")]),
            }
        }
        "-audit" => {
            if args.len() > 2 {
                return usage_bundle(vec![msg_key("cmd.sync.error.tooManyArgs")]);
            }
            ui(UiAction::SyncAudit)
        }
        "-setname" => {
            let name = unquote_words(&rest_join(args, 2));
            if name.is_empty() || name.len() > MAX_DISPLAY_NAME_BYTES {
                return usage_bundle(vec![msg_key("cmd.sync.error.setnameUsage")]);
            }
            ui(UiAction::SyncSetname { name })
        }
        _ => {
            let option = args.get(1).map(|s| s.as_str()).unwrap_or("");
            usage_bundle(vec![msg_param(
                "cmd.sync.error.unknownOption",
                "option",
                option,
            )])
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    #[test]
    fn status_emits_ui() {
        let bundle = run(&["sync".to_string(), "-status".to_string()]);
        match bundle {
            DispatchBundle::Ui { action, .. } => {
                assert!(matches!(action, UiAction::SyncStatus));
            }
            other => panic!("expected ui, got {other:?}"),
        }
    }

    #[test]
    fn audit_emits_ui() {
        let bundle = run(&["sync".to_string(), "-audit".to_string()]);
        assert!(matches!(
            bundle,
            DispatchBundle::Ui {
                action: UiAction::SyncAudit,
                ..
            }
        ));
        let extra = run(&["sync".to_string(), "-audit".to_string(), "x".to_string()]);
        assert!(matches!(extra, DispatchBundle::Msgs { .. }));
    }

    #[test]
    fn lone_sync_prompts() {
        let bundle = run(&["sync".to_string()]);
        match bundle {
            DispatchBundle::Msgs { prompt_prefix, .. } => {
                assert_eq!(prompt_prefix.as_deref(), Some("sync "));
            }
            other => panic!("expected msgs, got {other:?}"),
        }
    }

    #[test]
    fn sanitize_device_id_rejects_spaces() {
        assert!(sanitize_device_id("bad id").is_none());
        assert!(sanitize_device_id("abc-DEF_12").is_some());
    }

    #[test]
    fn sanitize_rtc_code_requires_prefix() {
        assert!(sanitize_rtc_code("nope").is_none());
        assert!(sanitize_rtc_code("bmxt-rtc1.abcdef0123456789").is_some());
    }

    #[test]
    fn sanitize_rtc_code_strips_whitespace() {
        let code = "bmxt-rtc1.abcdef\n 0123456789";
        assert_eq!(
            sanitize_rtc_code(code).as_deref(),
            Some("bmxt-rtc1.abcdef0123456789")
        );
    }

    fn remote_nav_mode(args: &[&str]) -> Option<String> {
        let owned: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        match run(&owned) {
            DispatchBundle::Ui {
                action: UiAction::SetMode { feature_id, mode },
                ..
            } => {
                assert_eq!(feature_id, REMOTE_NAV_FEATURE_ID);
                Some(mode)
            }
            _ => None,
        }
    }

    fn peer_grant(args: &[&str]) -> Option<(String, String, String)> {
        let owned: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        match run(&owned) {
            DispatchBundle::Ui {
                action:
                    UiAction::SyncPeerGrant {
                        device_id,
                        action,
                        kinds,
                    },
                ..
            } => Some((device_id, action, kinds)),
            _ => None,
        }
    }

    #[test]
    fn peer_grant_parsing() {
        let t = |a: &str, b: &str, c: &str| Some((a.to_string(), b.to_string(), c.to_string()));
        assert_eq!(
            peer_grant(&["sync", "-allow", "dev-1", "--dom"]),
            t("dev-1", "allow", "dom")
        );
        assert_eq!(
            peer_grant(&["sync", "-allow", "dev-1", "--dom", "--capture"]),
            t("dev-1", "allow", "all")
        );
        assert_eq!(
            peer_grant(&["sync", "-allow", "dev-1", "--all"]),
            t("dev-1", "allow", "all")
        );
        assert_eq!(
            peer_grant(&["sync", "-deny", "dev-1"]),
            t("dev-1", "deny", "all")
        );
        assert_eq!(
            peer_grant(&["sync", "-deny", "dev-1", "--capture"]),
            t("dev-1", "deny", "capture")
        );
        assert_eq!(peer_grant(&["sync", "-allow", "dev-1"]), None);
        assert_eq!(peer_grant(&["sync", "-allow"]), None);
        assert_eq!(peer_grant(&["sync", "-allow", "bad id", "--dom"]), None);
        assert_eq!(peer_grant(&["sync", "-allow", "dev-1", "--write"]), None);
    }

    #[test]
    fn remote_nav_modes() {
        assert_eq!(
            remote_nav_mode(&["sync", "-remote-nav"]).as_deref(),
            Some("status")
        );
        assert_eq!(
            remote_nav_mode(&["sync", "-remote-nav", "--on"]).as_deref(),
            Some("on")
        );
        assert_eq!(
            remote_nav_mode(&["sync", "-remote-nav", "--off"]).as_deref(),
            Some("off")
        );
        assert_eq!(remote_nav_mode(&["sync", "-remote-nav", "--maybe"]), None);
        assert_eq!(
            remote_nav_mode(&["sync", "-remote-nav", "--on", "--off"]),
            None
        );
    }

    #[test]
    fn setup_emits_ui() {
        let bundle = run(&["sync".to_string(), "-setup".to_string()]);
        match bundle {
            DispatchBundle::Ui { action, .. } => {
                assert!(matches!(action, UiAction::SyncSetup));
            }
            other => panic!("expected ui, got {other:?}"),
        }
    }
}
