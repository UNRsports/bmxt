//! EN: Sender-side layer 1 for outbound peer requests: which requests the receiver will hold,
//!     whether the peer can hold them (feature `security_grants`), and how long to wait.
//! JA: 送信側の第 1 層。受信側で保留される要求か · 相手が保留に対応するか · 待ち時間。

use bmxt_security::{classify, is_passive_op, PolicyClass};
use bmxt_sync_wire::{
    SyncBusCommand, SyncSnapshotOp, SECURITY_HOLD_NOTICE_WAIT_MAX_MS, SECURITY_HOLD_TTL_MS,
    SECURITY_MUTATE_REPLY_TIMEOUT_MS, SYNC_REMOTE_QUERY_TIMEOUT_MS,
};

/// EN: Scan may run until the edge with no step cap. Stay under the hub RPC wait (420 s).
const SNAPSHOT_SCAN_REPLY_TIMEOUT_MS: u64 = 400_000;

/// EN: Feature token a receiver advertises when it holds mutations for approval.
pub const SECURITY_GRANTS_FEATURE: &str = "security_grants";

fn nav_op_kind(cmd: &SyncBusCommand) -> Option<String> {
    let SyncBusCommand::NavControl { op, .. } = cmd else {
        return None;
    };
    let value = serde_json::to_value(op).ok()?;
    value.get("kind")?.as_str().map(str::to_string)
}

/// EN: `true` when the receiving extension holds this request until a human approves it.
pub fn receiver_holds(cmd: &SyncBusCommand) -> bool {
    let command_type = cmd.type_name();
    if classify(command_type) != Some(PolicyClass::Mutate) {
        return false;
    }
    let op_kind = nav_op_kind(cmd);
    !is_passive_op(command_type, op_kind.as_deref())
}

/// EN: `true` when the advertised features include per-change approval.
pub fn peer_holds_mutations(features: Option<&[String]>) -> bool {
    match features {
        Some(list) => list.iter().any(|f| f == SECURITY_GRANTS_FEATURE),
        None => false,
    }
}

/// EN: Reply wait for `cmd` (held requests wait for the approval TTL plus margin).
pub fn reply_timeout_ms(cmd: &SyncBusCommand) -> u64 {
    if matches!(
        cmd,
        SyncBusCommand::SnapshotOps {
            op: SyncSnapshotOp::Scan { .. },
            ..
        }
    ) {
        return SNAPSHOT_SCAN_REPLY_TIMEOUT_MS;
    }
    if receiver_holds(cmd) {
        SECURITY_MUTATE_REPLY_TIMEOUT_MS
    } else {
        SYNC_REMOTE_QUERY_TIMEOUT_MS
    }
}

/// EN: Reply wait after the receiver sent `hold_notice` `paused` with `wait_ms` (the user is
///     answering in its approval picker): the stated wait plus the usual margin.
pub fn paused_reply_timeout_ms(wait_ms: u32) -> u64 {
    let bounded = u64::from(wait_ms.min(SECURITY_HOLD_NOTICE_WAIT_MAX_MS));
    let margin = SECURITY_MUTATE_REPLY_TIMEOUT_MS.saturating_sub(SECURITY_HOLD_TTL_MS);
    bounded.saturating_add(margin)
}

#[cfg(test)]
mod tests {
    use super::*;
    use bmxt_sync_wire::{SyncNavControlOp, SyncTabsOp};

    fn nav(op: SyncNavControlOp) -> SyncBusCommand {
        SyncBusCommand::NavControl {
            id: "n1".into(),
            from: "cli".into(),
            tab_id: 1,
            op,
            idempotency_key: None,
            reason: None,
            wait_extends: None,
        }
    }

    #[test]
    fn a_paused_hold_extends_the_wait_within_the_wire_bound() {
        let margin = SECURITY_MUTATE_REPLY_TIMEOUT_MS - SECURITY_HOLD_TTL_MS;
        assert_eq!(paused_reply_timeout_ms(1_000), 1_000 + margin);
        assert_eq!(
            paused_reply_timeout_ms(u32::MAX),
            u64::from(SECURITY_HOLD_NOTICE_WAIT_MAX_MS) + margin
        );
        assert!(
            paused_reply_timeout_ms(u32::MAX) < 420_000,
            "exec / hub RPC wait longer"
        );
    }

    #[test]
    fn mutations_hold_and_reads_do_not() {
        let open = SyncBusCommand::OpenTabs {
            id: "o1".into(),
            from: "cli".into(),
            urls: vec!["https://example.com/".into()],
            group_title: None,
            group_color: None,
            window_id: None,
            idempotency_key: None,
            reason: None,
            wait_extends: None,
        };
        assert!(receiver_holds(&open));
        assert_eq!(reply_timeout_ms(&open), SECURITY_MUTATE_REPLY_TIMEOUT_MS);
        let ping = SyncBusCommand::Ping {
            id: "p1".into(),
            from: "cli".into(),
            at: 0,
        };
        assert!(!receiver_holds(&ping));
        assert_eq!(reply_timeout_ms(&ping), SYNC_REMOTE_QUERY_TIMEOUT_MS);
        let ops = SyncBusCommand::TabsOps {
            id: "t1".into(),
            from: "cli".into(),
            op: SyncTabsOp::CloseTabs { tab_ids: vec![1] },
            idempotency_key: None,
            reason: None,
            wait_extends: None,
        };
        assert!(receiver_holds(&ops));
    }

    #[test]
    fn passive_nav_ops_do_not_hold() {
        assert!(!receiver_holds(&nav(SyncNavControlOp::Heartbeat)));
        assert!(!receiver_holds(&nav(SyncNavControlOp::Scroll {
            direction: "down".into(),
            selector: String::new(),
            step_vh: 100,
        })));
        assert!(receiver_holds(&nav(SyncNavControlOp::Click)));
    }

    #[test]
    fn snapshot_scan_waits_longer_than_a_normal_mutation() {
        let scan = SyncBusCommand::SnapshotOps {
            id: "s1".into(),
            from: "cli".into(),
            op: SyncSnapshotOp::Scan {
                tab_id: 3,
                direction: "up".into(),
                max_steps: 0,
            },
            locale: "en".into(),
            idempotency_key: None,
            reason: None,
            wait_extends: None,
        };
        assert!(receiver_holds(&scan));
        assert_eq!(reply_timeout_ms(&scan), SNAPSHOT_SCAN_REPLY_TIMEOUT_MS);
        const {
            assert!(SNAPSHOT_SCAN_REPLY_TIMEOUT_MS > SECURITY_MUTATE_REPLY_TIMEOUT_MS);
            assert!(SNAPSHOT_SCAN_REPLY_TIMEOUT_MS < 420_000);
        }
    }

    #[test]
    fn feature_check_is_exact() {
        assert!(!peer_holds_mutations(None));
        assert!(!peer_holds_mutations(Some(&["nav_lease".to_string()])));
        assert!(peer_holds_mutations(Some(&[
            "nav_lease".to_string(),
            "security_grants".to_string()
        ])));
    }
}
