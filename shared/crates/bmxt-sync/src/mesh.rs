//! EN: Family mesh decisions shared by the extension (via WASM) and the CLI hub (todo §38.K-5):
//!     who offers to whom, which peers to announce, whether a relayed `mesh_signal` is forwarded,
//!     accepted or dropped, and the directed-offer retry budget. Pure; the hosts keep the sessions.
//! JA: 拡張（WASM 経由）と CLI ハブが共有する Family メッシュの判断（todo §38.K-5）。誰が誰へ
//!     offer するか、どの peer を広告するか、中継された `mesh_signal` を転送 · 受理 · 破棄のどれに
//!     するか、directed offer の再試行予算。純粋。セッションはホストが持つ。

/// EN: Most peers announced / accepted from one `mesh_peers`.
pub const MAX_MESH_PEERS: usize = 32;
/// EN: Largest SDP accepted in a `mesh_signal` (UTF-8 bytes).
pub const MAX_MESH_SDP_BYTES: usize = 32_000;
/// EN: Most ICE candidates in a `mesh_signal`.
pub const MAX_MESH_ICE: usize = 64;
/// EN: Largest single ICE candidate (UTF-8 bytes).
pub const MAX_MESH_ICE_ITEM_BYTES: usize = 4096;
/// EN: Directed offers tried per peer before giving up (until it becomes live).
pub const MESH_OFFER_MAX_ATTEMPTS: u32 = 3;
/// EN: Wait before the next directed offer after a failure.
pub const MESH_OFFER_RETRY_MS: u64 = 5_000;
/// EN: How long a started directed offer blocks another one toward the same peer.
pub const MESH_OFFER_BUSY_TTL_MS: u64 = 60_000;
/// EN: Bus placeholder id of the manual offer that has no peer yet; never a mesh peer.
pub const PENDING_OFFER_ID: &str = "pending-offer";

/// EN: Which side of a pair creates the offer.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ConnectRole {
    Offer,
    Answer,
}

impl ConnectRole {
    pub fn as_str(self) -> &'static str {
        match self {
            ConnectRole::Offer => "offer",
            ConnectRole::Answer => "answer",
        }
    }
}

/** EN: Deterministic Perfect-Negotiation-style role: the smaller device id (byte order) offers. */
pub fn connect_role_for_peer(local_device_id: &str, remote_device_id: &str) -> ConnectRole {
    if local_device_id < remote_device_id {
        ConnectRole::Offer
    } else {
        ConnectRole::Answer
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MeshPeerAnnounce {
    pub device_id: String,
    pub display_name: String,
}

/** EN: Trimmed display name, or the device id when the name is blank. */
pub fn display_name_or_id(display_name: &str, device_id: &str) -> String {
    let trimmed = display_name.trim();
    if trimmed.is_empty() {
        device_id.to_string()
    } else {
        trimmed.to_string()
    }
}

/** EN: Peers we should create a directed mesh offer toward (we are the offerer, not live / busy). */
pub fn peers_to_offer_mesh(
    self_device_id: &str,
    announced: &[MeshPeerAnnounce],
    is_busy: &dyn Fn(&str) -> bool,
) -> Vec<MeshPeerAnnounce> {
    let mut out = Vec::new();
    let mut seen: Vec<&str> = Vec::new();
    for peer in announced.iter().take(MAX_MESH_PEERS) {
        let id = peer.device_id.trim();
        if id.is_empty() || id == self_device_id {
            continue;
        }
        if seen.contains(&id) || is_busy(id) {
            continue;
        }
        seen.push(id);
        if connect_role_for_peer(self_device_id, id) != ConnectRole::Offer {
            continue;
        }
        out.push(MeshPeerAnnounce {
            device_id: id.to_string(),
            display_name: display_name_or_id(&peer.display_name, id),
        });
    }
    out
}

/** EN: Live peers to advertise to `neighbor_device_id` (never self, the neighbor or pending-offer). */
pub fn peers_to_announce(
    self_device_id: &str,
    neighbor_device_id: &str,
    connected_ids: &[String],
) -> Vec<String> {
    let mut out = Vec::new();
    for id in connected_ids {
        if id == self_device_id || id == neighbor_device_id || id == PENDING_OFFER_ID {
            continue;
        }
        out.push(id.clone());
        if out.len() >= MAX_MESH_PEERS {
            break;
        }
    }
    out
}

/** EN: Usable for announce / hop relay / skip-offer: PC connected and DataChannel open. */
pub fn is_live_peer(connection_state: &str, channel_open: bool) -> bool {
    connection_state == "connected" && channel_open
}

/** EN: Live or mid-handshake — an outbound directed offer should wait. */
pub fn is_busy_peer(connection_state: &str, channel_open: bool) -> bool {
    if is_live_peer(connection_state, channel_open) {
        return true;
    }
    connection_state == "connecting" || connection_state == "checking"
}

/** EN: True when another directed offer may be scheduled after `attempts_so_far` failures. */
pub fn should_retry_offer(attempts_so_far: u32) -> bool {
    attempts_so_far < MESH_OFFER_MAX_ATTEMPTS
}

/// EN: The routing-relevant fields of a `mesh_signal` command.
#[derive(Debug, Clone, Copy)]
pub struct MeshSignalView<'a> {
    pub target_device_id: &'a str,
    pub origin_device_id: &'a str,
    pub session_id: &'a str,
    pub family_id: &'a str,
    pub role: &'a str,
    pub sdp: &'a str,
    pub ice: &'a [String],
}

/// EN: What the receiver knows when a `mesh_signal` arrives via `via_device_id`.
#[derive(Debug, Clone, Copy)]
pub struct MeshSignalContext<'a> {
    pub self_device_id: &'a str,
    /// EN: None → no Family (locked / not joined).
    pub family_id: Option<&'a str>,
    pub via_device_id: &'a str,
    pub target_live: bool,
    pub origin_live: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeshDrop {
    Shape,
    Family,
    Loop,
    TargetNotLive,
    OriginLive,
}

impl MeshDrop {
    pub fn as_str(self) -> &'static str {
        match self {
            MeshDrop::Shape => "shape",
            MeshDrop::Family => "family",
            MeshDrop::Loop => "loop",
            MeshDrop::TargetNotLive => "target_not_live",
            MeshDrop::OriginLive => "origin_live",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MeshRoute {
    Drop(MeshDrop),
    /// EN: Not for us — forward one hop to the (live) target.
    Forward,
    /// EN: An offer for us from a peer we have no live channel to.
    AcceptOffer,
    /// EN: The answer to our directed offer.
    ApplyAnswer,
}

/** EN: Size / role limits every relayed signal must meet before anything else is looked at. */
pub fn mesh_signal_shape_ok(signal: &MeshSignalView<'_>) -> bool {
    if signal.target_device_id.trim().len() < 8 {
        return false;
    }
    if signal.origin_device_id.trim().len() < 8 {
        return false;
    }
    let session_len = signal.session_id.len();
    if !(8..=64).contains(&session_len) {
        return false;
    }
    if signal.family_id.trim().len() < 8 {
        return false;
    }
    let sdp_len = signal.sdp.len();
    if sdp_len == 0 || sdp_len > MAX_MESH_SDP_BYTES {
        return false;
    }
    if signal.ice.len() > MAX_MESH_ICE {
        return false;
    }
    for item in signal.ice {
        let item_len = item.len();
        if item_len == 0 || item_len > MAX_MESH_ICE_ITEM_BYTES {
            return false;
        }
    }
    signal.role == "offer" || signal.role == "answer"
}

/** EN: Forward, accept, apply or drop a relayed `mesh_signal` (same rules in browser and CLI). */
pub fn mesh_signal_route(signal: &MeshSignalView<'_>, ctx: &MeshSignalContext<'_>) -> MeshRoute {
    if !mesh_signal_shape_ok(signal) {
        return MeshRoute::Drop(MeshDrop::Shape);
    }
    match ctx.family_id {
        Some(family) if family == signal.family_id => {}
        _ => return MeshRoute::Drop(MeshDrop::Family),
    }
    if signal.target_device_id != ctx.self_device_id {
        if signal.target_device_id == ctx.via_device_id {
            return MeshRoute::Drop(MeshDrop::Loop);
        }
        if !ctx.target_live {
            return MeshRoute::Drop(MeshDrop::TargetNotLive);
        }
        return MeshRoute::Forward;
    }
    if signal.role == "offer" {
        if ctx.origin_live {
            return MeshRoute::Drop(MeshDrop::OriginLive);
        }
        return MeshRoute::AcceptOffer;
    }
    MeshRoute::ApplyAnswer
}

/// EN: One bound session as the host sees it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MeshPeerState {
    pub device_id: String,
    pub connection_state: String,
    pub channel_open: bool,
}

/// EN: Host view for one mesh decision: bound sessions plus our offer bookkeeping.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct MeshSnapshot {
    pub self_device_id: String,
    pub now_ms: u64,
    pub peers: Vec<MeshPeerState>,
    /// EN: Started directed offers: (remote, blocks another offer until this time).
    pub busy_until: Vec<(String, u64)>,
}

impl MeshSnapshot {
    fn state_of(&self, device_id: &str) -> Option<&MeshPeerState> {
        self.peers.iter().find(|peer| peer.device_id == device_id)
    }

    /** EN: True when `device_id` has a live DataChannel. */
    pub fn is_live(&self, device_id: &str) -> bool {
        match self.state_of(device_id) {
            Some(peer) => is_live_peer(&peer.connection_state, peer.channel_open),
            None => false,
        }
    }

    /** EN: True when `device_id` has a bound session (any state). */
    pub fn is_bound(&self, device_id: &str) -> bool {
        self.state_of(device_id).is_some()
    }

    fn busy_offer(&self, device_id: &str) -> bool {
        self.busy_until
            .iter()
            .any(|(id, until)| id == device_id && *until > self.now_ms)
    }

    /** EN: Offer bookkeeping entries whose busy window has passed (the host forgets them). */
    pub fn expired_offers(&self) -> Vec<String> {
        let mut out = Vec::new();
        for (id, until) in &self.busy_until {
            if *until <= self.now_ms {
                out.push(id.clone());
            }
        }
        out
    }

    /** EN: A directed offer must not target `device_id` now: offer in flight, or live / mid-handshake. */
    pub fn is_busy(&self, device_id: &str) -> bool {
        if self.busy_offer(device_id) {
            return true;
        }
        if device_id == self.self_device_id {
            return false;
        }
        match self.state_of(device_id) {
            Some(peer) => is_busy_peer(&peer.connection_state, peer.channel_open),
            None => false,
        }
    }

    /** EN: Live peers other than self, in bound order. */
    pub fn live_ids(&self) -> Vec<String> {
        let mut out = Vec::new();
        for peer in &self.peers {
            if peer.device_id == self.self_device_id {
                continue;
            }
            if out.contains(&peer.device_id) {
                continue;
            }
            if self.is_live(&peer.device_id) {
                out.push(peer.device_id.clone());
            }
        }
        out
    }
}

/// EN: What to do with a received `mesh_peers` from `introducer`.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MeshPeersPlan {
    /// EN: Remember these peers (roster + discovery) with `introducer` as their relay.
    pub remember: Vec<MeshPeerAnnounce>,
    /// EN: Start a directed offer toward these, relayed by `introducer`.
    pub offers: Vec<MeshPeerAnnounce>,
}

/** EN: Plan for an announced peer list (first `MAX_MESH_PEERS` only; self skipped). */
pub fn plan_mesh_peers(snapshot: &MeshSnapshot, announced: &[MeshPeerAnnounce]) -> MeshPeersPlan {
    let capped: Vec<MeshPeerAnnounce> = announced.iter().take(MAX_MESH_PEERS).cloned().collect();
    let mut remember = Vec::new();
    for peer in &capped {
        let id = peer.device_id.trim();
        if id.is_empty() || id == snapshot.self_device_id {
            continue;
        }
        remember.push(MeshPeerAnnounce {
            device_id: id.to_string(),
            display_name: display_name_or_id(&peer.display_name, id),
        });
    }
    let offers = peers_to_offer_mesh(&snapshot.self_device_id, &capped, &|id| {
        snapshot.is_busy(id)
    });
    MeshPeersPlan { remember, offers }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OfferStart {
    /// EN: Sync off, no Family, or the remote is ourselves.
    Skip,
    /// EN: Already live — forget attempts / busy for this edge.
    Live,
    /// EN: Another offer is still in flight.
    Busy { close_first: bool },
    /// EN: Start attempt `attempt`; the offer blocks others until `busy_until_ms`.
    Start {
        close_first: bool,
        attempt: u32,
        busy_until_ms: u64,
    },
}

/**
 * EN: Gate a directed offer. A bound non-live session is closed first (a stuck connecting /
 *     checking session would otherwise block remesh forever); after that only an in-flight offer
 *     makes it busy.
 */
pub fn plan_offer_start(
    snapshot: &MeshSnapshot,
    remote_device_id: &str,
    attempts_so_far: u32,
    sync_enabled: bool,
    has_family: bool,
) -> OfferStart {
    if !sync_enabled || !has_family || remote_device_id == snapshot.self_device_id {
        return OfferStart::Skip;
    }
    if snapshot.is_live(remote_device_id) {
        return OfferStart::Live;
    }
    let close_first = snapshot.is_bound(remote_device_id);
    if snapshot.busy_offer(remote_device_id) {
        return OfferStart::Busy { close_first };
    }
    OfferStart::Start {
        close_first,
        attempt: attempts_so_far.saturating_add(1),
        busy_until_ms: snapshot.now_ms.saturating_add(MESH_OFFER_BUSY_TTL_MS),
    }
}

/// EN: Change in the live set since the last look.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ConnectedChange {
    /// EN: Sorted live ids joined by `,` — the host keeps it for the next call.
    pub key: String,
    pub changed: bool,
    pub newcomers: Vec<String>,
    pub dropped: Vec<String>,
    /// EN: Live before and still live.
    pub existing: Vec<String>,
    /// EN: Neighbors to announce to: newcomers first, then everyone else live.
    pub announce: Vec<String>,
    /// EN: Re-announce among survivors (a peer dropped).
    pub remesh: bool,
}

/** EN: Compare the live peer ids with `last_key` (from the previous change). */
pub fn connected_change(live_ids: &[String], last_key: &str) -> ConnectedChange {
    let mut connected = live_ids.to_vec();
    connected.sort();
    connected.dedup();
    let key = connected.join(",");
    if key == last_key {
        return ConnectedChange {
            key,
            changed: false,
            newcomers: Vec::new(),
            dropped: Vec::new(),
            existing: Vec::new(),
            announce: Vec::new(),
            remesh: false,
        };
    }
    let prev: Vec<&str> = last_key.split(',').filter(|id| !id.is_empty()).collect();
    let mut newcomers = Vec::new();
    for id in &connected {
        if !prev.contains(&id.as_str()) {
            newcomers.push(id.clone());
        }
    }
    let mut dropped = Vec::new();
    for id in &prev {
        if !connected.iter().any(|live| live == id) {
            dropped.push((*id).to_string());
        }
    }
    let mut existing = Vec::new();
    for id in &connected {
        if !newcomers.contains(id) {
            existing.push(id.clone());
        }
    }
    let mut announce = Vec::new();
    if !newcomers.is_empty() {
        announce.extend(newcomers.iter().cloned());
        announce.extend(existing.iter().cloned());
    }
    let remesh = !dropped.is_empty();
    ConnectedChange {
        key,
        changed: true,
        newcomers,
        dropped,
        existing,
        announce,
        remesh,
    }
}

/** EN: Display name for a device: roster first, then discovery, else the id. */
pub fn peer_display_name(
    device_id: &str,
    roster: &[MeshPeerAnnounce],
    known: &[MeshPeerAnnounce],
) -> String {
    for member in roster {
        if member.device_id == device_id {
            return member.display_name.clone();
        }
    }
    for peer in known {
        if peer.device_id == device_id {
            return peer.display_name.clone();
        }
    }
    device_id.to_string()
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

    fn state(id: &str, connection_state: &str, channel_open: bool) -> MeshPeerState {
        MeshPeerState {
            device_id: id.into(),
            connection_state: connection_state.into(),
            channel_open,
        }
    }

    fn ids(list: &[MeshPeerAnnounce]) -> Vec<&str> {
        list.iter().map(|p| p.device_id.as_str()).collect()
    }

    #[test]
    fn live_ids_follow_the_first_row_per_device() {
        let snap = MeshSnapshot {
            self_device_id: "self".into(),
            now_ms: 0,
            peers: vec![
                state("a", "connecting", false),
                state("a", "connected", true),
                state("b", "connected", true),
                state("b", "connected", true),
                state("self", "connected", true),
            ],
            busy_until: Vec::new(),
        };
        assert!(!snap.is_live("a"));
        assert_eq!(snap.live_ids(), vec!["b".to_string()]);
    }

    #[test]
    fn role_follows_byte_order() {
        assert_eq!(
            connect_role_for_peer("aaa11111", "bbb22222"),
            ConnectRole::Offer
        );
        assert_eq!(
            connect_role_for_peer("bbb22222", "aaa11111"),
            ConnectRole::Answer
        );
        assert_eq!(connect_role_for_peer("same", "same"), ConnectRole::Answer);
    }

    #[test]
    fn only_lexicographically_smaller_offers() {
        let targets = peers_to_offer_mesh("aaa", &[peer("bbb", "B"), peer("000", "Z")], &|_| false);
        assert_eq!(ids(&targets), vec!["bbb"]);
    }

    #[test]
    fn skips_busy_duplicate_and_blank_names_fall_back() {
        let targets = peers_to_offer_mesh(
            "aaa",
            &[peer("bbb", "  "), peer("bbb", "B2"), peer("ccc", "C")],
            &|id| id == "ccc",
        );
        assert_eq!(targets, vec![peer("bbb", "bbb")]);
    }

    #[test]
    fn announce_excludes_self_neighbor_and_pending() {
        let peers = peers_to_announce(
            "self",
            "n1",
            &[
                "self".into(),
                "n1".into(),
                "n2".into(),
                "pending-offer".into(),
            ],
        );
        assert_eq!(peers, vec!["n2".to_string()]);
    }

    #[test]
    fn announce_is_capped() {
        let many: Vec<String> = (0..40).map(|i| format!("peer{i:02}")).collect();
        assert_eq!(peers_to_announce("self", "n1", &many).len(), MAX_MESH_PEERS);
    }

    #[test]
    fn live_and_busy_predicates() {
        assert!(is_live_peer("connected", true));
        assert!(!is_live_peer("connected", false));
        assert!(!is_live_peer("connecting", true));
        assert!(is_busy_peer("connecting", false));
        assert!(is_busy_peer("checking", false));
        assert!(!is_busy_peer("connected", false));
        assert!(!is_busy_peer("failed", false));
    }

    #[test]
    fn retry_budget() {
        assert!(should_retry_offer(0));
        assert!(should_retry_offer(2));
        assert!(!should_retry_offer(3));
        assert!(!should_retry_offer(4));
    }

    fn signal<'a>(target: &'a str, role: &'a str, ice: &'a [String]) -> MeshSignalView<'a> {
        MeshSignalView {
            target_device_id: target,
            origin_device_id: "origin-device-1",
            session_id: "session-0001",
            family_id: "family-0001",
            role,
            sdp: "v=0",
            ice,
        }
    }

    fn ctx(target_live: bool, origin_live: bool) -> MeshSignalContext<'static> {
        MeshSignalContext {
            self_device_id: "self-device-1",
            family_id: Some("family-0001"),
            via_device_id: "relay-device-1",
            target_live,
            origin_live,
        }
    }

    #[test]
    fn signal_routes() {
        let ice: Vec<String> = vec!["candidate:1".into()];
        let to_me = signal("self-device-1", "offer", &ice);
        assert_eq!(
            mesh_signal_route(&to_me, &ctx(false, false)),
            MeshRoute::AcceptOffer
        );
        assert_eq!(
            mesh_signal_route(&to_me, &ctx(false, true)),
            MeshRoute::Drop(MeshDrop::OriginLive)
        );
        let answer = signal("self-device-1", "answer", &ice);
        assert_eq!(
            mesh_signal_route(&answer, &ctx(false, true)),
            MeshRoute::ApplyAnswer
        );
        let other = signal("other-device", "offer", &ice);
        assert_eq!(
            mesh_signal_route(&other, &ctx(true, false)),
            MeshRoute::Forward
        );
        assert_eq!(
            mesh_signal_route(&other, &ctx(false, false)),
            MeshRoute::Drop(MeshDrop::TargetNotLive)
        );
        let back = signal("relay-device-1", "offer", &ice);
        assert_eq!(
            mesh_signal_route(&back, &ctx(true, false)),
            MeshRoute::Drop(MeshDrop::Loop)
        );
        let mut locked = ctx(true, false);
        locked.family_id = None;
        assert_eq!(
            mesh_signal_route(&to_me, &locked),
            MeshRoute::Drop(MeshDrop::Family)
        );
        let mut foreign = ctx(true, false);
        foreign.family_id = Some("family-0002");
        assert_eq!(
            mesh_signal_route(&to_me, &foreign),
            MeshRoute::Drop(MeshDrop::Family)
        );
    }

    #[test]
    fn signal_shape_limits() {
        let ice: Vec<String> = vec!["candidate:1".into()];
        let mut bad = signal("self-device-1", "pranswer", &ice);
        assert_eq!(
            mesh_signal_route(&bad, &ctx(false, false)),
            MeshRoute::Drop(MeshDrop::Shape)
        );
        bad.role = "offer";
        bad.session_id = "short";
        assert!(!mesh_signal_shape_ok(&bad));
        bad.session_id = "session-0001";
        let big = "x".repeat(MAX_MESH_SDP_BYTES + 1);
        bad.sdp = &big;
        assert!(!mesh_signal_shape_ok(&bad));
        bad.sdp = "v=0";
        let empty_item: Vec<String> = vec![String::new()];
        bad.ice = &empty_item;
        assert!(!mesh_signal_shape_ok(&bad));
        let too_many: Vec<String> = (0..=MAX_MESH_ICE).map(|i| format!("c{i}")).collect();
        bad.ice = &too_many;
        assert!(!mesh_signal_shape_ok(&bad));
        bad.ice = &ice;
        bad.family_id = "short";
        assert!(!mesh_signal_shape_ok(&bad));
    }

    fn snapshot() -> MeshSnapshot {
        MeshSnapshot {
            self_device_id: "aaa".into(),
            now_ms: 1_000,
            peers: vec![
                state("bbb", "connected", true),
                state("ccc", "connecting", false),
                state("ddd", "failed", false),
            ],
            busy_until: vec![("eee".into(), 2_000), ("fff".into(), 500)],
        }
    }

    #[test]
    fn busy_set_and_expiry() {
        let snap = snapshot();
        assert!(snap.is_busy("bbb"));
        assert!(snap.is_busy("ccc"));
        assert!(snap.is_busy("eee"));
        assert!(!snap.is_busy("ddd"));
        assert!(!snap.is_busy("fff"));
        assert!(!snap.is_busy("zzz"));
        assert_eq!(snap.expired_offers(), vec!["fff".to_string()]);
        assert_eq!(snap.live_ids(), vec!["bbb".to_string()]);
    }

    #[test]
    fn mesh_peers_plan_remembers_and_offers() {
        let snap = snapshot();
        let plan = plan_mesh_peers(
            &snap,
            &[
                peer("aaa", "Me"),
                peer("bbb", "B"),
                peer("ddd", " D "),
                peer("eee", "E"),
                peer("000", "Z"),
            ],
        );
        assert_eq!(ids(&plan.remember), vec!["bbb", "ddd", "eee", "000"]);
        assert_eq!(plan.remember[1].display_name, "D");
        assert_eq!(ids(&plan.offers), vec!["ddd"]);
    }

    #[test]
    fn mesh_peers_plan_uses_trimmed_ids() {
        let snap = snapshot();
        let plan = plan_mesh_peers(
            &snap,
            &[peer(" aaa ", "Me"), peer("ddd ", ""), peer("  ", "Blank")],
        );
        assert_eq!(ids(&plan.remember), vec!["ddd"]);
        assert_eq!(plan.remember[0].display_name, "ddd");
        assert_eq!(ids(&plan.offers), vec!["ddd"]);
    }

    #[test]
    fn offer_start_gate() {
        let snap = snapshot();
        assert_eq!(
            plan_offer_start(&snap, "zzz", 0, false, true),
            OfferStart::Skip
        );
        assert_eq!(
            plan_offer_start(&snap, "zzz", 0, true, false),
            OfferStart::Skip
        );
        assert_eq!(
            plan_offer_start(&snap, "aaa", 0, true, true),
            OfferStart::Skip
        );
        assert_eq!(
            plan_offer_start(&snap, "bbb", 0, true, true),
            OfferStart::Live
        );
        assert_eq!(
            plan_offer_start(&snap, "eee", 0, true, true),
            OfferStart::Busy { close_first: false }
        );
        assert_eq!(
            plan_offer_start(&snap, "ccc", 1, true, true),
            OfferStart::Start {
                close_first: true,
                attempt: 2,
                busy_until_ms: 1_000 + MESH_OFFER_BUSY_TTL_MS
            }
        );
        assert_eq!(
            plan_offer_start(&snap, "fff", u32::MAX, true, true),
            OfferStart::Start {
                close_first: false,
                attempt: u32::MAX,
                busy_until_ms: 1_000 + MESH_OFFER_BUSY_TTL_MS
            }
        );
    }

    #[test]
    fn connected_change_reports_newcomers_and_drops() {
        let mut snap = snapshot();
        let first = connected_change(&snap.live_ids(), "");
        assert!(first.changed);
        assert_eq!(first.key, "bbb");
        assert_eq!(first.newcomers, vec!["bbb".to_string()]);
        assert_eq!(first.announce, vec!["bbb".to_string()]);
        assert!(!first.remesh);

        let same = connected_change(&snap.live_ids(), &first.key);
        assert!(!same.changed);

        snap.peers.push(state("abc", "connected", true));
        let grown = connected_change(&snap.live_ids(), &first.key);
        assert_eq!(grown.key, "abc,bbb");
        assert_eq!(grown.newcomers, vec!["abc".to_string()]);
        assert_eq!(grown.announce, vec!["abc".to_string(), "bbb".to_string()]);

        snap.peers.retain(|p| p.device_id != "bbb");
        let shrunk = connected_change(&snap.live_ids(), &grown.key);
        assert_eq!(shrunk.dropped, vec!["bbb".to_string()]);
        assert_eq!(shrunk.existing, vec!["abc".to_string()]);
        assert!(shrunk.newcomers.is_empty());
        assert!(shrunk.announce.is_empty());
        assert!(shrunk.remesh);
    }

    #[test]
    fn display_name_lookup_order() {
        let roster = vec![peer("bbb", "Roster B")];
        let known = vec![peer("bbb", "Known B"), peer("ccc", "Known C")];
        assert_eq!(peer_display_name("bbb", &roster, &known), "Roster B");
        assert_eq!(peer_display_name("ccc", &roster, &known), "Known C");
        assert_eq!(peer_display_name("ddd", &roster, &known), "ddd");
    }
}
