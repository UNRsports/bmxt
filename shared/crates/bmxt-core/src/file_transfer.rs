//! EN: Chunked file transfer state (todo §51): chunk layout, receiver and sender progress,
//!     transfer lanes and the order of the transfer queue.
//! JA: ファイル分割転送の状態（todo §51）。チャンクの配置、受信側と送信側の進行、
//!     転送の区分と待ち行列の順序。

use serde::{Deserialize, Serialize};

/// EN: Same values as `bmxt_sync_wire::FILE_TRANSFER_*` (checked by the CLI tests).
pub const CHUNK_RAW_BYTES: u32 = 36_000;
pub const MAX_CHUNKS: u32 = 1_500;
pub const WINDOW: u32 = 8;

/// EN: Chunks needed for `size` bytes. An empty file has none.
pub fn chunk_count(size: u32) -> Option<u32> {
    let count = size.div_ceil(CHUNK_RAW_BYTES);
    if count > MAX_CHUNKS {
        return None;
    }
    Some(count)
}

/// EN: Raw bytes carried by chunk `seq`.
pub fn chunk_len(size: u32, seq: u32) -> Option<u32> {
    let start = seq.checked_mul(CHUNK_RAW_BYTES)?;
    if start >= size {
        return None;
    }
    Some((size - start).min(CHUNK_RAW_BYTES))
}

pub fn is_sha256_hex(value: &str) -> bool {
    value.len() == 64
        && value
            .bytes()
            .all(|byte| byte.is_ascii_digit() || (b'a'..=b'f').contains(&byte))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Phase {
    Receiving,
    Verifying,
    Committed,
    Discarded,
}

/// EN: Progress of one incoming file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReceiveState {
    pub size: u32,
    pub total: u32,
    pub next_seq: u32,
    pub received: u32,
    pub phase: Phase,
}

impl ReceiveState {
    pub fn begin(size: u32, total: u32, limit: u32) -> Result<ReceiveState, &'static str> {
        if size > limit {
            return Err("too_large");
        }
        let expected = chunk_count(size).ok_or("too_large")?;
        if expected != total {
            return Err("invalid_chunk");
        }
        let phase = if total == 0 {
            Phase::Verifying
        } else {
            Phase::Receiving
        };
        Ok(ReceiveState {
            size,
            total,
            next_seq: 0,
            received: 0,
            phase,
        })
    }

    /// EN: Accept the next chunk. Any mismatch discards the transfer.
    pub fn accept(&mut self, seq: u32, len: u32) -> Result<Phase, &'static str> {
        if self.phase != Phase::Receiving {
            self.phase = Phase::Discarded;
            return Err("out_of_order");
        }
        if seq != self.next_seq {
            self.phase = Phase::Discarded;
            return Err("out_of_order");
        }
        if chunk_len(self.size, seq) != Some(len) {
            self.phase = Phase::Discarded;
            return Err("invalid_chunk");
        }
        self.received += len;
        self.next_seq += 1;
        if self.next_seq == self.total {
            self.phase = Phase::Verifying;
        }
        Ok(self.phase)
    }

    /// EN: Finish after the caller compared the SHA-256.
    pub fn verify(&mut self, digest_matches: bool) -> Result<Phase, &'static str> {
        if self.phase != Phase::Verifying || self.received != self.size {
            self.phase = Phase::Discarded;
            return Err("out_of_order");
        }
        if !digest_matches {
            self.phase = Phase::Discarded;
            return Err("digest_mismatch");
        }
        self.phase = Phase::Committed;
        Ok(self.phase)
    }

    /// EN: Discard an unfinished transfer. A committed one stays committed.
    pub fn abort(&mut self) -> Phase {
        if self.phase != Phase::Committed {
            self.phase = Phase::Discarded;
        }
        self.phase
    }
}

/// EN: Progress of one outgoing file.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SendState {
    pub total: u32,
    pub sent: u32,
    pub acked: u32,
    pub phase: Phase,
}

impl SendState {
    pub fn begin(total: u32) -> SendState {
        SendState {
            total,
            sent: 0,
            acked: 0,
            phase: if total == 0 {
                Phase::Committed
            } else {
                Phase::Receiving
            },
        }
    }

    /// EN: Chunks that may be sent now without exceeding the window.
    pub fn sendable(&self) -> u32 {
        if self.phase != Phase::Receiving {
            return 0;
        }
        let in_flight = self.sent - self.acked;
        let room = WINDOW.saturating_sub(in_flight);
        room.min(self.total - self.sent)
    }

    pub fn mark_sent(&mut self, count: u32) -> Result<(), &'static str> {
        if count > self.sendable() {
            self.phase = Phase::Discarded;
            return Err("out_of_order");
        }
        self.sent += count;
        Ok(())
    }

    /// EN: Record an acknowledgement. Acknowledgements may arrive out of order.
    pub fn ack(&mut self, received: u32, written: bool) -> Result<Phase, &'static str> {
        if self.phase == Phase::Discarded {
            return Err("aborted");
        }
        if received > self.sent {
            self.phase = Phase::Discarded;
            return Err("out_of_order");
        }
        self.acked = self.acked.max(received);
        if written {
            if self.acked != self.total {
                self.phase = Phase::Discarded;
                return Err("out_of_order");
            }
            self.phase = Phase::Committed;
        } else if received == self.total {
            self.phase = Phase::Discarded;
            return Err("write_failed");
        }
        Ok(self.phase)
    }

    pub fn abort(&mut self) -> Phase {
        if self.phase != Phase::Committed {
            self.phase = Phase::Discarded;
        }
        self.phase
    }
}

/// EN: Whether a transfer holds the prompt.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Lane {
    Foreground,
    Background,
}

/// EN: Where a transfer came from.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum Origin {
    /// EN: A command the user ran in the prompt.
    Prompt,
    /// EN: An automatic `snapshot -watch` capture.
    Watch,
    /// EN: A request from another device (CLI, MCP, Family peer).
    Remote,
    /// EN: Work with no running prompt command.
    Idle,
}

pub fn lane_for(origin: Origin) -> Lane {
    match origin {
        Origin::Prompt => Lane::Foreground,
        Origin::Watch | Origin::Remote | Origin::Idle => Lane::Background,
    }
}

/// EN: Index of the next queued transfer: the oldest foreground one, else the oldest.
pub fn next_in_queue(lanes: &[Lane]) -> Option<usize> {
    if let Some(index) = lanes.iter().position(|lane| *lane == Lane::Foreground) {
        return Some(index);
    }
    if lanes.is_empty() {
        return None;
    }
    Some(0)
}

/// EN: A waiting background write to the same destination is replaced by the newer one.
pub fn replaces_waiting(waiting: Lane, incoming: Lane, same_destination: bool) -> bool {
    same_destination && waiting == Lane::Background && incoming == Lane::Background
}

/// EN: Bytes of a snapshot that `snapshot -read` shows.
pub fn read_shown_bytes(size: usize) -> (usize, bool) {
    let limit = crate::snapshot_spec::SNAPSHOT_READ_MAX_BYTES;
    if size > limit {
        return (limit, true);
    }
    (size, false)
}

/// EN: Bytes of a remote `snapshot_query` reply shown before its truncation notice.
pub fn remote_shown_bytes(size: usize, limit: usize, notice: usize) -> (usize, bool) {
    if size > limit {
        return (limit.saturating_sub(notice), true);
    }
    (size, false)
}

/// EN: Lines reported for one snapshot by a search.
pub fn search_match_limit(empty_pattern: bool) -> usize {
    if empty_pattern {
        return crate::snapshot_spec::SNAPSHOT_SEARCH_PREVIEW_LINES;
    }
    crate::snapshot_spec::SNAPSHOT_SEARCH_MAX_MATCHES
}

fn effect_transfers(effect: &crate::ir::HostEffect) -> bool {
    use crate::ir::HostEffect;
    match effect {
        HostEffect::SnapshotOps { device_id, .. } => device_id.trim().is_empty(),
        HostEffect::SnapshotOpen { .. } => true,
        _ => false,
    }
}

fn action_transfers(action: &crate::ir::UiAction) -> bool {
    use crate::ir::UiAction;
    matches!(
        action,
        UiAction::SnapshotSave { .. }
            | UiAction::SettingStorage { .. }
            | UiAction::SettingSnapshotStorage { .. }
            | UiAction::SettingReload
            | UiAction::SettingSet { .. }
            | UiAction::SettingBgImport { .. }
            | UiAction::SettingImport
            | UiAction::SettingResetDefault
            | UiAction::SettingRestoreSetup
    )
}

/// EN: True when a command line may move files and should run as a foreground transfer.
pub fn line_transfers_files(line: &str) -> bool {
    use crate::ir::DispatchBundle;
    match crate::dispatch::run_line(line) {
        DispatchBundle::Effects { effects, .. } => effects.iter().any(effect_transfers),
        DispatchBundle::Ui { action, .. } => action_transfers(&action),
        DispatchBundle::Lines { .. } | DispatchBundle::Msgs { .. } => false,
    }
}

#[derive(Debug, Deserialize)]
#[serde(tag = "op", rename_all = "snake_case", rename_all_fields = "camelCase")]
enum Request {
    Plan {
        size: u32,
    },
    ReceiveBegin {
        size: u32,
        total: u32,
        limit: u32,
    },
    ReceiveChunk {
        state: ReceiveState,
        seq: u32,
        len: u32,
    },
    ReceiveVerify {
        state: ReceiveState,
        digest_matches: bool,
    },
    SendBegin {
        total: u32,
    },
    SendMark {
        state: SendState,
        count: u32,
    },
    SendAck {
        state: SendState,
        received: u32,
        written: bool,
    },
    SendAbort {
        state: SendState,
    },
    Lane {
        origin: Origin,
    },
    QueueNext {
        lanes: Vec<Lane>,
    },
    QueueReplace {
        waiting: Lane,
        incoming: Lane,
        same_destination: bool,
    },
    ReadShown {
        size: usize,
    },
    RemoteShown {
        size: usize,
        limit: usize,
        notice: usize,
    },
    TransfersFiles {
        lines: Vec<String>,
    },
    SearchLimit {
        empty_pattern: bool,
    },
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct SendReply {
    state: SendState,
    sendable: u32,
}

fn send_reply(state: SendState) -> serde_json::Value {
    serde_json::to_value(SendReply {
        state,
        sendable: state.sendable(),
    })
    .unwrap_or(serde_json::Value::Null)
}

fn valid_send(state: &SendState) -> bool {
    state.total <= MAX_CHUNKS && state.sent <= state.total && state.acked <= state.sent
}

fn valid_receive(state: &ReceiveState) -> bool {
    chunk_count(state.size) == Some(state.total)
        && state.next_seq <= state.total
        && state.received <= state.size
}

fn answer(request: Request) -> Result<serde_json::Value, &'static str> {
    use serde_json::json;
    match request {
        Request::Plan { size } => {
            let total = chunk_count(size).ok_or("too_large")?;
            Ok(json!({ "total": total, "chunkBytes": CHUNK_RAW_BYTES }))
        }
        Request::ReceiveBegin { size, total, limit } => {
            let state = ReceiveState::begin(size, total, limit)?;
            Ok(json!({ "state": state }))
        }
        Request::ReceiveChunk {
            mut state,
            seq,
            len,
        } => {
            if !valid_receive(&state) {
                return Err("invalid_state");
            }
            state.accept(seq, len)?;
            Ok(json!({ "state": state }))
        }
        Request::ReceiveVerify {
            mut state,
            digest_matches,
        } => {
            if !valid_receive(&state) {
                return Err("invalid_state");
            }
            state.verify(digest_matches)?;
            Ok(json!({ "state": state }))
        }
        Request::SendBegin { total } => {
            if total > MAX_CHUNKS {
                return Err("too_large");
            }
            Ok(send_reply(SendState::begin(total)))
        }
        Request::SendMark { mut state, count } => {
            if !valid_send(&state) {
                return Err("invalid_state");
            }
            state.mark_sent(count)?;
            Ok(send_reply(state))
        }
        Request::SendAck {
            mut state,
            received,
            written,
        } => {
            if !valid_send(&state) {
                return Err("invalid_state");
            }
            state.ack(received, written)?;
            Ok(send_reply(state))
        }
        Request::SendAbort { mut state } => {
            if !valid_send(&state) {
                return Err("invalid_state");
            }
            state.abort();
            Ok(send_reply(state))
        }
        Request::Lane { origin } => Ok(json!({ "lane": lane_for(origin) })),
        Request::QueueNext { lanes } => Ok(json!({ "index": next_in_queue(&lanes) })),
        Request::QueueReplace {
            waiting,
            incoming,
            same_destination,
        } => Ok(json!({ "replace": replaces_waiting(waiting, incoming, same_destination) })),
        Request::ReadShown { size } => {
            let (shown, truncated) = read_shown_bytes(size);
            Ok(json!({ "shown": shown, "truncated": truncated }))
        }
        Request::RemoteShown {
            size,
            limit,
            notice,
        } => {
            let (shown, truncated) = remote_shown_bytes(size, limit, notice);
            Ok(json!({ "shown": shown, "truncated": truncated }))
        }
        Request::TransfersFiles { lines } => {
            let count = lines
                .iter()
                .filter(|line| line_transfers_files(line))
                .count();
            Ok(json!({ "count": count }))
        }
        Request::SearchLimit { empty_pattern } => {
            Ok(json!({ "limit": search_match_limit(empty_pattern) }))
        }
    }
}

pub fn file_transfer_json(payload_json: &str) -> String {
    let result = match serde_json::from_str::<Request>(payload_json) {
        Ok(request) => answer(request),
        Err(_) => Err("invalid_request"),
    };
    let value = match result {
        Ok(value) => serde_json::json!({ "ok": true, "value": value }),
        Err(detail) => serde_json::json!({ "ok": false, "detail": detail }),
    };
    value.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunks_cover_the_file_exactly() {
        assert_eq!(chunk_count(0), Some(0));
        assert_eq!(chunk_count(1), Some(1));
        assert_eq!(chunk_count(CHUNK_RAW_BYTES), Some(1));
        assert_eq!(chunk_count(CHUNK_RAW_BYTES + 1), Some(2));
        assert_eq!(chunk_len(CHUNK_RAW_BYTES + 1, 1), Some(1));
        assert_eq!(chunk_len(CHUNK_RAW_BYTES + 1, 2), None);
        let largest = crate::snapshot_spec::SNAPSHOT_FILE_MAX_BYTES as u32;
        assert!(chunk_count(largest).is_some());
        assert_eq!(chunk_count(CHUNK_RAW_BYTES * MAX_CHUNKS + 1), None);
    }

    #[test]
    fn receiver_commits_only_a_complete_verified_file() {
        let size = CHUNK_RAW_BYTES + 10;
        let mut state = ReceiveState::begin(size, 2, size).expect("begin");
        assert_eq!(state.accept(0, CHUNK_RAW_BYTES), Ok(Phase::Receiving));
        assert_eq!(state.accept(1, 10), Ok(Phase::Verifying));
        assert_eq!(state.verify(true), Ok(Phase::Committed));
        assert_eq!(state.abort(), Phase::Committed);

        let mut bad = ReceiveState::begin(10, 1, 10).expect("begin");
        bad.accept(0, 10).expect("chunk");
        assert_eq!(bad.verify(false), Err("digest_mismatch"));
        assert_eq!(bad.phase, Phase::Discarded);
    }

    #[test]
    fn receiver_discards_on_order_length_and_abort() {
        let size = CHUNK_RAW_BYTES * 2;
        let mut state = ReceiveState::begin(size, 2, size).expect("begin");
        assert_eq!(state.accept(1, CHUNK_RAW_BYTES), Err("out_of_order"));
        assert_eq!(state.phase, Phase::Discarded);
        let mut short = ReceiveState::begin(size, 2, size).expect("begin");
        assert_eq!(short.accept(0, 5), Err("invalid_chunk"));
        let mut aborted = ReceiveState::begin(size, 2, size).expect("begin");
        assert_eq!(aborted.abort(), Phase::Discarded);
        assert!(aborted.accept(0, CHUNK_RAW_BYTES).is_err());
        assert_eq!(ReceiveState::begin(11, 1, 10), Err("too_large"));
        assert_eq!(ReceiveState::begin(10, 2, 10), Err("invalid_chunk"));
    }

    #[test]
    fn sender_keeps_the_window() {
        let mut state = SendState::begin(20);
        assert_eq!(state.sendable(), WINDOW);
        state.mark_sent(WINDOW).expect("send");
        assert_eq!(state.sendable(), 0);
        state.ack(3, false).expect("ack");
        state.ack(1, false).expect("late ack");
        assert_eq!(state.sendable(), 3);
        while state.sent < state.total {
            let count = state.sendable();
            state.mark_sent(count).expect("send");
            let sent = state.sent;
            state.ack(sent, sent == state.total).expect("ack");
        }
        assert_eq!(state.phase, Phase::Committed);
        assert_eq!(state.abort(), Phase::Committed);
    }

    #[test]
    fn sender_stops_after_abort() {
        let mut state = SendState::begin(3);
        state.mark_sent(1).expect("send");
        assert_eq!(state.abort(), Phase::Discarded);
        assert_eq!(state.sendable(), 0);
        assert_eq!(state.ack(1, false), Err("aborted"));
    }

    #[test]
    fn foreground_runs_first_and_background_writes_coalesce() {
        assert_eq!(lane_for(Origin::Prompt), Lane::Foreground);
        assert_eq!(lane_for(Origin::Watch), Lane::Background);
        assert_eq!(lane_for(Origin::Remote), Lane::Background);
        assert_eq!(
            next_in_queue(&[Lane::Background, Lane::Foreground, Lane::Foreground]),
            Some(1)
        );
        assert_eq!(next_in_queue(&[Lane::Background]), Some(0));
        assert_eq!(next_in_queue(&[]), None);
        assert!(replaces_waiting(Lane::Background, Lane::Background, true));
        assert!(!replaces_waiting(Lane::Foreground, Lane::Background, true));
        assert!(!replaces_waiting(Lane::Background, Lane::Background, false));
    }

    #[test]
    fn json_entry_answers_and_refuses() {
        let ok: serde_json::Value =
            serde_json::from_str(&file_transfer_json(r#"{"op":"plan","size":36001}"#))
                .expect("json");
        assert_eq!(ok["value"]["total"], 2);
        let bad: serde_json::Value =
            serde_json::from_str(&file_transfer_json(r#"{"op":"nope"}"#)).expect("json");
        assert_eq!(bad["ok"], false);
        let limit = crate::snapshot_spec::SNAPSHOT_READ_MAX_BYTES;
        assert_eq!(read_shown_bytes(limit + 1), (limit, true));
        assert_eq!(read_shown_bytes(limit), (limit, false));
        assert!(is_sha256_hex(&"a".repeat(64)));
        assert!(!is_sha256_hex(&"A".repeat(64)));
    }
}
