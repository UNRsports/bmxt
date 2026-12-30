//! EN: JSON boundary for the sync service / auto-mesh decisions (todo §38.K-5): one entry,
//!     `sync_decide_json(kind, input)`. Shapes are read and written by hand (no serde derives, for
//!     WASM size). Unreadable input or an unknown kind → `{"error":"invalid_input"}`; the host
//!     then does nothing for that event.
//! JA: 同期サービス · 自動メッシュの判断の JSON 境界（todo §38.K-5）。入口は
//!     `sync_decide_json(kind, input)` の 1 つ。形は手で読み書きする（WASM サイズのため serde 派生は
//!     使わない）。読めない入力や未知の kind は `{"error":"invalid_input"}`。ホストはその出来事に
//!     対して何もしない。

use serde_json::{Map, Value};

use crate::mesh::{
    connected_change, display_name_or_id, mesh_signal_route, peer_display_name, peers_to_announce,
    plan_mesh_peers, plan_offer_start, should_retry_offer, MeshPeerAnnounce, MeshPeerState,
    MeshPeersPlan, MeshRoute, MeshSignalContext, MeshSignalView, MeshSnapshot, OfferStart,
    MAX_MESH_ICE, MESH_OFFER_MAX_ATTEMPTS, MESH_OFFER_RETRY_MS,
};
use crate::service::{
    connect_target, connected_ids, disconnect_targets, door_answer, door_hello, door_start,
    inbound_handshake, peer_gate, peer_gate_wait, reachable_candidates, refresh_targets,
    stage_failure_guidance, vault_reaction, BusRow, ConnectTarget, DoorAnswer, DoorHello,
    DoorHelloInput, HandshakePlain, InboundHandshake, PriorPending, VaultAction,
};

/// EN: Largest decision input accepted (a mesh signal carries at most 32 000 + 64×4096 chars).
pub const SYNC_DECIDE_JSON_MAX_BYTES: usize = 1024 * 1024;
/// EN: Most entries read from any list (roster, peers, rows, …).
const MAX_LIST: usize = 4096;

type Obj = Map<String, Value>;

fn obj_field<'a>(obj: &'a Obj, key: &str) -> Option<&'a Obj> {
    obj.get(key)?.as_object()
}

fn str_field<'a>(obj: &'a Obj, key: &str) -> Option<&'a str> {
    obj.get(key)?.as_str()
}

fn bool_field(obj: &Obj, key: &str) -> Option<bool> {
    obj.get(key)?.as_bool()
}

fn u64_field(obj: &Obj, key: &str) -> Option<u64> {
    obj.get(key)?.as_u64()
}

fn u32_field(obj: &Obj, key: &str) -> Option<u32> {
    u32::try_from(u64_field(obj, key)?).ok()
}

/// EN: Missing / null → `Some(None)`; string → `Some(Some)`; other → None.
fn opt_str<'a>(obj: &'a Obj, key: &str) -> Option<Option<&'a str>> {
    match obj.get(key) {
        None | Some(Value::Null) => Some(None),
        Some(Value::String(text)) => Some(Some(text.as_str())),
        Some(_) => None,
    }
}

fn list_field<'a>(obj: &'a Obj, key: &str) -> Option<&'a Vec<Value>> {
    let list = obj.get(key)?.as_array()?;
    if list.len() > MAX_LIST {
        return None;
    }
    Some(list)
}

fn strings(obj: &Obj, key: &str) -> Option<Vec<String>> {
    let mut out = Vec::new();
    for entry in list_field(obj, key)? {
        out.push(entry.as_str()?.to_string());
    }
    Some(out)
}

fn named_peers(obj: &Obj, key: &str) -> Option<Vec<MeshPeerAnnounce>> {
    let mut out = Vec::new();
    for entry in list_field(obj, key)? {
        let peer = entry.as_object()?;
        out.push(MeshPeerAnnounce {
            device_id: str_field(peer, "deviceId")?.to_string(),
            display_name: str_field(peer, "displayName")?.to_string(),
        });
    }
    Some(out)
}

fn bus_rows(obj: &Obj, key: &str) -> Option<Vec<BusRow>> {
    let mut out = Vec::new();
    for entry in list_field(obj, key)? {
        let row = entry.as_object()?;
        out.push(BusRow {
            device_id: str_field(row, "deviceId")?.to_string(),
            state: str_field(row, "state")?.to_string(),
        });
    }
    Some(out)
}

fn snapshot(obj: &Obj) -> Option<MeshSnapshot> {
    let snap = obj_field(obj, "snapshot")?;
    let mut peers = Vec::new();
    for entry in list_field(snap, "peers")? {
        let peer = entry.as_object()?;
        peers.push(MeshPeerState {
            device_id: str_field(peer, "deviceId")?.to_string(),
            connection_state: str_field(peer, "state")?.to_string(),
            channel_open: bool_field(peer, "channelOpen")?,
        });
    }
    let mut busy_until = Vec::new();
    for entry in list_field(snap, "busyUntil")? {
        let busy = entry.as_object()?;
        busy_until.push((
            str_field(busy, "deviceId")?.to_string(),
            u64_field(busy, "untilMs")?,
        ));
    }
    Some(MeshSnapshot {
        self_device_id: str_field(snap, "selfDeviceId")?.to_string(),
        now_ms: u64_field(snap, "nowMs")?,
        peers,
        busy_until,
    })
}

fn object(pairs: Vec<(&str, Value)>) -> Value {
    let mut map = Map::new();
    for (key, value) in pairs {
        map.insert(key.to_string(), value);
    }
    Value::Object(map)
}

fn text(raw: &str) -> Value {
    Value::String(raw.to_string())
}

fn list(items: &[String]) -> Value {
    Value::Array(items.iter().map(|item| text(item)).collect())
}

/// EN: `{ kind }` plus optional `line` — the shape of every allow / refuse answer.
fn kind_line(kind: &str, line: Option<&str>) -> Value {
    let mut pairs = vec![("kind", text(kind))];
    if let Some(line) = line {
        pairs.push(("line", text(line)));
    }
    object(pairs)
}

fn peers_json(peers: &[MeshPeerAnnounce]) -> Value {
    Value::Array(
        peers
            .iter()
            .map(|p| {
                object(vec![
                    ("deviceId", text(&p.device_id)),
                    ("displayName", text(&p.display_name)),
                ])
            })
            .collect(),
    )
}

fn mesh_peers(obj: &Obj) -> Option<Value> {
    let snap = snapshot(obj)?;
    let announced = named_peers(obj, "peers")?;
    let plan = if bool_field(obj, "syncEnabled")? {
        plan_mesh_peers(&snap, &announced)
    } else {
        MeshPeersPlan {
            remember: Vec::new(),
            offers: Vec::new(),
        }
    };
    Some(object(vec![
        ("remember", peers_json(&plan.remember)),
        ("offers", peers_json(&plan.offers)),
        ("expired", list(&snap.expired_offers())),
    ]))
}

fn mesh_offer_start(obj: &Obj) -> Option<Value> {
    let snap = snapshot(obj)?;
    let remote = str_field(obj, "remoteDeviceId")?;
    let attempts = u32_field(obj, "attempts")?;
    let sync_enabled = bool_field(obj, "syncEnabled")?;
    let has_family = bool_field(obj, "hasFamily")?;
    let mut pairs = match plan_offer_start(&snap, remote, attempts, sync_enabled, has_family) {
        OfferStart::Skip => vec![("kind", text("skip"))],
        OfferStart::Live => vec![("kind", text("live"))],
        OfferStart::Busy { close_first } => vec![
            ("kind", text("busy")),
            ("closeFirst", Value::Bool(close_first)),
        ],
        OfferStart::Start {
            close_first,
            attempt,
            busy_until_ms,
        } => vec![
            ("kind", text("start")),
            ("closeFirst", Value::Bool(close_first)),
            ("attempt", Value::from(attempt)),
            ("busyUntilMs", Value::from(busy_until_ms)),
        ],
    };
    pairs.push(("maxAttempts", Value::from(MESH_OFFER_MAX_ATTEMPTS)));
    pairs.push(("expired", list(&snap.expired_offers())));
    Some(object(pairs))
}

fn mesh_offer_failed(obj: &Obj) -> Option<Value> {
    let attempts = u32_field(obj, "attempts")?;
    Some(object(vec![
        ("retry", Value::Bool(should_retry_offer(attempts))),
        ("delayMs", Value::from(MESH_OFFER_RETRY_MS)),
        ("maxAttempts", Value::from(MESH_OFFER_MAX_ATTEMPTS)),
    ]))
}

fn drop_route(reason: &str) -> Value {
    object(vec![("route", text("drop")), ("reason", text(reason))])
}

fn mesh_signal(obj: &Obj) -> Option<Value> {
    let snap = snapshot(obj)?;
    let family_id = opt_str(obj, "familyId")?;
    let sync_enabled = bool_field(obj, "syncEnabled")?;
    let via = str_field(obj, "via")?;
    let signal = obj_field(obj, "signal")?;
    if !sync_enabled {
        return Some(drop_route("sync_off"));
    }
    let Some(ice_values) = signal.get("ice").and_then(Value::as_array) else {
        return Some(drop_route("shape"));
    };
    let mut ice = Vec::new();
    for item in ice_values.iter().take(MAX_MESH_ICE + 1) {
        match item.as_str() {
            Some(raw) => ice.push(raw.to_string()),
            None => return Some(drop_route("shape")),
        }
    }
    let field = |key: &str| str_field(signal, key);
    let (Some(target), Some(origin), Some(origin_name), Some(signal_family), Some(role)) = (
        field("targetDeviceId"),
        field("originDeviceId"),
        field("originDisplayName"),
        field("familyId"),
        field("role"),
    ) else {
        return Some(drop_route("shape"));
    };
    let (Some(session_id), Some(sdp)) = (field("sessionId"), field("sdp")) else {
        return Some(drop_route("shape"));
    };
    let view = MeshSignalView {
        target_device_id: target,
        origin_device_id: origin,
        session_id,
        family_id: signal_family,
        role,
        sdp,
        ice: &ice,
    };
    let ctx = MeshSignalContext {
        self_device_id: &snap.self_device_id,
        family_id,
        via_device_id: via,
        target_live: snap.is_live(target),
        origin_live: snap.is_live(origin),
    };
    let route = match mesh_signal_route(&view, &ctx) {
        MeshRoute::Drop(reason) => return Some(drop_route(reason.as_str())),
        MeshRoute::Forward => return Some(object(vec![("route", text("forward"))])),
        MeshRoute::AcceptOffer => "accept_offer",
        MeshRoute::ApplyAnswer => "apply_answer",
    };
    Some(object(vec![
        ("route", text(route)),
        (
            "rememberName",
            text(&display_name_or_id(origin_name, origin)),
        ),
    ]))
}

fn mesh_announce(obj: &Obj) -> Option<Value> {
    let snap = snapshot(obj)?;
    let neighbor = str_field(obj, "neighborDeviceId")?;
    let peers = peers_to_announce(&snap.self_device_id, neighbor, &snap.live_ids());
    Some(object(vec![("peers", list(&peers))]))
}

fn mesh_connected(obj: &Obj) -> Option<Value> {
    let snap = snapshot(obj)?;
    let last_key = str_field(obj, "lastKey")?;
    let change = connected_change(&snap.live_ids(), last_key);
    Some(object(vec![
        ("key", text(&change.key)),
        ("changed", Value::Bool(change.changed)),
        ("newcomers", list(&change.newcomers)),
        ("dropped", list(&change.dropped)),
        ("announce", list(&change.announce)),
        ("remesh", Value::Bool(change.remesh)),
    ]))
}

fn mesh_live(obj: &Obj) -> Option<Value> {
    let snap = snapshot(obj)?;
    let connected = if bool_field(obj, "syncEnabled")? {
        snap.live_ids()
    } else {
        Vec::new()
    };
    Some(object(vec![("connected", list(&connected))]))
}

fn peer_name(obj: &Obj) -> Option<Value> {
    let device_id = str_field(obj, "deviceId")?;
    let roster = named_peers(obj, "roster")?;
    let known = named_peers(obj, "known")?;
    let name = peer_display_name(device_id, &roster, &known);
    Some(object(vec![("displayName", text(&name))]))
}

fn connect_target_json(obj: &Obj) -> Option<Value> {
    let self_id = str_field(obj, "selfDeviceId")?;
    let target = str_field(obj, "target")?;
    let roster = named_peers(obj, "roster")?;
    let known = named_peers(obj, "known")?;
    Some(match connect_target(self_id, target, &roster, &known) {
        ConnectTarget::Refuse(line) => kind_line("refuse", Some(line)),
        ConnectTarget::Ok {
            device_id,
            display_name,
            role,
        } => object(vec![
            ("kind", text("ok")),
            ("deviceId", text(&device_id)),
            ("displayName", text(&display_name)),
            ("role", text(role.as_str())),
        ]),
    })
}

fn peer_gate_json(obj: &Obj) -> Option<Value> {
    let state = str_field(obj, "state")?;
    let wait = Value::Bool(peer_gate_wait(state));
    Some(match peer_gate(state) {
        Ok(()) => object(vec![("ready", Value::Bool(true)), ("wait", wait)]),
        Err(detail) => object(vec![
            ("ready", Value::Bool(false)),
            ("detail", text(&detail)),
            ("wait", wait),
        ]),
    })
}

fn handshake_plain(obj: &Obj) -> Option<Option<HandshakePlain>> {
    let plain = match obj.get("plain") {
        None | Some(Value::Null) => return Some(None),
        Some(value) => value.as_object()?,
    };
    Some(Some(HandshakePlain {
        role: str_field(plain, "role")?.to_string(),
        family_id: str_field(plain, "familyId")?.to_string(),
        to_device_id: opt_str(plain, "toDeviceId")?.map(str::to_string),
        from_device_id: str_field(plain, "fromDeviceId")?.to_string(),
        from_display_name: str_field(plain, "fromDisplayName")?.to_string(),
    }))
}

fn prior_pending(obj: &Obj) -> Option<Option<PriorPending>> {
    let prior = match obj.get("prior") {
        None | Some(Value::Null) => return Some(None),
        Some(value) => value.as_object()?,
    };
    Some(Some(PriorPending {
        peer_device_id: str_field(prior, "peerDeviceId")?.to_string(),
        peer_display_name: str_field(prior, "peerDisplayName")?.to_string(),
    }))
}

fn inbound_handshake_json(obj: &Obj) -> Option<Value> {
    let plain = handshake_plain(obj)?;
    let prior = prior_pending(obj)?;
    let input = InboundHandshake {
        expected_role: str_field(obj, "expectedRole")?,
        open_failure: opt_str(obj, "openFailure")?,
        replayed: bool_field(obj, "replayed")?,
        plain: plain.as_ref(),
        family_id: str_field(obj, "familyId")?,
        self_device_id: str_field(obj, "selfDeviceId")?,
        prior: prior.as_ref(),
    };
    Some(match inbound_handshake(&input) {
        Ok(name) => object(vec![
            ("ok", Value::Bool(true)),
            ("peerDisplayName", text(&name)),
        ]),
        Err(line) => object(vec![("ok", Value::Bool(false)), ("line", text(line))]),
    })
}

fn stage_failure_json(obj: &Obj) -> Option<Value> {
    let error = str_field(obj, "error")?;
    Some(object(vec![(
        "guidance",
        text(stage_failure_guidance(error)),
    )]))
}

fn door_start_json(obj: &Obj) -> Option<Value> {
    let sync_enabled = bool_field(obj, "syncEnabled")?;
    let has_family = bool_field(obj, "hasFamily")?;
    Some(match door_start(sync_enabled, has_family) {
        Ok(()) => kind_line("ok", None),
        Err(line) => kind_line("refuse", Some(line)),
    })
}

fn door_hello_json(obj: &Obj) -> Option<Value> {
    let envelope_version = match obj.get("envelopeVersion") {
        None | Some(Value::Null) => None,
        Some(value) => Some(value.as_u64().unwrap_or(u64::MAX)),
    };
    let opened = match obj.get("opened") {
        None | Some(Value::Null) => None,
        Some(value) => {
            let opened = value.as_object()?;
            if bool_field(opened, "ok")? {
                Some(Some(str_field(opened, "deviceId")?))
            } else {
                Some(None)
            }
        }
    };
    let input = DoorHelloInput {
        envelope_present: bool_field(obj, "envelopePresent")?,
        envelope_version,
        opened,
        self_device_id: str_field(obj, "selfDeviceId")?,
    };
    Some(match door_hello(&input) {
        DoorHello::Refuse(line) => kind_line("refuse", Some(line)),
        DoorHello::Unseal => kind_line("unseal", None),
        DoorHello::Ok => kind_line("ok", None),
    })
}

fn door_answer_json(obj: &Obj) -> Option<Value> {
    let status = u16::try_from(u64_field(obj, "status")?).ok()?;
    let kind = match door_answer(status) {
        DoorAnswer::Ignored => "ignored",
        DoorAnswer::Failed => "failed",
        DoorAnswer::Ok => "ok",
    };
    Some(kind_line(kind, None))
}

fn vault_reaction_json(obj: &Obj) -> Option<Value> {
    let last = match obj.get("last") {
        None | Some(Value::Null) => None,
        Some(value) => Some(value.as_bool()?),
    };
    let status = obj_field(obj, "status")?;
    let has_family_id = matches!(status.get("familyId"), Some(Value::String(_)));
    let (unlocked, action) = vault_reaction(
        last,
        str_field(status, "kind")?,
        has_family_id,
        bool_field(obj, "syncEnabled")?,
    );
    let action = match action {
        VaultAction::None => "none",
        VaultAction::Disconnect => "disconnect",
        VaultAction::Reconnect => "reconnect",
    };
    Some(object(vec![
        ("last", Value::Bool(unlocked)),
        ("action", text(action)),
    ]))
}

fn session_targets(obj: &Obj) -> Option<Value> {
    let self_id = str_field(obj, "selfDeviceId")?;
    let bound = strings(obj, "bound")?;
    let rows = bus_rows(obj, "rows")?;
    let (disconnect, sweep) = disconnect_targets(self_id, &bound, &rows);
    Some(object(vec![
        ("refresh", list(&refresh_targets(self_id, &bound, &rows))),
        ("connected", list(&connected_ids(self_id, &rows))),
        ("disconnect", list(&disconnect)),
        ("sweep", list(&sweep)),
    ]))
}

fn reachable_candidates_json(obj: &Obj) -> Option<Value> {
    let self_id = str_field(obj, "selfDeviceId")?;
    let roster = named_peers(obj, "roster")?;
    let known = named_peers(obj, "known")?;
    let bound = strings(obj, "bound")?;
    let peers = reachable_candidates(self_id, &roster, &known, &bound);
    Some(object(vec![("peers", peers_json(&peers))]))
}

fn decide(kind: &str, obj: &Obj) -> Option<Value> {
    match kind {
        "mesh_peers" => mesh_peers(obj),
        "mesh_offer_start" => mesh_offer_start(obj),
        "mesh_offer_failed" => mesh_offer_failed(obj),
        "mesh_signal" => mesh_signal(obj),
        "mesh_announce" => mesh_announce(obj),
        "mesh_connected" => mesh_connected(obj),
        "mesh_live" => mesh_live(obj),
        "peer_name" => peer_name(obj),
        "connect_target" => connect_target_json(obj),
        "peer_gate" => peer_gate_json(obj),
        "inbound_handshake" => inbound_handshake_json(obj),
        "stage_failure" => stage_failure_json(obj),
        "door_start" => door_start_json(obj),
        "door_hello" => door_hello_json(obj),
        "door_answer" => door_answer_json(obj),
        "vault_reaction" => vault_reaction_json(obj),
        "session_targets" => session_targets(obj),
        "reachable_candidates" => reachable_candidates_json(obj),
        _ => None,
    }
}

/// EN: Every kind `sync_decide_json` answers.
pub const SYNC_DECIDE_KINDS: &[&str] = &[
    "mesh_peers",
    "mesh_offer_start",
    "mesh_offer_failed",
    "mesh_signal",
    "mesh_announce",
    "mesh_connected",
    "mesh_live",
    "peer_name",
    "connect_target",
    "peer_gate",
    "inbound_handshake",
    "stage_failure",
    "door_start",
    "door_hello",
    "door_answer",
    "vault_reaction",
    "session_targets",
    "reachable_candidates",
];

/** EN: `(kind, input JSON)` → decision JSON, or `{"error":"invalid_input"}`. */
pub fn sync_decide_json(kind: &str, input_json: &str) -> String {
    let invalid = || String::from(r#"{"error":"invalid_input"}"#);
    if input_json.len() > SYNC_DECIDE_JSON_MAX_BYTES {
        return invalid();
    }
    let Ok(value) = serde_json::from_str::<Value>(input_json) else {
        return invalid();
    };
    let Some(obj) = value.as_object() else {
        return invalid();
    };
    match decide(kind, obj) {
        Some(out) => out.to_string(),
        None => invalid(),
    }
}
