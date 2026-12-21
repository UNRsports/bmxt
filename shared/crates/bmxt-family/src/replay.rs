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
        guard
            .check_and_remember(&env, 11_001)
            .expect("pruned after expiry");
    }

    mod properties {
        use std::collections::HashMap;

        use proptest::prelude::*;

        use super::super::ReplayGuard;
        use crate::envelope::{SealKind, SealedEnvelope};
        use crate::seal::{ms_to_iso, FamilyError};

        const START_MS: i64 = 1_700_000_000_000;

        fn envelope(id: &str, expires_at_ms: i64) -> SealedEnvelope {
            SealedEnvelope {
                version: 1,
                key_gen: 1,
                envelope_id: id.to_string(),
                family_id: "family".to_string(),
                from_device_id: "deviceAAAA".to_string(),
                to_device_id: "*".to_string(),
                kind: SealKind::Signal,
                created_at: ms_to_iso(START_MS),
                expires_at: ms_to_iso(expires_at_ms),
                ciphertext_b64: String::new(),
                iv_b64: String::new(),
            }
        }

        /// EN: id index (with optional surrounding spaces), lifetime, time step before the call.
        fn call_strategy() -> impl Strategy<Value = (u8, bool, i64, i64)> {
            (0u8..10, any::<bool>(), 1i64..20_000, 0i64..8_000)
        }

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(256))]

            /// EN: Matches a reference table: an id is refused exactly while an earlier accepted
            ///     use of it has not expired (ids compared after trimming).
            /// JA: 参照の表と一致する。先に受理した同じ id（前後の空白を除いて比較）が期限内の間だけ拒否する。
            #[test]
            fn replay_guard_matches_a_reference_table(
                calls in proptest::collection::vec(call_strategy(), 1..80)
            ) {
                let mut guard = ReplayGuard::new();
                let mut model: HashMap<String, i64> = HashMap::new();
                let mut now = START_MS;
                for (index, padded, lifetime, advance) in calls {
                    now += advance;
                    let bare = format!("env-{index}");
                    let id = if padded { format!("  {bare} ") } else { bare.clone() };
                    let expires_at = now + lifetime;
                    let result = guard.check_and_remember(&envelope(&id, expires_at), now);

                    model.retain(|_, exp| *exp > now);
                    let expect_replay = model.contains_key(&bare);
                    if expect_replay {
                        prop_assert!(matches!(result, Err(FamilyError::Replayed)), "{bare} is a replay");
                    } else {
                        prop_assert!(result.is_ok(), "{bare} is fresh: {result:?}");
                        model.insert(bare, expires_at);
                    }
                }
            }

            #[test]
            fn blank_ids_are_never_remembered(spaces in 0usize..4, now_offset in 0i64..1_000_000) {
                let mut guard = ReplayGuard::new();
                let now = START_MS + now_offset;
                let blank = " ".repeat(spaces);
                let first = guard.check_and_remember(&envelope(&blank, now + 1_000), now);
                prop_assert!(matches!(first, Err(FamilyError::InvalidEnvelope)));
                let second = guard.check_and_remember(&envelope(&blank, now + 1_000), now);
                prop_assert!(matches!(second, Err(FamilyError::InvalidEnvelope)));
            }
        }
    }
}
