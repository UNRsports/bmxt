//! EN: Interpretation of the stored vault values (todo §38.G). The host passes the raw values it
//!     read from storage; this module decides their shape, the vault status, and whether the
//!     unlocked keys may be trusted. The host never judges these values itself.
//! JA: 保存された金庫の値の解釈（todo §38.G）。ホストは保存領域から読んだ生の値を渡すだけで、
//!     形の検査 · 金庫の状態 · 解錠中の鍵を信用してよいかはここで決める。

use serde::Serialize;
use serde_json::{Map, Value};

use crate::generation::FAMILY_KEY_GENERATION;

pub const VAULT_RECORD_VERSION: i64 = 1;
pub const UNLOCKED_STATE_VERSION: i64 = 1;

const KEY_B64_BYTES: usize = 43;
const SEED_B64_BYTES: usize = 43;
const FAMILY_ID_MIN: usize = 8;
const FAMILY_ID_MAX: usize = 64;
const ISO_MAX_BYTES: usize = 40;
const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredKdf {
    pub alg: String,
    pub m_kib: i64,
    pub t: i64,
    pub p: i64,
    pub salt: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredVaultDoc {
    pub v: i64,
    pub key_gen: i64,
    pub family_id: Option<String>,
    pub kdf: StoredKdf,
    pub nonce: String,
    pub ct: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredVaultRecord {
    pub version: i64,
    pub doc: StoredVaultDoc,
    pub joined_at: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StoredKeys {
    pub vault: String,
    pub grants: String,
    pub invite: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct StoredUnlocked {
    pub v: i64,
    pub key_gen: i64,
    pub family_id: Option<String>,
    pub seed_b64: Option<String>,
    pub keys: StoredKeys,
    pub approval_expires_at_ms: Option<i64>,
    pub unlocked_at: i64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum VaultStatus {
    Legacy,
    None,
    Newer {
        #[serde(rename = "keyGen")]
        key_gen: i64,
    },
    Locked {
        #[serde(rename = "familyId")]
        family_id: Option<String>,
    },
    Unlocked {
        #[serde(rename = "familyId")]
        family_id: Option<String>,
        #[serde(rename = "approvalExpiresAtMs")]
        approval_expires_at_ms: Option<i64>,
    },
}

/// EN: Everything the host may learn about the stored vault. `trusted` is set only when the
///     unlocked keys belong to the stored current-generation vault.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct VaultStorageState {
    pub status: VaultStatus,
    pub record: Option<StoredVaultRecord>,
    pub unlocked: Option<StoredUnlocked>,
    pub trusted: Option<StoredUnlocked>,
}

fn is_b64url(value: &str, min_len: usize, max_len: usize) -> bool {
    value.len() >= min_len
        && value.len() <= max_len
        && value
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

fn b64_field(
    obj: &Map<String, Value>,
    key: &str,
    min_len: usize,
    max_len: usize,
) -> Option<String> {
    match obj.get(key) {
        Some(Value::String(s)) if is_b64url(s, min_len, max_len) => Some(s.clone()),
        _ => None,
    }
}

/// EN: JavaScript `Number.isSafeInteger` within `[min, max]`.
pub fn safe_int(value: &Value, min: i64, max: i64) -> Option<i64> {
    let Value::Number(n) = value else {
        return None;
    };
    let int = if let Some(i) = n.as_i64() {
        i
    } else {
        let f = n.as_f64()?;
        if !f.is_finite() || f.fract() != 0.0 || f.abs() > MAX_SAFE_INTEGER as f64 {
            return None;
        }
        f as i64
    };
    if !(-MAX_SAFE_INTEGER..=MAX_SAFE_INTEGER).contains(&int) || int < min || int > max {
        return None;
    }
    Some(int)
}

fn is_int_eq(value: Option<&Value>, expected: i64) -> bool {
    match value {
        Some(v) => safe_int(v, expected, expected).is_some(),
        None => false,
    }
}

pub fn is_family_id(value: &str) -> bool {
    is_b64url(value, FAMILY_ID_MIN, FAMILY_ID_MAX)
}

fn parse_kdf(value: Option<&Value>) -> Option<StoredKdf> {
    let obj = value?.as_object()?;
    if obj.get("alg").and_then(Value::as_str) != Some("argon2id") {
        return None;
    }
    let m_kib = safe_int(obj.get("mKib")?, 1, 4_194_304)?;
    let t = safe_int(obj.get("t")?, 1, 64)?;
    let p = safe_int(obj.get("p")?, 1, 64)?;
    let salt = b64_field(obj, "salt", 16, 64)?;
    Some(StoredKdf {
        alg: "argon2id".to_string(),
        m_kib,
        t,
        p,
        salt,
    })
}

/// EN: Shape check only (generation and crypto are judged elsewhere). `keyGen` absent → 1.
fn parse_doc(value: Option<&Value>) -> Option<StoredVaultDoc> {
    let obj = value?.as_object()?;
    if !is_int_eq(obj.get("v"), 1) {
        return None;
    }
    let key_gen = match obj.get("keyGen") {
        None => 1,
        Some(v) => safe_int(v, 0, 1_000_000)?,
    };
    let family_id = match obj.get("familyId") {
        None | Some(Value::Null) => None,
        Some(Value::String(s)) if is_family_id(s) => Some(s.clone()),
        Some(_) => return None,
    };
    let kdf = parse_kdf(obj.get("kdf"))?;
    let nonce = b64_field(obj, "nonce", 16, 16)?;
    let ct = b64_field(obj, "ct", 22, 4096)?;
    Some(StoredVaultDoc {
        v: 1,
        key_gen,
        family_id,
        kdf,
        nonce,
        ct,
    })
}

pub fn parse_vault_record(value: &Value) -> Option<StoredVaultRecord> {
    let obj = value.as_object()?;
    if !is_int_eq(obj.get("version"), VAULT_RECORD_VERSION) {
        return None;
    }
    let doc = parse_doc(obj.get("doc"))?;
    let joined_at = match obj.get("joinedAt") {
        Some(Value::String(s)) if s.len() <= ISO_MAX_BYTES => s.clone(),
        _ => String::new(),
    };
    Some(StoredVaultRecord {
        version: VAULT_RECORD_VERSION,
        doc,
        joined_at,
    })
}

fn parse_keys(value: Option<&Value>) -> Option<StoredKeys> {
    let obj = value?.as_object()?;
    Some(StoredKeys {
        vault: b64_field(obj, "vault", KEY_B64_BYTES, KEY_B64_BYTES)?,
        grants: b64_field(obj, "grants", KEY_B64_BYTES, KEY_B64_BYTES)?,
        invite: b64_field(obj, "invite", KEY_B64_BYTES, KEY_B64_BYTES)?,
    })
}

pub fn parse_unlocked_state(value: &Value) -> Option<StoredUnlocked> {
    let obj = value.as_object()?;
    if !is_int_eq(obj.get("v"), UNLOCKED_STATE_VERSION) {
        return None;
    }
    if !is_int_eq(obj.get("keyGen"), i64::from(FAMILY_KEY_GENERATION)) {
        return None;
    }
    let keys = parse_keys(obj.get("keys"))?;
    let family_raw = obj.get("familyId").filter(|v| !v.is_null());
    let seed_raw = obj.get("seedB64").filter(|v| !v.is_null());
    let (family_id, seed_b64) = match (family_raw, seed_raw) {
        (None, None) => (None, None),
        (Some(Value::String(f)), Some(Value::String(s)))
            if is_family_id(f) && is_b64url(s, SEED_B64_BYTES, SEED_B64_BYTES) =>
        {
            (Some(f.clone()), Some(s.clone()))
        }
        _ => return None,
    };
    let approval_expires_at_ms = match obj.get("approvalExpiresAtMs") {
        None | Some(Value::Null) => None,
        Some(v) => Some(safe_int(v, 0, MAX_SAFE_INTEGER)?),
    };
    let unlocked_at = safe_int(obj.get("unlockedAt")?, 0, MAX_SAFE_INTEGER)?;
    Some(StoredUnlocked {
        v: UNLOCKED_STATE_VERSION,
        key_gen: i64::from(FAMILY_KEY_GENERATION),
        family_id,
        seed_b64,
        keys,
        approval_expires_at_ms,
        unlocked_at,
    })
}

/**
 * EN: Status from the parsed values. `legacy_present` = pre-§36 plain-text membership.
 *     An unlocked state counts only when it matches the stored vault's Family.
 * JA: 解釈済みの値から状態を決める。`legacy_present` は §36 以前の平文の参加情報。
 *     解錠状態は保存済み金庫の Family と一致するときだけ数える。
 */
pub fn derive_vault_status(
    legacy_present: bool,
    record: Option<&StoredVaultRecord>,
    unlocked: Option<&StoredUnlocked>,
) -> VaultStatus {
    if legacy_present {
        return VaultStatus::Legacy;
    }
    let Some(record) = record else {
        return VaultStatus::None;
    };
    let current = i64::from(FAMILY_KEY_GENERATION);
    if record.doc.key_gen < current {
        return VaultStatus::Legacy;
    }
    if record.doc.key_gen > current {
        return VaultStatus::Newer {
            key_gen: record.doc.key_gen,
        };
    }
    match unlocked {
        Some(u) if u.family_id == record.doc.family_id => VaultStatus::Unlocked {
            family_id: record.doc.family_id.clone(),
            approval_expires_at_ms: u.approval_expires_at_ms,
        },
        _ => VaultStatus::Locked {
            family_id: record.doc.family_id.clone(),
        },
    }
}

/// EN: Interpret the three raw stored values (`None` = absent).
pub fn vault_storage_state(
    legacy_present: bool,
    record_raw: Option<&Value>,
    unlocked_raw: Option<&Value>,
) -> VaultStorageState {
    let record = record_raw.and_then(parse_vault_record);
    let unlocked = unlocked_raw.and_then(parse_unlocked_state);
    let status = derive_vault_status(legacy_present, record.as_ref(), unlocked.as_ref());
    let trusted = match status {
        VaultStatus::Unlocked { .. } => unlocked.clone(),
        _ => None,
    };
    VaultStorageState {
        status,
        record,
        unlocked,
        trusted,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    const KEY: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
    const FAMILY: &str = "family-0001";

    fn record(key_gen: i64, family: Option<&str>) -> Value {
        json!({
            "version": 1,
            "joinedAt": "2026-01-01T00:00:00.000Z",
            "doc": {
                "v": 1,
                "keyGen": key_gen,
                "familyId": family,
                "kdf": { "alg": "argon2id", "mKib": 19456, "t": 2, "p": 1, "salt": "AAAAAAAAAAAAAAAAAAAAAA" },
                "nonce": "AAAAAAAAAAAAAAAA",
                "ct": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
            }
        })
    }

    fn unlocked(family: Option<&str>) -> Value {
        json!({
            "v": 1,
            "keyGen": 2,
            "familyId": family,
            "seedB64": family.map(|_| KEY),
            "keys": { "vault": KEY, "grants": KEY, "invite": KEY },
            "approvalExpiresAtMs": null,
            "unlockedAt": 1
        })
    }

    #[test]
    fn status_follows_the_stored_values() {
        let s = vault_storage_state(
            true,
            Some(&record(2, Some(FAMILY))),
            Some(&unlocked(Some(FAMILY))),
        );
        assert_eq!(s.status, VaultStatus::Legacy);
        assert!(s.trusted.is_none());
        assert_eq!(
            vault_storage_state(false, None, None).status,
            VaultStatus::None
        );
        assert_eq!(
            vault_storage_state(false, Some(&record(1, Some(FAMILY))), None).status,
            VaultStatus::Legacy
        );
        assert_eq!(
            vault_storage_state(false, Some(&record(3, Some(FAMILY))), None).status,
            VaultStatus::Newer { key_gen: 3 }
        );
        let locked = vault_storage_state(false, Some(&record(2, Some(FAMILY))), None);
        assert_eq!(
            locked.status,
            VaultStatus::Locked {
                family_id: Some(FAMILY.to_string())
            }
        );
        let open = vault_storage_state(
            false,
            Some(&record(2, Some(FAMILY))),
            Some(&unlocked(Some(FAMILY))),
        );
        assert!(matches!(open.status, VaultStatus::Unlocked { .. }));
        assert_eq!(open.trusted.map(|u| u.keys.grants), Some(KEY.to_string()));
    }

    #[test]
    fn unlocked_keys_of_another_family_are_not_trusted() {
        let other =
            vault_storage_state(false, Some(&record(2, Some(FAMILY))), Some(&unlocked(None)));
        assert!(matches!(other.status, VaultStatus::Locked { .. }));
        assert!(other.trusted.is_none());
        assert!(other.unlocked.is_some());
    }

    #[test]
    fn malformed_values_are_absent() {
        let mut bad = record(2, Some(FAMILY));
        bad["doc"]["nonce"] = json!("short");
        assert!(parse_vault_record(&bad).is_none());
        let mut half = unlocked(Some(FAMILY));
        half["seedB64"] = Value::Null;
        assert!(parse_unlocked_state(&half).is_none());
        let mut frac = unlocked(None);
        frac["unlockedAt"] = json!(1.5);
        assert!(parse_unlocked_state(&frac).is_none());
        let mut old = unlocked(None);
        old["keyGen"] = json!(1);
        assert!(parse_unlocked_state(&old).is_none());
        let mut absent_gen = record(2, None);
        if let Some(doc) = absent_gen["doc"].as_object_mut() {
            doc.remove("keyGen");
        }
        assert_eq!(
            parse_vault_record(&absent_gen).map(|r| r.doc.key_gen),
            Some(1)
        );
    }

    #[test]
    fn safe_int_rejects_the_extreme_i64_values() {
        assert_eq!(safe_int(&json!(i64::MIN), i64::MIN, i64::MAX), None);
        assert_eq!(safe_int(&json!(i64::MAX), i64::MIN, i64::MAX), None);
        assert_eq!(
            safe_int(&json!(-MAX_SAFE_INTEGER), i64::MIN, i64::MAX),
            Some(-MAX_SAFE_INTEGER)
        );
        let mut huge = record(2, Some(FAMILY));
        huge["doc"]["kdf"]["mKib"] = json!(i64::MIN);
        assert!(parse_vault_record(&huge).is_none());
    }
}
