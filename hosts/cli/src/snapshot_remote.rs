//! EN: Map snapshot effects onto `snapshot_query` / `snapshot_ops` wire ops (todo §46).
//! JA: snapshot の effect を `snapshot_query` / `snapshot_ops` の wire op に写す（todo §46）。

use bmxt_core::snapshot_remote::SnapshotSelection;
use bmxt_core::snapshot_rule::SnapshotRule;
use bmxt_sync_wire::{SyncSnapshotOp, SyncSnapshotQueryOp};

pub fn query_op(
    op: &str,
    tab_id: i64,
    path: &str,
    selection_json: &str,
) -> Option<SyncSnapshotQueryOp> {
    let tab_id = u32::try_from(tab_id).ok()?;
    match op {
        "watch_list" => Some(SyncSnapshotQueryOp::WatchList),
        "rule_list" => Some(SyncSnapshotQueryOp::RuleList),
        "read" => Some(SyncSnapshotQueryOp::Read {
            path: path.to_string(),
        }),
        "rule_candidates" => Some(SyncSnapshotQueryOp::RuleCandidates { tab_id }),
        "rule_preview" => {
            let selection: SnapshotSelection = serde_json::from_str(selection_json).ok()?;
            Some(SyncSnapshotQueryOp::RulePreview {
                tab_id,
                include: selection.include,
                exclude: selection.exclude,
            })
        }
        _ => None,
    }
}

pub fn change_op(
    op: &str,
    tab_id: i64,
    url: &str,
    rule: &str,
    rule_json: &str,
) -> Option<SyncSnapshotOp> {
    let tab_id = u32::try_from(tab_id).ok()?;
    match op {
        "save" => Some(SyncSnapshotOp::Save {
            tab_id,
            rule: rule.to_string(),
        }),
        "watch" => Some(SyncSnapshotOp::Watch {
            tab_id,
            rule: rule.to_string(),
        }),
        "unwatch" => Some(SyncSnapshotOp::Unwatch {
            tab_id,
            url: url.to_string(),
        }),
        "scan" => {
            if url != "up" && url != "down" {
                return None;
            }
            let max_steps = if rule.trim().is_empty() {
                0
            } else {
                rule.parse::<u32>().ok()?
            };
            if max_steps > 10_000 {
                return None;
            }
            Some(SyncSnapshotOp::Scan {
                tab_id,
                direction: url.to_string(),
                max_steps,
            })
        }
        "rule_set" => {
            let draft: SnapshotRule = serde_json::from_str(rule_json).ok()?;
            Some(SyncSnapshotOp::RuleSet {
                id: draft.id,
                scope: draft.scope,
                url: draft.url,
                include: draft.include,
                exclude: draft.exclude,
            })
        }
        // EN: Only `snapshot -rule-delete` produces this effect (wire §9.1).
        "rule_delete" => Some(SyncSnapshotOp::RuleDelete {
            id: rule.to_string(),
        }),
        _ => None,
    }
}

/// EN: A peer reported a failed snapshot request. Its text is already on stdout, where MCP
///     fences page-derived data, so the caller only has to set a failing exit status.
/// JA: ピアが snapshot の要求の失敗を返した。本文は MCP が囲む stdout に出してあるので、
///     呼び出し側は失敗の終了コードを付けるだけ。
#[derive(Debug)]
pub struct SnapshotPeerFailure;

impl std::fmt::Display for SnapshotPeerFailure {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&crate::msgs::t_cli("cmd.snapshot.remote.failed", &[]))
    }
}

impl std::error::Error for SnapshotPeerFailure {}

/// EN: Reply lines without control characters, so page text cannot drive the terminal.
pub fn reply_lines(text: &str) -> Vec<String> {
    text.lines()
        .map(|line| {
            line.chars()
                .filter(|c| *c == '\t' || !c.is_control())
                .collect()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use bmxt_core::ir::{DispatchBundle, HostEffect};

    fn only_effect(line: &str) -> HostEffect {
        match bmxt_core::run_line(line) {
            DispatchBundle::Effects { mut effects, .. } => effects.remove(0),
            other => panic!("{line}: unexpected bundle {other:?}"),
        }
    }

    #[test]
    fn every_snapshot_command_round_trips_through_the_wire() {
        for line in [
            "snapshot -save 3 --device d1 --rule r1",
            "snapshot -watch 3 --device d1",
            "snapshot -unwatch --url https://example.com/a --device d1",
            "snapshot -scan 3 --up --device d1",
            "snapshot -scan 3 --down --max 4 --device d1",
            "snapshot -rule-set --scope host --url https://example.com/ --include main --device d1",
            "snapshot -rule-delete --id r1 --device d1",
            "snapshot -watch-list --device d1",
            "snapshot -rule-list --device d1",
            "snapshot -read --path a.md --device d1",
            "snapshot -rule-candidates 3 --device d1",
            "snapshot -rule-preview 3 --include main --exclude nav --device d1",
            "snapshot -rule-preview 3 --include 'main [role=log]' --device d1",
            "snapshot -rule-set --scope path --url https://example.com/app --include 'main > article' --device d1",
        ] {
            let effect = only_effect(line);
            let (request_type, op, expected) = match effect {
                HostEffect::SnapshotOps {
                    op,
                    tab_id,
                    url,
                    rule,
                    rule_json,
                    ..
                } => {
                    let wire = change_op(&op, tab_id, &url, &rule, &rule_json).expect(line);
                    wire.validate().expect(line);
                    let expected = bmxt_core::snapshot_remote::ops_effect(
                        &op,
                        tab_id,
                        url,
                        rule,
                        rule_json,
                        String::new(),
                    );
                    (
                        "snapshot_ops",
                        serde_json::to_value(wire).unwrap(),
                        expected,
                    )
                }
                HostEffect::SnapshotQuery {
                    op,
                    tab_id,
                    path,
                    selection_json,
                    ..
                } => {
                    let wire = query_op(&op, tab_id, &path, &selection_json).expect(line);
                    wire.validate().expect(line);
                    let expected = bmxt_core::snapshot_remote::query_effect(
                        &op,
                        tab_id,
                        path,
                        selection_json,
                        String::new(),
                    );
                    (
                        "snapshot_query",
                        serde_json::to_value(wire).unwrap(),
                        expected,
                    )
                }
                other => panic!("{line}: unexpected effect {other:?}"),
            };
            let payload = serde_json::json!({ "type": request_type, "op": op }).to_string();
            assert_eq!(
                bmxt_core::snapshot_remote::local_effect_from_wire(&payload),
                Some(expected),
                "{line}"
            );
        }
    }

    #[test]
    fn reply_lines_drop_control_characters() {
        assert_eq!(reply_lines("a\u{1b}[31m\n\tb"), vec!["a[31m", "\tb"]);
    }
}
