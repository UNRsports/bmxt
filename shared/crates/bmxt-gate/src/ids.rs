//! EN: Fresh message / hold ids from host-supplied entropy. The host passes 32 random bytes per
//!     step; ids are HMAC-SHA256(entropy, counter) truncated, so one step never repeats an id.
//! JA: ホストが渡す乱数から新しい id を作る。1 回の処理ごとに 32 バイトを受け取り、
//!     HMAC-SHA256(乱数, 連番) を切り詰めて使うため、同じ処理の中で id は重複しない。

use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;
use hmac::{Hmac, Mac};
use sha2::Sha256;

type HmacSha256 = Hmac<Sha256>;

pub const ENTROPY_BYTES: usize = 32;
/// EN: Wire message ids (8 bytes, same as before §38.H).
pub const MESSAGE_ID_BYTES: usize = 8;
/// EN: Receiver-local hold ids (12 bytes).
pub const HOLD_ID_BYTES: usize = 12;

pub struct IdSource {
    seed: [u8; ENTROPY_BYTES],
    counter: u32,
}

impl IdSource {
    /// EN: `None` unless `entropy_b64` is exactly 32 bytes of base64url.
    pub fn from_b64(entropy_b64: &str) -> Option<Self> {
        let bytes = URL_SAFE_NO_PAD.decode(entropy_b64.as_bytes()).ok()?;
        let seed: [u8; ENTROPY_BYTES] = bytes.try_into().ok()?;
        Some(IdSource { seed, counter: 0 })
    }

    pub fn next(&mut self, len: usize) -> Option<String> {
        let bytes = self.next_bytes(len)?;
        Some(URL_SAFE_NO_PAD.encode(&bytes))
    }

    /// EN: Raw bytes (at most 32) from the same counter sequence as `next`.
    pub fn next_bytes(&mut self, len: usize) -> Option<Vec<u8>> {
        let mut mac = HmacSha256::new_from_slice(&self.seed).ok()?;
        mac.update(b"bmxt-gate-id|");
        mac.update(&self.counter.to_be_bytes());
        self.counter = self.counter.checked_add(1)?;
        let digest = mac.finalize().into_bytes();
        let take = len.min(digest.len());
        Some(digest[..take].to_vec())
    }
}

pub fn encode_b64url(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ids_are_distinct_and_sized() {
        let entropy = encode_b64url(&[7u8; ENTROPY_BYTES]);
        let mut ids = IdSource::from_b64(&entropy).expect("entropy");
        let a = ids.next(MESSAGE_ID_BYTES).expect("a");
        let b = ids.next(MESSAGE_ID_BYTES).expect("b");
        assert_ne!(a, b);
        assert_eq!(a.len(), 11);
        assert_eq!(ids.next(HOLD_ID_BYTES).expect("hold").len(), 16);
    }

    #[test]
    fn rejects_short_or_malformed_entropy() {
        assert!(IdSource::from_b64("").is_none());
        assert!(IdSource::from_b64(&encode_b64url(&[1u8; 16])).is_none());
        assert!(IdSource::from_b64("!!!").is_none());
    }
}
