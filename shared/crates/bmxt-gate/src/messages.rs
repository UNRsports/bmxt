//! EN: Messages BMXt-gate sends on its own: `ok: false` replies and `hold_notice`.
//! JA: BMXt-gate が自分で送るメッセージ（`ok: false` の応答と `hold_notice`）。

use serde_json::{json, Map, Value};

/// EN: Stable detail tokens the sender maps to guidance (`peer-failure-tokens.ts`, CLI).
pub const HOLD_DENIED_DETAIL: &str = "hold_denied";
pub const HOLD_EXPIRED_DETAIL: &str = "hold_expired";
pub const HOLD_REJECTED_DETAIL: &str = "hold_rejected";
pub const SECURITY_INVALID_REASON_DETAIL: &str = "security_invalid_reason";
/// EN: BMXT-WIRE/2 §4.2 — the key table is full of keys inside their TTL; the request did not run.
pub const IDEMPOTENCY_BUSY_DETAIL: &str = "busy";

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum NoticeState {
    Held,
    Approved,
    Denied,
    Expired,
    Rejected,
    /// EN: The user is answering this request; the receiver keeps it at most `wait_ms` longer.
    Paused {
        wait_ms: u32,
    },
}

impl NoticeState {
    pub fn token(self) -> &'static str {
        match self {
            NoticeState::Held => "held",
            NoticeState::Approved => "approved",
            NoticeState::Denied => "denied",
            NoticeState::Expired => "expired",
            NoticeState::Rejected => "rejected",
            NoticeState::Paused { .. } => "paused",
        }
    }
}

/// EN: Envelope fields of an inbound message (validated: type, id and from are strings).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Envelope {
    pub command_type: String,
    pub id: String,
    pub from: String,
}

impl Envelope {
    pub fn of(command: &Value) -> Option<Envelope> {
        let obj = command.as_object()?;
        let command_type = obj.get("type")?.as_str()?;
        if command_type.is_empty() || command_type.len() > 64 {
            return None;
        }
        Some(Envelope {
            command_type: command_type.to_string(),
            id: obj.get("id")?.as_str()?.to_string(),
            from: obj.get("from")?.as_str()?.to_string(),
        })
    }
}

/// EN: Tag of the request's op union (`op.kind`), when present.
pub fn op_kind_of(command: &Value) -> Option<String> {
    command
        .get("op")
        .and_then(Value::as_object)
        .and_then(|op| op.get("kind"))
        .and_then(Value::as_str)
        .map(str::to_string)
}

/// EN: `None` when the request type has no failure reply (e.g. `ping`) — the request is dropped.
pub fn failure_reply(request: &Envelope, self_id: &str, id: &str, detail: &str) -> Option<Value> {
    let (reply_type, extra): (&str, Value) = match request.command_type.as_str() {
        "open_tabs" => ("open_tabs_result", json!({ "openedUrls": [] })),
        "tabs_ops" => ("tabs_ops_result", json!({})),
        "bookmarks_import" => ("bookmarks_import_result", json!({ "created": 0 })),
        "bookmarks_ops" => ("bookmarks_ops_result", json!({})),
        "nav_control" => ("nav_control_result", json!({})),
        "dom_list" => ("dom_list_result", json!({ "lines": [] })),
        "tab_capture" => (
            "tab_capture_result",
            json!({ "mime": "", "data": "", "inventory": "" }),
        ),
        "tabs_list" => ("tabs_list_result", json!({ "rows": [] })),
        "search_query" => ("search_query_result", json!({ "hits": [] })),
        "probe_capabilities" => ("probe_capabilities_result", json!({ "lines": [] })),
        "settings_apply" => ("settings_apply_result", json!({ "applied": false })),
        "storage_bridge_put" => ("storage_bridge_put_result", json!({ "written": false })),
        "storage_bridge_get" => ("storage_bridge_get_result", json!({ "total": 0 })),
        "storage_bridge_list" => ("storage_bridge_list_result", json!({ "files": [] })),
        "snapshot_file_stage" => ("snapshot_file_stage_result", json!({ "written": false })),
        "snapshot_file_open" => ("snapshot_file_open_result", json!({})),
        "file_transfer_begin" => ("file_transfer_begin_result", json!({ "written": false })),
        "file_transfer_chunk" => (
            "file_transfer_chunk_result",
            json!({ "received": 0, "written": false }),
        ),
        "file_transfer_abort" => ("file_transfer_abort_result", json!({})),
        "file_transfer_get" => (
            "file_transfer_get_result",
            json!({ "present": false, "size": 0, "sha256": "", "total": 0 }),
        ),
        "snapshot_query" => ("snapshot_query_result", json!({ "text": "" })),
        "snapshot_ops" => ("snapshot_ops_result", json!({ "text": "" })),
        _ => return None,
    };
    let mut out = Map::new();
    out.insert("type".to_string(), json!(reply_type));
    out.insert("id".to_string(), json!(id));
    out.insert("replyTo".to_string(), json!(request.id));
    out.insert("from".to_string(), json!(self_id));
    out.insert("ok".to_string(), json!(false));
    out.insert("detail".to_string(), json!(detail));
    if let Value::Object(fields) = extra {
        for (k, v) in fields {
            out.insert(k, v);
        }
    }
    Some(Value::Object(out))
}

pub fn hold_notice(request: &Envelope, self_id: &str, id: &str, state: NoticeState) -> Value {
    let mut notice = json!({
        "type": "hold_notice",
        "id": id,
        "from": self_id,
        "holdFor": request.id,
        "requestType": request.command_type,
        "state": state.token(),
    });
    if let (NoticeState::Paused { wait_ms }, Value::Object(fields)) = (state, &mut notice) {
        fields.insert("waitMs".to_string(), json!(wait_ms));
    }
    notice
}
