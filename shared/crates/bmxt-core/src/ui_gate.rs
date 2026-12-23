//! EN: Host-side gates on a UiAction before the host runs it (todo §38.K-6). Today: the Family
//!     sync master (`setting sync`) — while it is OFF, sync UiActions are refused with one message.
//! JA: ホストが UiAction を実行する前の門（todo §38.K-6）。現在は Family sync の主スイッチ
//!     （`setting sync`）だけ。OFF の間は同期の UiAction を 1 つの文言で断る。

/** EN: UiAction kinds that need Family sync ON (`sync_audit` only reads the local audit log). */
pub const SYNC_MASTER_KINDS: &[&str] = &[
    "sync_setup",
    "sync_status",
    "sync_pair",
    "sync_members",
    "sync_connect",
    "sync_offer",
    "sync_answer",
    "sync_accept",
    "sync_open",
    "sync_ping",
    "sync_setname",
    "sync_peer_grant",
    "sync_bookmark_send",
];

/** EN: Sync UiAction kinds that run with Family sync OFF. */
pub const SYNC_MASTER_EXEMPT_KINDS: &[&str] = &["sync_audit"];

/** EN: Message key when sync is OFF. */
pub const SYNC_OFF_KEY: &str = "cmd.sync.error.syncOff";

/** EN: `Some(message key)` when the host must refuse `kind` instead of running it. */
pub fn ui_action_refusal(kind: &str, sync_enabled: bool) -> Option<&'static str> {
    if !sync_enabled && SYNC_MASTER_KINDS.contains(&kind) {
        return Some(SYNC_OFF_KEY);
    }
    None
}

/** EN: `set_mode` values per feature (the manifest lists each field alone; this pairs them). */
pub fn set_mode_pair_ok(feature_id: &str, mode: &str) -> bool {
    match feature_id {
        "tabs" | "dom" => matches!(mode, "auto" | "manual"),
        "translate" => matches!(mode, "on" | "off" | "ja-en" | "en-ja"),
        "tutorial" => matches!(mode, "start" | "skip"),
        "sync_remote_nav" => matches!(mode, "on" | "off" | "status"),
        _ => false,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn every_sync_ui_action_is_classified() {
        let generated = include_str!("generated/ui_action.rs");
        let mut checked = 0;
        for piece in generated.split("#[serde(rename = \"").skip(1) {
            let Some(end) = piece.find('"') else {
                continue;
            };
            let kind = &piece[..end];
            if !kind.starts_with("sync_") {
                continue;
            }
            assert!(
                SYNC_MASTER_KINDS.contains(&kind) || SYNC_MASTER_EXEMPT_KINDS.contains(&kind),
                "{kind}: decide whether it needs Family sync ON (ui_gate.rs)"
            );
            checked += 1;
        }
        assert_eq!(
            checked,
            SYNC_MASTER_KINDS.len() + SYNC_MASTER_EXEMPT_KINDS.len()
        );
    }

    #[test]
    fn refuses_sync_actions_only_while_off() {
        assert_eq!(ui_action_refusal("sync_open", false), Some(SYNC_OFF_KEY));
        assert_eq!(ui_action_refusal("sync_open", true), None);
        assert_eq!(ui_action_refusal("sync_audit", false), None);
        assert_eq!(ui_action_refusal("setting_set", false), None);
    }

    #[test]
    fn closed_mode_values_fail_closed() {
        use crate::ir::{ui, DispatchBundle, UiAction};
        let ok = ui(UiAction::SettingStorage {
            mode: "external".into(),
        });
        assert!(matches!(ok, DispatchBundle::Ui { .. }));
        let bad = ui(UiAction::SetMode {
            feature_id: "tabs".into(),
            mode: "sideways".into(),
        });
        assert!(matches!(bad, DispatchBundle::Lines { exit_status: 1, .. }));
        let bad_target = ui(UiAction::NavConfirmClose {
            target: "browser".into(),
        });
        assert!(matches!(bad_target, DispatchBundle::Lines { .. }));
        let mismatched = ui(UiAction::SetMode {
            feature_id: "tutorial".into(),
            mode: "auto".into(),
        });
        assert!(matches!(mismatched, DispatchBundle::Lines { .. }));
        assert!(set_mode_pair_ok("sync_remote_nav", "status"));
        assert!(!set_mode_pair_ok("tabs", "on"));
    }
}
