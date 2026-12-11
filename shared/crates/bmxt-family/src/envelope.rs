use serde::{Deserialize, Serialize};

/// EN: Sealed envelope v2. Header fields are bound to the ciphertext as AES-GCM AAD.
///     v1 (no `envelopeId`, unauthenticated header) deserializes with an empty id and is rejected on unseal.
/// JA: sealed envelope v2。ヘッダーは AES-GCM の AAD として暗号文に結び付く。
///     v1（`envelopeId` なし・ヘッダー未認証）は空 id として読めるが、復号時に拒否される。
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SealedEnvelope {
    pub version: u32,
    #[serde(default)]
    pub envelope_id: String,
    pub family_id: String,
    pub from_device_id: String,
    pub to_device_id: String,
    pub kind: SealKind,
    pub created_at: String,
    pub expires_at: String,
    pub ciphertext_b64: String,
    pub iv_b64: String,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum SealKind {
    Signal,
    Command,
}
