//! EN: Vault operations as a sans-IO state machine (todo §38.K step 2). The host passes the raw
//!     stored values, the operation, the password(s) typed in the secret field, fresh randomness and
//!     the clock; this module decides whether the operation is allowed in the current state, runs
//!     the crypto in the required order and returns a closed list of effects (`store` / `rekey` /
//!     `joined_peer`). The host only executes those effects. Passwords are never part of the
//!     returned values.
//! JA: 金庫の操作を I/O なしの状態機械として扱う（todo §38.K の 2 段目）。ホストは生の保存値 · 操作 ·
//!     秘密欄で入力されたパスワード · 乱数 · 時刻を渡すだけで、今の状態で操作してよいか · 暗号処理の
//!     順序 · 保存する値はここで決め、閉じた指示の一覧（`store` / `rekey` / `joined_peer`）を返す。
//!     ホストはその指示を実行するだけ。返す値にパスワードは入らない。

use std::fmt;

use serde::Serialize;
use serde_json::{json, Map, Value};
use zeroize::Zeroizing;

use crate::aead::NONCE_BYTES;
use crate::approval::{approval_session_active, approval_session_expiry, APPROVAL_SESSION_MINUTES};
use crate::b64;
use crate::clock::iso_from_ms;
use crate::error::VaultError;
use crate::generation::FAMILY_KEY_GENERATION;
use crate::invite::{
    compact_invite, inspect_invite, open_invite_with, seal_invite, InvitePlain, INVITE_V2_PREFIX,
    LEGACY_INVITE_PREFIX,
};
use crate::kdf::{DeriveKeys, VaultKeys, VaultKeysWire, SALT_BYTES};
use crate::storage_state::{
    safe_int, vault_storage_state, StoredUnlocked, VaultStatus, VaultStorageState,
};
use crate::vault_doc::{
    create_vault_with, open_vault_with, open_vault_with_keys, reseal_vault, FamilySecret, VaultDoc,
    SEED_BYTES,
};

/// EN: Randomness the host supplies for every operation (`crypto.getRandomValues`).
pub const VAULT_ENTROPY_BYTES: usize = 96;
/// EN: A staged invite waits this long for the password.
pub const PENDING_JOIN_TTL_MS: i64 = 10 * 60 * 1000;
/// EN: Longest password accepted from the host, in UTF-8 bytes. Every password allowed by the
///     earlier 256 UTF-16 unit cap fits (one unit is at most 3 bytes).
/// JA: ホストから受け取るパスワードの最大長（UTF-8 バイト）。以前の UTF-16 256 単位の上限で
///     許されていたパスワードはすべて収まる（1 単位は最大 3 バイト）。
pub const INPUT_PASSWORD_MAX_BYTES: usize = 768;

const FAMILY_ID_BYTES: usize = 16;
const INVITE_SCAN_MIN_BYTES: usize = 16;
const INVITE_SCAN_MAX_BYTES: usize = 8_192;
const PENDING_RECORD_VERSION: i64 = 1;
const PENDING_FAMILY_ID_MAX_BYTES: usize = 64;
const MAX_SAFE_INTEGER: i64 = 9_007_199_254_740_991;
const DEVICE_LABEL_MAX_BYTES: usize = 768;

/**
 * EN: Fresh randomness split into the parts an operation may need. Unused parts are dropped.
 * JA: 操作が使う可能性のある部分に分けた乱数。使わない部分は捨てる。
 */
pub struct Entropy {
    salt: [u8; SALT_BYTES],
    seal_nonce: [u8; NONCE_BYTES],
    reseal_nonce: [u8; NONCE_BYTES],
    family_id: [u8; FAMILY_ID_BYTES],
    seed: Zeroizing<[u8; SEED_BYTES]>,
}

impl fmt::Debug for Entropy {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "Entropy(redacted)")
    }
}

impl Entropy {
    pub fn from_bytes(bytes: &[u8]) -> Option<Self> {
        if bytes.len() != VAULT_ENTROPY_BYTES {
            return None;
        }
        let mut salt = [0u8; SALT_BYTES];
        salt.copy_from_slice(&bytes[0..16]);
        let mut seal_nonce = [0u8; NONCE_BYTES];
        seal_nonce.copy_from_slice(&bytes[16..28]);
        let mut reseal_nonce = [0u8; NONCE_BYTES];
        reseal_nonce.copy_from_slice(&bytes[28..40]);
        let mut family_id = [0u8; FAMILY_ID_BYTES];
        family_id.copy_from_slice(&bytes[40..56]);
        let mut seed = Zeroizing::new([0u8; SEED_BYTES]);
        seed.copy_from_slice(&bytes[56..88]);
        Some(Entropy {
            salt,
            seal_nonce,
            reseal_nonce,
            family_id,
            seed,
        })
    }

    pub fn from_b64(raw: &str) -> Option<Self> {
        let bytes = Zeroizing::new(b64::decode(raw)?);
        Self::from_bytes(&bytes)
    }

    fn new_family(&self) -> Result<FamilySecret, OpError> {
        let seed_b64 = Zeroizing::new(b64::encode(&self.seed[..]));
        let family = FamilySecret::new(&b64::encode(&self.family_id), &seed_b64)?;
        Ok(family)
    }
}

/// EN: Everything an operation needs besides the stored values and the passwords.
pub struct OpEnv<'a> {
    pub entropy: &'a Entropy,
    pub now_ms: i64,
    pub derive: DeriveKeys,
}

/// EN: Raw stored values as the host read them (`None` = absent).
#[derive(Debug, Clone, Default)]
pub struct VaultStorage {
    pub legacy_membership: bool,
    pub session_available: bool,
    pub vault_record: Option<Value>,
    pub unlocked: Option<Value>,
    pub pending_join: Option<Value>,
}

impl VaultStorage {
    /**
     * EN: `{ legacyMembership, sessionAvailable, vaultRecord?, unlocked?, pendingJoin? }`.
     *     Unknown fields are refused so a host bug cannot slip values past the interpretation.
     * JA: 知らない項目は拒否する（ホストの不具合で解釈を素通りする値を作らない）。
     */
    pub fn from_value(value: &Value) -> Option<Self> {
        let obj = value.as_object()?;
        let mut storage = VaultStorage::default();
        for (key, field) in obj {
            match key.as_str() {
                "legacyMembership" => storage.legacy_membership = field.as_bool()?,
                "sessionAvailable" => storage.session_available = field.as_bool()?,
                "vaultRecord" => storage.vault_record = present(field),
                "unlocked" => storage.unlocked = present(field),
                "pendingJoin" => storage.pending_join = present(field),
                _ => return None,
            }
        }
        if !obj.contains_key("legacyMembership") || !obj.contains_key("sessionAvailable") {
            return None;
        }
        Some(storage)
    }
}

fn present(value: &Value) -> Option<Value> {
    if value.is_null() {
        return None;
    }
    Some(value.clone())
}

/// EN: Storage slots named by `store` effects. `value: null` removes the slot.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "snake_case")]
pub enum VaultSlot {
    VaultRecord,
    Unlocked,
    PendingJoin,
    FamilyMembership,
    Roster,
    PeerGrants,
    DiscoveryCache,
    WindowGrants,
    SetupSession,
    GrantAlert,
}

/// EN: Slots removed by the legacy purge and `password -reset` (device id, display name, UI
///     settings, history and the audit log are kept).
pub const WIPED_SLOTS: [VaultSlot; 10] = [
    VaultSlot::FamilyMembership,
    VaultSlot::Roster,
    VaultSlot::PeerGrants,
    VaultSlot::DiscoveryCache,
    VaultSlot::VaultRecord,
    VaultSlot::WindowGrants,
    VaultSlot::SetupSession,
    VaultSlot::Unlocked,
    VaultSlot::PendingJoin,
    VaultSlot::GrantAlert,
];

/// EN: Closed list of host effects. Executed in order.
#[derive(Clone, PartialEq, Serialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum VaultEffect {
    Store {
        slot: VaultSlot,
        value: Value,
    },
    /// EN: Re-MAC grants, audit log and roster from the previous to the next grants key.
    Rekey {
        previous: String,
        next: String,
    },
    /// EN: Record the inviting device after a join (no seed).
    JoinedPeer {
        #[serde(rename = "familyId")]
        family_id: String,
        #[serde(rename = "fromDeviceId")]
        from_device_id: String,
        #[serde(rename = "fromDisplayName")]
        from_display_name: String,
    },
}

impl fmt::Debug for VaultEffect {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            VaultEffect::Store { slot, value } => {
                write!(
                    f,
                    "Store({slot:?}, {})",
                    if value.is_null() { "null" } else { "value" }
                )
            }
            VaultEffect::Rekey { .. } => write!(f, "Rekey(redacted)"),
            VaultEffect::JoinedPeer { from_device_id, .. } => {
                write!(f, "JoinedPeer({from_device_id:?})")
            }
        }
    }
}

fn store(slot: VaultSlot, value: Value) -> VaultEffect {
    VaultEffect::Store { slot, value }
}

/// EN: Stable error token shown by the host (`security.vault.*` messages).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct OpError {
    pub code: &'static str,
    pub key_gen: Option<u32>,
}

impl OpError {
    pub const fn new(code: &'static str) -> Self {
        OpError {
            code,
            key_gen: None,
        }
    }

    fn with_key_gen(code: &'static str, key_gen: i64) -> Self {
        OpError {
            code,
            key_gen: u32::try_from(key_gen).ok(),
        }
    }

    pub fn to_value(self) -> Value {
        let mut out = json!({ "ok": false, "error": self.code });
        if let Some(found) = self.key_gen {
            out["keyGen"] = json!(found);
        }
        out
    }
}

impl From<VaultError> for OpError {
    fn from(err: VaultError) -> Self {
        let key_gen = match err {
            VaultError::OlderGeneration { found } | VaultError::NewerGeneration { found } => {
                Some(found)
            }
            _ => None,
        };
        OpError {
            code: err.code(),
            key_gen,
        }
    }
}

pub const LEGACY_PENDING: OpError = OpError::new("legacy_pending");
pub const NO_VAULT: OpError = OpError::new("no_vault");
pub const VAULT_EXISTS: OpError = OpError::new("vault_exists");
pub const LOCKED: OpError = OpError::new("locked");
pub const SESSION_UNAVAILABLE: OpError = OpError::new("session_unavailable");
pub const PASSWORD_TOO_LONG_INPUT: OpError = OpError::new("password_too_long_input");
pub const INVALID_CLOCK: OpError = OpError::new("invalid_clock");
pub const NO_PENDING: OpError = OpError::new("no_pending");

/// EN: One operation. Passwords are passed separately (`Secrets`), never inside this value.
#[derive(Clone)]
pub enum VaultOp {
    Create,
    Unlock,
    Lock,
    Change,
    EnsureFamily,
    JoinFamily(FamilySecret),
    IssueInvite {
        device_id: String,
        display_name: String,
    },
    SessionOpen {
        minutes: u32,
    },
    SessionClose,
    SessionState,
    StageJoin {
        raw: String,
    },
    CancelJoin,
    CompleteJoin,
    PendingJoin,
    PurgeLegacy,
    Reset,
}

fn str_field<'a>(obj: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    obj.get(key)?.as_str()
}

fn has_only(obj: &Map<String, Value>, allowed: &[&str]) -> bool {
    obj.keys().all(|k| allowed.contains(&k.as_str()))
}

impl VaultOp {
    /// EN: `{ "op": "<name>", ...arguments }`; unknown names or fields are refused.
    pub fn from_value(value: &Value) -> Option<Self> {
        let obj = value.as_object()?;
        let name = str_field(obj, "op")?;
        let op = match name {
            "create" => VaultOp::Create,
            "unlock" => VaultOp::Unlock,
            "lock" => VaultOp::Lock,
            "change" => VaultOp::Change,
            "ensure_family" => VaultOp::EnsureFamily,
            "session_close" => VaultOp::SessionClose,
            "session_state" => VaultOp::SessionState,
            "cancel_join" => VaultOp::CancelJoin,
            "complete_join" => VaultOp::CompleteJoin,
            "pending_join" => VaultOp::PendingJoin,
            "purge_legacy" => VaultOp::PurgeLegacy,
            "reset" => VaultOp::Reset,
            "join_family" => {
                if !has_only(obj, &["op", "familyId", "seedB64"]) {
                    return None;
                }
                let seed = Zeroizing::new(str_field(obj, "seedB64")?.to_string());
                let family = FamilySecret::new(str_field(obj, "familyId")?, &seed).ok()?;
                return Some(VaultOp::JoinFamily(family));
            }
            "issue_invite" => {
                if !has_only(obj, &["op", "deviceId", "displayName"]) {
                    return None;
                }
                let device_id = str_field(obj, "deviceId")?;
                let display_name = str_field(obj, "displayName")?;
                if device_id.len() > DEVICE_LABEL_MAX_BYTES
                    || display_name.len() > DEVICE_LABEL_MAX_BYTES
                {
                    return None;
                }
                return Some(VaultOp::IssueInvite {
                    device_id: device_id.to_string(),
                    display_name: display_name.to_string(),
                });
            }
            "session_open" => {
                if !has_only(obj, &["op", "minutes"]) {
                    return None;
                }
                let minutes = u32::try_from(obj.get("minutes")?.as_u64()?).ok()?;
                if !APPROVAL_SESSION_MINUTES.contains(&minutes) {
                    return None;
                }
                return Some(VaultOp::SessionOpen { minutes });
            }
            "stage_join" => {
                if !has_only(obj, &["op", "raw"]) {
                    return None;
                }
                let raw = str_field(obj, "raw")?;
                if raw.len() > INVITE_SCAN_MAX_BYTES * 2 {
                    return None;
                }
                return Some(VaultOp::StageJoin {
                    raw: raw.to_string(),
                });
            }
            _ => return None,
        };
        if obj.len() != 1 {
            return None;
        }
        Some(op)
    }
}

/// EN: Passwords for this call only: `first` = the password (or the current one for `change`),
///     `second` = the new password for `change`.
#[derive(Clone, Copy)]
pub struct Secrets<'a> {
    pub first: &'a str,
    pub second: &'a str,
}

impl<'a> Secrets<'a> {
    pub const NONE: Secrets<'static> = Secrets {
        first: "",
        second: "",
    };

    pub fn one(first: &'a str) -> Self {
        Secrets { first, second: "" }
    }
}

/// EN: Result of an operation: `Ok` extras are merged into `{ "ok": true, ... }`.
pub struct OpOutcome {
    pub result: Result<Map<String, Value>, OpError>,
    pub effects: Vec<VaultEffect>,
}

impl OpOutcome {
    pub fn result_value(&self) -> Value {
        match &self.result {
            Ok(extra) => {
                let mut out = Map::new();
                out.insert("ok".to_string(), Value::Bool(true));
                for (k, v) in extra {
                    out.insert(k.clone(), v.clone());
                }
                Value::Object(out)
            }
            Err(err) => err.to_value(),
        }
    }
}

/// EN: Staged invite (`chrome.storage.session`), interpreted here.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum PendingJoin {
    None,
    Expired,
    Waiting { code: String, saved_at_ms: i64 },
    Joined,
}

/// EN: What a pasted line or bare token contains.
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum InviteScan {
    V2(String),
    Legacy,
    Invalid,
}

fn is_b64url_body(body: &str) -> bool {
    !body.is_empty()
        && body
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'_' || b == b'-')
}

/**
 * EN: Find an invite in a bare token or a pasted CLI line (`sync -pair …`, log echo).
 * JA: 素のトークンや貼り付けた CLI 行（`sync -pair …` · ログのエコー）から招待を取り出す。
 */
pub fn scan_invite_token(raw: &str) -> InviteScan {
    let compact = compact_invite(raw);
    if let Some(at) = compact.find(INVITE_V2_PREFIX) {
        let code = &compact[at..];
        let body = &code[INVITE_V2_PREFIX.len()..];
        let len = code.len();
        if !(INVITE_SCAN_MIN_BYTES..=INVITE_SCAN_MAX_BYTES).contains(&len) || !is_b64url_body(body)
        {
            return InviteScan::Invalid;
        }
        return InviteScan::V2(code.to_string());
    }
    if compact.contains(LEGACY_INVITE_PREFIX) {
        return InviteScan::Legacy;
    }
    InviteScan::Invalid
}

/// EN: Interpret the stored staged-invite record (expired when older than the TTL or from the future).
pub fn parse_pending_join(raw: Option<&Value>, now_ms: i64) -> PendingJoin {
    let Some(obj) = raw.and_then(Value::as_object) else {
        return PendingJoin::None;
    };
    let version_ok = obj
        .get("v")
        .and_then(|v| safe_int(v, PENDING_RECORD_VERSION, PENDING_RECORD_VERSION))
        .is_some();
    let saved_at_ms = obj
        .get("savedAtMs")
        .and_then(|v| safe_int(v, 0, MAX_SAFE_INTEGER));
    let (true, Some(saved_at_ms)) = (version_ok, saved_at_ms) else {
        return PendingJoin::None;
    };
    match obj.get("state").and_then(Value::as_str) {
        Some("waiting") => {
            let Some(code) = obj.get("code").and_then(Value::as_str) else {
                return PendingJoin::None;
            };
            let InviteScan::V2(code) = scan_invite_token(code) else {
                return PendingJoin::None;
            };
            if now_ms < saved_at_ms || now_ms - saved_at_ms > PENDING_JOIN_TTL_MS {
                return PendingJoin::Expired;
            }
            PendingJoin::Waiting { code, saved_at_ms }
        }
        Some("joined") => match obj.get("familyId").and_then(Value::as_str) {
            Some(id) if id.len() <= PENDING_FAMILY_ID_MAX_BYTES => PendingJoin::Joined,
            _ => PendingJoin::None,
        },
        _ => PendingJoin::None,
    }
}

/// EN: Status and staged invite, for the dialogue and the status line.
pub struct StorageView {
    pub state: VaultStorageState,
    pub pending: PendingJoin,
    pub session_available: bool,
}

pub fn storage_view(storage: &VaultStorage, now_ms: i64) -> StorageView {
    StorageView {
        state: vault_storage_state(
            storage.legacy_membership,
            storage.vault_record.as_ref(),
            storage.unlocked.as_ref(),
        ),
        pending: parse_pending_join(storage.pending_join.as_ref(), now_ms),
        session_available: storage.session_available,
    }
}

fn too_long(password: &str) -> bool {
    password.len() > INPUT_PASSWORD_MAX_BYTES
}

/// EN: Operations that need an existing, current-generation vault.
fn require_usable(status: &VaultStatus) -> Result<(), OpError> {
    match status {
        VaultStatus::Legacy => Err(LEGACY_PENDING),
        VaultStatus::None => Err(NO_VAULT),
        VaultStatus::Newer { key_gen } => Err(OpError::with_key_gen("newer_vault", *key_gen)),
        VaultStatus::Locked { .. } | VaultStatus::Unlocked { .. } => Ok(()),
    }
}

fn require_session(view: &StorageView) -> Result<(), OpError> {
    if view.session_available {
        Ok(())
    } else {
        Err(SESSION_UNAVAILABLE)
    }
}

fn stored_doc(view: &StorageView) -> Result<(VaultDoc, String), OpError> {
    let Some(record) = view.state.record.as_ref() else {
        return Err(NO_VAULT);
    };
    let value = serde_json::to_value(&record.doc).map_err(|_| VaultError::InvalidDocument)?;
    let doc: VaultDoc = serde_json::from_value(value).map_err(|_| VaultError::InvalidDocument)?;
    Ok((doc, record.joined_at.clone()))
}

/// EN: Keys, Family and approval of the trusted unlocked state (`locked` without one).
fn trusted_parts(
    view: &StorageView,
) -> Result<(VaultKeys, Option<FamilySecret>, Option<i64>), OpError> {
    let Some(trusted) = view.state.trusted.as_ref() else {
        return Err(LOCKED);
    };
    let wire = VaultKeysWire {
        vault: trusted.keys.vault.clone(),
        grants: trusted.keys.grants.clone(),
        invite: trusted.keys.invite.clone(),
    };
    let keys = VaultKeys::from_wire(&wire)?;
    let family = match (trusted.family_id.as_deref(), trusted.seed_b64.as_deref()) {
        (Some(id), Some(seed)) => Some(FamilySecret::new(id, seed)?),
        _ => None,
    };
    Ok((keys, family, trusted.approval_expires_at_ms))
}

fn unlocked_value(
    keys: &VaultKeys,
    family: Option<&FamilySecret>,
    approval_expires_at_ms: Option<i64>,
    now_ms: i64,
) -> Value {
    let wire = keys.to_wire();
    json!({
        "v": crate::storage_state::UNLOCKED_STATE_VERSION,
        "keyGen": FAMILY_KEY_GENERATION,
        "familyId": family.map(|f| f.family_id.clone()),
        "seedB64": family.map(|f| f.seed_b64.to_string()),
        "keys": { "vault": wire.vault, "grants": wire.grants, "invite": wire.invite },
        "approvalExpiresAtMs": approval_expires_at_ms,
        "unlockedAt": now_ms,
    })
}

fn record_value(doc: &VaultDoc, joined_at: &str) -> Result<Value, OpError> {
    let doc = serde_json::to_value(doc).map_err(|_| VaultError::InvalidDocument)?;
    Ok(json!({
        "version": crate::storage_state::VAULT_RECORD_VERSION,
        "doc": doc,
        "joinedAt": joined_at,
    }))
}

fn now_iso(env: &OpEnv<'_>) -> Result<String, OpError> {
    iso_from_ms(env.now_ms).ok_or(INVALID_CLOCK)
}

type Planned = Result<(Map<String, Value>, Vec<VaultEffect>), OpError>;

fn done(effects: Vec<VaultEffect>) -> Planned {
    Ok((Map::new(), effects))
}

fn create(view: &StorageView, password: &str, env: &OpEnv<'_>) -> Planned {
    if too_long(password) {
        return Err(PASSWORD_TOO_LONG_INPUT);
    }
    match view.state.status {
        VaultStatus::Legacy => return Err(LEGACY_PENDING),
        VaultStatus::None => {}
        _ => return Err(VAULT_EXISTS),
    }
    require_session(view)?;
    let (doc, keys) = create_vault_with(
        password,
        None,
        &env.entropy.salt,
        &env.entropy.seal_nonce,
        env.derive,
    )?;
    done(vec![
        store(VaultSlot::VaultRecord, record_value(&doc, "")?),
        store(
            VaultSlot::Unlocked,
            unlocked_value(&keys, None, None, env.now_ms),
        ),
    ])
}

fn unlock(view: &StorageView, password: &str, env: &OpEnv<'_>) -> Planned {
    if too_long(password) {
        return Err(PASSWORD_TOO_LONG_INPUT);
    }
    require_usable(&view.state.status)?;
    require_session(view)?;
    let (doc, _) = stored_doc(view)?;
    let (keys, family) = open_vault_with(password, &doc, env.derive)?;
    done(vec![store(
        VaultSlot::Unlocked,
        unlocked_value(&keys, family.as_ref(), None, env.now_ms),
    )])
}

/**
 * EN: New password → new salt and sub-keys; the Family secret is kept. Grants, the audit log and
 *     the roster are re-MACed first (`rekey`), then the new document and keys are stored. An
 *     open approval session survives only when it belonged to the trusted unlocked state.
 * JA: 新しいパスワードで salt とサブ鍵を作り直す（Family 鍵は維持）。先に許可 · 監査記録 · 名簿の MAC を
 *     付け直し（`rekey`）、その後に新しい文書と鍵を保存する。承認セッションは信用した解錠状態のものだけ引き継ぐ。
 */
fn change(view: &StorageView, current: &str, next: &str, env: &OpEnv<'_>) -> Planned {
    if too_long(current) || too_long(next) {
        return Err(PASSWORD_TOO_LONG_INPUT);
    }
    require_usable(&view.state.status)?;
    require_session(view)?;
    let (doc, joined_at) = stored_doc(view)?;
    let (old_keys, family) = open_vault_with(current, &doc, env.derive)?;
    let (next_doc, next_keys) = create_vault_with(
        next,
        family.as_ref(),
        &env.entropy.salt,
        &env.entropy.seal_nonce,
        env.derive,
    )?;
    let approval = view
        .state
        .trusted
        .as_ref()
        .and_then(|u| u.approval_expires_at_ms);
    let previous = old_keys.to_wire();
    let following = next_keys.to_wire();
    done(vec![
        VaultEffect::Rekey {
            previous: previous.grants.clone(),
            next: following.grants.clone(),
        },
        store(VaultSlot::VaultRecord, record_value(&next_doc, &joined_at)?),
        store(
            VaultSlot::Unlocked,
            unlocked_value(&next_keys, family.as_ref(), approval, env.now_ms),
        ),
    ])
}

/// EN: Seal `family` into the unlocked vault with the trusted keys (approval kept).
fn reseal_family(view: &StorageView, family: FamilySecret, env: &OpEnv<'_>) -> Planned {
    let (keys, _, approval) = trusted_parts(view)?;
    let (doc, _) = stored_doc(view)?;
    require_session(view)?;
    let next = reseal_vault(&keys, &doc, Some(&family), &env.entropy.reseal_nonce)?;
    let joined_at = now_iso(env)?;
    done(vec![
        store(VaultSlot::VaultRecord, record_value(&next, &joined_at)?),
        store(
            VaultSlot::Unlocked,
            unlocked_value(&keys, Some(&family), approval, env.now_ms),
        ),
    ])
}

fn ensure_family(view: &StorageView, env: &OpEnv<'_>) -> Planned {
    let (_, family, _) = trusted_parts(view)?;
    if family.is_some() {
        return done(Vec::new());
    }
    let created = env.entropy.new_family()?;
    reseal_family(view, created, env)
}

fn issue_invite(
    view: &StorageView,
    device_id: &str,
    display_name: &str,
    env: &OpEnv<'_>,
) -> Planned {
    let (keys, family, _) = trusted_parts(view)?;
    let Some(family) = family else {
        return Err(VaultError::InvalidFamily.into());
    };
    let (doc, _) = stored_doc(view)?;
    open_vault_with_keys(&keys, &doc)?;
    let plain = InvitePlain {
        family_id: family.family_id.clone(),
        seed_b64: family.seed_b64.to_string(),
        from_device_id: device_id.to_string(),
        from_display_name: display_name.to_string(),
    };
    let code = seal_invite(&keys, &doc.kdf, &plain, &env.entropy.reseal_nonce)?;
    let mut extra = Map::new();
    extra.insert("code".to_string(), Value::String(code));
    Ok((extra, Vec::new()))
}

/**
 * EN: sudo-style approval session: the password is checked against the vault, then a 5 / 15-minute
 *     session is (re)opened. Also unlocks the vault when it was locked.
 * JA: sudo 式承認セッション。パスワードを金庫で確かめ、5 / 15 分のセッションを開く（ロック中なら解錠も兼ねる）。
 */
fn session_open(view: &StorageView, password: &str, minutes: u32, env: &OpEnv<'_>) -> Planned {
    if too_long(password) {
        return Err(PASSWORD_TOO_LONG_INPUT);
    }
    require_usable(&view.state.status)?;
    require_session(view)?;
    let (doc, _) = stored_doc(view)?;
    let (keys, family) = open_vault_with(password, &doc, env.derive)?;
    let expires_at_ms = approval_session_expiry(minutes, env.now_ms).ok_or(INVALID_CLOCK)?;
    done(vec![store(
        VaultSlot::Unlocked,
        unlocked_value(&keys, family.as_ref(), Some(expires_at_ms), env.now_ms),
    )])
}

/// EN: End the approval session but keep the vault unlocked (closed prompt window = sudo ticket).
fn session_close(view: &StorageView) -> Planned {
    let Some(unlocked) = view.state.unlocked.as_ref() else {
        return done(Vec::new());
    };
    if unlocked.approval_expires_at_ms.is_none() {
        return done(Vec::new());
    }
    let next = StoredUnlocked {
        approval_expires_at_ms: None,
        ..unlocked.clone()
    };
    let value = serde_json::to_value(&next).map_err(|_| VaultError::InvalidKey)?;
    done(vec![store(VaultSlot::Unlocked, value)])
}

fn session_state(view: &StorageView, env: &OpEnv<'_>) -> Planned {
    let expires = view
        .state
        .trusted
        .as_ref()
        .and_then(|u| u.approval_expires_at_ms);
    let mut extra = Map::new();
    extra.insert(
        "active".to_string(),
        Value::Bool(approval_session_active(expires, env.now_ms)),
    );
    extra.insert("expiresAtMs".to_string(), json!(expires));
    Ok((extra, Vec::new()))
}

/// EN: `sync -pair <bmxt-inv2.…>` stages the code (header checked); the password comes later.
fn stage_join(view: &StorageView, raw: &str, env: &OpEnv<'_>) -> Planned {
    let code = match scan_invite_token(raw) {
        InviteScan::V2(code) => code,
        InviteScan::Legacy => return Err(VaultError::LegacyInvite.into()),
        InviteScan::Invalid => return Err(VaultError::InvalidInvite.into()),
    };
    match view.state.status {
        VaultStatus::Legacy => return Err(LEGACY_PENDING),
        VaultStatus::Newer { key_gen } => {
            return Err(OpError::with_key_gen("newer_vault", key_gen))
        }
        _ => {}
    }
    if let Err(err) = inspect_invite(&code) {
        return match err {
            VaultError::LegacyInvite
            | VaultError::OlderGeneration { .. }
            | VaultError::NewerGeneration { .. } => Err(err.into()),
            _ => Err(VaultError::InvalidInvite.into()),
        };
    }
    require_session(view)?;
    done(vec![store(
        VaultSlot::PendingJoin,
        json!({ "v": PENDING_RECORD_VERSION, "state": "waiting", "code": code, "savedAtMs": env.now_ms }),
    )])
}

fn pending_join(view: &StorageView) -> Planned {
    let mut extra = Map::new();
    let mut effects = Vec::new();
    match &view.pending {
        PendingJoin::Waiting { saved_at_ms, .. } => {
            extra.insert("state".to_string(), json!("waiting"));
            extra.insert("savedAtMs".to_string(), json!(saved_at_ms));
        }
        PendingJoin::Joined => {
            extra.insert("state".to_string(), json!("joined"));
        }
        PendingJoin::Expired => {
            extra.insert("state".to_string(), json!("none"));
            effects.push(store(VaultSlot::PendingJoin, Value::Null));
        }
        PendingJoin::None => {
            extra.insert("state".to_string(), json!("none"));
        }
    }
    Ok((extra, effects))
}

/**
 * EN: Open the staged invite with the (shared) password, set up / unlock this vault with the same
 *     password when needed, then seal the Family into it and record the inviting device.
 * JA: 預けた招待を（共通の）パスワードで開き、必要なら同じパスワードで金庫を作成 · 解錠してから
 *     Family 鍵を封印し、招待元の端末を記録する。
 */
fn complete_join(view: &StorageView, password: &str, env: &OpEnv<'_>) -> Planned {
    if too_long(password) {
        return Err(PASSWORD_TOO_LONG_INPUT);
    }
    let PendingJoin::Waiting { code, .. } = &view.pending else {
        return Err(NO_PENDING);
    };
    let plain = open_invite_with(password, code, env.derive)?;
    let family = plain.family_secret()?;
    let joined_at = now_iso(env)?;
    let mut effects = match &view.state.status {
        VaultStatus::Legacy => return Err(LEGACY_PENDING),
        VaultStatus::Newer { key_gen } => {
            return Err(OpError::with_key_gen("newer_vault", *key_gen))
        }
        VaultStatus::None => {
            require_session(view)?;
            let (doc, keys) = create_vault_with(
                password,
                Some(&family),
                &env.entropy.salt,
                &env.entropy.seal_nonce,
                env.derive,
            )?;
            vec![
                store(VaultSlot::VaultRecord, record_value(&doc, &joined_at)?),
                store(
                    VaultSlot::Unlocked,
                    unlocked_value(&keys, Some(&family), None, env.now_ms),
                ),
            ]
        }
        VaultStatus::Locked { .. } => {
            require_session(view)?;
            let (doc, _) = stored_doc(view)?;
            let (keys, _) = open_vault_with(password, &doc, env.derive)?;
            let next = reseal_vault(&keys, &doc, Some(&family), &env.entropy.reseal_nonce)?;
            vec![
                store(VaultSlot::VaultRecord, record_value(&next, &joined_at)?),
                store(
                    VaultSlot::Unlocked,
                    unlocked_value(&keys, Some(&family), None, env.now_ms),
                ),
            ]
        }
        VaultStatus::Unlocked { .. } => reseal_family(view, family.clone(), env)?.1,
    };
    effects.push(VaultEffect::JoinedPeer {
        family_id: plain.family_id.clone(),
        from_device_id: plain.from_device_id.clone(),
        from_display_name: plain.from_display_name.clone(),
    });
    effects.push(store(
        VaultSlot::PendingJoin,
        json!({ "v": PENDING_RECORD_VERSION, "state": "joined", "familyId": plain.family_id, "savedAtMs": env.now_ms }),
    ));
    let mut extra = Map::new();
    extra.insert("familyId".to_string(), json!(plain.family_id));
    extra.insert("fromDeviceId".to_string(), json!(plain.from_device_id));
    extra.insert(
        "fromDisplayName".to_string(),
        json!(plain.from_display_name),
    );
    Ok((extra, effects))
}

fn wipe() -> Vec<VaultEffect> {
    WIPED_SLOTS
        .iter()
        .map(|slot| store(*slot, Value::Null))
        .collect()
}

/// EN: Pre-§36 data purge: only while legacy data is pending, so a current vault is never wiped.
fn purge_legacy(view: &StorageView) -> Planned {
    let purged = matches!(view.state.status, VaultStatus::Legacy);
    let mut extra = Map::new();
    extra.insert("purged".to_string(), Value::Bool(purged));
    let effects = if purged { wipe() } else { Vec::new() };
    Ok((extra, effects))
}

/// EN: Run one operation. On error nothing is stored.
pub fn run_vault_op(
    storage: &VaultStorage,
    op: &VaultOp,
    secrets: Secrets<'_>,
    env: &OpEnv<'_>,
) -> OpOutcome {
    let view = storage_view(storage, env.now_ms);
    run_on_view(&view, op, secrets, env)
}

pub(crate) fn run_on_view(
    view: &StorageView,
    op: &VaultOp,
    secrets: Secrets<'_>,
    env: &OpEnv<'_>,
) -> OpOutcome {
    let planned = match op {
        VaultOp::Create => create(view, secrets.first, env),
        VaultOp::Unlock => unlock(view, secrets.first, env),
        VaultOp::Lock => done(vec![store(VaultSlot::Unlocked, Value::Null)]),
        VaultOp::Change => change(view, secrets.first, secrets.second, env),
        VaultOp::EnsureFamily => ensure_family(view, env),
        VaultOp::JoinFamily(family) => reseal_family(view, family.clone(), env),
        VaultOp::IssueInvite {
            device_id,
            display_name,
        } => issue_invite(view, device_id, display_name, env),
        VaultOp::SessionOpen { minutes } => session_open(view, secrets.first, *minutes, env),
        VaultOp::SessionClose => session_close(view),
        VaultOp::SessionState => session_state(view, env),
        VaultOp::StageJoin { raw } => stage_join(view, raw, env),
        VaultOp::CancelJoin => done(vec![store(VaultSlot::PendingJoin, Value::Null)]),
        VaultOp::CompleteJoin => complete_join(view, secrets.first, env),
        VaultOp::PendingJoin => pending_join(view),
        VaultOp::PurgeLegacy => purge_legacy(view),
        VaultOp::Reset => done(wipe()),
    };
    match planned {
        Ok((extra, effects)) => OpOutcome {
            result: Ok(extra),
            effects,
        },
        Err(err) => OpOutcome {
            result: Err(err),
            effects: Vec::new(),
        },
    }
}
