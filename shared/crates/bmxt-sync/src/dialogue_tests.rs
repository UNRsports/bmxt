//! EN: Sync dialogue state machine tests (todo §38.K step 4).
//! JA: 同期の対話の状態機械のテスト（todo §38.K の 4 段目）。

use serde_json::{json, Value};

use crate::json_api::sync_dialogue_json;

const ENTROPY_B64: &str =
    "AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMD";
const NOW_MS: f64 = 1_768_478_400_000.0;
const PASSWORD: &str = "correct horse battery";
const RTC_CODE: &str = "bmxt-rtc1.AAAAAAAAAAAAAAAAAAAAAAAA";
const INVITE_CODE: &str = "bmxt-inv2.AAAAAAAAAAAAAAAAAAAAAAAA";

fn empty_storage() -> Value {
    json!({ "legacyMembership": false, "sessionAvailable": true })
}

fn apply_store_effects(storage: &mut Value, out: &Value) {
    let Some(list) = out["effects"].as_array() else {
        return;
    };
    for effect in list {
        if effect["kind"] != "store" {
            continue;
        }
        let key = match effect["slot"].as_str() {
            Some("vault_record") => "vaultRecord",
            Some("unlocked") => "unlocked",
            Some("pending_join") => "pendingJoin",
            _ => continue,
        };
        storage[key] = effect["value"].clone();
    }
}

fn vault_op(storage: &mut Value, op: &str, secret: &str) {
    let raw = bmxt_vault::json_api::vault_op_json_with(
        &storage.to_string(),
        op,
        secret,
        "",
        ENTROPY_B64,
        NOW_MS,
        bmxt_vault::insecure_test_derive_keys,
    );
    let out: Value = serde_json::from_str(&raw).unwrap();
    apply_store_effects(storage, &out);
}

fn unlocked_storage() -> Value {
    let mut storage = empty_storage();
    vault_op(&mut storage, r#"{"op":"create"}"#, PASSWORD);
    vault_op(&mut storage, r#"{"op":"ensure_family"}"#, "");
    storage
}

fn locked_storage() -> Value {
    let mut storage = unlocked_storage();
    vault_op(&mut storage, r#"{"op":"lock"}"#, "");
    storage
}

struct Driver {
    state: String,
    storage: Value,
}

impl Driver {
    fn new(storage: Value) -> Self {
        Driver {
            state: String::new(),
            storage,
        }
    }

    fn send(&mut self, event: Value) -> Value {
        let raw = sync_dialogue_json(&self.state, &event.to_string(), &self.storage.to_string());
        let out: Value = serde_json::from_str(&raw).unwrap();
        self.state = out["state"].to_string();
        out
    }

    fn answer(&mut self, value: &str) -> Value {
        self.send(json!({ "kind": "answer", "value": value }))
    }

    fn result(&mut self, result: Value) -> Value {
        self.send(json!({ "kind": "result", "result": result }))
    }
}

fn keys(out: &Value) -> Vec<String> {
    out["turn"]["lines"]
        .as_array()
        .unwrap()
        .iter()
        .map(|line| match line["key"].as_str() {
            Some(key) => key.to_string(),
            None => format!("text:{}", line["text"].as_str().unwrap_or("")),
        })
        .collect()
}

fn effect_kinds(out: &Value) -> Vec<String> {
    out["effects"]
        .as_array()
        .unwrap()
        .iter()
        .map(|effect| effect["kind"].as_str().unwrap().to_string())
        .collect()
}

fn choice_keys(out: &Value) -> Vec<String> {
    out["turn"]["ask"]["choices"]
        .as_array()
        .unwrap()
        .iter()
        .map(|choice| choice["key"].as_str().unwrap().to_string())
        .collect()
}

#[test]
fn setup_create_family_then_offer() {
    let mut d = Driver::new(empty_storage());
    let out = d.send(json!({ "kind": "start", "mode": "setup" }));
    assert_eq!(out["call"]["call"], "has_family");
    assert_eq!(effect_kinds(&out), ["set_active", "clear_pending"]);
    let out = d.result(json!({ "hasFamily": false }));
    assert_eq!(keys(&out), ["cmd.sync.setup.family.intro"]);
    assert_eq!(choice_keys(&out), ["1", "2"]);
    assert_eq!(out["turn"]["ask"]["canGoBack"], false);

    let out = d.answer("3");
    assert_eq!(keys(&out), ["cmd.sync.setup.invalidChoice"]);

    let out = d.answer(" 1 ");
    assert_eq!(out["call"]["call"], "password");
    assert_eq!(out["call"]["op"], "set");
    assert_eq!(
        out["call"]["lines"][0]["key"],
        "cmd.sync.dialogue.passwordFirstSet"
    );
    let out = d.result(json!({ "ok": true, "lines": ["vault ready"] }));
    assert_eq!(out["call"]["call"], "create_invite");
    let out = d.result(json!({ "ok": true, "lines": ["ignored"] }));
    assert_eq!(
        keys(&out),
        ["text:vault ready", "cmd.sync.dialogue.inviteReady"]
    );
    assert_eq!(choice_keys(&out), ["c", "s", "n"]);

    let out = d.answer("c");
    assert_eq!(out["call"]["call"], "copy_outbound");
    let out = d.result(json!({ "ok": true, "lines": ["copied"] }));
    assert_eq!(keys(&out), ["text:copied"]);
    let out = d.answer("S");
    assert_eq!(
        out["call"],
        json!({ "call": "save_outbound", "kind": "invite" })
    );
    let out = d.result(json!({ "ok": true, "savedName": "bmxt-x-invite.json" }));
    assert_eq!(keys(&out), ["cmd.sync.wizard.savedFile"]);
    assert_eq!(
        out["turn"]["lines"][0]["params"]["name"],
        "bmxt-x-invite.json"
    );
    let out = d.answer("s");
    assert_eq!(out["call"]["call"], "save_outbound");
    let out = d.result(json!({ "ok": true, "savedName": "bad\u{7}name" }));
    assert_eq!(keys(&out), ["cmd.sync.wizard.saveFileFailed"]);

    let out = d.answer("n");
    assert_eq!(effect_kinds(&out), ["clear_pending"]);
    assert_eq!(keys(&out), ["cmd.sync.setup.role.intro"]);
    let out = d.answer("1");
    assert_eq!(out["call"]["call"], "create_offer");
    let out = d.result(json!({ "ok": true }));
    assert_eq!(keys(&out), ["cmd.sync.dialogue.offerReady"]);
    assert_eq!(out["turn"]["ask"]["canGoBack"], true);
    assert_eq!(out["turn"]["ask"]["echo"], "code");

    let out = d.answer("not a code");
    assert_eq!(keys(&out), ["cmd.sync.wizard.invalidRtcCode"]);
    let out = d.answer(&format!("sync -accept {RTC_CODE}"));
    assert_eq!(
        out["call"],
        json!({ "call": "accept_answer", "answer": RTC_CODE })
    );
    let out = d.result(json!({ "ok": false, "lines": ["used"], "spent": true }));
    assert_eq!(out["turn"]["outcome"], "failed");
    assert_eq!(keys(&out), ["text:used", "cmd.sync.setup.acceptRetryHint"]);
    assert_eq!(effect_kinds(&out), ["clear_pending", "set_active"]);
}

#[test]
fn create_invite_failure_returns_to_family() {
    let mut d = Driver::new(unlocked_storage());
    d.send(json!({ "kind": "start", "mode": "setup" }));
    let out = d.result(json!({ "hasFamily": true }));
    assert_eq!(choice_keys(&out), ["1", "2", "3"]);
    let out = d.answer("1");
    assert_eq!(out["call"]["call"], "create_invite");
    let out = d.result(json!({ "ok": false, "lines": ["nope"] }));
    assert_eq!(keys(&out), ["text:nope", "cmd.sync.setup.retryFamily"]);
    let out = d.answer("3");
    assert_eq!(keys(&out), ["cmd.sync.setup.role.intro"]);
}

#[test]
fn join_by_invite_paste_and_file() {
    let mut d = Driver::new(empty_storage());
    d.send(json!({ "kind": "start", "mode": "setup" }));
    d.result(json!({ "hasFamily": false }));
    let out = d.answer("2");
    assert_eq!(keys(&out), ["cmd.sync.dialogue.pasteInvite"]);
    assert_eq!(out["turn"]["ask"]["canGoBack"], true);

    let out = d.answer("bmxt1.legacy-invite-token");
    assert_eq!(keys(&out), ["security.vault.inviteLegacy"]);
    let out = d.answer("garbage");
    assert_eq!(keys(&out), ["cmd.sync.wizard.invalidInvite"]);

    let out = d.answer("o");
    assert_eq!(out["call"]["call"], "pick_file");
    let out = d.result(json!({ "file": { "kind": "cancelled" } }));
    assert_eq!(keys(&out), ["cmd.sync.dialogue.fileCancelled"]);
    d.answer("o");
    let out = d.result(json!({ "file": { "kind": "text", "text": "{not json" } }));
    assert_eq!(keys(&out), ["cmd.sync.wizard.invalidInviteFile"]);
    d.answer("o");
    let file = json!({ "v": 1, "kind": "bmxt-family-invite", "code": INVITE_CODE }).to_string();
    let out = d.result(json!({ "file": { "kind": "text", "text": file } }));
    assert_eq!(
        out["call"],
        json!({ "call": "stage_invite", "code": INVITE_CODE })
    );
    let out = d.result(json!({ "ok": false, "lines": ["expired"] }));
    assert_eq!(keys(&out), ["text:expired"]);

    let out = d.answer(&format!("sync -pair {INVITE_CODE}"));
    assert_eq!(out["call"]["call"], "stage_invite");
    let out = d.result(json!({ "ok": true, "pendingPassword": true }));
    assert_eq!(out["call"]["op"], "join");
    let out = d.result(json!({ "ok": true, "lines": ["joined"], "immediate": false }));
    assert_eq!(
        keys(&out),
        [
            "text:joined",
            "cmd.sync.setup.familyReadyJoined",
            "cmd.sync.setup.role.intro"
        ]
    );
    let out = d.send(json!({ "kind": "back" }));
    assert_eq!(keys(&out), ["cmd.sync.setup.family.intro"]);
    assert_eq!(choice_keys(&out), ["1", "2", "3"]);
}

#[test]
fn connect_answer_side_waits_for_link() {
    let mut d = Driver::new(locked_storage());
    let out = d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "dev-1" }));
    assert_eq!(out["call"]["op"], "unlock");
    let out = d.result(json!({ "ok": true, "lines": ["unlocked"], "immediate": true }));
    assert_eq!(
        out["call"],
        json!({ "call": "connect", "deviceId": "dev-1" })
    );
    let session =
        json!({ "role": "answer", "peerDeviceId": "peer-9", "peerDisplayName": "lap\u{1b}top" });
    let out = d.result(json!({ "ok": true, "lines": ["dialing"], "session": session }));
    assert_eq!(
        keys(&out),
        [
            "cmd.sync.dialogue.passwordFirstUnlock",
            "text:unlocked",
            "text:dialing",
            "cmd.sync.dialogue.pasteOfferNamed"
        ]
    );
    assert_eq!(out["turn"]["lines"][3]["params"]["name"], "laptop");
    assert_eq!(out["turn"]["ask"]["canGoBack"], false);
    let out = d.send(json!({ "kind": "back" }));
    assert_eq!(out["turn"]["outcome"], "continue");
    assert_eq!(keys(&out), Vec::<String>::new());

    d.answer("o");
    let wrong = json!({ "v": 1, "kind": "bmxt-rtc-handshake", "role": "answer", "code": RTC_CODE })
        .to_string();
    let out = d.result(json!({ "file": { "kind": "text", "text": wrong } }));
    assert_eq!(keys(&out), ["cmd.sync.wizard.wrongHandshakeFileRole"]);
    assert_eq!(out["turn"]["lines"][0]["params"]["expected"], "offer");
    assert_eq!(out["turn"]["lines"][0]["params"]["actual"], "answer");
    d.answer("o");
    let right = json!({ "v": 1, "kind": "bmxt-rtc-handshake", "role": "offer", "code": RTC_CODE })
        .to_string();
    let out = d.result(json!({ "file": { "kind": "text", "text": right } }));
    assert_eq!(
        out["call"],
        json!({ "call": "create_answer", "offer": RTC_CODE })
    );
    let out = d.result(json!({ "ok": true, "peerDeviceId": "peer-9" }));
    assert_eq!(keys(&out), ["cmd.sync.dialogue.answerReady"]);
    let watch = out["effects"][0].clone();
    assert_eq!(watch["kind"], "watch_connected");
    assert_eq!(watch["peerDeviceId"], "peer-9");
    let generation = watch["generation"].as_u64().unwrap();

    let out = d.send(json!({ "kind": "connected", "generation": generation + 1 }));
    assert_eq!(out["turn"], Value::Null);
    assert_eq!(out["call"], Value::Null);
    let out = d.send(json!({ "kind": "connected", "generation": generation }));
    assert_eq!(out["turn"]["outcome"], "done");
    assert_eq!(keys(&out), ["cmd.sync.setup.done"]);
    let out = d.send(json!({ "kind": "connected", "generation": generation }));
    assert_eq!(out["turn"], Value::Null);
}

#[test]
fn connect_refusals() {
    let mut d = Driver::new(empty_storage());
    let out = d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "dev-1" }));
    assert_eq!(keys(&out), ["security.vault.guidance.none"]);
    assert_eq!(out["turn"]["outcome"], "failed");

    let mut d = Driver::new(json!({ "legacyMembership": true, "sessionAvailable": true }));
    let out = d.send(json!({ "kind": "start", "mode": "setup" }));
    assert_eq!(keys(&out), ["security.vault.guidance.legacy"]);

    let mut d = Driver::new(unlocked_storage());
    let out = d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "bad\nid" }));
    assert_eq!(out["turn"]["outcome"], "failed");

    let mut d = Driver::new(unlocked_storage());
    let out = d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "dev-1" }));
    assert_eq!(out["call"]["call"], "connect");
    let out = d.result(json!({ "ok": true, "lines": ["already"], "alreadyConnected": true }));
    assert_eq!(out["turn"]["outcome"], "done");
    assert_eq!(keys(&out), ["text:already"]);
}

#[test]
fn password_outcomes_and_cancel() {
    let mut d = Driver::new(locked_storage());
    d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "dev-1" }));
    let out = d.result(json!({ "unavailable": true }));
    assert_eq!(out["turn"]["outcome"], "failed");
    assert_eq!(keys(&out), ["cmd.sync.dialogue.passwordFirstUnlock"]);

    d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "dev-1" }));
    let out = d.result(json!({ "ok": false, "lines": ["gave up"] }));
    assert_eq!(keys(&out), ["text:gave up", "cmd.sync.setup.cancelled"]);

    d.send(json!({ "kind": "start", "mode": "connect", "deviceId": "dev-1" }));
    let out = d.result(json!({ "ok": false, "lines": ["locked out"], "immediate": true }));
    assert_eq!(
        keys(&out),
        ["cmd.sync.dialogue.passwordFirstUnlock", "text:locked out"]
    );

    let mut d = Driver::new(empty_storage());
    d.send(json!({ "kind": "start", "mode": "setup" }));
    d.result(json!({ "hasFamily": false }));
    d.answer("2");
    let out = d.answer("中止");
    assert_eq!(out["turn"]["outcome"], "failed");
    assert_eq!(keys(&out), ["cmd.sync.setup.cancelled"]);
}

#[test]
fn out_of_order_events_fail_closed() {
    let mut d = Driver::new(empty_storage());
    d.send(json!({ "kind": "start", "mode": "setup" }));
    let out = d.answer("1");
    assert_eq!(out["turn"]["outcome"], "failed");

    let mut d = Driver::new(empty_storage());
    d.send(json!({ "kind": "start", "mode": "setup" }));
    d.result(json!({ "hasFamily": false }));
    let out = d.result(json!({ "ok": true }));
    assert_eq!(out["turn"]["outcome"], "failed");

    let mut d = Driver::new(empty_storage());
    let out = d.answer("1");
    assert_eq!(out["turn"]["outcome"], "failed");

    let mut d = Driver::new(empty_storage());
    d.send(json!({ "kind": "start", "mode": "setup" }));
    let out = d.result(json!({ "hasFamily": false, "extra": 1 }));
    assert_eq!(out["turn"]["outcome"], "failed");
}

#[test]
fn every_line_key_exists_in_both_locales() {
    let cmd: Value = serde_json::from_str(include_str!(
        "../../../lib/features/setting/i18n/namespaces/cmd.json"
    ))
    .unwrap();
    let security: Value = serde_json::from_str(include_str!(
        "../../../lib/features/setting/i18n/namespaces/security.json"
    ))
    .unwrap();
    let source = include_str!("dialogue.rs");
    let mut checked = 0;
    for piece in source.split('"') {
        let table = if piece.starts_with("cmd.sync.") {
            &cmd
        } else if piece.starts_with("security.vault.") {
            &security
        } else {
            continue;
        };
        if piece.contains(' ') {
            continue;
        }
        let entry = &table[piece];
        assert!(entry["en"].is_string(), "missing en: {piece}");
        assert!(entry["ja"].is_string(), "missing ja: {piece}");
        checked += 1;
    }
    assert!(checked > 30);
}

#[test]
fn tampered_state_cannot_inject_control_characters() {
    let mut d = Driver::new(unlocked_storage());
    d.state = json!({
        "connectDeviceId": "dev-1",
        "step": "offer_in",
        "peerName": "a\u{1b}[2Jb",
        "generation": 3
    })
    .to_string();
    let out = d.send(json!({ "kind": "back" }));
    assert_eq!(out["turn"]["outcome"], "continue");
    d.state = json!({ "step": "family", "pending": { "for": "connect" } }).to_string();
    let out = d.result(json!({ "ok": true, "alreadyConnected": true }));
    assert_eq!(out["turn"]["outcome"], "done");

    let mut d = Driver::new(unlocked_storage());
    d.state = json!({
        "step": "family",
        "pending": { "for": "connect" },
        "carry": [{ "ns": "cmd", "key": "cmd.sync.dialogue.offerReadyNamed", "params": { "name": "x\u{7}" } }]
    })
    .to_string();
    let out = d.result(json!({ "ok": true }));
    assert_eq!(out["turn"]["outcome"], "failed");
    assert_eq!(keys(&out), ["cmd.sync.setup.cancelled"]);

    let mut d = Driver::new(unlocked_storage());
    d.state = json!({
        "connectDeviceId": "dev-1",
        "step": "family",
        "peerName": "a\u{1b}b",
        "pending": { "for": "create_offer" }
    })
    .to_string();
    let out = d.result(json!({ "ok": true }));
    assert_eq!(out["turn"]["lines"][0]["params"]["name"], "ab");
}

/// EN: Property tests (todo §39.B1): any event sequence keeps the dialogue total and well-formed.
/// JA: プロパティテスト（todo §39.B1）。どんな出来事の列でも対話は panic せず、出力の形が崩れない。
mod properties {
    use proptest::prelude::*;

    use bmxt_vault::ops::VaultStorage;

    use crate::dialogue::{
        sync_dialogue_step, CallResult, PickedFile, PickedKind, Session, SessionRole, StartMode,
        SyncDialogueEvent, SyncDialogueState,
    };

    fn answer_strategy() -> impl Strategy<Value = String> {
        prop_oneof![
            Just(String::new()),
            Just("1".to_string()),
            Just("2".to_string()),
            Just("3".to_string()),
            Just("y".to_string()),
            Just("n".to_string()),
            Just("q".to_string()),
            Just("bmxt-rtc1.AAAAAAAAAAAAAAAAAAAAAAAA".to_string()),
            Just("bmxt-inv2.AAAAAAAAAAAAAAAAAAAAAAAA".to_string()),
            proptest::collection::vec(any::<char>(), 0..80)
                .prop_map(|chars| chars.into_iter().collect::<String>()),
        ]
    }

    fn picked_strategy() -> impl Strategy<Value = Option<PickedFile>> {
        let kind = prop_oneof![
            Just(PickedKind::Text),
            Just(PickedKind::Cancelled),
            Just(PickedKind::Unavailable),
            Just(PickedKind::Failed),
        ];
        proptest::option::of(
            (kind, proptest::option::of(answer_strategy()))
                .prop_map(|(kind, text)| PickedFile { kind, text }),
        )
    }

    fn session_strategy() -> impl Strategy<Value = Option<Session>> {
        proptest::option::of(
            (
                any::<bool>(),
                proptest::option::of(answer_strategy()),
                answer_strategy(),
            )
                .prop_map(|(offer, peer_device_id, peer_display_name)| Session {
                    role: if offer {
                        SessionRole::Offer
                    } else {
                        SessionRole::Answer
                    },
                    peer_device_id,
                    peer_display_name,
                }),
        )
    }

    fn result_strategy() -> impl Strategy<Value = CallResult> {
        (
            (
                any::<bool>(),
                proptest::collection::vec(answer_strategy(), 0..3),
            ),
            (any::<bool>(), any::<bool>(), any::<bool>(), any::<bool>()),
            (
                proptest::option::of(answer_strategy()),
                session_strategy(),
                picked_strategy(),
            ),
            (
                proptest::option::of(answer_strategy()),
                any::<bool>(),
                any::<bool>(),
            ),
        )
            .prop_map(
                |(
                    (ok, lines),
                    (has_family, pending_password, spent, already_connected),
                    (peer_device_id, session, file),
                    (saved_name, immediate, unavailable),
                )| CallResult {
                    ok,
                    lines,
                    has_family,
                    pending_password,
                    peer_device_id,
                    spent,
                    already_connected,
                    session,
                    file,
                    saved_name,
                    immediate,
                    unavailable,
                },
            )
    }

    fn event_strategy() -> impl Strategy<Value = SyncDialogueEvent> {
        prop_oneof![
            2 => (any::<bool>(), proptest::option::of(answer_strategy())).prop_map(|(setup, device_id)| {
                SyncDialogueEvent::Start {
                    mode: if setup { StartMode::Setup } else { StartMode::Connect },
                    device_id,
                }
            }),
            5 => answer_strategy().prop_map(|value| SyncDialogueEvent::Answer { value }),
            1 => Just(SyncDialogueEvent::Back),
            1 => Just(SyncDialogueEvent::Cancel),
            3 => result_strategy().prop_map(|result| SyncDialogueEvent::Result { result }),
            1 => (0u32..4).prop_map(|generation| SyncDialogueEvent::Connected { generation }),
        ]
    }

    fn storage_strategy() -> impl Strategy<Value = VaultStorage> {
        (any::<bool>(), any::<bool>()).prop_map(|(legacy_membership, session_available)| {
            VaultStorage {
                legacy_membership,
                session_available,
                ..VaultStorage::default()
            }
        })
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(512))]

        #[test]
        fn any_event_sequence_is_total_and_never_both_turn_and_call(
            storage in storage_strategy(),
            events in proptest::collection::vec(event_strategy(), 1..40)
        ) {
            let mut state = SyncDialogueState::default();
            for event in events {
                let out = sync_dialogue_step(state, event, &storage);
                prop_assert!(
                    !(out.turn.is_some() && out.call.is_some()),
                    "a step shows a turn or makes a call, never both"
                );
                state = out.state;
            }
        }
    }
}
