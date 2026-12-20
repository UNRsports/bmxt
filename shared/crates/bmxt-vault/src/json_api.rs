//! EN: JSON-string wrappers for the extension (bmxt-core WASM feature `vault`).
//!     Replies are `{"ok":true,...}` or `{"ok":false,"error":"<code>"}`; callers treat anything
//!     else as failure. Randomness (salt / nonce) is supplied by the caller as base64url.
//! JA: 拡張向けの JSON 文字列ラッパー（bmxt-core WASM feature `vault`）。乱数は呼び出し側が渡す。

use std::collections::BTreeMap;

use serde::Deserialize;
use serde_json::{json, Value};

use crate::aead::NONCE_BYTES;
use crate::approval::{approval_session_active, approval_session_expiry};
use crate::b64;
use crate::error::VaultError;
use crate::generation::{compare_generation, key_generation_of, FAMILY_KEY_GENERATION};
use crate::invite::{inspect_invite, open_invite, seal_invite, InvitePlain};
use crate::kdf::{VaultKeys, VaultKeysWire, KEY_BYTES, SALT_BYTES};
use crate::mac::{
    canonical_peer_grants, canonical_roster, canonical_window_grants, grants_mac, verify_grants_mac,
    GrantScope, PeerGrantFlags,
};
use crate::password::validate_new_password;
use crate::vault_doc::{create_vault, open_vault, reseal_vault, FamilySecret, VaultDoc};

fn fail(err: VaultError) -> String {
    let mut out = json!({ "ok": false, "error": err.code() });
    if let VaultError::OlderGeneration { found } | VaultError::NewerGeneration { found } = err {
        out["keyGen"] = json!(found);
    }
    out.to_string()
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct FamilyInput {
    family_id: String,
    seed_b64: String,
}

impl Drop for FamilyInput {
    fn drop(&mut self) {
        use zeroize::Zeroize;
        self.seed_b64.zeroize();
    }
}

fn parse_family(family_json: &str) -> Result<Option<FamilySecret>, VaultError> {
    let value: Value = serde_json::from_str(family_json).map_err(|_| VaultError::InvalidFamily)?;
    if value.is_null() {
        return Ok(None);
    }
    let input: FamilyInput = serde_json::from_value(value).map_err(|_| VaultError::InvalidFamily)?;
    FamilySecret::new(&input.family_id, &input.seed_b64).map(Some)
}

fn parse_doc(doc_json: &str) -> Result<VaultDoc, VaultError> {
    serde_json::from_str(doc_json).map_err(|_| VaultError::InvalidDocument)
}

fn parse_keys(keys_json: &str) -> Result<VaultKeys, VaultError> {
    let wire: VaultKeysWire = serde_json::from_str(keys_json).map_err(|_| VaultError::InvalidKey)?;
    VaultKeys::from_wire(&wire)
}

fn parse_nonce(nonce_b64: &str) -> Result<[u8; NONCE_BYTES], VaultError> {
    b64::decode_array::<NONCE_BYTES>(nonce_b64).ok_or(VaultError::InvalidKey)
}

fn unlocked_reply(keys: &VaultKeys, family: Option<&FamilySecret>) -> Value {
    let wire = keys.to_wire();
    json!({
        "ok": true,
        "keys": { "vault": wire.vault, "grants": wire.grants, "invite": wire.invite },
        "familyId": family.map(|f| f.family_id.clone()),
        "seedB64": family.map(|f| f.seed_b64.to_string()),
    })
}

/// EN: `random_b64` = 28 bytes (16 salt + 12 nonce). Reply: `{ ok, doc, keys }`.
pub fn vault_create_json(password: &str, family_json: &str, random_b64: &str) -> String {
    let result = (|| {
        let random = b64::decode_array::<{ SALT_BYTES + NONCE_BYTES }>(random_b64)
            .ok_or(VaultError::InvalidKey)?;
        let mut salt = [0u8; SALT_BYTES];
        salt.copy_from_slice(&random[..SALT_BYTES]);
        let mut nonce = [0u8; NONCE_BYTES];
        nonce.copy_from_slice(&random[SALT_BYTES..]);
        let family = parse_family(family_json)?;
        let (doc, keys) = create_vault(password, family.as_ref(), &salt, &nonce)?;
        let mut reply = unlocked_reply(&keys, family.as_ref());
        reply["doc"] = serde_json::to_value(&doc).map_err(|_| VaultError::InvalidDocument)?;
        Ok::<Value, VaultError>(reply)
    })();
    match result {
        Ok(value) => value.to_string(),
        Err(err) => fail(err),
    }
}

/// EN: Reply: `{ ok, keys, familyId, seedB64 }`.
pub fn vault_open_json(password: &str, doc_json: &str) -> String {
    let result = (|| {
        let doc = parse_doc(doc_json)?;
        let (keys, family) = open_vault(password, &doc)?;
        Ok::<Value, VaultError>(unlocked_reply(&keys, family.as_ref()))
    })();
    match result {
        Ok(value) => value.to_string(),
        Err(err) => fail(err),
    }
}

/// EN: Reply: `{ ok, doc }`.
pub fn vault_reseal_json(keys_json: &str, doc_json: &str, family_json: &str, nonce_b64: &str) -> String {
    let result = (|| {
        let keys = parse_keys(keys_json)?;
        let doc = parse_doc(doc_json)?;
        let family = parse_family(family_json)?;
        let nonce = parse_nonce(nonce_b64)?;
        let next = reseal_vault(&keys, &doc, family.as_ref(), &nonce)?;
        Ok::<Value, VaultError>(json!({ "ok": true, "doc": next }))
    })();
    match result {
        Ok(value) => value.to_string(),
        Err(err) => fail(err),
    }
}

/// EN: `keyGen` of a stored record (1 when absent); -1 when not a JSON object.
pub fn vault_key_generation_json(record_json: &str) -> i64 {
    match key_generation_of(record_json) {
        Some(n) => i64::from(n),
        None => -1,
    }
}

/// EN: `"older" | "same" | "newer"` relative to this build.
pub fn vault_compare_generation_str(found: u32) -> &'static str {
    compare_generation(found).as_str()
}

pub fn vault_current_generation() -> u32 {
    FAMILY_KEY_GENERATION
}

/// EN: Reply: `{ ok, code }`. `plain_json` = invite body (camelCase).
pub fn vault_invite_seal_json(keys_json: &str, doc_json: &str, plain_json: &str, nonce_b64: &str) -> String {
    let result = (|| {
        let keys = parse_keys(keys_json)?;
        let doc = parse_doc(doc_json)?;
        // EN: Only the owner of this vault may issue invites under its KDF spec.
        crate::vault_doc::open_vault_with_keys(&keys, &doc)?;
        let plain: InvitePlain =
            serde_json::from_str(plain_json).map_err(|_| VaultError::InvalidInvite)?;
        let nonce = parse_nonce(nonce_b64)?;
        let code = seal_invite(&keys, &doc.kdf, &plain, &nonce)?;
        Ok::<Value, VaultError>(json!({ "ok": true, "code": code }))
    })();
    match result {
        Ok(value) => value.to_string(),
        Err(err) => fail(err),
    }
}

/// EN: Header-only check. Reply: `{ ok, keyGen }` or `{ ok:false, error, keyGen? }`.
pub fn vault_invite_inspect_json(raw: &str) -> String {
    match inspect_invite(raw) {
        Ok(envelope) => json!({ "ok": true, "keyGen": envelope.key_gen }).to_string(),
        Err(err) => fail(err),
    }
}

/// EN: Reply: `{ ok, plain: { familyId, seedB64, fromDeviceId, fromDisplayName } }`.
pub fn vault_invite_open_json(password: &str, raw: &str) -> String {
    match open_invite(password, raw) {
        Ok(plain) => json!({
            "ok": true,
            "plain": {
                "familyId": plain.family_id,
                "seedB64": plain.seed_b64,
                "fromDeviceId": plain.from_device_id,
                "fromDisplayName": plain.from_display_name,
            }
        })
        .to_string(),
        Err(err) => fail(err),
    }
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct PeerGrantJson {
    dom: bool,
    capture: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct WindowGrantJson {
    expires_at_ms: Option<i64>,
}

fn canonical_for(scope: GrantScope, grants_json: &str) -> Result<String, VaultError> {
    match scope {
        GrantScope::Peer => {
            let raw: BTreeMap<String, PeerGrantJson> =
                serde_json::from_str(grants_json).map_err(|_| VaultError::InvalidGrants)?;
            let flags: BTreeMap<String, PeerGrantFlags> = raw
                .into_iter()
                .map(|(id, g)| {
                    (
                        id,
                        PeerGrantFlags {
                            dom: g.dom,
                            capture: g.capture,
                        },
                    )
                })
                .collect();
            canonical_peer_grants(&flags)
        }
        GrantScope::Window => {
            let raw: BTreeMap<String, WindowGrantJson> =
                serde_json::from_str(grants_json).map_err(|_| VaultError::InvalidGrants)?;
            let expiries: BTreeMap<String, Option<i64>> =
                raw.into_iter().map(|(id, g)| (id, g.expires_at_ms)).collect();
            canonical_window_grants(&expiries)
        }
        GrantScope::Audit => bmxt_security::audit::canonical_audit_json(grants_json)
            .map_err(|_| VaultError::InvalidGrants),
        GrantScope::Roster => {
            let kinds: BTreeMap<String, String> =
                serde_json::from_str(grants_json).map_err(|_| VaultError::InvalidGrants)?;
            canonical_roster(&kinds)
        }
    }
}

fn parse_grants_key(key_b64: &str) -> Result<[u8; KEY_BYTES], VaultError> {
    b64::decode_array::<KEY_BYTES>(key_b64).ok_or(VaultError::InvalidKey)
}

/// EN: Reply: `{ ok, mac }`. `scope` = `peer` | `window` | `audit` | `roster`.
pub fn vault_grants_mac_json(grants_key_b64: &str, scope: &str, grants_json: &str) -> String {
    let result = (|| {
        let scope = GrantScope::parse(scope).ok_or(VaultError::InvalidGrants)?;
        let key = zeroize::Zeroizing::new(parse_grants_key(grants_key_b64)?);
        let canonical = canonical_for(scope, grants_json)?;
        let mac = grants_mac(&key, &canonical)?;
        Ok::<Value, VaultError>(json!({ "ok": true, "mac": mac }))
    })();
    match result {
        Ok(value) => value.to_string(),
        Err(err) => fail(err),
    }
}

/// EN: `true` only for a well-formed map whose MAC matches.
pub fn vault_grants_verify(grants_key_b64: &str, scope: &str, grants_json: &str, mac_b64: &str) -> bool {
    let Some(scope) = GrantScope::parse(scope) else {
        return false;
    };
    let Ok(key) = parse_grants_key(grants_key_b64) else {
        return false;
    };
    let key = zeroize::Zeroizing::new(key);
    let Ok(canonical) = canonical_for(scope, grants_json) else {
        return false;
    };
    verify_grants_mac(&key, &canonical, mac_b64)
}

/// EN: Reply: `{ ok, expiresAtMs }`.
pub fn vault_approval_expiry_json(minutes: u32, now_ms: f64) -> String {
    if !now_ms.is_finite() || now_ms < 1.0 || now_ms > 9.0e15 {
        return json!({ "ok": false, "error": "invalid_clock" }).to_string();
    }
    match approval_session_expiry(minutes, now_ms as i64) {
        Some(expires) => json!({ "ok": true, "expiresAtMs": expires }).to_string(),
        None => json!({ "ok": false, "error": "invalid_duration" }).to_string(),
    }
}

/// EN: `expires_at_ms` < 0 means "no session".
pub fn vault_approval_active(expires_at_ms: f64, now_ms: f64) -> bool {
    if !expires_at_ms.is_finite() || !now_ms.is_finite() {
        return false;
    }
    if expires_at_ms < 0.0 || now_ms < 0.0 || expires_at_ms > 9.0e15 || now_ms > 9.0e15 {
        return false;
    }
    approval_session_active(Some(expires_at_ms as i64), now_ms as i64)
}

/// EN: Reply: `{ ok }` or `{ ok:false, error: password_* }`.
pub fn vault_validate_password_json(password: &str) -> String {
    match validate_new_password(password) {
        Ok(()) => json!({ "ok": true }).to_string(),
        Err(issue) => json!({ "ok": false, "error": issue.code() }).to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const PASSWORD: &str = "correct horse battery";

    fn random_b64() -> String {
        b64::encode(&[1u8; SALT_BYTES + NONCE_BYTES])
    }

    fn family_json() -> String {
        json!({ "familyId": "ZmFtaWx5LWlkLTE2Ynl0ZSE", "seedB64": b64::encode(&[5u8; 32]) }).to_string()
    }

    fn parse(raw: &str) -> Value {
        serde_json::from_str(raw).expect("json reply")
    }

    #[test]
    fn create_open_reseal_and_invite_through_json() {
        let created = parse(&vault_create_json(PASSWORD, "null", &random_b64()));
        assert_eq!(created["ok"], true);
        assert!(created["familyId"].is_null());
        let doc = created["doc"].to_string();
        let keys = created["keys"].to_string();
        assert_eq!(vault_key_generation_json(&doc), 2);

        let opened = parse(&vault_open_json(PASSWORD, &doc));
        assert_eq!(opened["keys"], created["keys"]);
        let wrong = parse(&vault_open_json("not the password", &doc));
        assert_eq!(wrong["error"], "crypto");

        let resealed = parse(&vault_reseal_json(&keys, &doc, &family_json(), &b64::encode(&[2u8; 12])));
        assert_eq!(resealed["ok"], true);
        let doc2 = resealed["doc"].to_string();
        let reopened = parse(&vault_open_json(PASSWORD, &doc2));
        assert_eq!(reopened["familyId"], "ZmFtaWx5LWlkLTE2Ynl0ZSE");

        let plain = json!({
            "familyId": "ZmFtaWx5LWlkLTE2Ynl0ZSE",
            "seedB64": b64::encode(&[5u8; 32]),
            "fromDeviceId": "ZGV2aWNlLWFhYS1ieXRlcyE",
            "fromDisplayName": "chrome@abc"
        })
        .to_string();
        let sealed = parse(&vault_invite_seal_json(&keys, &doc2, &plain, &b64::encode(&[3u8; 12])));
        let code = sealed["code"].as_str().expect("code").to_string();
        assert_eq!(parse(&vault_invite_inspect_json(&code))["keyGen"], 2);
        let joined = parse(&vault_invite_open_json(PASSWORD, &code));
        assert_eq!(joined["plain"]["fromDisplayName"], "chrome@abc");
        let legacy = parse(&vault_invite_inspect_json("bmxt1.abc"));
        assert_eq!(legacy["error"], "legacy_invite");
    }

    #[test]
    fn invite_seal_refuses_keys_of_another_vault() {
        let mine = parse(&vault_create_json(PASSWORD, &family_json(), &random_b64()));
        let other = parse(&vault_create_json("another password", "null", &random_b64()));
        let plain = json!({
            "familyId": "ZmFtaWx5LWlkLTE2Ynl0ZSE",
            "seedB64": b64::encode(&[5u8; 32]),
            "fromDeviceId": "dev",
            "fromDisplayName": "x"
        })
        .to_string();
        let reply = parse(&vault_invite_seal_json(
            &other["keys"].to_string(),
            &mine["doc"].to_string(),
            &plain,
            &b64::encode(&[3u8; 12]),
        ));
        assert_eq!(reply["error"], "crypto");
    }

    #[test]
    fn grants_mac_and_verify_through_json() {
        let key = b64::encode(&[7u8; 32]);
        let grants = r#"{"dev1":{"dom":true,"capture":false}}"#;
        let mac = parse(&vault_grants_mac_json(&key, "peer", grants));
        let mac = mac["mac"].as_str().expect("mac").to_string();
        assert!(vault_grants_verify(&key, "peer", grants, &mac));
        assert!(!vault_grants_verify(&key, "peer", r#"{"dev1":{"dom":true,"capture":true}}"#, &mac));
        assert!(!vault_grants_verify(&key, "window", grants, &mac));
        assert!(!vault_grants_verify(&key, "peer", r#"{"dev1":{"dom":1,"capture":false}}"#, &mac));

        let window = r#"{"dev1":{"expiresAtMs":1700000000000},"dev2":{"expiresAtMs":null}}"#;
        let wmac = parse(&vault_grants_mac_json(&key, "window", window));
        assert!(vault_grants_verify(&key, "window", window, wmac["mac"].as_str().expect("mac")));
    }

    #[test]
    fn approval_and_password_through_json() {
        let now = 1_700_000_000_000.0;
        let exp = parse(&vault_approval_expiry_json(5, now));
        let expires = exp["expiresAtMs"].as_f64().expect("expires");
        assert!(vault_approval_active(expires, now));
        assert!(!vault_approval_active(expires, now + 300_000.0));
        assert!(!vault_approval_active(-1.0, now));
        assert_eq!(parse(&vault_approval_expiry_json(30, now))["ok"], false);
        assert_eq!(parse(&vault_validate_password_json("short"))["error"], "password_too_short");
        assert_eq!(parse(&vault_validate_password_json("long enough pw"))["ok"], true);
        assert_eq!(vault_compare_generation_str(1), "older");
    }
}
