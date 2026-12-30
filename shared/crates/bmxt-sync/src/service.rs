//! EN: Sync service decisions (todo §38.K-5): may we connect to this peer, which side offers,
//!     is an inbound handshake for us, what a door hello / door answer means, how a vault lock or
//!     unlock changes the links, and which sessions to refresh or tear down. The host keeps
//!     WebRTC, the door fetch and storage; it only shows the returned line tokens.
//! JA: 同期サービスの判断（todo §38.K-5）。この相手へ接続してよいか、どちらが offer するか、
//!     受け取った握手コードが自分宛てか、door の hello · answer の意味、金庫のロック · 解錠で
//!     接続をどうするか、どのセッションを更新 · 切断するか。WebRTC · door 通信 · 保存はホストに
//!     残し、ホストは返された行トークンを表示するだけ。

use crate::mesh::{connect_role_for_peer, ConnectRole, MeshPeerAnnounce, PENDING_OFFER_ID};

/// EN: Longest device id accepted from a user / peer.
pub const MAX_DEVICE_ID_BYTES: usize = 128;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum ConnectTarget {
    /// EN: Refuse with this line token.
    Refuse(&'static str),
    Ok {
        device_id: String,
        display_name: String,
        role: ConnectRole,
    },
}

/** EN: `sync -connect <id>`: only a roster / discovered peer other than ourselves. */
pub fn connect_target(
    self_device_id: &str,
    target: &str,
    roster: &[MeshPeerAnnounce],
    known: &[MeshPeerAnnounce],
) -> ConnectTarget {
    let trimmed = target.trim();
    if trimmed.is_empty()
        || trimmed == self_device_id
        || trimmed.len() > MAX_DEVICE_ID_BYTES
        || trimmed.chars().any(char::is_control)
    {
        return ConnectTarget::Refuse("sync.connect.badDeviceId");
    }
    let member = roster.iter().find(|m| m.device_id == trimmed);
    let discovered = known.iter().find(|d| d.device_id == trimmed);
    let display_name = match (member, discovered) {
        (Some(m), _) => m.display_name.clone(),
        (None, Some(d)) => d.display_name.clone(),
        (None, None) => return ConnectTarget::Refuse("sync.connect.unknownMember"),
    };
    ConnectTarget::Ok {
        device_id: trimmed.to_string(),
        display_name,
        role: connect_role_for_peer(self_device_id, trimmed),
    }
}

/** EN: Bus state → may a remote op run; else the `not_connected:<state>` detail. */
pub fn peer_gate(state: &str) -> Result<(), String> {
    if state == "connected" {
        return Ok(());
    }
    let mut shown: String = state.chars().filter(|c| !c.is_control()).take(32).collect();
    if shown.is_empty() {
        shown.push('?');
    }
    Err(format!("not_connected:{shown}"))
}

/**
 * EN: Transient ICE `disconnected` is mapped to `signaling`. The host waits the wire grace
 *     instead of tearing the peer connection down.
 * JA: ICE の一時 `disconnected` は `signaling` に写る。ホストはピア接続を捨てず、ワイヤの猶予を待つ。
 */
pub fn peer_gate_wait(state: &str) -> bool {
    state == "signaling"
}

/// EN: Decrypted handshake fields the checks need.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct HandshakePlain {
    pub role: String,
    pub family_id: String,
    pub to_device_id: Option<String>,
    pub from_device_id: String,
    pub from_display_name: String,
}

/// EN: The pending connect the host remembers (for the answer side's peer name).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct PriorPending {
    pub peer_device_id: String,
    pub peer_display_name: String,
}

/// EN: Everything known about one pasted / door handshake code.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InboundHandshake<'a> {
    /// EN: "offer" (we answer) or "answer" (we accept).
    pub expected_role: &'a str,
    /// EN: Why the code did not open (codec reason), or None when it opened.
    pub open_failure: Option<&'a str>,
    /// EN: The replay guard saw this envelope before.
    pub replayed: bool,
    pub plain: Option<&'a HandshakePlain>,
    pub family_id: &'a str,
    pub self_device_id: &'a str,
    pub prior: Option<&'a PriorPending>,
}

/** EN: Accept a handshake (→ peer name for the pending row) or refuse with a line token. */
pub fn inbound_handshake(input: &InboundHandshake<'_>) -> Result<String, &'static str> {
    if let Some(reason) = input.open_failure {
        return Err(match reason {
            "legacy" => "sync.rtc.legacyCode",
            "older_generation" => "sync.rtc.olderGenerationCode",
            "newer_generation" => "sync.rtc.newerGenerationCode",
            "expired" => "sync.rtc.expiredCode",
            _ => "sync.rtc.invalidCode",
        });
    }
    if input.replayed {
        return Err("sync.rtc.replayedCode");
    }
    let Some(plain) = input.plain else {
        return Err("sync.rtc.invalidCode");
    };
    if input.expected_role != "offer" && input.expected_role != "answer" {
        return Err("sync.rtc.invalidCode");
    }
    if plain.role != input.expected_role {
        return Err("sync.rtc.invalidCode");
    }
    if plain.family_id != input.family_id {
        return Err("sync.rtc.familyMismatch");
    }
    if let Some(to) = plain.to_device_id.as_deref() {
        if to != "*" && to != input.self_device_id {
            return Err("sync.rtc.wrongAddressee");
        }
    }
    if let Some(prior) = input.prior {
        if prior.peer_device_id == plain.from_device_id && !prior.peer_display_name.is_empty() {
            return Ok(prior.peer_display_name.clone());
        }
    }
    Ok(plain.from_display_name.clone())
}

/** EN: `stagePendingJoin` error → vault guidance code (the host turns it into a token). */
pub fn stage_failure_guidance(error: &str) -> &'static str {
    match error {
        "legacy_invite" => "legacyInvite",
        "older_generation" => "olderInvite",
        "newer_generation" => "newerInvite",
        "legacy_pending" => "legacy",
        "newer_vault" => "newer",
        _ => "invalidInvite",
    }
}

/** EN: May the door be tried at all: sync on and a Family to authenticate with. */
pub fn door_start(sync_enabled: bool, has_family: bool) -> Result<(), &'static str> {
    if !sync_enabled {
        return Err("sync.door.syncOff");
    }
    if !has_family {
        return Err("sync.door.noFamily");
    }
    Ok(())
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DoorHello {
    /// EN: Skip the door with this line token.
    Refuse(&'static str),
    /// EN: Envelope looks current — open it, then ask again with the result.
    Unseal,
    /// EN: A Family peer other than us is listening.
    Ok,
}

/// EN: What the host learned from `GET /v1/hello` so far.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DoorHelloInput<'a> {
    pub envelope_present: bool,
    pub envelope_version: Option<u64>,
    /// EN: None → not opened yet; Some(None) → did not open; Some(Some(id)) → opened.
    pub opened: Option<Option<&'a str>>,
    pub self_device_id: &'a str,
}

/** EN: Door hello checks: a sealed v2 hello from another device of our Family. */
pub fn door_hello(input: &DoorHelloInput<'_>) -> DoorHello {
    if !input.envelope_present {
        return DoorHello::Refuse("sync.door.badHello");
    }
    if input.envelope_version == Some(1) {
        return DoorHello::Refuse("sync.door.legacy");
    }
    match input.opened {
        None => DoorHello::Unseal,
        Some(None) => DoorHello::Refuse("sync.door.ignored"),
        Some(Some(device_id)) if device_id == input.self_device_id => {
            DoorHello::Refuse("sync.door.self")
        }
        Some(Some(_)) => DoorHello::Ok,
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DoorAnswer {
    /// EN: The door refused us (not our Family / not allowed) — skip quietly.
    Ignored,
    Failed,
    Ok,
}

/** EN: `POST /v1/handshake/offer` status → how to go on. */
pub fn door_answer(status: u16) -> DoorAnswer {
    if status == 401 || status == 403 {
        return DoorAnswer::Ignored;
    }
    if (200..300).contains(&status) {
        return DoorAnswer::Ok;
    }
    DoorAnswer::Failed
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultAction {
    None,
    /// EN: Locked (no Family key) — tear down every peer session.
    Disconnect,
    /// EN: Unlocked / joined — remesh and try the door now.
    Reconnect,
}

/** EN: React to a vault change; returns the new remembered state and the action. */
pub fn vault_reaction(
    last_unlocked: Option<bool>,
    status_kind: &str,
    has_family_id: bool,
    sync_enabled: bool,
) -> (bool, VaultAction) {
    let unlocked = status_kind == "unlocked" && has_family_id;
    if last_unlocked == Some(unlocked) {
        return (unlocked, VaultAction::None);
    }
    if !unlocked {
        return (unlocked, VaultAction::Disconnect);
    }
    if !sync_enabled {
        return (unlocked, VaultAction::None);
    }
    (unlocked, VaultAction::Reconnect)
}

/// EN: One bus row.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BusRow {
    pub device_id: String,
    pub state: String,
}

fn is_peer_id(self_device_id: &str, id: &str) -> bool {
    id != self_device_id && id != PENDING_OFFER_ID && !id.is_empty()
}

fn push_unique(out: &mut Vec<String>, id: &str) {
    if !out.iter().any(|seen| seen == id) {
        out.push(id.to_string());
    }
}

/** EN: Sessions to re-sync before status / peer lists: every bound or bus-known peer. */
pub fn refresh_targets(self_device_id: &str, bound: &[String], rows: &[BusRow]) -> Vec<String> {
    let mut out = Vec::new();
    for id in bound {
        if is_peer_id(self_device_id, id) {
            push_unique(&mut out, id);
        }
    }
    for row in rows {
        if is_peer_id(self_device_id, &row.device_id) {
            push_unique(&mut out, &row.device_id);
        }
    }
    out
}

/** EN: Peers whose bus row is connected. */
pub fn connected_ids(self_device_id: &str, rows: &[BusRow]) -> Vec<String> {
    let mut out = Vec::new();
    for row in rows {
        if row.state == "connected" && is_peer_id(self_device_id, &row.device_id) {
            push_unique(&mut out, &row.device_id);
        }
    }
    out
}

/** EN: `disconnectAllPeers`: (bus rows that are up or coming up ∪ bound sessions, bound sweep). */
pub fn disconnect_targets(
    self_device_id: &str,
    bound: &[String],
    rows: &[BusRow],
) -> (Vec<String>, Vec<String>) {
    let mut ids = Vec::new();
    for row in rows {
        let active = row.state == "connected" || row.state == "signaling" || row.state == "queued";
        if active && is_peer_id(self_device_id, &row.device_id) {
            push_unique(&mut ids, &row.device_id);
        }
    }
    let mut sweep = Vec::new();
    for id in bound {
        if is_peer_id(self_device_id, id) {
            push_unique(&mut ids, id);
            push_unique(&mut sweep, id);
        }
    }
    (ids, sweep)
}

/** EN: Peers to probe for reachability: roster, then discovery, then bound sessions (by id). */
pub fn reachable_candidates(
    self_device_id: &str,
    roster: &[MeshPeerAnnounce],
    known: &[MeshPeerAnnounce],
    bound: &[String],
) -> Vec<MeshPeerAnnounce> {
    let mut out: Vec<MeshPeerAnnounce> = Vec::new();
    let mut add = |device_id: &str, display_name: &str, replace: bool| {
        if device_id == self_device_id {
            return;
        }
        if let Some(existing) = out.iter_mut().find(|p| p.device_id == device_id) {
            if replace {
                existing.display_name = display_name.to_string();
            }
            return;
        }
        out.push(MeshPeerAnnounce {
            device_id: device_id.to_string(),
            display_name: display_name.to_string(),
        });
    };
    for member in roster {
        add(&member.device_id, &member.display_name, true);
    }
    for peer in known {
        add(&peer.device_id, &peer.display_name, false);
    }
    for id in bound {
        add(id, id, false);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn peer(id: &str, name: &str) -> MeshPeerAnnounce {
        MeshPeerAnnounce {
            device_id: id.into(),
            display_name: name.into(),
        }
    }

    fn row(id: &str, state: &str) -> BusRow {
        BusRow {
            device_id: id.into(),
            state: state.into(),
        }
    }

    #[test]
    fn connect_target_checks() {
        let roster = vec![peer("bbb22222", "Roster B")];
        let known = vec![peer("bbb22222", "Known B"), peer("000", "Known Z")];
        assert_eq!(
            connect_target("aaa11111", "  ", &roster, &known),
            ConnectTarget::Refuse("sync.connect.badDeviceId")
        );
        assert_eq!(
            connect_target("aaa11111", "aaa11111", &roster, &known),
            ConnectTarget::Refuse("sync.connect.badDeviceId")
        );
        assert_eq!(
            connect_target("aaa11111", "bad\u{7}id", &roster, &known),
            ConnectTarget::Refuse("sync.connect.badDeviceId")
        );
        assert_eq!(
            connect_target("aaa11111", &"x".repeat(129), &roster, &known),
            ConnectTarget::Refuse("sync.connect.badDeviceId")
        );
        assert_eq!(
            connect_target("aaa11111", "ccc", &roster, &known),
            ConnectTarget::Refuse("sync.connect.unknownMember")
        );
        assert_eq!(
            connect_target("aaa11111", " bbb22222 ", &roster, &known),
            ConnectTarget::Ok {
                device_id: "bbb22222".into(),
                display_name: "Roster B".into(),
                role: ConnectRole::Offer
            }
        );
        assert_eq!(
            connect_target("aaa11111", "000", &roster, &known),
            ConnectTarget::Ok {
                device_id: "000".into(),
                display_name: "Known Z".into(),
                role: ConnectRole::Answer
            }
        );
    }

    #[test]
    fn peer_gate_detail() {
        assert_eq!(peer_gate("connected"), Ok(()));
        assert_eq!(peer_gate("failed"), Err("not_connected:failed".into()));
        assert_eq!(peer_gate("\u{1b}"), Err("not_connected:?".into()));
        assert!(!peer_gate_wait("connected"));
        assert!(peer_gate_wait("signaling"));
        assert!(!peer_gate_wait("failed"));
    }

    fn plain(role: &str, to: Option<&str>) -> HandshakePlain {
        HandshakePlain {
            role: role.into(),
            family_id: "fam".into(),
            to_device_id: to.map(str::to_string),
            from_device_id: "peer".into(),
            from_display_name: "Peer".into(),
        }
    }

    fn inbound<'a>(plain: Option<&'a HandshakePlain>, expected: &'a str) -> InboundHandshake<'a> {
        InboundHandshake {
            expected_role: expected,
            open_failure: None,
            replayed: false,
            plain,
            family_id: "fam",
            self_device_id: "me",
            prior: None,
        }
    }

    #[test]
    fn inbound_handshake_checks() {
        let offer = plain("offer", None);
        assert_eq!(
            inbound_handshake(&inbound(Some(&offer), "offer")),
            Ok("Peer".into())
        );
        assert_eq!(
            inbound_handshake(&inbound(Some(&offer), "answer")),
            Err("sync.rtc.invalidCode")
        );
        assert_eq!(
            inbound_handshake(&inbound(Some(&offer), "bogus")),
            Err("sync.rtc.invalidCode")
        );
        let mut other_family = inbound(Some(&offer), "offer");
        other_family.family_id = "other";
        assert_eq!(
            inbound_handshake(&other_family),
            Err("sync.rtc.familyMismatch")
        );
        let wrong = plain("offer", Some("someone"));
        assert_eq!(
            inbound_handshake(&inbound(Some(&wrong), "offer")),
            Err("sync.rtc.wrongAddressee")
        );
        let star = plain("offer", Some("*"));
        assert!(inbound_handshake(&inbound(Some(&star), "offer")).is_ok());
        let mine = plain("offer", Some("me"));
        assert!(inbound_handshake(&inbound(Some(&mine), "offer")).is_ok());
        let mut replayed = inbound(Some(&offer), "offer");
        replayed.replayed = true;
        assert_eq!(inbound_handshake(&replayed), Err("sync.rtc.replayedCode"));
        assert_eq!(
            inbound_handshake(&inbound(None, "offer")),
            Err("sync.rtc.invalidCode")
        );
        for (reason, token) in [
            ("legacy", "sync.rtc.legacyCode"),
            ("older_generation", "sync.rtc.olderGenerationCode"),
            ("newer_generation", "sync.rtc.newerGenerationCode"),
            ("expired", "sync.rtc.expiredCode"),
            ("bad_mac", "sync.rtc.invalidCode"),
        ] {
            let mut failed = inbound(Some(&offer), "offer");
            failed.open_failure = Some(reason);
            assert_eq!(inbound_handshake(&failed), Err(token));
        }
        let prior = PriorPending {
            peer_device_id: "peer".into(),
            peer_display_name: "Chosen".into(),
        };
        let mut with_prior = inbound(Some(&offer), "offer");
        with_prior.prior = Some(&prior);
        assert_eq!(inbound_handshake(&with_prior), Ok("Chosen".into()));
        let other_prior = PriorPending {
            peer_device_id: "else".into(),
            peer_display_name: "Else".into(),
        };
        with_prior.prior = Some(&other_prior);
        assert_eq!(inbound_handshake(&with_prior), Ok("Peer".into()));
    }

    #[test]
    fn stage_failure_codes() {
        assert_eq!(stage_failure_guidance("legacy_invite"), "legacyInvite");
        assert_eq!(stage_failure_guidance("older_generation"), "olderInvite");
        assert_eq!(stage_failure_guidance("newer_generation"), "newerInvite");
        assert_eq!(stage_failure_guidance("legacy_pending"), "legacy");
        assert_eq!(stage_failure_guidance("newer_vault"), "newer");
        assert_eq!(stage_failure_guidance("invalid"), "invalidInvite");
    }

    #[test]
    fn door_start_preconditions() {
        assert_eq!(door_start(false, true), Err("sync.door.syncOff"));
        assert_eq!(door_start(true, false), Err("sync.door.noFamily"));
        assert_eq!(door_start(true, true), Ok(()));
    }

    #[test]
    fn door_hello_steps() {
        let mut input = DoorHelloInput {
            envelope_present: false,
            envelope_version: None,
            opened: None,
            self_device_id: "me",
        };
        assert_eq!(door_hello(&input), DoorHello::Refuse("sync.door.badHello"));
        input.envelope_present = true;
        input.envelope_version = Some(1);
        assert_eq!(door_hello(&input), DoorHello::Refuse("sync.door.legacy"));
        input.envelope_version = Some(2);
        assert_eq!(door_hello(&input), DoorHello::Unseal);
        input.opened = Some(None);
        assert_eq!(door_hello(&input), DoorHello::Refuse("sync.door.ignored"));
        input.opened = Some(Some("me"));
        assert_eq!(door_hello(&input), DoorHello::Refuse("sync.door.self"));
        input.opened = Some(Some("cli"));
        assert_eq!(door_hello(&input), DoorHello::Ok);
    }

    #[test]
    fn door_answer_status() {
        assert_eq!(door_answer(200), DoorAnswer::Ok);
        assert_eq!(door_answer(401), DoorAnswer::Ignored);
        assert_eq!(door_answer(403), DoorAnswer::Ignored);
        assert_eq!(door_answer(500), DoorAnswer::Failed);
        assert_eq!(door_answer(302), DoorAnswer::Failed);
    }

    #[test]
    fn vault_reaction_transitions() {
        assert_eq!(
            vault_reaction(None, "locked", true, true),
            (false, VaultAction::Disconnect)
        );
        assert_eq!(
            vault_reaction(Some(false), "locked", true, true),
            (false, VaultAction::None)
        );
        assert_eq!(
            vault_reaction(Some(false), "unlocked", true, true),
            (true, VaultAction::Reconnect)
        );
        assert_eq!(
            vault_reaction(Some(false), "unlocked", false, true),
            (false, VaultAction::None)
        );
        assert_eq!(
            vault_reaction(Some(false), "unlocked", true, false),
            (true, VaultAction::None)
        );
        assert_eq!(
            vault_reaction(Some(true), "unlocked", true, true),
            (true, VaultAction::None)
        );
    }

    #[test]
    fn session_target_sets() {
        let rows = vec![
            row("me", "connected"),
            row("pending-offer", "signaling"),
            row("a", "connected"),
            row("b", "queued"),
            row("c", "failed"),
            row("d", "signaling"),
        ];
        let bound = vec![
            "me".to_string(),
            "c".to_string(),
            "e".to_string(),
            "a".to_string(),
        ];
        assert_eq!(
            refresh_targets("me", &bound, &rows),
            vec!["c", "e", "a", "b", "d"]
        );
        assert_eq!(connected_ids("me", &rows), vec!["a"]);
        let (ids, sweep) = disconnect_targets("me", &bound, &rows);
        assert_eq!(ids, vec!["a", "b", "d", "c", "e"]);
        assert_eq!(sweep, vec!["c", "e", "a"]);
    }

    #[test]
    fn reachable_candidate_order() {
        let roster = vec![peer("me", "Me"), peer("a", "Roster A")];
        let known = vec![peer("a", "Known A"), peer("b", "Known B")];
        let bound = vec!["b".to_string(), "c".to_string()];
        assert_eq!(
            reachable_candidates("me", &roster, &known, &bound),
            vec![peer("a", "Roster A"), peer("b", "Known B"), peer("c", "c")]
        );
    }
}
