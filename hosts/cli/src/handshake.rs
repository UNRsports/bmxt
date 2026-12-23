use std::sync::{Mutex, OnceLock};

use anyhow::{anyhow, Result};
use bmxt_family::{
    format_rtc_handshake_code, parse_rtc_handshake_code, FamilyError, ReplayGuard,
    RtcHandshakePlain, RtcHandshakeRole, RTC_HANDSHAKE_TTL_MS_DEFAULT,
};
use bmxt_peer_rtc::{LocalDescriptionBundle, PeerSession};

use crate::config::CliConfig;
use crate::msgs::t_cli;

/// EN: Process-wide replay guard for inbound handshake codes (door offers, pasted codes).
/// JA: 受信ハンドシェイクコード（door の offer・貼り付け）向けのプロセス共通の再送ガード。
static HANDSHAKE_REPLAY_GUARD: OnceLock<Mutex<ReplayGuard>> = OnceLock::new();

/**
 * EN: Unseal a handshake code (v2 · expiry · AAD) and reject a second use of the same envelope.
 * JA: ハンドシェイクコードを復号（v2・期限・AAD）し、同じ envelope の再利用を拒否する。
 */
fn parse_inbound_handshake(code: &str, seed_b64: &str) -> Result<RtcHandshakePlain> {
    let now = chrono::Utc::now().timestamp_millis();
    let parsed = parse_rtc_handshake_code(code, seed_b64, now).map_err(|e| match e {
        FamilyError::OlderGeneration { .. } => {
            anyhow!(t_cli("cmd.sync.rtc.olderGenerationCode", &[]))
        }
        FamilyError::NewerGeneration { .. } => {
            anyhow!(t_cli("cmd.sync.rtc.newerGenerationCode", &[]))
        }
        other => anyhow!(other),
    })?;
    let guard = HANDSHAKE_REPLAY_GUARD.get_or_init(|| Mutex::new(ReplayGuard::new()));
    let mut locked = guard
        .lock()
        .map_err(|_| anyhow!("handshake replay guard poisoned"))?;
    locked
        .check_and_remember(&parsed.envelope, now)
        .map_err(|e| anyhow!(e))?;
    Ok(parsed.plain)
}

pub struct AppliedAnswer {
    pub remote_device_id: String,
    pub remote_display_name: String,
}

pub struct AcceptedOffer {
    pub answer_code: String,
    pub remote_device_id: String,
    pub remote_display_name: String,
}

/**
 * EN: `bmxt-inv2.` invite sealed with the Family password (todo §36).
 * JA: Family のパスワードで封印した `bmxt-inv2.` 招待（todo §36）。
 */
pub fn print_invite(cfg: &CliConfig) -> Result<String> {
    crate::security::vault::issue_invite(cfg)
}

/**
 * EN: Join from a pasted invite; the password is typed on the terminal (never in the line).
 * JA: 貼り付けた招待で参加する。パスワードは端末で入力させる（行には含めない）。
 */
pub fn apply_invite(cfg: &mut CliConfig, raw: &str) -> Result<()> {
    crate::security::vault::join_from_invite_interactive(cfg, raw)
}

pub async fn make_offer_code(
    cfg: &CliConfig,
    session: &PeerSession,
) -> Result<(String, LocalDescriptionBundle)> {
    let (family_id, seed_b64) = cfg.require_family()?;
    let bundle = session.create_offer().await?;
    // EN: Omit addressee so any Family member can answer (envelope toDeviceId = "*").
    let plain = RtcHandshakePlain {
        v: 1,
        role: RtcHandshakeRole::Offer,
        session_id: session.session_id.clone(),
        from_device_id: cfg.device_id.clone(),
        from_display_name: cfg.display_name.clone(),
        family_id: family_id.to_string(),
        to_device_id: None,
        sdp: bundle.sdp.clone(),
        ice: bundle.ice.clone(),
    };
    let now = chrono::Utc::now().timestamp_millis();
    let code = format_rtc_handshake_code(
        family_id,
        seed_b64,
        &cfg.device_id,
        &plain,
        Some("*"),
        RTC_HANDSHAKE_TTL_MS_DEFAULT,
        now,
    )
    .map_err(|e| anyhow!(e))?;
    Ok((code, bundle))
}

pub async fn accept_offer_code(
    cfg: &CliConfig,
    session: &PeerSession,
    code: &str,
) -> Result<AcceptedOffer> {
    let (family_id, seed_b64) = cfg.require_family()?;
    let plain = parse_inbound_handshake(code, seed_b64)?;
    if plain.role != RtcHandshakeRole::Offer {
        return Err(anyhow!("expected offer handshake code"));
    }
    let bundle = session.accept_offer(&plain.sdp, &plain.ice).await?;
    let answer_plain = RtcHandshakePlain {
        v: 1,
        role: RtcHandshakeRole::Answer,
        session_id: plain.session_id,
        from_device_id: cfg.device_id.clone(),
        from_display_name: cfg.display_name.clone(),
        family_id: family_id.to_string(),
        to_device_id: Some(plain.from_device_id.clone()),
        sdp: bundle.sdp,
        ice: bundle.ice,
    };
    let now = chrono::Utc::now().timestamp_millis();
    let answer_code = format_rtc_handshake_code(
        family_id,
        seed_b64,
        &cfg.device_id,
        &answer_plain,
        Some(&plain.from_device_id),
        RTC_HANDSHAKE_TTL_MS_DEFAULT,
        now,
    )
    .map_err(|e| anyhow!(e))?;
    Ok(AcceptedOffer {
        answer_code,
        remote_device_id: plain.from_device_id,
        remote_display_name: plain.from_display_name,
    })
}

pub async fn apply_answer_code(
    cfg: &CliConfig,
    session: &PeerSession,
    code: &str,
) -> Result<AppliedAnswer> {
    let (_family_id, seed_b64) = cfg.require_family()?;
    let plain = parse_inbound_handshake(code, seed_b64)?;
    if plain.role != RtcHandshakeRole::Answer {
        return Err(anyhow!("expected answer handshake code"));
    }
    session.apply_answer(&plain.sdp, &plain.ice).await?;
    Ok(AppliedAnswer {
        remote_device_id: plain.from_device_id,
        remote_display_name: plain.from_display_name,
    })
}
