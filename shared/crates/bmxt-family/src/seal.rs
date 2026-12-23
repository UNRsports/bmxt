use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use rand::RngCore;
use serde::Serialize;
use serde_json::Value;
use sha2::Sha256;
use thiserror::Error;

use crate::b64::{base64url_to_bytes, bytes_to_base64url};
use crate::envelope::{SealKind, SealedEnvelope};

pub const SEED_BYTES: usize = 32;
const IV_BYTES: usize = 12;
/// EN: HKDF `info` label; the full info is `bmxt-family/g<keyGen>/sync` so generations never mix.
const HKDF_SYNC_LABEL: &str = "sync";
const MAX_TTL_MS: i64 = 86_400_000;

/// EN: `keyGen` of records written before key generations existed.
pub(crate) fn legacy_key_gen() -> u32 {
    bmxt_vault::LEGACY_KEY_GENERATION
}

/// EN: Only accepted sealed-envelope schema (v1 = unauthenticated header; rejected).
pub const ENVELOPE_VERSION: u32 = 2;
const ENVELOPE_ID_BYTES: usize = 16;
const ENVELOPE_AAD_TAG: &str = "bmxt-env-v2";

#[derive(Debug, Error)]
pub enum FamilyError {
    #[error("invalid family seed")]
    InvalidSeed,
    #[error("invalid ttl")]
    InvalidTtl,
    #[error("crypto failure (wrong Family seed, or corrupted ciphertext)")]
    Crypto,
    #[error(
        "invalid envelope (need bare bmxt-rtc1. code, or JSON ticket containing it; multi-line paste must end with an empty line)"
    )]
    InvalidEnvelope,
    #[error(
        "handshake paste looks corrupted (terminal often mangles long bmxt-rtc1. strings). Use a JSON ticket file instead: @/path/to/bmxt-*-answer.json"
    )]
    CorruptedPaste,
    #[error(
        "legacy sealed envelope (v1) is no longer accepted — update both the BMXt CLI and the extension to the latest version"
    )]
    LegacyEnvelope,
    #[error(
        "peer uses an older Family key generation ({found}) — that device must discard its old Family data and re-join"
    )]
    OlderGeneration { found: u32 },
    #[error(
        "peer uses a newer Family key generation ({found}) — update this BMXt (CLI and extension)"
    )]
    NewerGeneration { found: u32 },
    #[error("sealed envelope expired")]
    Expired,
    #[error("sealed envelope already used (replay rejected)")]
    Replayed,
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
}

/**
 * EN: Expiry instant of an envelope sealed at `now_ms` for `ttl_ms`; `None` when the TTL is out of
 *     range (1 ms ..= 24 h) or the sum would overflow `i64`.
 * JA: `now_ms` に `ttl_ms` で封をした envelope の期限。TTL が範囲外（1 ms ..= 24 時間）または
 *     和が `i64` を超えるときは `None`。
 */
pub(crate) fn envelope_expiry_ms(now_ms: i64, ttl_ms: i64) -> Option<i64> {
    if ttl_ms <= 0 || ttl_ms > MAX_TTL_MS {
        return None;
    }
    now_ms.checked_add(ttl_ms)
}

pub fn generate_family_seed() -> (String, String) {
    let mut seed = [0u8; SEED_BYTES];
    let mut family_id_bytes = [0u8; 16];
    rand::thread_rng().fill_bytes(&mut seed);
    rand::thread_rng().fill_bytes(&mut family_id_bytes);
    (
        bytes_to_base64url(&family_id_bytes),
        bytes_to_base64url(&seed),
    )
}

pub fn parse_seed_b64(seed_b64: &str) -> Option<Vec<u8>> {
    let bytes = base64url_to_bytes(seed_b64)?;
    if bytes.len() != SEED_BYTES {
        return None;
    }
    Some(bytes)
}

fn derive_aes_key(seed: &[u8]) -> Result<Aes256Gcm, FamilyError> {
    let hk = Hkdf::<Sha256>::new(Some(&[]), seed);
    let mut okm = zeroize::Zeroizing::new([0u8; 32]);
    let info = bmxt_vault::hkdf_info(HKDF_SYNC_LABEL);
    hk.expand(info.as_bytes(), &mut okm[..])
        .map_err(|_| FamilyError::Crypto)?;
    Aes256Gcm::new_from_slice(&okm[..]).map_err(|_| FamilyError::Crypto)
}

/**
 * EN: Generation gate run before decrypting (older → re-join guidance, newer → update guidance).
 * JA: 復号前の世代判定（古い → 再参加の案内、新しい → 更新の案内）。
 */
pub fn check_envelope_generation(envelope: &SealedEnvelope) -> Result<(), FamilyError> {
    match bmxt_vault::require_current_generation(envelope.key_gen) {
        Ok(()) => Ok(()),
        Err(bmxt_vault::VaultError::NewerGeneration { found }) => {
            Err(FamilyError::NewerGeneration { found })
        }
        Err(_) => Err(FamilyError::OlderGeneration {
            found: envelope.key_gen,
        }),
    }
}

pub fn seal_json_payload<T: Serialize>(
    family_id: &str,
    seed_b64: &str,
    from_device_id: &str,
    to_device_id: &str,
    kind: SealKind,
    payload: &T,
    ttl_ms: i64,
    now_ms: i64,
) -> Result<SealedEnvelope, FamilyError> {
    let seed = parse_seed_b64(seed_b64).ok_or(FamilyError::InvalidSeed)?;
    let expires_at_ms = match envelope_expiry_ms(now_ms, ttl_ms) {
        Some(ms) => ms,
        None => return Err(FamilyError::InvalidTtl),
    };
    let key = derive_aes_key(&seed)?;
    let mut iv = [0u8; IV_BYTES];
    rand::thread_rng().fill_bytes(&mut iv);
    let mut envelope_id_bytes = [0u8; ENVELOPE_ID_BYTES];
    rand::thread_rng().fill_bytes(&mut envelope_id_bytes);

    let mut envelope = SealedEnvelope {
        version: ENVELOPE_VERSION,
        key_gen: bmxt_vault::FAMILY_KEY_GENERATION,
        envelope_id: bytes_to_base64url(&envelope_id_bytes),
        family_id: family_id.to_string(),
        from_device_id: from_device_id.to_string(),
        to_device_id: to_device_id.to_string(),
        kind,
        created_at: ms_to_iso(now_ms),
        expires_at: ms_to_iso(expires_at_ms),
        ciphertext_b64: String::new(),
        iv_b64: bytes_to_base64url(&iv),
    };
    let aad = envelope_aad(&envelope);
    let plain = serde_json::to_vec(payload)?;
    let nonce = Nonce::from(iv);
    let ciphertext = key
        .encrypt(
            &nonce,
            Payload {
                msg: plain.as_ref(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| FamilyError::Crypto)?;
    envelope.ciphertext_b64 = bytes_to_base64url(&ciphertext);
    Ok(envelope)
}

/**
 * EN: Header bytes bound to the ciphertext as AES-GCM AAD (tampering with any field fails decrypt).
 *     Must match `envelopeAad` in `family-crypto.ts`.
 * JA: AES-GCM の AAD として暗号文に結び付けるヘッダー（どれかを改ざんすると復号に失敗する）。
 */
pub fn envelope_aad(envelope: &SealedEnvelope) -> String {
    let kind = match envelope.kind {
        SealKind::Signal => "signal",
        SealKind::Command => "command",
    };
    let generation = format!("g{}", envelope.key_gen);
    let fields = [
        ENVELOPE_AAD_TAG,
        generation.as_str(),
        envelope.envelope_id.as_str(),
        envelope.family_id.as_str(),
        envelope.from_device_id.as_str(),
        envelope.to_device_id.as_str(),
        kind,
        envelope.created_at.as_str(),
        envelope.expires_at.as_str(),
    ];
    fields.join("\n")
}

/**
 * EN: Verify schema (v2 only), expiry, and AAD; return the decrypted JSON payload.
 *     Replay tracking is the caller's job (`ReplayGuard`).
 * JA: スキーマ（v2 のみ）・期限・AAD を検証し、復号した JSON を返す。再送の追跡は呼び出し側（`ReplayGuard`）。
 */
pub fn unseal_json_payload(
    envelope: &SealedEnvelope,
    seed_b64: &str,
    now_ms: i64,
) -> Result<Value, FamilyError> {
    if envelope.version == 1 {
        return Err(FamilyError::LegacyEnvelope);
    }
    if envelope.version != ENVELOPE_VERSION {
        return Err(FamilyError::InvalidEnvelope);
    }
    check_envelope_generation(envelope)?;
    let id_ok = base64url_to_bytes(&envelope.envelope_id)
        .map(|bytes| bytes.len() == ENVELOPE_ID_BYTES)
        .unwrap_or(false);
    if !id_ok {
        return Err(FamilyError::InvalidEnvelope);
    }
    if is_envelope_expired(envelope, now_ms) {
        return Err(FamilyError::Expired);
    }
    let seed = parse_seed_b64(seed_b64).ok_or(FamilyError::InvalidSeed)?;
    let iv = base64url_to_bytes(&envelope.iv_b64).ok_or(FamilyError::InvalidEnvelope)?;
    let cipher =
        base64url_to_bytes(&envelope.ciphertext_b64).ok_or(FamilyError::InvalidEnvelope)?;
    let iv: [u8; IV_BYTES] = match iv.as_slice().try_into() {
        Ok(bytes) => bytes,
        Err(_) => return Err(FamilyError::InvalidEnvelope),
    };
    let key = derive_aes_key(&seed)?;
    let nonce = Nonce::from(iv);
    let aad = envelope_aad(envelope);
    let plain = key
        .decrypt(
            &nonce,
            Payload {
                msg: cipher.as_ref(),
                aad: aad.as_bytes(),
            },
        )
        .map_err(|_| FamilyError::Crypto)?;
    let value: Value = serde_json::from_slice(&plain)?;
    Ok(value)
}

/**
 * EN: Expiry instant of an envelope in epoch ms (None when unparsable).
 * JA: envelope の期限（epoch ms）。解釈できなければ None。
 */
pub fn envelope_expires_at_ms(envelope: &SealedEnvelope) -> Option<i64> {
    chrono_parse_ms(&envelope.expires_at)
}

pub fn is_envelope_expired(envelope: &SealedEnvelope, now_ms: i64) -> bool {
    match chrono_parse_ms(&envelope.expires_at) {
        Some(exp) => exp <= now_ms,
        None => true,
    }
}

pub(crate) fn ms_to_iso(ms: i64) -> String {
    // EN: Match JS Date.toISOString() for whole milliseconds.
    let secs = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000) as u32;
    let datetime = time_secs_to_parts(secs);
    format!(
        "{:04}-{:02}-{:02}T{:02}:{:02}:{:02}.{:03}Z",
        datetime.0, datetime.1, datetime.2, datetime.3, datetime.4, datetime.5, millis
    )
}

fn chrono_parse_ms(iso: &str) -> Option<i64> {
    // EN: Accept the ISO strings we emit (…Z with optional millis).
    let trimmed = iso.trim();
    if !trimmed.ends_with('Z') {
        return None;
    }
    let body = &trimmed[..trimmed.len() - 1];
    let (date, time) = body.split_once('T')?;
    let mut date_parts = date.split('-');
    let year: i64 = date_parts.next()?.parse().ok()?;
    let month: i64 = date_parts.next()?.parse().ok()?;
    let day: i64 = date_parts.next()?.parse().ok()?;
    let (hms, frac) = match time.split_once('.') {
        Some((hms, frac)) => (hms, Some(frac)),
        None => (time, None),
    };
    let mut time_parts = hms.split(':');
    let hour: i64 = time_parts.next()?.parse().ok()?;
    let minute: i64 = time_parts.next()?.parse().ok()?;
    let second: i64 = time_parts.next()?.parse().ok()?;
    let millis: i64 = match frac {
        Some(f) => {
            // EN: Untrusted header text — take chars, never byte-slice (multi-byte input).
            let head: String = f.chars().take(3).collect();
            let padded = format!("{head:0<3}");
            padded.parse().ok()?
        }
        None => 0,
    };
    let days = days_from_civil(year, month, day)?;
    let secs = days
        .checked_mul(86_400)?
        .checked_add(hour.checked_mul(3600)?)?
        .checked_add(minute.checked_mul(60)?)?
        .checked_add(second)?;
    secs.checked_mul(1000)?.checked_add(millis)
}

/// EN: JS `Date` range limit (±275760 years); also keeps civil-day math overflow-free.
const MAX_ABS_YEAR: i64 = 275_760;

fn days_from_civil(y: i64, m: i64, d: i64) -> Option<i64> {
    if m < 1 || m > 12 || d < 1 || d > 31 {
        return None;
    }
    if y < -MAX_ABS_YEAR || y > MAX_ABS_YEAR {
        return None;
    }
    // Howard Hinnant civil_from_days inverse (UTC days since 1970-01-01).
    let y = if m <= 2 { y - 1 } else { y };
    let era = if y >= 0 { y } else { y - 399 } / 400;
    let yoe = y - era * 400;
    let mp = if m > 2 { m - 3 } else { m + 9 };
    let doy = (153 * mp + 2) / 5 + d - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    Some(era * 146_097 + doe - 719_468)
}

fn time_secs_to_parts(secs: i64) -> (i64, u32, u32, u32, u32, u32) {
    let days = secs.div_euclid(86_400);
    let tod = secs.rem_euclid(86_400) as u32;
    let hour = tod / 3600;
    let minute = (tod % 3600) / 60;
    let second = tod % 60;
    let (y, m, d) = civil_from_days(days);
    (y, m, d, hour, minute, second)
}

fn civil_from_days(z: i64) -> (i64, u32, u32) {
    let z = z + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    (y, m as u32, d as u32)
}

/// EN: Properties shared by the Kani proofs and the unit tests (todo §39.D).
/// JA: Kani の証明と単体テストが共有する性質（todo §39.D）。
#[cfg(any(kani, test))]
fn assert_expiry_properties(now_ms: i64, ttl_ms: i64) {
    match envelope_expiry_ms(now_ms, ttl_ms) {
        Some(expires_at) => {
            assert!(ttl_ms > 0 && ttl_ms <= MAX_TTL_MS);
            assert!(expires_at > now_ms);
            assert!(expires_at - now_ms == ttl_ms);
        }
        None => {
            let ttl_in_range = ttl_ms > 0 && ttl_ms <= MAX_TTL_MS;
            assert!(!ttl_in_range || now_ms.checked_add(ttl_ms).is_none());
        }
    }
}

#[cfg(any(kani, test))]
fn assert_date_parts_properties(ms: i64) {
    let (_year, month, day, hour, minute, second) = time_secs_to_parts(ms.div_euclid(1000));
    assert!((1..=12).contains(&month));
    assert!((1..=31).contains(&day));
    assert!(hour < 24 && minute < 60 && second < 60);
}

#[cfg(kani)]
mod proofs {
    #[kani::proof]
    fn envelope_expiry_never_overflows() {
        let now_ms: i64 = kani::any();
        let ttl_ms: i64 = kani::any();
        super::assert_expiry_properties(now_ms, ttl_ms);
    }

    #[kani::proof]
    fn date_parts_never_overflow_for_any_millisecond() {
        let ms: i64 = kani::any();
        super::assert_date_parts_properties(ms);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn expiry_and_date_properties_hold_on_the_edges() {
        let times = [
            i64::MIN,
            i64::MIN + 1,
            -1,
            0,
            1,
            1_700_000_000_000,
            i64::MAX - MAX_TTL_MS,
            i64::MAX,
        ];
        let ttls = [
            i64::MIN,
            -1,
            0,
            1,
            MAX_TTL_MS - 1,
            MAX_TTL_MS,
            MAX_TTL_MS + 1,
            i64::MAX,
        ];
        for now in times {
            for ttl in ttls {
                assert_expiry_properties(now, ttl);
            }
            assert_date_parts_properties(now);
        }
        assert_eq!(envelope_expiry_ms(i64::MAX, 1), None);
        assert_eq!(envelope_expiry_ms(i64::MAX - 1, 1), Some(i64::MAX));
    }

    #[test]
    fn sealing_at_the_end_of_time_is_refused_instead_of_overflowing() {
        let (family_id, seed) = generate_family_seed();
        let err = seal_json_payload(
            &family_id,
            &seed,
            "deviceAAAA",
            "*",
            SealKind::Signal,
            &serde_json::json!({}),
            1_000,
            i64::MAX,
        )
        .unwrap_err();
        assert!(matches!(err, FamilyError::InvalidTtl));
    }

    #[test]
    fn roundtrip_seal_unseal() {
        let (family_id, seed) = generate_family_seed();
        let payload = serde_json::json!({ "hello": "world", "n": 1 });
        let env = seal_json_payload(
            &family_id,
            &seed,
            "deviceAAAA",
            "*",
            SealKind::Signal,
            &payload,
            60_000,
            1_700_000_000_000,
        )
        .expect("seal");
        assert_eq!(env.version, ENVELOPE_VERSION);
        let got = unseal_json_payload(&env, &seed, 1_700_000_000_000).expect("unseal");
        assert_eq!(got, payload);
        assert!(!is_envelope_expired(&env, 1_700_000_000_000));
        assert!(is_envelope_expired(&env, 1_700_000_000_000 + 60_001));
    }

    fn sample_envelope() -> (SealedEnvelope, String) {
        let (family_id, seed) = generate_family_seed();
        let env = seal_json_payload(
            &family_id,
            &seed,
            "deviceAAAA",
            "*",
            SealKind::Signal,
            &serde_json::json!({ "k": "v" }),
            60_000,
            1_700_000_000_000,
        )
        .expect("seal");
        (env, seed)
    }

    #[test]
    fn rejects_expired_envelope() {
        let (env, seed) = sample_envelope();
        let err = unseal_json_payload(&env, &seed, 1_700_000_000_000 + 60_000).unwrap_err();
        assert!(matches!(err, FamilyError::Expired));
    }

    #[test]
    fn rejects_extended_expiry_via_aad() {
        let (mut env, seed) = sample_envelope();
        env.expires_at = ms_to_iso(1_700_000_000_000 + 3_600_000);
        let err = unseal_json_payload(&env, &seed, 1_700_000_000_000 + 120_000).unwrap_err();
        assert!(matches!(err, FamilyError::Crypto));
    }

    #[test]
    fn rejects_tampered_header_fields() {
        let (env, seed) = sample_envelope();
        let mut to = env.clone();
        to.to_device_id = "deviceBBBB".into();
        assert!(matches!(
            unseal_json_payload(&to, &seed, 1_700_000_000_000).unwrap_err(),
            FamilyError::Crypto
        ));
        let mut kind = env.clone();
        kind.kind = SealKind::Command;
        assert!(matches!(
            unseal_json_payload(&kind, &seed, 1_700_000_000_000).unwrap_err(),
            FamilyError::Crypto
        ));
    }

    #[test]
    fn rejects_legacy_v1_envelope() {
        let (mut env, seed) = sample_envelope();
        env.version = 1;
        let err = unseal_json_payload(&env, &seed, 1_700_000_000_000).unwrap_err();
        assert!(matches!(err, FamilyError::LegacyEnvelope));
    }

    #[test]
    fn envelope_carries_current_generation_in_header_and_aad() {
        let (env, _) = sample_envelope();
        assert_eq!(env.key_gen, bmxt_vault::FAMILY_KEY_GENERATION);
        assert!(envelope_aad(&env).starts_with("bmxt-env-v2\ng2\n"));
    }

    #[test]
    fn generation_is_judged_before_decrypting() {
        let (env, seed) = sample_envelope();
        let mut older = env.clone();
        older.key_gen = 1;
        assert!(matches!(
            unseal_json_payload(&older, "not-even-a-seed", 1_700_000_000_000).unwrap_err(),
            FamilyError::OlderGeneration { found: 1 }
        ));
        let mut newer = env.clone();
        newer.key_gen = 3;
        assert!(matches!(
            unseal_json_payload(&newer, &seed, 1_700_000_000_000).unwrap_err(),
            FamilyError::NewerGeneration { found: 3 }
        ));
        let missing: SealedEnvelope = {
            let mut value = serde_json::to_value(&env).expect("json");
            value.as_object_mut().expect("object").remove("keyGen");
            serde_json::from_value(value).expect("parse")
        };
        assert_eq!(missing.key_gen, 1);
        assert!(matches!(
            unseal_json_payload(&missing, &seed, 1_700_000_000_000).unwrap_err(),
            FamilyError::OlderGeneration { found: 1 }
        ));
    }

    #[test]
    fn expiry_parse_accepts_emitted_iso() {
        assert_eq!(
            chrono_parse_ms("2026-01-15T12:30:00.000Z"),
            Some(1_768_480_200_000)
        );
        assert_eq!(
            chrono_parse_ms("2026-01-15T12:30:00.5Z"),
            Some(1_768_480_200_500)
        );
        assert_eq!(
            chrono_parse_ms("2026-01-15T12:30:00Z"),
            Some(1_768_480_200_000)
        );
        assert_eq!(
            chrono_parse_ms(&ms_to_iso(1_700_000_000_123)),
            Some(1_700_000_000_123)
        );
    }

    #[test]
    fn expiry_parse_rejects_multibyte_fraction_without_panic() {
        // EN: Found by fuzz target `family_envelope` (byte slice inside a 4-byte char).
        assert_eq!(chrono_parse_ms("2026-01-15T12:30:00.\u{1F600}000Z"), None);
        assert_eq!(chrono_parse_ms("2026-01-15T12:30:00.1é9Z"), None);
        let (mut env, seed) = sample_envelope();
        env.expires_at = "2026-01-15T12:30:00.\u{1F600}000Z".into();
        assert!(is_envelope_expired(&env, 0));
        assert!(matches!(
            unseal_json_payload(&env, &seed, 0).unwrap_err(),
            FamilyError::Expired
        ));
    }

    #[test]
    fn expiry_parse_rejects_overflowing_values_without_panic() {
        assert_eq!(
            chrono_parse_ms("9223372036854775807-01-01T00:00:00.000Z"),
            None
        );
        assert_eq!(
            chrono_parse_ms("-9223372036854775808-01-01T00:00:00.000Z"),
            None
        );
        assert_eq!(
            chrono_parse_ms("2026-01-15T9223372036854775807:00:00.000Z"),
            None
        );
        assert_eq!(
            chrono_parse_ms("2026-01-15T00:9223372036854775807:00.000Z"),
            None
        );
        assert!(chrono_parse_ms("275760-12-31T00:00:00.000Z").is_some());
        assert_eq!(chrono_parse_ms("275761-01-01T00:00:00.000Z"), None);
    }
}
