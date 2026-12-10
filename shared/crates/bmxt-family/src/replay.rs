//! EN: Receiver-side replay rejection for sealed envelopes (remember `envelopeId` until expiry).
//! JA: sealed envelope の受信側再送拒否（期限まで `envelopeId` を記憶する）。

use std::collections::HashMap;

use crate::envelope::SealedEnvelope;
use crate::seal::{envelope_expires_at_ms, FamilyError};

/// EN: Upper bound on remembered ids (oldest-expiring entries are pruned first).
const MAX_REMEMBERED_IDS: usize = 4096;

#[derive(Debug, Default)]
pub struct ReplayGuard {
    seen: HashMap<String, i64>,
}

impl ReplayGuard {
    pub fn new() -> Self {
        Self {
            seen: HashMap::new(),
        }
    }

    /**
     * EN: Record the envelope id; fail when it was already seen and has not expired yet.
     *     Call only after a successful unseal (so attackers cannot fill the table with junk ids).
     * JA: envelope id を記録する。期限内に既出なら失敗。復号成功後にだけ呼ぶこと（偽 id で表を埋められないように）。
     */
    pub fn check_and_remember(
        &mut self,
        envelope: &SealedEnvelope,
        now_ms: i64,
    ) -> Result<(), FamilyError> {
        self.prune(now_ms);
        let id = envelope.envelope_id.trim();
        if id.is_empty() {
            return Err(FamilyError::InvalidEnvelope);
        }
        if self.seen.contains_key(id) {
            return Err(FamilyError::Replayed);
        }
        let expires_at = envelope_expires_at_ms(envelope).ok_or(FamilyError::InvalidEnvelope)?;
        if self.seen.len() >= MAX_REMEMBERED_IDS {
            self.evict_soonest_expiring();
        }
        self.seen.insert(id.to_string(), expires_at);
        Ok(())
    }

    fn prune(&mut self, now_ms: i64) {
        self.seen.retain(|_, expires_at| *expires_at > now_ms);
    }

    fn evict_soonest_expiring(&mut self) {
        let mut victim: Option<(String, i64)> = None;
        for (id, expires_at) in &self.seen {
            let replace = match &victim {
                Some((_, best)) => *expires_at < *best,
                None => true,
            };
            if replace {
                victim = Some((id.clone(), *expires_at));
            }
        }
        if let Some((id, _)) = victim {
            self.seen.remove(&id);
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::envelope::SealKind;
    use crate::seal::{generate_family_seed, seal_json_payload};

    #[test]
    fn second_use_is_rejected_until_expiry() {
        let (family_id, seed) = generate_family_seed();
        let env = seal_json_payload(
            &family_id,
            &seed,
            "deviceAAAA",
            "*",
            SealKind::Signal,
            &serde_json::json!({}),
            1_000,
            10_000,
        )
        .expect("seal");
        let mut guard = ReplayGuard::new();
        guard.check_and_remember(&env, 10_000).expect("first");
        assert!(matches!(
            guard.check_and_remember(&env, 10_500),
            Err(FamilyError::Replayed)
        ));
        guard.check_and_remember(&env, 11_001).expect("pruned after expiry");
    }
}
