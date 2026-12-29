//! EN: Severity of BMXt-gate activity entries (todo §50). Every entry keeps being recorded; the
//!     prompt shows those at or above the user's `log-level`. Tokens and order match
//!     `bmxt_core::log_level`.
//! JA: BMXt-gate の活動ログの重要度（todo §50）。記録は全件行い、プロンプトには利用者の
//!     `log-level` 以上だけを出す。名前と順序は `bmxt_core::log_level` と同じ。

use serde::{Deserialize, Serialize};
use serde_json::Value;

use bmxt_security::audit::audit_worthy;
use bmxt_security::{classify, is_passive_op, is_valid_id, InboundMeta, SenderKind, Verdict};

use crate::activity::{
    LOG_ALLOWED, LOG_APPROVED, LOG_AUTO_PASSED, LOG_BLOCKED, LOG_BLOCKED_BY_GATE, LOG_DENIED,
    LOG_DUPLICATE, LOG_EXPIRED, LOG_HELD, LOG_REJECTED, LOG_RESULT_FAILED,
    LOG_SESSION_DISCONNECTED, LOG_SESSION_LOCKED, LOG_SESSION_REVOKED, LOG_SESSION_STARTED,
    LOG_WINDOW_GRANTED,
};
use crate::messages::{op_kind_of, Envelope};

/// EN: Most severe first.
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LogLevel {
    Warn,
    Info,
    Debug,
    Trace,
}

impl LogLevel {
    pub const ALL: [LogLevel; 4] = [
        LogLevel::Warn,
        LogLevel::Info,
        LogLevel::Debug,
        LogLevel::Trace,
    ];

    pub fn token(self) -> &'static str {
        match self {
            LogLevel::Warn => "warn",
            LogLevel::Info => "info",
            LogLevel::Debug => "debug",
            LogLevel::Trace => "trace",
        }
    }
}

/// EN: Upper bound of admitted requests waiting for their reply in the activity log.
pub const RUNNING_LOG_MAX: usize = 64;

/// EN: Level of each key whose severity does not depend on the message.
const FIXED_KEY_LEVELS: &[(&str, LogLevel)] = &[
    (LOG_AUTO_PASSED, LogLevel::Info),
    (LOG_HELD, LogLevel::Info),
    (LOG_BLOCKED_BY_GATE, LogLevel::Warn),
    (LOG_REJECTED, LogLevel::Warn),
    (LOG_DUPLICATE, LogLevel::Debug),
    (LOG_APPROVED, LogLevel::Info),
    (LOG_DENIED, LogLevel::Info),
    (LOG_EXPIRED, LogLevel::Warn),
    (LOG_BLOCKED, LogLevel::Warn),
    (LOG_RESULT_FAILED, LogLevel::Warn),
    (LOG_WINDOW_GRANTED, LogLevel::Info),
    (LOG_SESSION_STARTED, LogLevel::Info),
    (LOG_SESSION_REVOKED, LogLevel::Info),
    (LOG_SESSION_DISCONNECTED, LogLevel::Info),
    (LOG_SESSION_LOCKED, LogLevel::Info),
];

/// EN: Allowed read and setup requests and their levels.
const ALLOWED_READ_LEVELS: &[(&str, LogLevel)] = &[
    ("ping", LogLevel::Trace),
    ("probe_capabilities", LogLevel::Trace),
    ("tabs_list", LogLevel::Debug),
    ("search_query", LogLevel::Debug),
    ("snapshot_query", LogLevel::Debug),
    ("settings_apply", LogLevel::Debug),
    ("storage_bridge_put", LogLevel::Debug),
    ("storage_bridge_get", LogLevel::Debug),
    ("storage_bridge_list", LogLevel::Debug),
    ("snapshot_file_stage", LogLevel::Debug),
    ("snapshot_file_open", LogLevel::Debug),
    ("file_transfer_begin", LogLevel::Debug),
    ("file_transfer_chunk", LogLevel::Trace),
    ("file_transfer_abort", LogLevel::Debug),
    ("file_transfer_get", LogLevel::Debug),
];

/// EN: Successful responses, streams and broadcasts (`hold_notice` depends on its state).
const TRAFFIC_LEVELS: &[(&str, LogLevel)] = &[
    ("ack", LogLevel::Trace),
    ("open_tabs_result", LogLevel::Debug),
    ("tabs_list_result", LogLevel::Debug),
    ("search_query_result", LogLevel::Debug),
    ("tabs_ops_result", LogLevel::Debug),
    ("tabs_changed", LogLevel::Trace),
    ("settings_apply_result", LogLevel::Debug),
    ("bookmarks_import_result", LogLevel::Debug),
    ("bookmarks_ops_result", LogLevel::Debug),
    ("probe_capabilities_result", LogLevel::Trace),
    ("dom_list_result", LogLevel::Debug),
    ("tab_capture_result", LogLevel::Debug),
    ("nav_control_result", LogLevel::Trace),
    ("mesh_peers", LogLevel::Trace),
    ("mesh_signal", LogLevel::Trace),
    ("storage_bridge_put_result", LogLevel::Debug),
    ("storage_bridge_get_result", LogLevel::Debug),
    ("storage_bridge_list_result", LogLevel::Debug),
    ("snapshot_file_stage_result", LogLevel::Debug),
    ("snapshot_file_open_result", LogLevel::Debug),
    ("snapshot_query_result", LogLevel::Debug),
    ("snapshot_ops_result", LogLevel::Debug),
    ("peer_announce", LogLevel::Trace),
    ("search_query_chunk", LogLevel::Trace),
    ("dom_list_chunk", LogLevel::Trace),
    ("tab_capture_chunk", LogLevel::Trace),
    ("storage_bridge_get_chunk", LogLevel::Trace),
    ("snapshot_query_chunk", LogLevel::Trace),
    ("file_transfer_begin_result", LogLevel::Debug),
    ("file_transfer_chunk_result", LogLevel::Trace),
    ("file_transfer_abort_result", LogLevel::Debug),
    ("file_transfer_get_result", LogLevel::Debug),
    ("file_transfer_get_chunk", LogLevel::Trace),
];

const NOTICE_LEVELS: &[(&str, LogLevel)] = &[
    ("held", LogLevel::Info),
    ("approved", LogLevel::Info),
    ("paused", LogLevel::Info),
    ("denied", LogLevel::Warn),
    ("expired", LogLevel::Warn),
    ("rejected", LogLevel::Warn),
];

fn lookup(table: &[(&str, LogLevel)], name: &str) -> Option<LogLevel> {
    for (key, level) in table {
        if *key == name {
            return Some(*level);
        }
    }
    None
}

/// EN: Level of an entry that no table covers: shown by default rather than hidden.
fn or_info(level: Option<LogLevel>) -> LogLevel {
    level.unwrap_or(LogLevel::Info)
}

pub fn key_level(key: &str) -> LogLevel {
    or_info(lookup(FIXED_KEY_LEVELS, key))
}

fn allowed_level_of(command: &Value, env: &Envelope) -> Option<LogLevel> {
    classify(&env.command_type)?;
    let meta = InboundMeta {
        command_type: env.command_type.clone(),
        from: env.from.clone(),
        sender_kind: SenderKind::Unknown,
        op_kind: op_kind_of(command),
    };
    if audit_worthy(&meta, Verdict::Allow) {
        return Some(LogLevel::Info);
    }
    if is_passive_op(&meta.command_type, meta.op_kind.as_deref()) {
        return Some(LogLevel::Trace);
    }
    lookup(ALLOWED_READ_LEVELS, &env.command_type)
}

/// EN: Level of an arrived request; only a plain allow depends on what was asked.
pub fn request_level(key: &str, command: &Value, env: &Envelope) -> LogLevel {
    if key == LOG_ALLOWED {
        return or_info(allowed_level_of(command, env));
    }
    key_level(key)
}

fn failed(message: &Value) -> bool {
    message.get("ok") == Some(&Value::Bool(false))
}

/// EN: Level of a received response, stream frame or broadcast.
pub fn traffic_level(command: &Value, env: &Envelope) -> LogLevel {
    if failed(command) {
        return LogLevel::Warn;
    }
    if env.command_type == "hold_notice" {
        let state = command.get("state").and_then(Value::as_str).unwrap_or("");
        return or_info(lookup(NOTICE_LEVELS, state));
    }
    or_info(lookup(TRAFFIC_LEVELS, &env.command_type))
}

fn is_chunk(command_type: &str) -> bool {
    command_type.ends_with("_chunk") && lookup(TRAFFIC_LEVELS, command_type).is_some()
}

/// EN: Level of the reply this browser sends: success inherits the request's level.
pub fn result_level(reply: &Value, env: &Envelope, request: Option<LogLevel>) -> LogLevel {
    if failed(reply) {
        return LogLevel::Warn;
    }
    if is_chunk(&env.command_type) {
        return LogLevel::Trace;
    }
    or_info(request)
}

/// EN: One admitted request whose reply has not been logged yet.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunningLog {
    pub from: String,
    pub id: String,
    pub level: LogLevel,
}

/// EN: Remember a request that now runs; the oldest is dropped beyond `RUNNING_LOG_MAX`.
pub fn remember_running(running: &mut Vec<RunningLog>, env: &Envelope, level: LogLevel) {
    if !is_valid_id(&env.from) || !is_valid_id(&env.id) {
        return;
    }
    running.retain(|entry| !(entry.from == env.from && entry.id == env.id));
    while running.len() >= RUNNING_LOG_MAX {
        running.remove(0);
    }
    running.push(RunningLog {
        from: env.from.clone(),
        id: env.id.clone(),
        level,
    });
}

/// EN: The level of the request `reply` answers; forgotten once the last reply is logged.
pub fn take_running(
    running: &mut Vec<RunningLog>,
    peer: &str,
    reply: &Value,
    env: &Envelope,
) -> Option<LogLevel> {
    let reply_to = reply.get("replyTo")?.as_str()?;
    let index = running
        .iter()
        .position(|entry| entry.from == peer && entry.id == reply_to)?;
    let level = running[index].level;
    let last = !is_chunk(&env.command_type) || reply.get("eof") == Some(&Value::Bool(true));
    if last {
        running.remove(index);
    }
    Some(level)
}

pub fn forget_running_peer(running: &mut Vec<RunningLog>, peer: &str) {
    running.retain(|entry| entry.from != peer);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::activity::{ACTIVITY_KEYS, LOG_RECEIVED, LOG_RESULT_OK};
    use crate::messages::NoticeState;
    use bmxt_security::{PASSIVE_OPS, PASS_THROUGH_TYPES, REQUEST_POLICY_TABLE};
    use serde_json::json;

    fn message(kind: &str) -> (Value, Envelope) {
        let command = json!({ "type": kind, "id": "1", "from": "p" });
        let env = Envelope::of(&command).expect("envelope");
        (command, env)
    }

    #[test]
    fn every_key_and_wire_type_has_a_level() {
        let by_message_keys = [LOG_ALLOWED, LOG_RECEIVED, LOG_RESULT_OK];
        for key in ACTIVITY_KEYS {
            let fixed = lookup(FIXED_KEY_LEVELS, key).is_some();
            let by_message = by_message_keys.contains(key);
            assert!(fixed ^ by_message, "{key}");
        }
        for (kind, _) in REQUEST_POLICY_TABLE {
            let (command, env) = message(kind);
            assert!(allowed_level_of(&command, &env).is_some(), "{kind}");
        }
        for kind in PASS_THROUGH_TYPES {
            assert!(
                *kind == "hold_notice" || lookup(TRAFFIC_LEVELS, kind).is_some(),
                "{kind}"
            );
        }
        for (kind, op) in PASSIVE_OPS {
            let command = json!({ "type": kind, "id": "1", "from": "p", "op": { "kind": op } });
            let env = Envelope::of(&command).expect("envelope");
            assert_eq!(
                request_level(LOG_ALLOWED, &command, &env),
                LogLevel::Trace,
                "{kind}.{op}"
            );
        }
        for state in [
            NoticeState::Held,
            NoticeState::Approved,
            NoticeState::Denied,
            NoticeState::Expired,
            NoticeState::Rejected,
            NoticeState::Paused { wait_ms: 1 },
        ] {
            assert!(lookup(NOTICE_LEVELS, state.token()).is_some());
        }
    }

    #[test]
    fn unknown_entries_stay_visible_and_failures_warn() {
        assert_eq!(key_level("security.activity.unknown"), LogLevel::Info);
        let (command, env) = message("mystery_result");
        assert_eq!(traffic_level(&command, &env), LogLevel::Info);
        assert_eq!(request_level(LOG_ALLOWED, &command, &env), LogLevel::Info);
        assert_eq!(result_level(&command, &env, None), LogLevel::Info);

        let broken = json!({ "type": "nav_control_result", "id": "1", "from": "p", "ok": false });
        let env = Envelope::of(&broken).expect("envelope");
        assert_eq!(traffic_level(&broken, &env), LogLevel::Warn);
        assert_eq!(
            result_level(&broken, &env, Some(LogLevel::Trace)),
            LogLevel::Warn
        );
    }

    #[test]
    fn the_running_table_is_bounded_and_consumed() {
        let mut running = Vec::new();
        for n in 0..(RUNNING_LOG_MAX + 5) {
            let command = json!({ "type": "ping", "id": n.to_string(), "from": "p" });
            let env = Envelope::of(&command).expect("envelope");
            remember_running(&mut running, &env, LogLevel::Debug);
        }
        assert_eq!(running.len(), RUNNING_LOG_MAX);

        let mut chunk = json!({ "type": "dom_list_chunk", "id": "r", "from": "me",
            "replyTo": "5", "ok": true, "eof": false });
        let env = Envelope::of(&chunk).expect("envelope");
        assert_eq!(
            result_level(&chunk, &env, Some(LogLevel::Info)),
            LogLevel::Trace
        );
        assert_eq!(
            take_running(&mut running, "p", &chunk, &env),
            Some(LogLevel::Debug)
        );
        assert_eq!(running.len(), RUNNING_LOG_MAX);
        assert_eq!(take_running(&mut running, "other", &chunk, &env), None);
        chunk["eof"] = json!(true);
        assert_eq!(
            take_running(&mut running, "p", &chunk, &env),
            Some(LogLevel::Debug)
        );
        assert_eq!(take_running(&mut running, "p", &chunk, &env), None);

        forget_running_peer(&mut running, "p");
        assert!(running.is_empty());
    }
}
