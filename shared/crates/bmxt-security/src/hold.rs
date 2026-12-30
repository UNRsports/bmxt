//! EN: Bounded hold queue for mutate requests awaiting a human click.
//! Full queues reject new entries (never evict), so a flood cannot push out a pending prompt.
//! JA: 人間のクリック待ちの書き換え要求キュー。満杯時は新規を拒否（追い出さない）。

use serde::{Deserialize, Serialize};

use crate::generated::policy_table::{
    SECURITY_HOLD_MAX, SECURITY_HOLD_MAX_PER_SENDER, SECURITY_HOLD_PAUSE_MAX_MS,
    SECURITY_HOLD_TTL_MS,
};
use crate::is_valid_id;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HoldEntry {
    /// EN: Receiver-local id for the prompt (host generated, random).
    pub hold_id: String,
    /// EN: Sender's command `id` (reply correlation).
    pub request_id: String,
    pub from: String,
    pub request_type: String,
    pub created_at_ms: u64,
    pub expires_at_ms: u64,
    /// EN: Set while the user answers this request in the approval picker (clock stopped).
    #[serde(default)]
    pub paused_at_ms: Option<u64>,
    /// EN: Time that was left when the clock stopped; restored on resume.
    #[serde(default)]
    pub paused_remaining_ms: u64,
    /// EN: Stopped time used so far (at most `SECURITY_HOLD_PAUSE_MAX_MS` over the entry's life).
    #[serde(default)]
    pub paused_total_ms: u64,
}

impl HoldEntry {
    fn pause_budget_ms(&self) -> u64 {
        SECURITY_HOLD_PAUSE_MAX_MS.saturating_sub(self.paused_total_ms)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AdmitOutcome {
    Admitted,
    /// EN: Same `from` + `request_id` already pending.
    Duplicate,
    QueueFull,
    SenderFull,
    Invalid,
}

#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HoldQueue {
    #[serde(default)]
    pub entries: Vec<HoldEntry>,
}

impl AdmitOutcome {
    /// EN: Stable token for JSON hosts and logs.
    pub fn token(self) -> &'static str {
        match self {
            AdmitOutcome::Admitted => "admitted",
            AdmitOutcome::Duplicate => "duplicate",
            AdmitOutcome::QueueFull => "queue_full",
            AdmitOutcome::SenderFull => "sender_full",
            AdmitOutcome::Invalid => "invalid",
        }
    }
}

impl HoldQueue {
    pub fn new() -> Self {
        HoldQueue {
            entries: Vec::new(),
        }
    }

    /// EN: Remove and return entries whose TTL has passed.
    pub fn expire(&mut self, now_ms: u64) -> Vec<HoldEntry> {
        let mut expired = Vec::new();
        let mut kept = Vec::new();
        for entry in self.entries.drain(..) {
            if now_ms >= entry.expires_at_ms {
                expired.push(entry);
            } else {
                kept.push(entry);
            }
        }
        self.entries = kept;
        expired
    }

    /// EN: Try to enqueue. Callers should [`HoldQueue::expire`] first so stale entries free slots.
    pub fn admit(
        &mut self,
        hold_id: &str,
        request_id: &str,
        from: &str,
        request_type: &str,
        now_ms: u64,
    ) -> AdmitOutcome {
        if !is_valid_id(hold_id)
            || !is_valid_id(request_id)
            || !is_valid_id(from)
            || !is_valid_id(request_type)
        {
            return AdmitOutcome::Invalid;
        }
        let mut sender_count = 0usize;
        for e in &self.entries {
            if e.hold_id == hold_id {
                return AdmitOutcome::Invalid;
            }
            if e.from == from {
                if e.request_id == request_id {
                    return AdmitOutcome::Duplicate;
                }
                sender_count += 1;
            }
        }
        if self.entries.len() >= SECURITY_HOLD_MAX {
            return AdmitOutcome::QueueFull;
        }
        if sender_count >= SECURITY_HOLD_MAX_PER_SENDER {
            return AdmitOutcome::SenderFull;
        }
        self.entries.push(HoldEntry {
            hold_id: hold_id.to_string(),
            request_id: request_id.to_string(),
            from: from.to_string(),
            request_type: request_type.to_string(),
            created_at_ms: now_ms,
            expires_at_ms: now_ms.saturating_add(SECURITY_HOLD_TTL_MS),
            paused_at_ms: None,
            paused_remaining_ms: 0,
            paused_total_ms: 0,
        });
        AdmitOutcome::Admitted
    }

    /// EN: Stop the clock of `hold_id` while the user answers it. The entry then expires at the
    ///     time it had left plus the unused pause budget. Returns how long (ms from `now_ms`) the
    ///     entry may still wait, or `None` when it is unknown, expired, already stopped or out of
    ///     budget.
    /// JA: 利用者が答えている間、`hold_id` の時計を止める。期限は残り時間 + 未使用の停止枠になる。
    ///     あとどれだけ待てるか（`now_ms` からの ms）を返す。不明 · 期限切れ · 停止中 · 枠なしは `None`。
    pub fn pause(&mut self, hold_id: &str, now_ms: u64) -> Option<u64> {
        let entry = self.entries.iter_mut().find(|e| e.hold_id == hold_id)?;
        if now_ms >= entry.expires_at_ms || entry.paused_at_ms.is_some() {
            return None;
        }
        let budget = entry.pause_budget_ms();
        if budget == 0 {
            return None;
        }
        let remaining = entry.expires_at_ms - now_ms;
        let wait = remaining.saturating_add(budget);
        entry.paused_at_ms = Some(now_ms);
        entry.paused_remaining_ms = remaining;
        entry.expires_at_ms = now_ms.saturating_add(wait);
        Some(wait)
    }

    /// EN: Restart the clock of `hold_id` with the time it had left (never later than the stopped
    ///     deadline). Returns `false` when the entry is unknown or not stopped.
    /// JA: 止めていた時計を残り時間で再開する（停止中の期限より後にはしない）。
    pub fn resume(&mut self, hold_id: &str, now_ms: u64) -> bool {
        let Some(entry) = self.entries.iter_mut().find(|e| e.hold_id == hold_id) else {
            return false;
        };
        let Some(at) = entry.paused_at_ms else {
            return false;
        };
        let used = now_ms.saturating_sub(at).min(entry.pause_budget_ms());
        entry.paused_total_ms = entry.paused_total_ms.saturating_add(used);
        let restarted = now_ms.saturating_add(entry.paused_remaining_ms);
        entry.expires_at_ms = restarted.min(entry.expires_at_ms);
        entry.paused_at_ms = None;
        entry.paused_remaining_ms = 0;
        true
    }

    /// EN: Remove the entry for a human decision. Returns `None` when unknown or already expired
    /// (an expired entry is removed too, so a late click can never run a stale command).
    pub fn take(&mut self, hold_id: &str, now_ms: u64) -> Option<HoldEntry> {
        let index = self.entries.iter().position(|e| e.hold_id == hold_id)?;
        let entry = self.entries.remove(index);
        if now_ms >= entry.expires_at_ms {
            return None;
        }
        Some(entry)
    }

    /// EN: Remove every entry from `from` (peer disconnected / denied all).
    pub fn drop_sender(&mut self, from: &str) -> Vec<HoldEntry> {
        let mut dropped = Vec::new();
        let mut kept = Vec::new();
        for entry in self.entries.drain(..) {
            if entry.from == from {
                dropped.push(entry);
            } else {
                kept.push(entry);
            }
        }
        self.entries = kept;
        dropped
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn admit_take_flow() {
        let mut q = HoldQueue::new();
        assert_eq!(
            q.admit("h1", "r1", "a", "open_tabs", 0),
            AdmitOutcome::Admitted
        );
        assert_eq!(
            q.admit("h2", "r1", "a", "open_tabs", 0),
            AdmitOutcome::Duplicate
        );
        assert_eq!(
            q.admit("h1", "r2", "b", "open_tabs", 0),
            AdmitOutcome::Invalid
        );
        assert_eq!(
            q.admit("", "r3", "a", "open_tabs", 0),
            AdmitOutcome::Invalid
        );
        assert_eq!(AdmitOutcome::QueueFull.token(), "queue_full");
        assert_eq!(AdmitOutcome::SenderFull.token(), "sender_full");
        assert_eq!(AdmitOutcome::Invalid.token(), "invalid");
        let e = q.take("h1", 10).expect("pending");
        assert_eq!(e.request_id, "r1");
        assert!(q.take("h1", 10).is_none());
    }

    #[test]
    fn ttl_blocks_late_click() {
        let mut q = HoldQueue::new();
        q.admit("h1", "r1", "a", "tabs_ops", 0);
        assert!(q.take("h1", SECURITY_HOLD_TTL_MS).is_none());
        assert!(q.entries.is_empty());
    }

    #[test]
    fn expire_returns_stale() {
        let mut q = HoldQueue::new();
        q.admit("h1", "r1", "a", "tabs_ops", 0);
        q.admit("h2", "r2", "a", "tabs_ops", 100);
        let gone = q.expire(SECURITY_HOLD_TTL_MS);
        assert_eq!(gone.len(), 1);
        assert_eq!(q.entries.len(), 1);
    }

    #[test]
    fn caps_reject_without_eviction() {
        let mut q = HoldQueue::new();
        for i in 0..SECURITY_HOLD_MAX_PER_SENDER {
            let id = format!("h{i}");
            let rid = format!("r{i}");
            assert_eq!(
                q.admit(&id, &rid, "a", "open_tabs", 0),
                AdmitOutcome::Admitted
            );
        }
        assert_eq!(
            q.admit("hx", "rx", "a", "open_tabs", 0),
            AdmitOutcome::SenderFull
        );
        let mut n = q.entries.len();
        let mut s = 0;
        while n < SECURITY_HOLD_MAX {
            let from = format!("s{s}");
            for k in 0..SECURITY_HOLD_MAX_PER_SENDER {
                if n >= SECURITY_HOLD_MAX {
                    break;
                }
                let id = format!("{from}-{k}");
                assert_eq!(
                    q.admit(&id, &id, &from, "open_tabs", 0),
                    AdmitOutcome::Admitted
                );
                n += 1;
            }
            s += 1;
        }
        assert_eq!(
            q.admit("z", "z", "zz", "open_tabs", 0),
            AdmitOutcome::QueueFull
        );
        assert_eq!(q.entries[0].hold_id, "h0");
    }

    #[test]
    fn pause_stops_the_clock_within_the_budget() {
        let mut q = HoldQueue::new();
        q.admit("h1", "r1", "a", "tabs_ops", 0);
        let wait = q.pause("h1", 10_000).expect("paused");
        assert_eq!(
            wait,
            SECURITY_HOLD_TTL_MS - 10_000 + SECURITY_HOLD_PAUSE_MAX_MS
        );
        assert_eq!(q.pause("h1", 11_000), None);
        assert!(q.expire(SECURITY_HOLD_TTL_MS + 1_000).is_empty());
        assert!(q.resume("h1", 70_000));
        assert_eq!(
            q.entries[0].expires_at_ms,
            70_000 + SECURITY_HOLD_TTL_MS - 10_000
        );
        assert_eq!(q.entries[0].paused_total_ms, 60_000);
        assert!(!q.resume("h1", 70_000));
    }

    #[test]
    fn pause_budget_is_shared_across_pauses() {
        let mut q = HoldQueue::new();
        q.admit("h1", "r1", "a", "tabs_ops", 0);
        q.pause("h1", 0);
        q.resume("h1", SECURITY_HOLD_PAUSE_MAX_MS);
        assert_eq!(q.pause("h1", SECURITY_HOLD_PAUSE_MAX_MS + 1), None);
        let mut long = HoldQueue::new();
        long.admit("h2", "r2", "a", "tabs_ops", 0);
        long.pause("h2", 0);
        let deadline = SECURITY_HOLD_TTL_MS + SECURITY_HOLD_PAUSE_MAX_MS;
        assert!(long.expire(deadline - 1).is_empty());
        assert_eq!(long.expire(deadline).len(), 1);
    }

    #[test]
    fn resume_never_moves_the_deadline_later() {
        let mut q = HoldQueue::new();
        q.admit("h1", "r1", "a", "tabs_ops", 0);
        q.pause("h1", 50_000);
        let stopped_deadline = q.entries[0].expires_at_ms;
        assert!(q.resume("h1", stopped_deadline + 5_000));
        assert!(q.entries[0].expires_at_ms <= stopped_deadline);
    }

    #[test]
    fn entries_saved_before_pausing_existed_still_load() {
        let raw = r#"{"entries":[{"holdId":"h1","requestId":"r1","from":"a","requestType":"tabs_ops","createdAtMs":1,"expiresAtMs":2}]}"#;
        let q: HoldQueue = serde_json::from_str(raw).expect("old queue");
        assert_eq!(q.entries[0].paused_at_ms, None);
        assert_eq!(q.entries[0].paused_total_ms, 0);
    }

    #[test]
    fn drop_sender_clears_only_that_peer() {
        let mut q = HoldQueue::new();
        q.admit("h1", "r1", "a", "open_tabs", 0);
        q.admit("h2", "r2", "b", "open_tabs", 0);
        assert_eq!(q.drop_sender("a").len(), 1);
        assert_eq!(q.entries.len(), 1);
    }
}
