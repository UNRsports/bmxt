use std::fmt;

use argon2::{Algorithm, Argon2, Params, Version};
use hkdf::Hkdf;
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use zeroize::Zeroizing;

use crate::b64;
use crate::error::VaultError;
use crate::generation::hkdf_info;

pub const KDF_ALG_ARGON2ID: &str = "argon2id";
/// EN: OWASP Password Storage Cheat Sheet baseline for Argon2id (19 MiB, t=2, p=1).
pub const KDF_DEFAULT_M_KIB: u32 = 19_456;
pub const KDF_DEFAULT_T: u32 = 2;
pub const KDF_DEFAULT_P: u32 = 1;
/// EN: Accepted range. The lower bound is the default (never weaker); the upper bounds keep an
///     untrusted invite from asking for unbounded memory or time.
pub const KDF_MIN_M_KIB: u32 = KDF_DEFAULT_M_KIB;
pub const KDF_MAX_M_KIB: u32 = 131_072;
pub const KDF_MIN_T: u32 = 2;
pub const KDF_MAX_T: u32 = 10;
pub const KDF_MIN_P: u32 = 1;
pub const KDF_MAX_P: u32 = 4;
pub const SALT_BYTES: usize = 16;
pub const KEY_BYTES: usize = 32;

/**
 * EN: Password → sub-keys. Production always passes `derive_keys`; the seam exists so the vault
 *     operations can be tested and fuzzed without paying for Argon2id on every input.
 * JA: パスワード → サブ鍵。本番は常に `derive_keys`。Argon2id の費用なしで金庫の操作を
 *     テスト · fuzz できるよう、関数を差し替えられる形にしている。
 */
pub type DeriveKeys = fn(&str, &KdfSpec) -> Result<VaultKeys, VaultError>;

/**
 * EN: Stored KDF parameters (kept with the ciphertext so they can be raised later).
 * JA: 保存する KDF パラメータ（将来強化できるよう暗号文と一緒に保存する）。
 */
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct KdfSpec {
    pub alg: String,
    pub m_kib: u32,
    pub t: u32,
    pub p: u32,
    /// EN: base64url, 16 bytes.
    pub salt: String,
}

impl KdfSpec {
    pub fn with_default_params(salt: &[u8; SALT_BYTES]) -> Self {
        KdfSpec {
            alg: KDF_ALG_ARGON2ID.to_string(),
            m_kib: KDF_DEFAULT_M_KIB,
            t: KDF_DEFAULT_T,
            p: KDF_DEFAULT_P,
            salt: b64::encode(salt),
        }
    }

    /// EN: Check algorithm, ranges, and salt; returns the decoded salt.
    pub fn validate(&self) -> Result<[u8; SALT_BYTES], VaultError> {
        if self.alg != KDF_ALG_ARGON2ID {
            return Err(VaultError::InvalidKdf);
        }
        if self.m_kib < KDF_MIN_M_KIB || self.m_kib > KDF_MAX_M_KIB {
            return Err(VaultError::InvalidKdf);
        }
        if self.t < KDF_MIN_T || self.t > KDF_MAX_T {
            return Err(VaultError::InvalidKdf);
        }
        if self.p < KDF_MIN_P || self.p > KDF_MAX_P {
            return Err(VaultError::InvalidKdf);
        }
        b64::decode_array::<SALT_BYTES>(&self.salt).ok_or(VaultError::InvalidKdf)
    }

    /// EN: `argon2id|m|t|p|salt` — bound into every AAD so parameters cannot be swapped.
    pub fn aad_fields(&self) -> String {
        format!(
            "{}|{}|{}|{}|{}",
            self.alg, self.m_kib, self.t, self.p, self.salt
        )
    }
}

/**
 * EN: Sub-keys derived from the password (vault seal · grant MAC · invite seal).
 *     Wiped on drop; `Debug` never prints key bytes.
 * JA: パスワードから導出したサブ鍵（vault 封印 · 許可の MAC · 招待の封印）。破棄時に消去する。
 */
pub struct VaultKeys {
    pub vault: Zeroizing<[u8; KEY_BYTES]>,
    pub grants: Zeroizing<[u8; KEY_BYTES]>,
    pub invite: Zeroizing<[u8; KEY_BYTES]>,
}

impl fmt::Debug for VaultKeys {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "VaultKeys(redacted)")
    }
}

impl Clone for VaultKeys {
    fn clone(&self) -> Self {
        VaultKeys {
            vault: Zeroizing::new(*self.vault),
            grants: Zeroizing::new(*self.grants),
            invite: Zeroizing::new(*self.invite),
        }
    }
}

/// EN: Wire form of `VaultKeys` (base64url). Only for the session store / daemon stdin pipe.
#[derive(Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct VaultKeysWire {
    pub vault: String,
    pub grants: String,
    pub invite: String,
}

impl fmt::Debug for VaultKeysWire {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "VaultKeysWire(redacted)")
    }
}

impl Drop for VaultKeysWire {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        self.vault.zeroize();
        self.grants.zeroize();
        self.invite.zeroize();
    }
}

impl VaultKeys {
    pub fn to_wire(&self) -> VaultKeysWire {
        VaultKeysWire {
            vault: b64::encode(&self.vault[..]),
            grants: b64::encode(&self.grants[..]),
            invite: b64::encode(&self.invite[..]),
        }
    }

    pub fn from_wire(wire: &VaultKeysWire) -> Result<Self, VaultError> {
        let vault = b64::decode_array::<KEY_BYTES>(&wire.vault).ok_or(VaultError::InvalidKey)?;
        let grants = b64::decode_array::<KEY_BYTES>(&wire.grants).ok_or(VaultError::InvalidKey)?;
        let invite = b64::decode_array::<KEY_BYTES>(&wire.invite).ok_or(VaultError::InvalidKey)?;
        Ok(VaultKeys {
            vault: Zeroizing::new(vault),
            grants: Zeroizing::new(grants),
            invite: Zeroizing::new(invite),
        })
    }
}

fn expand_subkey(
    master: &[u8; KEY_BYTES],
    label: &str,
) -> Result<Zeroizing<[u8; KEY_BYTES]>, VaultError> {
    let hk = Hkdf::<Sha256>::new(None, &master[..]);
    let mut okm = Zeroizing::new([0u8; KEY_BYTES]);
    let info = hkdf_info(label);
    hk.expand(info.as_bytes(), &mut okm[..])
        .map_err(|_| VaultError::InvalidKey)?;
    Ok(okm)
}

/**
 * EN: Argon2id(password, salt) → master key → HKDF sub-keys `vault` / `grants` / `invite`.
 *     The master key itself never leaves this function.
 * JA: Argon2id(パスワード, ソルト) → マスター鍵 → HKDF でサブ鍵。マスター鍵は外に出さない。
 */
pub fn derive_keys(password: &str, spec: &KdfSpec) -> Result<VaultKeys, VaultError> {
    let salt = spec.validate()?;
    let params = Params::new(spec.m_kib, spec.t, spec.p, Some(KEY_BYTES))
        .map_err(|_| VaultError::InvalidKdf)?;
    let argon = Argon2::new(Algorithm::Argon2id, Version::V0x13, params);
    let mut master = Zeroizing::new([0u8; KEY_BYTES]);
    argon
        .hash_password_into(password.as_bytes(), &salt, &mut master[..])
        .map_err(|_| VaultError::InvalidKdf)?;
    Ok(VaultKeys {
        vault: expand_subkey(&master, "vault")?,
        grants: expand_subkey(&master, "grants")?,
        invite: expand_subkey(&master, "invite")?,
    })
}

/**
 * EN: Test-only stand-in for `derive_keys`: same validation and sub-key expansion, but the master
 *     key is SHA-256(password ‖ salt). Never compiled into the extension or the CLI.
 * JA: テスト専用の `derive_keys` の代わり。検査とサブ鍵の展開は同じで、マスター鍵だけ
 *     SHA-256(パスワード ‖ ソルト)。拡張にも CLI にも入らない。
 */
#[cfg(any(test, feature = "insecure-test-kdf"))]
pub fn insecure_test_derive_keys(password: &str, spec: &KdfSpec) -> Result<VaultKeys, VaultError> {
    use sha2::Digest;
    let salt = spec.validate()?;
    let mut hasher = Sha256::new();
    hasher.update(password.as_bytes());
    hasher.update(salt);
    let mut master = Zeroizing::new([0u8; KEY_BYTES]);
    master.copy_from_slice(&hasher.finalize());
    Ok(VaultKeys {
        vault: expand_subkey(&master, "vault")?,
        grants: expand_subkey(&master, "grants")?,
        invite: expand_subkey(&master, "invite")?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn spec() -> KdfSpec {
        KdfSpec::with_default_params(&[7u8; SALT_BYTES])
    }

    #[test]
    fn validates_ranges_and_salt() {
        assert!(spec().validate().is_ok());
        let mut weak = spec();
        weak.m_kib = 1024;
        assert_eq!(weak.validate(), Err(VaultError::InvalidKdf));
        let mut huge = spec();
        huge.m_kib = KDF_MAX_M_KIB + 1;
        assert_eq!(huge.validate(), Err(VaultError::InvalidKdf));
        let mut one_pass = spec();
        one_pass.t = 1;
        assert_eq!(one_pass.validate(), Err(VaultError::InvalidKdf));
        let mut lanes = spec();
        lanes.p = 0;
        assert_eq!(lanes.validate(), Err(VaultError::InvalidKdf));
        let mut alg = spec();
        alg.alg = "argon2i".into();
        assert_eq!(alg.validate(), Err(VaultError::InvalidKdf));
        let mut salt = spec();
        salt.salt = "AAAA".into();
        assert_eq!(salt.validate(), Err(VaultError::InvalidKdf));
    }

    #[test]
    fn derivation_is_deterministic_and_password_bound() {
        let a = derive_keys("correct horse battery", &spec()).expect("derive");
        let b = derive_keys("correct horse battery", &spec()).expect("derive");
        let c = derive_keys("correct horse batterz", &spec()).expect("derive");
        assert_eq!(*a.vault, *b.vault);
        assert_ne!(*a.vault, *c.vault);
        assert_ne!(*a.vault, *a.grants);
        assert_ne!(*a.grants, *a.invite);
    }

    #[test]
    fn keys_round_trip_through_wire_and_debug_is_redacted() {
        let keys = derive_keys("correct horse battery", &spec()).expect("derive");
        let wire = keys.to_wire();
        let back = VaultKeys::from_wire(&wire).expect("from wire");
        assert_eq!(*back.invite, *keys.invite);
        assert_eq!(format!("{keys:?}"), "VaultKeys(redacted)");
        assert_eq!(format!("{wire:?}"), "VaultKeysWire(redacted)");
        let bad = VaultKeysWire {
            vault: "AA".into(),
            grants: wire.grants.clone(),
            invite: wire.invite.clone(),
        };
        assert!(VaultKeys::from_wire(&bad).is_err());
    }
}
