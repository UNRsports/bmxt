//! EN: Effects the host executes after a step, in order. The host branches only on `kind`.
//! JA: 処理の後にホストが順に実行する効果。ホストは `kind` で振り分けるだけ。

use serde::Serialize;
use serde_json::Value;

/// EN: Storage slots the host maps to its own storage keys.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum Slot {
    Audit,
    PeerGrants,
    WindowGrants,
    Roster,
    GrantAlert,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum Effect {
    /// EN: Step again with the same event plus a storage snapshot.
    NeedSnapshot,
    /// EN: Hand the command to its handler (the only way a handler receives an inbound command).
    Run { command: Value },
    /// EN: Reply to the request's sender (bus reply path).
    Reply { to: String, command: Value },
    /// EN: Best-effort informational message (`hold_notice`).
    Notify { to: String, command: Value },
    /// EN: Write (`Some`) or remove (`None`) one storage slot.
    Store { slot: Slot, value: Option<Value> },
    /// EN: Schedule the next `tick` at this time (`None` = cancel).
    Timer {
        #[serde(rename = "atMs")]
        at_ms: Option<i64>,
    },
    /// EN: Replace the displayed list of held requests.
    /// EN: `sessions` lists the active prompt session grants; `watch` asks for the red frame.
    View {
        holds: Vec<Value>,
        sessions: Vec<Value>,
        watch: bool,
    },
    /// EN: Append one activity line to the prompt log (todo §49).
    Log { entry: Value },
}
