//! EN: BMXt password vault (todo §36). Pure and I/O-free: randomness is passed in by callers so the
//!     same code runs natively (CLI) and in WASM (extension). No `unsafe`.
//!     - key generation `keyGen` (judged before any decryption)
//!     - Argon2id → HKDF sub-keys `vault` / `grants` / `invite`
//!     - AES-256-GCM sealed Family seed (`VaultDoc`) and `bmxt-inv2.` invites
//!     - grant MAC (HMAC-SHA256, constant-time verify) and the sudo-style approval session
//! JA: BMXt のパスワード vault（todo §36）。I/O なしの純粋ロジック。乱数は呼び出し側から受け取り、
//!     同じコードを CLI（ネイティブ）と拡張（WASM）で使う。`unsafe` なし。
#![forbid(unsafe_code)]

mod aead;
mod b64;
mod error;
mod generation;
mod invite;
pub mod json_api;
mod kdf;
mod mac;
mod password;
mod vault_doc;

pub mod approval;
pub mod clock;
pub mod ops;
pub mod password_dialogue;
pub mod storage_state;

#[cfg(test)]
mod ops_tests;

pub use aead::NONCE_BYTES;
pub use error::VaultError;
pub use generation::{
    compare_generation, hkdf_info, key_generation_of, require_current_generation, GenerationCmp,
    FAMILY_KEY_GENERATION, LEGACY_KEY_GENERATION,
};
pub use invite::{
    compact_invite, inspect_invite, open_invite, open_invite_with_keys, seal_invite,
    InviteEnvelope, InvitePlain, INVITE_V2_PREFIX, LEGACY_INVITE_PREFIX,
};
#[cfg(any(test, feature = "insecure-test-kdf"))]
pub use kdf::insecure_test_derive_keys;
pub use kdf::{
    derive_keys, DeriveKeys, KdfSpec, VaultKeys, VaultKeysWire, KDF_ALG_ARGON2ID,
    KDF_DEFAULT_M_KIB, KDF_DEFAULT_P, KDF_DEFAULT_T, KEY_BYTES, SALT_BYTES,
};
pub use mac::{
    canonical_peer_grants, canonical_roster, canonical_window_grants, grants_mac, verify_grants_mac,
    GrantScope, PeerGrantFlags,
};
pub use password::{validate_new_password, PasswordIssue, PASSWORD_MAX_CHARS, PASSWORD_MIN_CHARS};
pub use vault_doc::{
    check_doc_header, create_vault, is_well_formed_family_id, open_vault, open_vault_with_keys,
    reseal_vault, FamilySecret, VaultDoc, SEED_BYTES, VAULT_DOC_VERSION,
};
