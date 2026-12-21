//! EN: `bmxt setup` claim protocol — time-limited claim token, ECDH P-256, 6-digit SAS, sealed result.
//!     Must match `shared/lib/features/sync/setup/setup-claim-crypto.ts` (vectors in `setup-claim-vector.json`).
//! JA: `bmxt setup` の引き換えプロトコル。時限の引き換え券・ECDH P-256・6 桁 SAS・暗号化した結果。
//!     `setup-claim-crypto.ts` と一致させる（ベクトルは `setup-claim-vector.json`）。

use aes_gcm::aead::{Aead, KeyInit, Payload};
use aes_gcm::{Aes256Gcm, Nonce};
use hkdf::Hkdf;
use p256::ecdh::EphemeralSecret;
use p256::elliptic_curve::sec1::ToEncodedPoint;
use p256::PublicKey;
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::b64::{base64url_to_bytes, bytes_to_base64url};
use crate::seal::FamilyError;

/// EN: Claim token lifetime (5 minutes).
pub const SETUP_CLAIM_TTL_MS: i64 = 5 * 60 * 1000;
/// EN: Setup session (settings auto-accept window) lifetime (10 minutes).
pub const SETUP_SESSION_TTL_MS: i64 = 10 * 60 * 1000;

const CLAIM_TOKEN_BYTES: usize = 32;
/// EN: base64url (no padding) length of 32 bytes.
const CLAIM_TOKEN_LEN: usize = 43;
/// EN: SEC1 uncompressed P-256 point (0x04 || X || Y) — WebCrypto `exportKey("raw")` format.
const P256_UNCOMPRESSED_LEN: usize = 65;
const IV_BYTES: usize = 12;
const SESSION_ID_BYTES: usize = 16;

const TRANSCRIPT_TAG: &[u8] = b"bmxt-setup-claim-v1";
const SAS_INFO: &[u8] = b"bmxt-setup-sas-v1";
const KEY_INFO: &[u8] = b"bmxt-setup-key-v1";
const RESULT_AAD_TAG: &str = "bmxt-setup-result-v1";

/**
 * EN: New random claim token (32 bytes, base64url). Lives only in daemon memory.
 * JA: 新しい引き換え券（32 バイト・base64url）。daemon のメモリにだけ置く。
 */
pub fn generate_setup_claim_token() -> String {
    let mut bytes = [0u8; CLAIM_TOKEN_BYTES];
    OsRng.fill_bytes(&mut bytes);
    bytes_to_base64url(&bytes)
}

/**
 * EN: Random opaque id (setup session id / claim id), 16 bytes base64url.
 * JA: ランダムな不透明 ID（セットアップセッション ID・claim ID）。16 バイト base64url。
 */
pub fn generate_setup_opaque_id() -> String {
    let mut bytes = [0u8; SESSION_ID_BYTES];
    OsRng.fill_bytes(&mut bytes);
    bytes_to_base64url(&bytes)
}

pub fn is_well_formed_claim_token(raw: &str) -> bool {
    if raw.len() != CLAIM_TOKEN_LEN {
        return false;
    }
    match base64url_to_bytes(raw) {
        Some(bytes) => bytes.len() == CLAIM_TOKEN_BYTES,
        None => false,
    }
}

pub fn is_well_formed_opaque_id(raw: &str) -> bool {
    match base64url_to_bytes(raw) {
        Some(bytes) => bytes.len() == SESSION_ID_BYTES,
        None => false,
    }
}

/**
 * EN: SHA-256 of the claim token (daemon keeps only this digest for comparison).
 * JA: 引き換え券の SHA-256（daemon は照合用にこのダイジェストだけを保持する）。
 */
pub fn claim_token_digest(token: &str) -> [u8; 32] {
    let digest = Sha256::digest(token.as_bytes());
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

/**
 * EN: Constant-time comparison of a presented token against the stored digest.
 * JA: 提示された券と保存済みダイジェストを定数時間で比較する。
 */
pub fn claim_token_matches(expected_digest: &[u8; 32], presented: &str) -> bool {
    if !is_well_formed_claim_token(presented) {
        return false;
    }
    let presented_digest = claim_token_digest(presented);
    bool::from(expected_digest.ct_eq(&presented_digest))
}

/// EN: Derived per-claim secrets (SAS shown to the user, AES key for the result).
pub struct SetupKeys {
    pub sas: String,
    key: [u8; 32],
}

/// EN: Daemon-side ephemeral ECDH key pair for one claim.
pub struct SetupEphemeral {
    secret: EphemeralSecret,
    public_b64: String,
}

impl SetupEphemeral {
    pub fn generate() -> Self {
        let secret = EphemeralSecret::random(&mut OsRng);
        let public = secret.public_key();
        let encoded = public.to_encoded_point(false);
        Self {
            secret,
            public_b64: bytes_to_base64url(encoded.as_bytes()),
        }
    }

    pub fn public_b64(&self) -> &str {
        &self.public_b64
    }

    /**
     * EN: ECDH with the extension's public key, then derive SAS + result key over the transcript.
     * JA: 拡張の公開鍵と ECDH し、記録（transcript）に対して SAS と結果鍵を導出する。
     */
    pub fn derive(
        &self,
        token_digest: &[u8; 32],
        ext_pub_b64: &str,
    ) -> Result<SetupKeys, FamilyError> {
        let ext_pub_bytes = decode_p256_public(ext_pub_b64)?;
        let ext_public =
            PublicKey::from_sec1_bytes(&ext_pub_bytes).map_err(|_| FamilyError::InvalidEnvelope)?;
        let shared = self.secret.diffie_hellman(&ext_public);
        let daemon_pub_bytes =
            base64url_to_bytes(&self.public_b64).ok_or(FamilyError::InvalidEnvelope)?;
        derive_setup_keys_from_shared(
            &shared.raw_secret_bytes()[..],
            token_digest,
            &ext_pub_bytes,
            &daemon_pub_bytes,
        )
    }
}

fn decode_p256_public(raw_b64: &str) -> Result<Vec<u8>, FamilyError> {
    let bytes = base64url_to_bytes(raw_b64).ok_or(FamilyError::InvalidEnvelope)?;
    if bytes.len() != P256_UNCOMPRESSED_LEN || bytes[0] != 0x04 {
        return Err(FamilyError::InvalidEnvelope);
    }
    Ok(bytes)
}

/**
 * EN: Transcript hash = SHA-256(tag || 0x00 || tokenDigest || extPub || daemonPub).
 * JA: 記録ハッシュ = SHA-256(タグ || 0x00 || 券ダイジェスト || 拡張公開鍵 || daemon 公開鍵)。
 */
pub fn setup_transcript_hash(
    token_digest: &[u8; 32],
    ext_pub: &[u8],
    daemon_pub: &[u8],
) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(TRANSCRIPT_TAG);
    hasher.update([0u8]);
    hasher.update(token_digest);
    hasher.update(ext_pub);
    hasher.update(daemon_pub);
    let digest = hasher.finalize();
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}

/**
 * EN: HKDF-SHA256(salt = transcript, ikm = ECDH x-coordinate) → SAS (4 bytes → 6 digits) + 32-byte key.
 * JA: HKDF-SHA256（salt = 記録、ikm = ECDH の x 座標）から SAS（4 バイト → 6 桁）と 32 バイト鍵を導出する。
 */
pub fn derive_setup_keys_from_shared(
    shared_x: &[u8],
    token_digest: &[u8; 32],
    ext_pub: &[u8],
    daemon_pub: &[u8],
) -> Result<SetupKeys, FamilyError> {
    let transcript = setup_transcript_hash(token_digest, ext_pub, daemon_pub);
    let hk = Hkdf::<Sha256>::new(Some(&transcript), shared_x);
    let mut sas_bytes = [0u8; 4];
    hk.expand(SAS_INFO, &mut sas_bytes)
        .map_err(|_| FamilyError::Crypto)?;
    let mut key = [0u8; 32];
    hk.expand(KEY_INFO, &mut key)
        .map_err(|_| FamilyError::Crypto)?;
    let sas_number = u32::from_be_bytes(sas_bytes) % 1_000_000;
    Ok(SetupKeys {
        sas: format!("{sas_number:06}"),
        key,
    })
}

/// EN: AES-GCM sealed claim result (sent to the extension after terminal SAS approval).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupSealedResult {
    pub iv_b64: String,
    pub ciphertext_b64: String,
}

/// EN: Plaintext delivered to the extension (Family secret + setup session).
///     `keyGen` lets the extension refuse a seed of another key generation before storing it.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupClaimResultPlain {
    pub v: u32,
    #[serde(default = "crate::seal::legacy_key_gen")]
    pub key_gen: u32,
    pub family_id: String,
    pub seed_b64: String,
    pub from_device_id: String,
    pub from_display_name: String,
    pub setup_session_id: String,
    pub session_expires_at_ms: i64,
    pub cli_version: String,
    pub features: Vec<String>,
}

fn result_aad(claim_id: &str) -> String {
    format!("{RESULT_AAD_TAG}\n{claim_id}")
}

impl SetupKeys {
    pub fn seal_result(
        &self,
        claim_id: &str,
        plain: &SetupClaimResultPlain,
    ) -> Result<SetupSealedResult, FamilyError> {
        let cipher = Aes256Gcm::new_from_slice(&self.key).map_err(|_| FamilyError::Crypto)?;
        let mut iv = [0u8; IV_BYTES];
        OsRng.fill_bytes(&mut iv);
        let body = serde_json::to_vec(plain)?;
        let aad = result_aad(claim_id);
        let ciphertext = cipher
            .encrypt(
                &Nonce::from(iv),
                Payload {
                    msg: body.as_ref(),
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| FamilyError::Crypto)?;
        Ok(SetupSealedResult {
            iv_b64: bytes_to_base64url(&iv),
            ciphertext_b64: bytes_to_base64url(&ciphertext),
        })
    }

    pub fn open_result(
        &self,
        claim_id: &str,
        sealed: &SetupSealedResult,
    ) -> Result<Value, FamilyError> {
        let cipher = Aes256Gcm::new_from_slice(&self.key).map_err(|_| FamilyError::Crypto)?;
        let iv = base64url_to_bytes(&sealed.iv_b64).ok_or(FamilyError::InvalidEnvelope)?;
        let iv: [u8; IV_BYTES] = match iv.as_slice().try_into() {
            Ok(bytes) => bytes,
            Err(_) => return Err(FamilyError::InvalidEnvelope),
        };
        let ciphertext =
            base64url_to_bytes(&sealed.ciphertext_b64).ok_or(FamilyError::InvalidEnvelope)?;
        let aad = result_aad(claim_id);
        let plain = cipher
            .decrypt(
                &Nonce::from(iv),
                Payload {
                    msg: ciphertext.as_ref(),
                    aad: aad.as_bytes(),
                },
            )
            .map_err(|_| FamilyError::Crypto)?;
        Ok(serde_json::from_slice(&plain)?)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use p256::SecretKey;

    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct Vector {
        token: String,
        token_digest_hex: String,
        ext_private_hex: String,
        ext_public_b64: String,
        daemon_private_hex: String,
        daemon_public_b64: String,
        shared_x_hex: String,
        transcript_hex: String,
        sas: String,
    }

    fn hex(bytes: &[u8]) -> String {
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    }

    fn unhex(raw: &str) -> Vec<u8> {
        (0..raw.len())
            .step_by(2)
            .map(|i| u8::from_str_radix(&raw[i..i + 2], 16).expect("hex"))
            .collect()
    }

    #[test]
    fn matches_committed_cross_language_vector() {
        let raw = include_str!("../tests/fixtures/setup-claim-vector.json");
        let v: Vector = serde_json::from_str(raw).expect("vector");
        let digest = claim_token_digest(&v.token);
        assert_eq!(hex(&digest), v.token_digest_hex);

        let daemon_secret =
            SecretKey::from_slice(&unhex(&v.daemon_private_hex)).expect("daemon key");
        let ext_secret = SecretKey::from_slice(&unhex(&v.ext_private_hex)).expect("ext key");
        let ext_pub_bytes = base64url_to_bytes(&v.ext_public_b64).expect("ext pub");
        let daemon_pub_bytes = base64url_to_bytes(&v.daemon_public_b64).expect("daemon pub");
        assert_eq!(
            ext_secret.public_key().to_encoded_point(false).as_bytes(),
            ext_pub_bytes.as_slice()
        );
        assert_eq!(
            daemon_secret
                .public_key()
                .to_encoded_point(false)
                .as_bytes(),
            daemon_pub_bytes.as_slice()
        );

        let ext_public = PublicKey::from_sec1_bytes(&ext_pub_bytes).expect("parse ext pub");
        let shared =
            p256::ecdh::diffie_hellman(daemon_secret.to_nonzero_scalar(), ext_public.as_affine());
        assert_eq!(hex(&shared.raw_secret_bytes()[..]), v.shared_x_hex);

        let transcript = setup_transcript_hash(&digest, &ext_pub_bytes, &daemon_pub_bytes);
        assert_eq!(hex(&transcript), v.transcript_hex);

        let keys = derive_setup_keys_from_shared(
            &shared.raw_secret_bytes()[..],
            &digest,
            &ext_pub_bytes,
            &daemon_pub_bytes,
        )
        .expect("derive");
        assert_eq!(keys.sas, v.sas);
    }

    #[test]
    fn token_matching_is_exact() {
        let token = generate_setup_claim_token();
        assert!(is_well_formed_claim_token(&token));
        let digest = claim_token_digest(&token);
        assert!(claim_token_matches(&digest, &token));
        let other = generate_setup_claim_token();
        assert!(!claim_token_matches(&digest, &other));
        assert!(!claim_token_matches(&digest, "short"));
    }

    #[test]
    fn ephemeral_roundtrip_and_aad_binding() {
        let token = generate_setup_claim_token();
        let digest = claim_token_digest(&token);
        let daemon = SetupEphemeral::generate();
        let ext = SetupEphemeral::generate();
        let daemon_keys = daemon
            .derive(&digest, ext.public_b64())
            .expect("daemon derive");
        let ext_pub = base64url_to_bytes(ext.public_b64()).expect("ext pub");
        let daemon_pub = base64url_to_bytes(daemon.public_b64()).expect("daemon pub");
        let ext_public = PublicKey::from_sec1_bytes(&daemon_pub).expect("pub");
        let shared = ext.secret.diffie_hellman(&ext_public);
        let ext_keys = derive_setup_keys_from_shared(
            &shared.raw_secret_bytes()[..],
            &digest,
            &ext_pub,
            &daemon_pub,
        )
        .expect("ext derive");
        assert_eq!(daemon_keys.sas, ext_keys.sas);

        let plain = SetupClaimResultPlain {
            v: 1,
            key_gen: bmxt_vault::FAMILY_KEY_GENERATION,
            family_id: "familyAAAA".into(),
            seed_b64: "seed".into(),
            from_device_id: "deviceAAAA".into(),
            from_display_name: "terminal@x".into(),
            setup_session_id: generate_setup_opaque_id(),
            session_expires_at_ms: 1,
            cli_version: "0.0.0".into(),
            features: vec![],
        };
        let sealed = daemon_keys.seal_result("claim-1", &plain).expect("seal");
        let opened = ext_keys.open_result("claim-1", &sealed).expect("open");
        assert_eq!(opened["familyId"], "familyAAAA");
        assert!(ext_keys.open_result("claim-2", &sealed).is_err());
    }

    #[test]
    fn rejects_malformed_public_key() {
        let daemon = SetupEphemeral::generate();
        let digest = claim_token_digest(&generate_setup_claim_token());
        assert!(daemon.derive(&digest, "AAAA").is_err());
    }
}
