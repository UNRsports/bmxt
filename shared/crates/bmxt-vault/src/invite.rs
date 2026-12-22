use std::fmt;

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::aead::{self, NONCE_BYTES};
use crate::b64;
use crate::error::VaultError;
use crate::generation::{require_current_generation, FAMILY_KEY_GENERATION};
use crate::kdf::{derive_keys, DeriveKeys, KdfSpec, VaultKeys};
use crate::vault_doc::FamilySecret;

pub const INVITE_V2_PREFIX: &str = "bmxt-inv2.";
pub const LEGACY_INVITE_PREFIX: &str = "bmxt1.";
const INVITE_ENVELOPE_VERSION: u32 = 2;
const MAX_INVITE_BYTES: usize = 4096;
const DEVICE_ID_MAX_BYTES: usize = 128;
/// EN: UTF-8 bytes; every name allowed by the earlier 128-character cap fits.
const DISPLAY_NAME_MAX_BYTES: usize = 384;

/// EN: Plain header of a `bmxt-inv2.` code (`keyGen` · `kdf` readable before decryption).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InviteEnvelope {
    pub v: u32,
    pub key_gen: u32,
    pub kdf: KdfSpec,
    pub nonce: String,
    pub ct: String,
}

/// EN: Decrypted invite body. `Debug` hides the seed.
#[derive(Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct InvitePlain {
    pub family_id: String,
    pub seed_b64: String,
    pub from_device_id: String,
    pub from_display_name: String,
}

impl fmt::Debug for InvitePlain {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "InvitePlain {{ family_id: {:?}, from_device_id: {:?}, from_display_name: {:?}, seed: redacted }}",
            self.family_id, self.from_device_id, self.from_display_name
        )
    }
}

impl Drop for InvitePlain {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        self.seed_b64.zeroize();
    }
}

fn is_bounded_label(value: &str, max_bytes: usize) -> bool {
    let len = value.len();
    len > 0 && len <= max_bytes && !value.chars().any(char::is_control)
}

impl InvitePlain {
    pub fn validate(&self) -> Result<(), VaultError> {
        FamilySecret::new(&self.family_id, &self.seed_b64)
            .map_err(|_| VaultError::InvalidInvite)?;
        if !is_bounded_label(&self.from_device_id, DEVICE_ID_MAX_BYTES) {
            return Err(VaultError::InvalidInvite);
        }
        if !is_bounded_label(&self.from_display_name, DISPLAY_NAME_MAX_BYTES) {
            return Err(VaultError::InvalidInvite);
        }
        Ok(())
    }

    pub fn family_secret(&self) -> Result<FamilySecret, VaultError> {
        FamilySecret::new(&self.family_id, &self.seed_b64)
    }
}

/// EN: Remove whitespace so terminal-wrapped pastes still parse.
pub fn compact_invite(raw: &str) -> String {
    raw.chars().filter(|c| !c.is_whitespace()).collect()
}

fn invite_aad(key_gen: u32, kdf: &KdfSpec) -> String {
    format!("bmxt-inv2|g{}|{}", key_gen, kdf.aad_fields())
}

/**
 * EN: Parse the plain header only (no KDF, no decryption). Errors tell the caller what to say:
 *     `LegacyInvite` (bmxt1.), `OlderGeneration` / `NewerGeneration`, or `InvalidInvite`.
 * JA: 平文ヘッダだけを読む（KDF も復号もしない）。エラーで案内の種類が分かる。
 */
pub fn inspect_invite(raw: &str) -> Result<InviteEnvelope, VaultError> {
    let compact = compact_invite(raw);
    if compact.starts_with(LEGACY_INVITE_PREFIX) {
        return Err(VaultError::LegacyInvite);
    }
    let Some(body) = compact.strip_prefix(INVITE_V2_PREFIX) else {
        return Err(VaultError::InvalidInvite);
    };
    if compact.len() > MAX_INVITE_BYTES {
        return Err(VaultError::InvalidInvite);
    }
    let bytes = b64::decode(body).ok_or(VaultError::InvalidInvite)?;
    let header: serde_json::Value =
        serde_json::from_slice(&bytes).map_err(|_| VaultError::InvalidInvite)?;
    // EN: Generation first, before the rest of the shape is trusted.
    let key_gen = header
        .get("keyGen")
        .and_then(serde_json::Value::as_u64)
        .and_then(|n| u32::try_from(n).ok())
        .ok_or(VaultError::InvalidInvite)?;
    require_current_generation(key_gen)?;
    let envelope: InviteEnvelope =
        serde_json::from_value(header).map_err(|_| VaultError::InvalidInvite)?;
    if envelope.v != INVITE_ENVELOPE_VERSION {
        return Err(VaultError::InvalidInvite);
    }
    envelope
        .kdf
        .validate()
        .map_err(|_| VaultError::InvalidInvite)?;
    if b64::decode_array::<NONCE_BYTES>(&envelope.nonce).is_none()
        || b64::decode(&envelope.ct).is_none()
    {
        return Err(VaultError::InvalidInvite);
    }
    Ok(envelope)
}

/**
 * EN: Seal an invite with the inviter's unlocked `invite` sub-key. The inviter vault's KDF spec
 *     (salt) goes into the header so the joiner derives the same key from the shared password.
 * JA: 発行側の解錠中 `invite` サブ鍵で招待を封印する。参加側が同じパスワードから同じ鍵を
 *     導出できるよう、発行側 vault の KDF 仕様（ソルト）をヘッダに入れる。
 */
pub fn seal_invite(
    keys: &VaultKeys,
    vault_kdf: &KdfSpec,
    plain: &InvitePlain,
    nonce: &[u8; NONCE_BYTES],
) -> Result<String, VaultError> {
    plain.validate()?;
    vault_kdf.validate()?;
    let aad = invite_aad(FAMILY_KEY_GENERATION, vault_kdf);
    let body = Zeroizing::new(serde_json::to_vec(plain).map_err(|_| VaultError::InvalidInvite)?);
    let ct = aead::seal(&keys.invite, nonce, &aad, &body)?;
    let envelope = InviteEnvelope {
        v: INVITE_ENVELOPE_VERSION,
        key_gen: FAMILY_KEY_GENERATION,
        kdf: vault_kdf.clone(),
        nonce: b64::encode(nonce),
        ct: b64::encode(&ct),
    };
    let json = serde_json::to_vec(&envelope).map_err(|_| VaultError::InvalidInvite)?;
    let code = format!("{INVITE_V2_PREFIX}{}", b64::encode(&json));
    if code.len() > MAX_INVITE_BYTES {
        return Err(VaultError::InvalidInvite);
    }
    Ok(code)
}

/// EN: Open with already-derived keys (tests / fuzz; no KDF cost).
pub fn open_invite_with_keys(keys: &VaultKeys, raw: &str) -> Result<InvitePlain, VaultError> {
    let envelope = inspect_invite(raw)?;
    open_envelope(keys, &envelope)
}

fn open_envelope(keys: &VaultKeys, envelope: &InviteEnvelope) -> Result<InvitePlain, VaultError> {
    let nonce =
        b64::decode_array::<NONCE_BYTES>(&envelope.nonce).ok_or(VaultError::InvalidInvite)?;
    let ct = b64::decode(&envelope.ct).ok_or(VaultError::InvalidInvite)?;
    let aad = invite_aad(envelope.key_gen, &envelope.kdf);
    let plain = aead::open(&keys.invite, &nonce, &aad, &ct)?;
    let parsed: InvitePlain =
        serde_json::from_slice(&plain).map_err(|_| VaultError::InvalidInvite)?;
    parsed.validate()?;
    Ok(parsed)
}

/**
 * EN: Joiner side: password → keys (with the invite's KDF spec) → decrypt. `Crypto` = wrong password.
 * JA: 参加側。パスワード → 鍵（招待の KDF 仕様で導出）→ 復号。`Crypto` はパスワード違い。
 */
pub fn open_invite(password: &str, raw: &str) -> Result<InvitePlain, VaultError> {
    open_invite_with(password, raw, derive_keys)
}

/// EN: `open_invite` with the key derivation passed in (see `DeriveKeys`).
pub fn open_invite_with(
    password: &str,
    raw: &str,
    derive: DeriveKeys,
) -> Result<InvitePlain, VaultError> {
    let envelope = inspect_invite(raw)?;
    let keys = derive(password, &envelope.kdf)?;
    open_envelope(&keys, &envelope)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kdf::SALT_BYTES;

    const PASSWORD: &str = "correct horse battery";

    fn kdf() -> KdfSpec {
        KdfSpec::with_default_params(&[4u8; SALT_BYTES])
    }

    fn plain() -> InvitePlain {
        InvitePlain {
            family_id: "ZmFtaWx5LWlkLTE2Ynl0ZSE".into(),
            seed_b64: b64::encode(&[6u8; 32]),
            from_device_id: "ZGV2aWNlLWFhYS1ieXRlcyE".into(),
            from_display_name: "terminal@sessAB".into(),
        }
    }

    fn sealed() -> String {
        let keys = derive_keys(PASSWORD, &kdf()).expect("keys");
        seal_invite(&keys, &kdf(), &plain(), &[2u8; NONCE_BYTES]).expect("seal")
    }

    #[test]
    fn round_trip_with_password() {
        let code = sealed();
        assert!(code.starts_with(INVITE_V2_PREFIX));
        let wrapped = format!("{}\n  {}", &code[..20], &code[20..]);
        let opened = open_invite(PASSWORD, &wrapped).expect("open");
        assert_eq!(opened, plain());
        assert_eq!(
            inspect_invite(&code).expect("inspect").key_gen,
            FAMILY_KEY_GENERATION
        );
    }

    #[test]
    fn wrong_password_fails() {
        assert_eq!(
            open_invite("wrong password!", &sealed()).unwrap_err(),
            VaultError::Crypto
        );
    }

    #[test]
    fn legacy_and_garbage_are_rejected_with_reason() {
        assert_eq!(
            inspect_invite("bmxt1.eyJ2ZXJzaW9uIjoxfQ").unwrap_err(),
            VaultError::LegacyInvite
        );
        assert_eq!(
            inspect_invite("hello").unwrap_err(),
            VaultError::InvalidInvite
        );
        assert_eq!(
            inspect_invite("bmxt-inv2.!!!").unwrap_err(),
            VaultError::InvalidInvite
        );
        let long = format!("{INVITE_V2_PREFIX}{}", "A".repeat(MAX_INVITE_BYTES));
        assert_eq!(
            inspect_invite(&long).unwrap_err(),
            VaultError::InvalidInvite
        );
    }

    fn reencode(mutate: impl FnOnce(&mut serde_json::Value)) -> String {
        let code = sealed();
        let body = code.strip_prefix(INVITE_V2_PREFIX).expect("prefix");
        let mut value: serde_json::Value =
            serde_json::from_slice(&b64::decode(body).expect("b64")).expect("json");
        mutate(&mut value);
        format!(
            "{INVITE_V2_PREFIX}{}",
            b64::encode(value.to_string().as_bytes())
        )
    }

    #[test]
    fn generation_is_judged_before_decrypting() {
        let older = reencode(|v| v["keyGen"] = serde_json::json!(1));
        assert_eq!(
            inspect_invite(&older).unwrap_err(),
            VaultError::OlderGeneration { found: 1 }
        );
        let newer = reencode(|v| v["keyGen"] = serde_json::json!(3));
        assert_eq!(
            inspect_invite(&newer).unwrap_err(),
            VaultError::NewerGeneration { found: 3 }
        );
    }

    #[test]
    fn tampered_kdf_fails_decryption() {
        let keys = derive_keys(PASSWORD, &kdf()).expect("keys");
        let swapped = reencode(|v| v["kdf"]["t"] = serde_json::json!(3));
        assert_eq!(
            open_invite_with_keys(&keys, &swapped).unwrap_err(),
            VaultError::Crypto
        );
        let weak = reencode(|v| v["kdf"]["mKib"] = serde_json::json!(8));
        assert_eq!(
            inspect_invite(&weak).unwrap_err(),
            VaultError::InvalidInvite
        );
    }

    #[test]
    fn debug_never_prints_the_seed() {
        let printed = format!("{:?}", plain());
        assert!(!printed.contains(&plain().seed_b64));
    }
}
