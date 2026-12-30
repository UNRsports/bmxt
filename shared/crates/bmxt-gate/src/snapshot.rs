//! EN: The host's raw stored values (one read per step) and what BMXt-gate makes of them:
//!     vault status and keys, MAC-verified grants, the roster's sender kinds, the audit log and
//!     the remote-nav switch. The host never interprets these values (todo §38.E–G).
//! JA: ホストが読んだ生の保存値（1 回の処理で 1 回読む）と、その解釈。金庫の状態と鍵 · MAC 検証済みの
//!     許可 · 名簿の送り主の種類 · 監査記録 · remote-nav の設定。ホストはこれらを解釈しない（todo §38.E–G）。

use std::collections::BTreeMap;

use serde::{Deserialize, Deserializer, Serialize};
use serde_json::{json, Map, Value};

use bmxt_security::audit::validate_record;
use bmxt_security::{
    approval_active, AuditRecord, AuditVerdict, PeerGrant, PolicyState, SenderKind, WindowGrant,
};
use bmxt_vault::storage_state::{safe_int, vault_storage_state, VaultStorageState};

use crate::mac::{self, Scope};

const DEVICE_ID_MAX_BYTES: usize = 64;
const MAX_PEER_GRANTS: usize = 256;
const MAX_WINDOW_GRANTS: usize = 64;
const MAX_ROSTER_MEMBERS: usize = 256;
const DISPLAY_NAME_MAX_BYTES: usize = 768;
pub const PEER_GRANTS_DOC_VERSION: i64 = 2;
pub const WINDOW_GRANTS_DOC_VERSION: i64 = 2;
const AUDIT_DOC_VERSION: i64 = 1;
const ROSTER_DOC_VERSION: i64 = 1;
/// EN: Roster `browser` values that make a member a browser sender (others are `unknown`).
const BROWSER_KINDS: [&str; 3] = ["chrome", "brave", "firefox"];
/// EN: Sender column for records that are not about a peer (tamper notice).
pub const AUDIT_LOCAL_SENDER: &str = "local";

fn present<'de, D>(deserializer: D) -> Result<Option<Value>, D::Error>
where
    D: Deserializer<'de>,
{
    Value::deserialize(deserializer).map(Some)
}

/// EN: Raw values as stored. A missing field means the key was absent; `null` is kept as a
///     present-but-malformed value.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Snapshot {
    #[serde(default)]
    pub self_id: String,
    #[serde(default)]
    pub legacy_membership: bool,
    #[serde(default, deserialize_with = "present")]
    pub vault_record: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub unlocked: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub roster: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub peer_grants: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub window_grants: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub audit: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub grant_alert: Option<Value>,
    #[serde(default, deserialize_with = "present")]
    pub remote_nav: Option<Value>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
pub struct PeerFlags {
    pub dom: bool,
    pub capture: bool,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AuditLoad {
    Ok(Vec<AuditRecord>),
    Locked,
    Tampered,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RosterMember {
    pub display_name: Option<String>,
    /// EN: Kind recorded in the roster (trusted only when the roster MAC verifies).
    pub declared: SenderKind,
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Roster {
    pub verified: bool,
    pub members: BTreeMap<String, RosterMember>,
}

impl Roster {
    /// EN: `browser` only for a member of a MAC-verified roster; everyone else is `unknown`.
    pub fn sender_kind(&self, device_id: &str) -> SenderKind {
        if !self.verified {
            return SenderKind::Unknown;
        }
        match self.members.get(device_id) {
            Some(member) => member.declared,
            None => SenderKind::Unknown,
        }
    }

    pub fn display_name(&self, device_id: &str) -> Option<String> {
        self.members
            .get(device_id)
            .and_then(|m| m.display_name.clone())
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct GrantAlert {
    pub scopes: Vec<&'static str>,
    pub detected_at_ms: i64,
}

/// EN: Everything derived from one snapshot.
#[derive(Debug, Clone)]
pub struct Context {
    pub now_ms: i64,
    pub self_id: String,
    pub vault: VaultStorageState,
    pub peer_grants: BTreeMap<String, PeerFlags>,
    /// EN: Verified, unexpired window grants (`None` = until the browser session ends).
    pub window_grants: BTreeMap<String, Option<i64>>,
    pub roster: Roster,
    pub remote_nav_accept: bool,
    pub audit: AuditLoad,
    pub alert: Option<GrantAlert>,
    /// EN: Scopes whose stored grants failed the integrity check in this snapshot.
    pub mismatched: Vec<&'static str>,
}

pub fn sender_kind_token(kind: SenderKind) -> &'static str {
    match kind {
        SenderKind::Browser => "browser",
        SenderKind::Cli => "cli",
        SenderKind::Unknown => "unknown",
    }
}

/// EN: Device ids usable as grant keys: 1–64 UTF-8 bytes, no control characters.
pub fn is_grantable_device_id(value: &str) -> bool {
    let len = value.len();
    len > 0 && len <= DEVICE_ID_MAX_BYTES && !value.chars().any(char::is_control)
}

fn object_field<'a>(doc: &'a Map<String, Value>, key: &str) -> Option<&'a Map<String, Value>> {
    doc.get(key).and_then(Value::as_object)
}

fn version_is(doc: &Map<String, Value>, key: &str, expected: i64) -> bool {
    match doc.get(key) {
        Some(v) => safe_int(v, expected, expected).is_some(),
        None => false,
    }
}

pub(crate) enum Stored<'a> {
    Absent,
    Malformed,
    Parts {
        map: &'a Map<String, Value>,
        mac: Option<&'a Value>,
    },
}

pub(crate) fn stored_parts<'a>(
    raw: Option<&'a Value>,
    version_key: &str,
    version: i64,
    map_key: &str,
) -> Stored<'a> {
    let Some(raw) = raw else {
        return Stored::Absent;
    };
    let Some(doc) = raw.as_object() else {
        return Stored::Malformed;
    };
    if !version_is(doc, version_key, version) {
        return Stored::Malformed;
    }
    match object_field(doc, map_key) {
        Some(map) => Stored::Parts {
            map,
            mac: doc.get("mac"),
        },
        None => Stored::Malformed,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrantCheck {
    Ok,
    Locked,
    Mismatch,
}

/**
 * EN: Integrity policy for a stored grant map. Locked → no grants (not an alert). Absent, or an
 *     empty map without a MAC → ok (nothing granted yet). Anything else must verify.
 * JA: 保存された許可の完全性の方針。ロック中は許可なし（警告しない）。未保存、または MAC の無い空の
 *     map は ok（まだ何も許可していない）。それ以外は検証に通る必要がある。
 */
fn check_stored(stored: &Stored<'_>, key: Option<&str>, scope: Scope) -> GrantCheck {
    let Some(key) = key else {
        return GrantCheck::Locked;
    };
    match stored {
        Stored::Absent => GrantCheck::Ok,
        Stored::Malformed => GrantCheck::Mismatch,
        Stored::Parts { map, mac } => {
            if mac.is_none() && map.is_empty() {
                return GrantCheck::Ok;
            }
            let value = Value::Object((*map).clone());
            if mac::verify(key, scope, &value, *mac) {
                GrantCheck::Ok
            } else {
                GrantCheck::Mismatch
            }
        }
    }
}

pub fn normalize_peer_grants(map: &Map<String, Value>) -> BTreeMap<String, PeerFlags> {
    let mut out = BTreeMap::new();
    for (device_id, value) in map {
        if out.len() >= MAX_PEER_GRANTS {
            break;
        }
        if !is_grantable_device_id(device_id) {
            continue;
        }
        let Some(flags) = value.as_object() else {
            continue;
        };
        let grant = PeerFlags {
            dom: flags.get("dom") == Some(&Value::Bool(true)),
            capture: flags.get("capture") == Some(&Value::Bool(true)),
        };
        if grant.dom || grant.capture {
            out.insert(device_id.clone(), grant);
        }
    }
    out
}

pub fn normalize_window_grants(
    map: &Map<String, Value>,
    now_ms: i64,
) -> BTreeMap<String, Option<i64>> {
    let mut out = BTreeMap::new();
    for (device_id, value) in map {
        if out.len() >= MAX_WINDOW_GRANTS {
            break;
        }
        if !is_grantable_device_id(device_id) {
            continue;
        }
        let Some(grant) = value.as_object() else {
            continue;
        };
        match grant.get("expiresAtMs") {
            Some(Value::Null) => {
                out.insert(device_id.clone(), None);
            }
            Some(v) => {
                if let Some(expires) = safe_int(v, 0, i64::MAX) {
                    if expires > now_ms {
                        out.insert(device_id.clone(), Some(expires));
                    }
                }
            }
            None => {}
        }
    }
    out
}

pub fn peer_grants_value(map: &BTreeMap<String, PeerFlags>) -> Value {
    let mut out = Map::new();
    for (id, flags) in map {
        out.insert(
            id.clone(),
            json!({ "dom": flags.dom, "capture": flags.capture }),
        );
    }
    Value::Object(out)
}

pub fn window_grants_value(map: &BTreeMap<String, Option<i64>>) -> Value {
    let mut out = Map::new();
    for (id, expires) in map {
        out.insert(id.clone(), json!({ "expiresAtMs": expires }));
    }
    Value::Object(out)
}

fn declared_kind(browser: Option<&Value>) -> SenderKind {
    match browser.and_then(Value::as_str) {
        Some(b) if BROWSER_KINDS.contains(&b) => SenderKind::Browser,
        _ => SenderKind::Unknown,
    }
}

/// EN: Members of a well-formed roster document; `None` when the document or a member is
///     malformed, or a device id repeats (an ambiguous roster is never trusted).
pub fn roster_members(doc: &Value) -> Option<BTreeMap<String, RosterMember>> {
    let obj = doc.as_object()?;
    if !version_is(obj, "version", ROSTER_DOC_VERSION)
        || !obj.get("familyId").is_some_and(Value::is_string)
    {
        return None;
    }
    let members = obj.get("members")?.as_array()?;
    if members.len() > MAX_ROSTER_MEMBERS {
        return None;
    }
    let mut out = BTreeMap::new();
    for member in members {
        let m = member.as_object()?;
        let device_id = m.get("deviceId")?.as_str()?;
        if !is_grantable_device_id(device_id) || out.contains_key(device_id) {
            return None;
        }
        let display_name = match m.get("displayName") {
            Some(Value::String(s)) => {
                Some(bmxt_text::clip_utf8(s, DISPLAY_NAME_MAX_BYTES).to_string())
            }
            _ => None,
        };
        out.insert(
            device_id.to_string(),
            RosterMember {
                display_name,
                declared: declared_kind(m.get("browser")),
            },
        );
    }
    Some(out)
}

/// EN: The MAC'd part of a roster: `deviceId` → sender kind token.
pub fn roster_kinds_value(members: &BTreeMap<String, RosterMember>) -> Value {
    let mut out = Map::new();
    for (id, member) in members {
        out.insert(
            id.clone(),
            Value::String(sender_kind_token(member.declared).to_string()),
        );
    }
    Value::Object(out)
}

fn load_roster(raw: Option<&Value>, key: Option<&str>) -> Roster {
    let Some(raw) = raw else {
        return Roster::default();
    };
    let Some(members) = roster_members(raw) else {
        return Roster::default();
    };
    let verified = match key {
        Some(key) => mac::verify(
            key,
            Scope::Roster,
            &roster_kinds_value(&members),
            raw.get("mac"),
        ),
        None => false,
    };
    Roster { verified, members }
}

fn remote_nav_accept(raw: Option<&Value>) -> bool {
    match raw.and_then(Value::as_object).and_then(|o| o.get("accept")) {
        Some(Value::Bool(accept)) => *accept,
        _ => true,
    }
}

fn parse_alert(raw: Option<&Value>) -> Option<GrantAlert> {
    let obj = raw?.as_object()?;
    if !version_is(obj, "v", 1) {
        return None;
    }
    let detected_at_ms = safe_int(obj.get("detectedAtMs")?, i64::MIN, i64::MAX)?;
    let mut scopes: Vec<&'static str> = Vec::new();
    for scope in obj.get("scopes")?.as_array()? {
        let token = match scope.as_str() {
            Some("peer") => "peer",
            Some("window") => "window",
            _ => continue,
        };
        if !scopes.contains(&token) {
            scopes.push(token);
        }
    }
    if scopes.is_empty() {
        return None;
    }
    Some(GrantAlert {
        scopes,
        detected_at_ms,
    })
}

/**
 * EN: Stored audit log. Absent → empty. Malformed, failing the MAC, or holding a record the
 *     validator refuses → tampered.
 * JA: 保存された監査記録。未保存は空。形が不正 · MAC 不一致 · 検証できない記録を含む場合は改ざん。
 */
pub fn load_audit(raw: Option<&Value>, key: Option<&str>) -> AuditLoad {
    let Some(key) = key else {
        return AuditLoad::Locked;
    };
    let Some(raw) = raw else {
        return AuditLoad::Ok(Vec::new());
    };
    let Some(doc) = raw.as_object() else {
        return AuditLoad::Tampered;
    };
    if !version_is(doc, "version", AUDIT_DOC_VERSION) {
        return AuditLoad::Tampered;
    }
    let Some(records) = doc.get("records").filter(|r| r.is_array()) else {
        return AuditLoad::Tampered;
    };
    if !mac::verify(key, Scope::Audit, records, doc.get("mac")) {
        return AuditLoad::Tampered;
    }
    let Ok(list) = serde_json::from_value::<Vec<AuditRecord>>(records.clone()) else {
        return AuditLoad::Tampered;
    };
    if list.iter().any(|record| validate_record(record).is_err()) {
        return AuditLoad::Tampered;
    }
    AuditLoad::Ok(list)
}

pub fn tamper_record(now_ms: i64) -> AuditRecord {
    AuditRecord {
        at_ms: now_ms,
        from: AUDIT_LOCAL_SENDER.to_string(),
        kind: "audit".to_string(),
        verdict: AuditVerdict::Tamper,
        approval: false,
        reason: None,
    }
}

impl Context {
    pub fn derive(snapshot: &Snapshot, now_ms: i64) -> Context {
        let vault = vault_storage_state(
            snapshot.legacy_membership,
            snapshot.vault_record.as_ref(),
            snapshot.unlocked.as_ref(),
        );
        let key_owned: Option<String> = vault.trusted.as_ref().map(|u| u.keys.grants.clone());
        let key = key_owned.as_deref();
        let mut mismatched: Vec<&'static str> = Vec::new();

        let peer_stored = stored_parts(
            snapshot.peer_grants.as_ref(),
            "version",
            PEER_GRANTS_DOC_VERSION,
            "peers",
        );
        let peer_grants = match check_stored(&peer_stored, key, Scope::Peer) {
            GrantCheck::Ok => match peer_stored {
                Stored::Parts { map, .. } => normalize_peer_grants(map),
                _ => BTreeMap::new(),
            },
            GrantCheck::Locked => BTreeMap::new(),
            GrantCheck::Mismatch => {
                mismatched.push("peer");
                BTreeMap::new()
            }
        };

        let window_stored = stored_parts(
            snapshot.window_grants.as_ref(),
            "v",
            WINDOW_GRANTS_DOC_VERSION,
            "grants",
        );
        let window_grants = match check_stored(&window_stored, key, Scope::Window) {
            GrantCheck::Ok => match window_stored {
                Stored::Parts { map, .. } => normalize_window_grants(map, now_ms),
                _ => BTreeMap::new(),
            },
            GrantCheck::Locked => BTreeMap::new(),
            GrantCheck::Mismatch => {
                mismatched.push("window");
                BTreeMap::new()
            }
        };

        Context {
            now_ms,
            self_id: snapshot.self_id.clone(),
            roster: load_roster(snapshot.roster.as_ref(), key),
            remote_nav_accept: remote_nav_accept(snapshot.remote_nav.as_ref()),
            audit: load_audit(snapshot.audit.as_ref(), key),
            alert: parse_alert(snapshot.grant_alert.as_ref()),
            vault,
            peer_grants,
            window_grants,
            mismatched,
        }
    }

    pub fn grants_key(&self) -> Option<&str> {
        self.vault.trusted.as_ref().map(|u| u.keys.grants.as_str())
    }

    pub fn approval_expires_at_ms(&self) -> Option<i64> {
        self.vault
            .trusted
            .as_ref()
            .and_then(|u| u.approval_expires_at_ms)
    }

    pub fn approval_active(&self) -> bool {
        approval_active(self.approval_expires_at_ms(), self.now_ms)
    }

    pub fn policy_state(&self) -> PolicyState {
        PolicyState {
            remote_nav_accept: self.remote_nav_accept,
            peer_grants: self
                .peer_grants
                .iter()
                .map(|(id, f)| PeerGrant {
                    device_id: id.clone(),
                    dom: f.dom,
                    capture: f.capture,
                })
                .collect(),
            window_grants: self
                .window_grants
                .iter()
                .map(|(id, expires)| WindowGrant {
                    device_id: id.clone(),
                    expires_at_ms: expires.and_then(|e| u64::try_from(e).ok()),
                })
                .collect(),
            prompt_session_grants: Vec::new(),
        }
    }

    /// EN: New alert document when this snapshot found a mismatch the stored alert lacks.
    pub fn alert_update(&self) -> Option<Value> {
        let mut scopes: Vec<&'static str> = match &self.alert {
            Some(alert) => alert.scopes.clone(),
            None => Vec::new(),
        };
        let mut changed = false;
        for scope in &self.mismatched {
            if !scopes.contains(scope) {
                scopes.push(scope);
                changed = true;
            }
        }
        if !changed {
            return None;
        }
        Some(json!({ "v": 1, "scopes": scopes, "detectedAtMs": self.now_ms }))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn snapshot_keeps_null_apart_from_absent() {
        let s: Snapshot = serde_json::from_str(r#"{"peerGrants":null}"#).expect("snapshot");
        assert_eq!(s.peer_grants, Some(Value::Null));
        assert_eq!(s.window_grants, None);
    }

    #[test]
    fn roster_with_repeated_device_is_rejected() {
        let doc = json!({
            "version": 1, "familyId": "f", "members": [
                { "deviceId": "a", "browser": "chrome" },
                { "deviceId": "a", "browser": "cli" }
            ]
        });
        assert!(roster_members(&doc).is_none());
    }

    #[test]
    fn unverified_roster_makes_everyone_unknown() {
        let doc = json!({ "version": 1, "familyId": "f", "members": [{ "deviceId": "a", "browser": "chrome" }] });
        let roster = load_roster(Some(&doc), None);
        assert_eq!(roster.sender_kind("a"), SenderKind::Unknown);
        assert_eq!(
            roster.members.get("a").map(|m| m.declared),
            Some(SenderKind::Browser)
        );
    }

    #[test]
    fn remote_nav_defaults_to_accept() {
        assert!(remote_nav_accept(None));
        assert!(remote_nav_accept(Some(&json!({ "accept": "no" }))));
        assert!(!remote_nav_accept(Some(&json!({ "accept": false }))));
    }
}
