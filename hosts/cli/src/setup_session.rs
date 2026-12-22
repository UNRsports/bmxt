//! EN: `bmxt setup` daemon-side state (todo §33) — claim token (5 min, single use), ECDH + SAS,
//!     terminal approval, sealed result delivery, setup session (10 min) for settings auto-accept.
//!     Lives only in the door owner's memory; nothing here is written to disk.
//! JA: `bmxt setup` の daemon 側状態（todo §33）。引き換え券（5 分・1 回限り）、ECDH と SAS、
//!     端末での承認、暗号化結果の受け渡し、設定自動受け入れ用のセットアップセッション（10 分）。
//!     door 所有プロセスのメモリにだけ置き、ディスクには書かない。

use std::sync::{Mutex, OnceLock};

use anyhow::{anyhow, Result};
use bmxt_family::{
    claim_token_digest, claim_token_matches, generate_setup_claim_token, generate_setup_opaque_id,
    SetupClaimResultPlain, SetupEphemeral, SetupKeys, SetupSealedResult, SETUP_CLAIM_TTL_MS,
    SETUP_SESSION_TTL_MS,
};
use serde::{Deserialize, Serialize};

use crate::config::CliConfig;
use crate::door::DOOR_PORT;

const MAX_EXT_VERSION_BYTES: usize = 32;
const MAX_BROWSER_BYTES: usize = 32;
const MAX_FEATURES: usize = 64;
const MAX_FEATURE_BYTES: usize = 48;
const MAX_DEVICE_ID_BYTES: usize = 64;

/// EN: Why a claim / poll was refused (mapped to HTTP status by the door).
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SetupRefusal {
    /// EN: No setup in progress (routes behave as absent → 404).
    NoSetup,
    /// EN: Claim window (5 min) elapsed.
    Expired,
    /// EN: Token mismatch or malformed request.
    Forbidden,
    /// EN: Token already used / second claim (race) — setup is aborted.
    Conflict,
    /// EN: User rejected the SAS in the terminal.
    Rejected,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupBeginInfo {
    pub url: String,
    pub claim_expires_at_ms: i64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimAccepted {
    pub claim_id: String,
    pub daemon_public_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ClaimRequest {
    pub claim_token: String,
    pub ext_public_b64: String,
    #[serde(default)]
    pub ext_version: String,
    #[serde(default)]
    pub features: Vec<String>,
    #[serde(default)]
    pub browser: String,
    #[serde(default)]
    pub device_id: String,
    #[serde(default)]
    pub settings_customized: bool,
}

/// EN: Snapshot for the TUI (CLI-only hub rpc). Never contains the token or the seed.
#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SetupStatus {
    pub phase: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub sas: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ext_version: Option<String>,
    #[serde(default)]
    pub ext_features: Vec<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub browser: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub ext_device_id: Option<String>,
    #[serde(default)]
    pub ext_settings_customized: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub setup_session_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub session_expires_at_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub claim_expires_at_ms: Option<i64>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub reason: Option<String>,
}

struct ClaimerInfo {
    claim_id: String,
    ext_version: String,
    features: Vec<String>,
    browser: String,
    device_id: String,
    settings_customized: bool,
}

enum ClaimState {
    AwaitingClaim,
    PendingApproval {
        claimer: ClaimerInfo,
        keys: SetupKeys,
    },
    Approved {
        claimer: ClaimerInfo,
        sealed: SetupSealedResult,
    },
    Delivered {
        claimer: ClaimerInfo,
    },
    Aborted {
        reason: &'static str,
    },
}

struct SessionGrant {
    session_id: String,
    expires_at_ms: i64,
    consumed: bool,
}

struct ActiveSetup {
    token_digest: [u8; 32],
    claim_expires_at_ms: i64,
    claim: ClaimState,
    session: Option<SessionGrant>,
}

static SETUP: OnceLock<Mutex<Option<ActiveSetup>>> = OnceLock::new();

fn setup_lock() -> &'static Mutex<Option<ActiveSetup>> {
    SETUP.get_or_init(|| Mutex::new(None))
}

fn now_ms() -> i64 {
    chrono::Utc::now().timestamp_millis()
}

fn sanitize_short(raw: &str, max: usize) -> String {
    raw.chars()
        .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_' | '+'))
        .take(max)
        .collect()
}

/** EN: Keep the extension device id only when it is entirely well formed (used as a push target). */
fn well_formed_device_id(raw: &str) -> String {
    let trimmed = raw.trim();
    let ok = !trimmed.is_empty()
        && trimmed.len() <= MAX_DEVICE_ID_BYTES
        && trimmed
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || matches!(c, '-' | '_'));
    if ok {
        trimmed.to_string()
    } else {
        String::new()
    }
}

fn sanitize_features(raw: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in raw.iter().take(MAX_FEATURES) {
        let well_formed = !item.is_empty()
            && item.len() <= MAX_FEATURE_BYTES
            && item
                .chars()
                .all(|c| c.is_ascii_lowercase() || c.is_ascii_digit() || c == '_');
        if well_formed && !out.contains(item) {
            out.push(item.clone());
        }
    }
    out
}

/**
 * EN: Start (or restart) setup: new claim token, 5-minute window. Returns the page URL with the
 *     token in the fragment (never sent to the server by browsers).
 * JA: セットアップを開始（再開始）する。新しい引き換え券、5 分の受付期間。券はフラグメントに入れる。
 */
pub fn begin() -> Result<SetupBeginInfo> {
    let token = generate_setup_claim_token();
    let claim_expires_at_ms = now_ms() + SETUP_CLAIM_TTL_MS;
    let active = ActiveSetup {
        token_digest: claim_token_digest(&token),
        claim_expires_at_ms,
        claim: ClaimState::AwaitingClaim,
        session: None,
    };
    let mut guard = setup_lock()
        .lock()
        .map_err(|_| anyhow!("setup state poisoned"))?;
    *guard = Some(active);
    Ok(SetupBeginInfo {
        url: format!("http://127.0.0.1:{DOOR_PORT}/setup#c={token}"),
        claim_expires_at_ms,
    })
}

/** EN: Drop all setup state (routes go back to 404). */
pub fn cancel() {
    if let Ok(mut guard) = setup_lock().lock() {
        *guard = None;
    }
}

/**
 * EN: True while the setup page should be served (claim window open or session alive).
 * JA: セットアップページを配信すべき間 true（受付期間中、またはセッション有効中）。
 */
pub fn page_available() -> bool {
    let Ok(guard) = setup_lock().lock() else {
        return false;
    };
    let Some(active) = guard.as_ref() else {
        return false;
    };
    let now = now_ms();
    if now < active.claim_expires_at_ms {
        return true;
    }
    match &active.session {
        Some(grant) => now < grant.expires_at_ms,
        None => false,
    }
}

/**
 * EN: Extension claims with the token + its ephemeral public key. Second claim aborts the setup.
 * JA: 拡張が券と使い捨て公開鍵で引き換えを要求する。2 件目の claim はセットアップを中止する。
 */
pub fn claim(request: &ClaimRequest) -> std::result::Result<ClaimAccepted, SetupRefusal> {
    let mut guard = setup_lock().lock().map_err(|_| SetupRefusal::NoSetup)?;
    let Some(active) = guard.as_mut() else {
        return Err(SetupRefusal::NoSetup);
    };
    if now_ms() >= active.claim_expires_at_ms {
        return Err(SetupRefusal::Expired);
    }
    if !claim_token_matches(&active.token_digest, request.claim_token.trim()) {
        return Err(SetupRefusal::Forbidden);
    }
    match active.claim {
        ClaimState::AwaitingClaim => {}
        ClaimState::Aborted { .. } => return Err(SetupRefusal::Conflict),
        _ => {
            // EN: Same token used twice → possible interception; abort for everyone.
            active.claim = ClaimState::Aborted {
                reason: "duplicate_claim",
            };
            return Err(SetupRefusal::Conflict);
        }
    }
    let ephemeral = SetupEphemeral::generate();
    let keys = ephemeral
        .derive(&active.token_digest, request.ext_public_b64.trim())
        .map_err(|_| SetupRefusal::Forbidden)?;
    let claimer = ClaimerInfo {
        claim_id: generate_setup_opaque_id(),
        ext_version: sanitize_short(&request.ext_version, MAX_EXT_VERSION_BYTES),
        features: sanitize_features(&request.features),
        browser: sanitize_short(&request.browser, MAX_BROWSER_BYTES),
        device_id: well_formed_device_id(&request.device_id),
        settings_customized: request.settings_customized,
    };
    let accepted = ClaimAccepted {
        claim_id: claimer.claim_id.clone(),
        daemon_public_b64: ephemeral.public_b64().to_string(),
    };
    active.claim = ClaimState::PendingApproval { claimer, keys };
    Ok(accepted)
}

/**
 * EN: Terminal decision on the SAS. Accept seals the Family secret + a new 10-minute session.
 * JA: SAS に対する端末での判断。承認すると Family の秘密と 10 分のセッションを暗号化して用意する。
 */
pub fn approve(cfg: &CliConfig, accept: bool) -> Result<()> {
    let mut guard = setup_lock()
        .lock()
        .map_err(|_| anyhow!("setup state poisoned"))?;
    let Some(active) = guard.as_mut() else {
        return Err(anyhow!("no setup in progress"));
    };
    if now_ms() >= active.claim_expires_at_ms {
        active.claim = ClaimState::Aborted { reason: "expired" };
        return Err(anyhow!("setup claim window expired"));
    }
    let previous = std::mem::replace(&mut active.claim, ClaimState::AwaitingClaim);
    let ClaimState::PendingApproval { claimer, keys } = previous else {
        active.claim = previous;
        return Err(anyhow!("no claim awaiting approval"));
    };
    if !accept {
        active.claim = ClaimState::Aborted {
            reason: "user_rejected",
        };
        return Ok(());
    }
    let (family_id, seed_b64) = cfg.require_family()?;
    let session_id = generate_setup_opaque_id();
    let session_expires_at_ms = now_ms() + SETUP_SESSION_TTL_MS;
    let plain = SetupClaimResultPlain {
        v: 1,
        key_gen: bmxt_vault::FAMILY_KEY_GENERATION,
        family_id: family_id.to_string(),
        seed_b64: seed_b64.to_string(),
        from_device_id: cfg.device_id.clone(),
        from_display_name: cfg.display_name.clone(),
        setup_session_id: session_id.clone(),
        session_expires_at_ms,
        cli_version: env!("CARGO_PKG_VERSION").to_string(),
        features: bmxt_sync_wire::BMXT_COMPAT_FEATURES
            .iter()
            .map(|f| f.to_string())
            .collect(),
    };
    let sealed = keys
        .seal_result(&claimer.claim_id, &plain)
        .map_err(|e| anyhow!(e))?;
    active.claim = ClaimState::Approved { claimer, sealed };
    active.session = Some(SessionGrant {
        session_id,
        expires_at_ms: session_expires_at_ms,
        consumed: false,
    });
    Ok(())
}

/**
 * EN: Extension polls for the sealed result. `Ok(None)` = still waiting for terminal approval.
 *     The result is handed out exactly once.
 * JA: 拡張が暗号化結果を問い合わせる。`Ok(None)` は端末承認待ち。結果は 1 回だけ渡す。
 */
pub fn poll_result(claim_id: &str) -> std::result::Result<Option<SetupSealedResult>, SetupRefusal> {
    let mut guard = setup_lock().lock().map_err(|_| SetupRefusal::NoSetup)?;
    let Some(active) = guard.as_mut() else {
        return Err(SetupRefusal::NoSetup);
    };
    let previous = std::mem::replace(&mut active.claim, ClaimState::AwaitingClaim);
    match previous {
        ClaimState::PendingApproval { claimer, keys } => {
            let matches = claimer.claim_id == claim_id;
            active.claim = ClaimState::PendingApproval { claimer, keys };
            if !matches {
                return Err(SetupRefusal::Forbidden);
            }
            if now_ms() >= active.claim_expires_at_ms {
                return Err(SetupRefusal::Expired);
            }
            Ok(None)
        }
        ClaimState::Approved { claimer, sealed } => {
            if claimer.claim_id != claim_id {
                active.claim = ClaimState::Approved { claimer, sealed };
                return Err(SetupRefusal::Forbidden);
            }
            active.claim = ClaimState::Delivered { claimer };
            Ok(Some(sealed))
        }
        ClaimState::Aborted { reason } => {
            active.claim = ClaimState::Aborted { reason };
            if reason == "user_rejected" {
                return Err(SetupRefusal::Rejected);
            }
            Err(SetupRefusal::Conflict)
        }
        other => {
            active.claim = other;
            Err(SetupRefusal::Conflict)
        }
    }
}

/**
 * EN: Validate a setup session id presented over WebRTC (settings push window). Consumes on commit.
 * JA: WebRTC 経由で提示されたセットアップセッション ID を検証する（設定 push の期間）。commit で消費。
 */
pub fn session_is_open(session_id: &str) -> bool {
    let Ok(guard) = setup_lock().lock() else {
        return false;
    };
    let Some(active) = guard.as_ref() else {
        return false;
    };
    match &active.session {
        Some(grant) => {
            grant.session_id == session_id && !grant.consumed && now_ms() < grant.expires_at_ms
        }
        None => false,
    }
}

pub fn consume_session(session_id: &str) {
    if let Ok(mut guard) = setup_lock().lock() {
        if let Some(active) = guard.as_mut() {
            if let Some(grant) = active.session.as_mut() {
                if grant.session_id == session_id {
                    grant.consumed = true;
                }
            }
        }
    }
}

pub fn status() -> SetupStatus {
    let Ok(guard) = setup_lock().lock() else {
        return SetupStatus {
            phase: "none".into(),
            ..SetupStatus::default()
        };
    };
    let Some(active) = guard.as_ref() else {
        return SetupStatus {
            phase: "none".into(),
            ..SetupStatus::default()
        };
    };
    let now = now_ms();
    let mut out = SetupStatus {
        claim_expires_at_ms: Some(active.claim_expires_at_ms),
        ..SetupStatus::default()
    };
    if let Some(grant) = &active.session {
        out.setup_session_id = Some(grant.session_id.clone());
        out.session_expires_at_ms = Some(grant.expires_at_ms);
    }
    let fill_claimer = |out: &mut SetupStatus, claimer: &ClaimerInfo| {
        out.ext_version = Some(claimer.ext_version.clone());
        out.ext_features = claimer.features.clone();
        out.browser = Some(claimer.browser.clone());
        out.ext_settings_customized = claimer.settings_customized;
        if !claimer.device_id.is_empty() {
            out.ext_device_id = Some(claimer.device_id.clone());
        }
    };
    match &active.claim {
        ClaimState::AwaitingClaim => {
            out.phase = if now >= active.claim_expires_at_ms {
                "expired".into()
            } else {
                "awaiting_claim".into()
            };
        }
        ClaimState::PendingApproval { claimer, keys } => {
            fill_claimer(&mut out, claimer);
            if now >= active.claim_expires_at_ms {
                out.phase = "expired".into();
            } else {
                out.phase = "pending_approval".into();
                out.sas = Some(keys.sas.clone());
            }
        }
        ClaimState::Approved { claimer, .. } => {
            fill_claimer(&mut out, claimer);
            out.phase = "approved".into();
        }
        ClaimState::Delivered { claimer } => {
            fill_claimer(&mut out, claimer);
            out.phase = "delivered".into();
        }
        ClaimState::Aborted { reason } => {
            out.phase = "aborted".into();
            out.reason = Some((*reason).to_string());
        }
    }
    out
}

#[cfg(test)]
pub(crate) fn test_lock() -> std::sync::MutexGuard<'static, ()> {
    static TEST_MUTEX: OnceLock<Mutex<()>> = OnceLock::new();
    TEST_MUTEX
        .get_or_init(|| Mutex::new(()))
        .lock()
        .unwrap_or_else(|poisoned| poisoned.into_inner())
}

#[cfg(test)]
pub(crate) fn test_cfg(with_family: bool) -> CliConfig {
    use bmxt_vault::{create_vault, FamilySecret, NONCE_BYTES, SALT_BYTES};
    let mut cfg = CliConfig::new_identity("test-device".into(), "terminal@test".into());
    let (family_id, seed_b64) = bmxt_family::generate_family_seed();
    let family = FamilySecret::new(&family_id, &seed_b64).expect("family");
    let sealed = with_family.then_some(&family);
    let (doc, keys) = create_vault(
        "test password 123",
        sealed,
        &[7u8; SALT_BYTES],
        &[8u8; NONCE_BYTES],
    )
    .expect("test vault");
    cfg.vault = Some(doc);
    cfg.unlocked = Some(crate::config::UnlockedVault {
        keys,
        family: with_family.then_some(family),
    });
    cfg
}

#[cfg(test)]
mod tests {
    use super::*;

    fn token_from_url(url: &str) -> String {
        url.split_once("#c=").expect("fragment").1.to_string()
    }

    fn ext_public() -> String {
        SetupEphemeral::generate().public_b64().to_string()
    }

    fn request(token: &str) -> ClaimRequest {
        ClaimRequest {
            claim_token: token.to_string(),
            ext_public_b64: ext_public(),
            ext_version: "0.97.0".into(),
            features: vec!["setup_session".into(), "BAD<script>".into()],
            browser: "chrome".into(),
            device_id: "ext-device".into(),
            settings_customized: true,
        }
    }

    #[test]
    fn claim_flow_requires_approval_and_delivers_once() {
        let _serial = test_lock();
        let info = begin().expect("begin");
        let token = token_from_url(&info.url);
        assert!(page_available());

        assert_eq!(
            claim(&request("wrong")).unwrap_err(),
            SetupRefusal::Forbidden
        );
        let accepted = claim(&request(&token)).expect("claim");
        assert_eq!(poll_result(&accepted.claim_id).expect("pending"), None);
        let st = status();
        assert_eq!(st.phase, "pending_approval");
        assert_eq!(st.sas.as_deref().map(str::len), Some(6));
        assert_eq!(st.ext_features, vec!["setup_session".to_string()]);
        assert_eq!(st.ext_device_id.as_deref(), Some("ext-device"));

        let cfg = test_cfg(true);
        approve(&cfg, true).expect("approve");
        let sealed = poll_result(&accepted.claim_id).expect("result");
        assert!(sealed.is_some());
        assert_eq!(
            poll_result(&accepted.claim_id).unwrap_err(),
            SetupRefusal::Conflict
        );

        let session_id = status().setup_session_id.expect("session");
        assert!(session_is_open(&session_id));
        consume_session(&session_id);
        assert!(!session_is_open(&session_id));
        cancel();
        assert!(!page_available());
    }

    #[test]
    fn second_claim_aborts_setup() {
        let _serial = test_lock();
        let info = begin().expect("begin");
        let token = token_from_url(&info.url);
        let first = claim(&request(&token)).expect("first");
        assert_eq!(claim(&request(&token)).unwrap_err(), SetupRefusal::Conflict);
        assert_eq!(
            poll_result(&first.claim_id).unwrap_err(),
            SetupRefusal::Conflict
        );
        assert_eq!(status().phase, "aborted");
        cancel();
    }

    #[test]
    fn rejection_is_reported_to_extension() {
        let _serial = test_lock();
        let info = begin().expect("begin");
        let token = token_from_url(&info.url);
        let accepted = claim(&request(&token)).expect("claim");
        let cfg = test_cfg(false);
        approve(&cfg, false).expect("reject");
        assert_eq!(
            poll_result(&accepted.claim_id).unwrap_err(),
            SetupRefusal::Rejected
        );
        cancel();
    }

    #[test]
    fn no_setup_means_absent() {
        let _serial = test_lock();
        cancel();
        assert!(!page_available());
        assert_eq!(claim(&request("x")).unwrap_err(), SetupRefusal::NoSetup);
    }
}
