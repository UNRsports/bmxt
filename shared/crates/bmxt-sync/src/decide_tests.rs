//! EN: JSON boundary tests for `decide::sync_decide_json`.
//! JA: `decide::sync_decide_json` の JSON 境界のテスト。

use serde_json::{json, Value};

use crate::decide::{sync_decide_json, SYNC_DECIDE_JSON_MAX_BYTES, SYNC_DECIDE_KINDS};

fn decide(kind: &str, input: Value) -> Value {
    serde_json::from_str(&sync_decide_json(kind, &input.to_string())).unwrap()
}

fn snapshot() -> Value {
    json!({
        "selfDeviceId": "aaa-device",
        "nowMs": 1000,
        "peers": [
            { "deviceId": "bbb-device", "state": "connected", "channelOpen": true },
            { "deviceId": "ccc-device", "state": "connecting", "channelOpen": false }
        ],
        "busyUntil": [{ "deviceId": "old-device", "untilMs": 10 }]
    })
}

fn signal(target: &str, role: &str) -> Value {
    json!({
        "targetDeviceId": target,
        "originDeviceId": "origin-device",
        "originDisplayName": "  ",
        "familyId": "family-0001",
        "role": role,
        "sessionId": "session-0001",
        "sdp": "v=0",
        "ice": ["candidate:1"]
    })
}

#[test]
fn every_service_line_token_is_expanded_in_both_locales() {
    let cmd: Value = serde_json::from_str(include_str!(
        "../../../lib/features/setting/i18n/namespaces/cmd.json"
    ))
    .unwrap();
    let expander = include_str!("../../../lib/features/sync/facade/expand-sync-log.ts");
    let source = include_str!("service.rs");
    let mut checked = 0;
    for piece in source.split('"') {
        if !piece.starts_with("sync.") || piece.contains(' ') {
            continue;
        }
        let entry = &cmd[format!("cmd.{piece}")];
        assert!(entry["en"].is_string(), "missing en: {piece}");
        assert!(entry["ja"].is_string(), "missing ja: {piece}");
        assert!(
            expander.contains(&format!("\"{piece}\"")),
            "not expanded: {piece}"
        );
        checked += 1;
    }
    assert!(checked >= 12);
}

#[test]
fn every_kind_rejects_garbage() {
    for kind in SYNC_DECIDE_KINDS {
        assert_eq!(
            decide(kind, json!({})),
            json!({ "error": "invalid_input" }),
            "{kind}"
        );
        let raw = sync_decide_json(kind, "{");
        assert_eq!(raw, r#"{"error":"invalid_input"}"#);
    }
    assert_eq!(
        decide("nope", json!({})),
        json!({ "error": "invalid_input" })
    );
    let big = format!(
        "{{\"x\":\"{}\"}}",
        "a".repeat(crate::decide::SYNC_DECIDE_JSON_MAX_BYTES)
    );
    assert_eq!(
        sync_decide_json("peer_gate", &big),
        r#"{"error":"invalid_input"}"#
    );
}

#[test]
fn mesh_signal_routes_over_json() {
    let base = |target: &str, role: &str, sync: bool| {
        json!({
            "snapshot": snapshot(),
            "familyId": "family-0001",
            "syncEnabled": sync,
            "via": "relay-device",
            "signal": signal(target, role)
        })
    };
    assert_eq!(
        decide("mesh_signal", base("aaa-device", "offer", true)),
        json!({ "route": "accept_offer", "rememberName": "origin-device" })
    );
    assert_eq!(
        decide("mesh_signal", base("aaa-device", "answer", true)),
        json!({ "route": "apply_answer", "rememberName": "origin-device" })
    );
    assert_eq!(
        decide("mesh_signal", base("bbb-device", "offer", true)),
        json!({ "route": "forward" })
    );
    assert_eq!(
        decide("mesh_signal", base("ccc-device", "offer", true)),
        json!({ "route": "drop", "reason": "target_not_live" })
    );
    assert_eq!(
        decide("mesh_signal", base("aaa-device", "offer", false)),
        json!({ "route": "drop", "reason": "sync_off" })
    );
    let mut bad_ice = base("aaa-device", "offer", true);
    bad_ice["signal"]["ice"] = json!([1]);
    assert_eq!(
        decide("mesh_signal", bad_ice),
        json!({ "route": "drop", "reason": "shape" })
    );
    let mut missing = base("aaa-device", "offer", true);
    missing["signal"].as_object_mut().unwrap().remove("sdp");
    assert_eq!(
        decide("mesh_signal", missing),
        json!({ "route": "drop", "reason": "shape" })
    );
    let mut locked = base("aaa-device", "offer", true);
    locked["familyId"] = Value::Null;
    assert_eq!(
        decide("mesh_signal", locked),
        json!({ "route": "drop", "reason": "family" })
    );
}

#[test]
fn mesh_offer_and_peers_over_json() {
    let start = decide(
        "mesh_offer_start",
        json!({
            "snapshot": snapshot(),
            "remoteDeviceId": "ccc-device",
            "attempts": 0,
            "syncEnabled": true,
            "hasFamily": true
        }),
    );
    assert_eq!(start["kind"], "start");
    assert_eq!(start["closeFirst"], true);
    assert_eq!(start["attempt"], 1);
    assert_eq!(start["busyUntilMs"], 61_000);
    assert_eq!(start["maxAttempts"], 3);
    assert_eq!(start["expired"], json!(["old-device"]));

    let failed = decide("mesh_offer_failed", json!({ "attempts": 3 }));
    assert_eq!(
        failed,
        json!({ "retry": false, "delayMs": 5000, "maxAttempts": 3 })
    );

    let peers = decide(
        "mesh_peers",
        json!({
            "snapshot": snapshot(),
            "syncEnabled": true,
            "peers": [
                { "deviceId": "aaa-device", "displayName": "Me" },
                { "deviceId": "ddd-device", "displayName": "D" },
                { "deviceId": "000-device", "displayName": "Z" }
            ]
        }),
    );
    assert_eq!(
        peers["remember"],
        json!([
            { "deviceId": "ddd-device", "displayName": "D" },
            { "deviceId": "000-device", "displayName": "Z" }
        ])
    );
    assert_eq!(
        peers["offers"],
        json!([{ "deviceId": "ddd-device", "displayName": "D" }])
    );

    let announce = decide(
        "mesh_announce",
        json!({ "snapshot": snapshot(), "neighborDeviceId": "zzz-device" }),
    );
    assert_eq!(announce, json!({ "peers": ["bbb-device"] }));

    let change = decide(
        "mesh_connected",
        json!({ "snapshot": snapshot(), "lastKey": "" }),
    );
    assert_eq!(change["key"], "bbb-device");
    assert_eq!(change["announce"], json!(["bbb-device"]));
    assert_eq!(
        decide(
            "mesh_live",
            json!({ "snapshot": snapshot(), "syncEnabled": true })
        ),
        json!({ "connected": ["bbb-device"] })
    );
}

#[test]
fn service_decisions_over_json() {
    let roster = json!([{ "deviceId": "bbb-device", "displayName": "B" }]);
    assert_eq!(
        decide(
            "connect_target",
            json!({ "selfDeviceId": "aaa-device", "target": "bbb-device", "roster": roster, "known": [] })
        ),
        json!({ "kind": "ok", "deviceId": "bbb-device", "displayName": "B", "role": "offer" })
    );
    assert_eq!(
        decide("peer_gate", json!({ "state": "queued" })),
        json!({ "ready": false, "detail": "not_connected:queued", "wait": false })
    );
    assert_eq!(
        decide("peer_gate", json!({ "state": "signaling" })),
        json!({ "ready": false, "detail": "not_connected:signaling", "wait": true })
    );
    let inbound = decide(
        "inbound_handshake",
        json!({
            "expectedRole": "answer",
            "openFailure": null,
            "replayed": false,
            "plain": {
                "role": "answer",
                "familyId": "fam",
                "toDeviceId": "someone-else",
                "fromDeviceId": "bbb-device",
                "fromDisplayName": "B"
            },
            "familyId": "fam",
            "selfDeviceId": "aaa-device",
            "prior": null
        }),
    );
    assert_eq!(
        inbound,
        json!({ "ok": false, "line": "sync.rtc.wrongAddressee" })
    );
    assert_eq!(
        decide("stage_failure", json!({ "error": "newer_vault" })),
        json!({ "guidance": "newer" })
    );
    assert_eq!(
        decide(
            "door_hello",
            json!({ "envelopePresent": true, "envelopeVersion": 2, "opened": { "ok": true, "deviceId": "aaa-device" }, "selfDeviceId": "aaa-device" })
        ),
        json!({ "kind": "refuse", "line": "sync.door.self" })
    );
    assert_eq!(
        decide(
            "door_hello",
            json!({ "envelopePresent": true, "envelopeVersion": "x", "opened": null, "selfDeviceId": "aaa-device" })
        ),
        json!({ "kind": "unseal" })
    );
    assert_eq!(
        decide("door_answer", json!({ "status": 403 })),
        json!({ "kind": "ignored" })
    );
    assert_eq!(
        decide(
            "vault_reaction",
            json!({ "last": true, "status": { "kind": "locked", "familyId": "fam" }, "syncEnabled": true })
        ),
        json!({ "last": false, "action": "disconnect" })
    );
    let targets = decide(
        "session_targets",
        json!({
            "selfDeviceId": "aaa-device",
            "bound": ["bbb-device"],
            "rows": [{ "deviceId": "ccc-device", "state": "queued" }]
        }),
    );
    assert_eq!(targets["refresh"], json!(["bbb-device", "ccc-device"]));
    assert_eq!(targets["connected"], json!([]));
    assert_eq!(targets["disconnect"], json!(["ccc-device", "bbb-device"]));
    assert_eq!(targets["sweep"], json!(["bbb-device"]));
    assert_eq!(
        decide(
            "reachable_candidates",
            json!({ "selfDeviceId": "aaa-device", "roster": roster, "known": [], "bound": ["ccc-device"] })
        ),
        json!({ "peers": [
            { "deviceId": "bbb-device", "displayName": "B" },
            { "deviceId": "ccc-device", "displayName": "ccc-device" }
        ] })
    );
    assert_eq!(
        decide(
            "peer_name",
            json!({ "deviceId": "bbb-device", "roster": roster, "known": [] })
        ),
        json!({ "displayName": "B" })
    );
}

#[test]
fn oversized_input_and_wrong_field_types_are_invalid() {
    let oversized = "x".repeat(SYNC_DECIDE_JSON_MAX_BYTES + 1);
    assert_eq!(
        sync_decide_json("mesh_peers", &oversized),
        r#"{"error":"invalid_input"}"#
    );
    assert_eq!(
        decide(
            "mesh_peers",
            json!({
                "snapshot": snapshot(),
                "syncEnabled": "yes",
                "peers": []
            })
        ),
        json!({ "error": "invalid_input" })
    );
    let mut peers = Vec::new();
    for index in 0..4097 {
        peers.push(json!({ "deviceId": format!("peer-{index}") }));
    }
    assert_eq!(
        decide(
            "mesh_peers",
            json!({
                "snapshot": snapshot(),
                "syncEnabled": true,
                "peers": peers
            })
        ),
        json!({ "error": "invalid_input" })
    );
}
