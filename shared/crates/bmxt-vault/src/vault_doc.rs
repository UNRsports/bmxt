use std::fmt;

use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::aead::{self, NONCE_BYTES};
use crate::b64;
use crate::error::VaultError;
use crate::generation::{require_current_generation, FAMILY_KEY_GENERATION};
use crate::kdf::{derive_keys, DeriveKeys, KdfSpec, VaultKeys, SALT_BYTES};

pub const VAULT_DOC_VERSION: u32 = 1;
pub const SEED_BYTES: usize = 32;
const FAMILY_ID_MIN_CHARS: usize = 8;
const FAMILY_ID_MAX_CHARS: usize = 128;

/**
 * EN: Stored vault: plain header (`keyGen` · `familyId` · `kdf`) + AES-256-GCM sealed Family seed.
 *     The header is bound as AAD, so editing any header field makes decryption fail.
 *     With no Family yet, the sealed payload is empty (the tag still verifies the password).
 * JA: 保存する vault。平文ヘッダ（`keyGen` · `familyId` · `kdf`）+ AES-256-GCM で封印した seed。
 *     ヘッダは AAD に結び付けるため、どの項目を書き換えても復号に失敗する。
 */
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultDoc {
    pub v: u32,
    pub key_gen: u32,
    pub family_id: Option<String>,
    pub kdf: KdfSpec,
    pub nonce: String,
    pub ct: String,
}

/**
 * EN: Decrypted Family membership (id + seed). The seed is wiped on drop and never `Debug`-printed.
 * JA: 復号した Family の所属（id + seed）。seed は破棄時に消去し、`Debug` に出さない。
 */
#[derive(Clone)]
pub struct FamilySecret {
    pub family_id: String,
    pub seed_b64: Zeroizing<String>,
}

impl fmt::Debug for FamilySecret {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(
            f,
            "FamilySecret {{ family_id: {:?}, seed: redacted }}",
            self.family_id
        )
    }
}

impl FamilySecret {
    pub fn new(family_id: &str, seed_b64: &str) -> Result<Self, VaultError> {
        if !is_well_formed_family_id(family_id) {
            return Err(VaultError::InvalidFamily);
        }
        let seed = Zeroizing::new(b64::decode(seed_b64).ok_or(VaultError::InvalidFamily)?);
        if seed.len() != SEED_BYTES {
            return Err(VaultError::InvalidFamily);
        }
        Ok(FamilySecret {
            family_id: family_id.to_string(),
            seed_b64: Zeroizing::new(seed_b64.to_string()),
        })
    }
}

/// EN: Family ids are base64url (16 random bytes today); bounded so AAD stays unambiguous.
pub fn is_well_formed_family_id(value: &str) -> bool {
    let len = value.chars().count();
    if len < FAMILY_ID_MIN_CHARS || len > FAMILY_ID_MAX_CHARS {
        return false;
    }
    value
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
}

fn vault_aad(key_gen: u32, family_id: Option<&str>, kdf: &KdfSpec) -> String {
    format!(
        "bmxt-vault|g{}|{}|{}",
        key_gen,
        family_id.unwrap_or(""),
        kdf.aad_fields()
    )
}

fn seal_with_keys(
    keys: &VaultKeys,
    kdf: &KdfSpec,
    family: Option<&FamilySecret>,
    nonce: &[u8; NONCE_BYTES],
) -> Result<VaultDoc, VaultError> {
    kdf.validate()?;
    let family_id = family.map(|f| f.family_id.as_str());
    let plain: Zeroizing<Vec<u8>> = match family {
        Some(f) => Zeroizing::new(b64::decode(&f.seed_b64).ok_or(VaultError::InvalidFamily)?),
        None => Zeroizing::new(Vec::new()),
    };
    if family.is_some() && plain.len() != SEED_BYTES {
        return Err(VaultError::InvalidFamily);
    }
    let aad = vault_aad(FAMILY_KEY_GENERATION, family_id, kdf);
    let ct = aead::seal(&keys.vault, nonce, &aad, &plain)?;
    Ok(VaultDoc {
        v: VAULT_DOC_VERSION,
        key_gen: FAMILY_KEY_GENERATION,
        family_id: family_id.map(str::to_string),
        kdf: kdf.clone(),
        nonce: b64::encode(nonce),
        ct: b64::encode(&ct),
    })
}

/**
 * EN: New vault from a new password (fresh salt + nonce supplied by the caller's CSPRNG).
 * JA: 新しいパスワードから vault を作る（ソルトとノンスは呼び出し側の CSPRNG から渡す）。
 */
pub fn create_vault(
    password: &str,
    family: Option<&FamilySecret>,
    salt: &[u8; SALT_BYTES],
    nonce: &[u8; NONCE_BYTES],
) -> Result<(VaultDoc, VaultKeys), VaultError> {
    create_vault_with(password, family, salt, nonce, derive_keys)
}

/// EN: `create_vault` with the key derivation passed in (see `DeriveKeys`).
pub fn create_vault_with(
    password: &str,
    family: Option<&FamilySecret>,
    salt: &[u8; SALT_BYTES],
    nonce: &[u8; NONCE_BYTES],
    derive: DeriveKeys,
) -> Result<(VaultDoc, VaultKeys), VaultError> {
    crate::password::validate_new_password(password).map_err(VaultError::Password)?;
    let kdf = KdfSpec::with_default_params(salt);
    let keys = derive(password, &kdf)?;
    let doc = seal_with_keys(&keys, &kdf, family, nonce)?;
    Ok((doc, keys))
}

/**
 * EN: Re-seal while unlocked (Family created / joined / left) — same password and salt, new nonce.
 * JA: 解錠中の再封印（Family の作成 · 参加 · 離脱）。パスワードとソルトはそのまま、ノンスは新規。
 */
pub fn reseal_vault(
    keys: &VaultKeys,
    current: &VaultDoc,
    family: Option<&FamilySecret>,
    nonce: &[u8; NONCE_BYTES],
) -> Result<VaultDoc, VaultError> {
    check_doc_header(current)?;
    // EN: Prove the keys belong to this document before replacing its contents.
    open_vault_with_keys(keys, current)?;
    seal_with_keys(keys, &current.kdf, family, nonce)
}

/// EN: Header checks that run before any key derivation (generation first).
pub fn check_doc_header(doc: &VaultDoc) -> Result<(), VaultError> {
    require_current_generation(doc.key_gen)?;
    if doc.v != VAULT_DOC_VERSION {
        return Err(VaultError::InvalidDocument);
    }
    if let Some(family_id) = doc.family_id.as_deref() {
        if !is_well_formed_family_id(family_id) {
            return Err(VaultError::InvalidDocument);
        }
    }
    doc.kdf.validate()?;
    if b64::decode_array::<NONCE_BYTES>(&doc.nonce).is_none() || b64::decode(&doc.ct).is_none() {
        return Err(VaultError::InvalidDocument);
    }
    Ok(())
}

/**
 * EN: Decrypt with already-derived keys. Success proves the keys (and so the password) match.
 * JA: 導出済みの鍵で復号する。成功すれば鍵（つまりパスワード）が一致している。
 */
pub fn open_vault_with_keys(
    keys: &VaultKeys,
    doc: &VaultDoc,
) -> Result<Option<FamilySecret>, VaultError> {
    check_doc_header(doc)?;
    let nonce = b64::decode_array::<NONCE_BYTES>(&doc.nonce).ok_or(VaultError::InvalidDocument)?;
    let ct = b64::decode(&doc.ct).ok_or(VaultError::InvalidDocument)?;
    let aad = vault_aad(doc.key_gen, doc.family_id.as_deref(), &doc.kdf);
    let plain = aead::open(&keys.vault, &nonce, &aad, &ct)?;
    match doc.family_id.as_deref() {
        None => {
            if !plain.is_empty() {
                return Err(VaultError::InvalidDocument);
            }
            Ok(None)
        }
        Some(family_id) => {
            if plain.len() != SEED_BYTES {
                return Err(VaultError::InvalidDocument);
            }
            Ok(Some(FamilySecret {
                family_id: family_id.to_string(),
                seed_b64: Zeroizing::new(b64::encode(&plain)),
            }))
        }
    }
}

/**
 * EN: Unlock with the password. `Crypto` = wrong password or tampered document.
 * JA: パスワードで解錠する。`Crypto` はパスワード違いか改ざん。
 */
pub fn open_vault(
    password: &str,
    doc: &VaultDoc,
) -> Result<(VaultKeys, Option<FamilySecret>), VaultError> {
    open_vault_with(password, doc, derive_keys)
}

/// EN: `open_vault` with the key derivation passed in (see `DeriveKeys`).
pub fn open_vault_with(
    password: &str,
    doc: &VaultDoc,
    derive: DeriveKeys,
) -> Result<(VaultKeys, Option<FamilySecret>), VaultError> {
    check_doc_header(doc)?;
    let keys = derive(password, &doc.kdf)?;
    let family = open_vault_with_keys(&keys, doc)?;
    Ok((keys, family))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::kdf::KDF_DEFAULT_M_KIB;

    const PASSWORD: &str = "correct horse battery";
    const SALT: [u8; SALT_BYTES] = [3u8; SALT_BYTES];
    const NONCE: [u8; NONCE_BYTES] = [9u8; NONCE_BYTES];

    fn family() -> FamilySecret {
        FamilySecret::new("ZmFtaWx5LWlkLTE2Ynl0ZSE", &b64::encode(&[5u8; SEED_BYTES]))
            .expect("family")
    }

    #[test]
    fn round_trip_with_and_without_family() {
        let (doc, keys) = create_vault(PASSWORD, Some(&family()), &SALT, &NONCE).expect("create");
        assert_eq!(doc.key_gen, FAMILY_KEY_GENERATION);
        assert_eq!(doc.kdf.m_kib, KDF_DEFAULT_M_KIB);
        let (opened_keys, opened) = open_vault(PASSWORD, &doc).expect("open");
        assert_eq!(*opened_keys.vault, *keys.vault);
        let opened = opened.expect("family");
        assert_eq!(opened.family_id, family().family_id);
        assert_eq!(*opened.seed_b64, *family().seed_b64);

        let (empty, _) = create_vault(PASSWORD, None, &SALT, &NONCE).expect("create empty");
        let (_, none) = open_vault(PASSWORD, &empty).expect("open empty");
        assert!(none.is_none());
    }

    #[test]
    fn wrong_password_fails() {
        let (doc, _) = create_vault(PASSWORD, Some(&family()), &SALT, &NONCE).expect("create");
        assert_eq!(
            open_vault("correct horse batterz", &doc).unwrap_err(),
            VaultError::Crypto
        );
        let (empty, _) = create_vault(PASSWORD, None, &SALT, &NONCE).expect("create");
        assert_eq!(
            open_vault("wrong password!", &empty).unwrap_err(),
            VaultError::Crypto
        );
    }

    #[test]
    fn tampered_header_or_ciphertext_fails() {
        let (doc, keys) = create_vault(PASSWORD, Some(&family()), &SALT, &NONCE).expect("create");
        let mut other_family = doc.clone();
        other_family.family_id = Some("b3RoZXItZmFtaWx5LWlk".into());
        assert_eq!(
            open_vault_with_keys(&keys, &other_family).unwrap_err(),
            VaultError::Crypto
        );

        let mut dropped_family = doc.clone();
        dropped_family.family_id = None;
        assert_eq!(
            open_vault_with_keys(&keys, &dropped_family).unwrap_err(),
            VaultError::Crypto
        );

        let mut kdf = doc.clone();
        kdf.kdf.t = 3;
        assert_eq!(
            open_vault_with_keys(&keys, &kdf).unwrap_err(),
            VaultError::Crypto
        );

        let mut ct = doc.clone();
        let mut bytes = b64::decode(&ct.ct).expect("ct");
        bytes[0] ^= 1;
        ct.ct = b64::encode(&bytes);
        assert_eq!(
            open_vault_with_keys(&keys, &ct).unwrap_err(),
            VaultError::Crypto
        );
    }

    #[test]
    fn generation_is_checked_before_decrypting() {
        let (doc, keys) = create_vault(PASSWORD, Some(&family()), &SALT, &NONCE).expect("create");
        let mut older = doc.clone();
        older.key_gen = 1;
        assert_eq!(
            open_vault_with_keys(&keys, &older).unwrap_err(),
            VaultError::OlderGeneration { found: 1 }
        );
        let mut newer = doc.clone();
        newer.key_gen = FAMILY_KEY_GENERATION + 1;
        assert_eq!(
            open_vault("wrong anyway!!", &newer).unwrap_err(),
            VaultError::NewerGeneration {
                found: FAMILY_KEY_GENERATION + 1
            }
        );
    }

    #[test]
    fn reseal_requires_matching_keys() {
        let (empty, keys) = create_vault(PASSWORD, None, &SALT, &NONCE).expect("create");
        let next =
            reseal_vault(&keys, &empty, Some(&family()), &[1u8; NONCE_BYTES]).expect("reseal");
        assert_eq!(next.kdf, empty.kdf);
        let (_, opened) = open_vault(PASSWORD, &next).expect("open");
        assert!(opened.is_some());

        let (_, other_keys) =
            create_vault("another password", None, &SALT, &NONCE).expect("create");
        assert_eq!(
            reseal_vault(&other_keys, &empty, None, &NONCE).unwrap_err(),
            VaultError::Crypto
        );
    }

    #[test]
    fn create_rejects_weak_password_and_bad_family() {
        assert!(matches!(
            create_vault("short", None, &SALT, &NONCE).unwrap_err(),
            VaultError::Password(_)
        ));
        assert_eq!(
            FamilySecret::new("bad id!", "AA").unwrap_err(),
            VaultError::InvalidFamily
        );
        assert_eq!(
            FamilySecret::new("ZmFtaWx5LWlkLTE2Ynl0ZSE", "AAAA").unwrap_err(),
            VaultError::InvalidFamily
        );
    }

    #[test]
    fn debug_never_prints_the_seed() {
        let printed = format!("{:?}", family());
        assert!(!printed.contains(family().seed_b64.as_str()));
    }
}
