use std::collections::BTreeMap;

use bmxt_family::{
    envelope_aad, inspect_invite, open_invite, parse_rtc_handshake_code, unseal_json_payload,
    FamilyError, InvitePlain, SealedEnvelope,
};
use bmxt_vault::{
    canonical_peer_grants, canonical_window_grants, open_vault, verify_grants_mac, PeerGrantFlags,
    VaultDoc, VaultError, VaultKeys, VaultKeysWire,
};
use pretty_assertions::assert_eq;
use serde::Deserialize;
use serde_json::Value;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct SealedDoc {
    now_ms: i64,
    aad: String,
    seed_b64: String,
    envelope: SealedEnvelope,
    plain: Value,
    handshake_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct InviteDoc {
    password: String,
    invite: InvitePlain,
    invite_code: String,
    legacy_invite_code: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct VaultFixture {
    password: String,
    doc: VaultDoc,
    keys: VaultKeysWire,
    family_id: String,
    seed_b64: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct PeerGrantJson {
    dom: bool,
    capture: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct WindowGrantJson {
    expires_at_ms: Option<i64>,
}

#[derive(Deserialize)]
struct MacCase<T> {
    grants: BTreeMap<String, T>,
    canonical: String,
    mac: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct GrantsMacFixture {
    grants_key: String,
    peer: MacCase<PeerGrantJson>,
    window: MacCase<WindowGrantJson>,
}

fn sealed_doc() -> SealedDoc {
    let raw = include_str!("fixtures/sealed-handshake.json");
    serde_json::from_str(raw).expect("parse sealed fixture")
}

#[test]
fn unseal_committed_handshake_fixture() {
    let doc = sealed_doc();
    assert_eq!(doc.envelope.key_gen, bmxt_vault::FAMILY_KEY_GENERATION);
    assert_eq!(envelope_aad(&doc.envelope), doc.aad);
    let got = unseal_json_payload(&doc.envelope, &doc.seed_b64, doc.now_ms).expect("unseal");
    assert_eq!(got, doc.plain);

    let parsed = parse_rtc_handshake_code(&doc.handshake_code, &doc.seed_b64, doc.now_ms)
        .expect("parse code");
    assert_eq!(parsed.plain.v, 1);
    assert_eq!(
        serde_json::to_value(&parsed.plain).expect("plain json"),
        doc.plain
    );

    // EN: JSON ticket wrapper (browser file transport) must also parse.
    let ticket = format!(
        "{{\n  \"v\": 1,\n  \"kind\": \"bmxt-rtc-handshake\",\n  \"role\": \"offer\",\n  \"code\": \"{}\"\n}}\n",
        doc.handshake_code
    );
    let from_ticket =
        parse_rtc_handshake_code(&ticket, &doc.seed_b64, doc.now_ms).expect("parse ticket wrapper");
    assert_eq!(from_ticket.plain.session_id, parsed.plain.session_id);
}

#[test]
fn committed_fixture_rejects_after_expiry_on_v1_and_on_other_generations() {
    let doc = sealed_doc();
    let late = doc.now_ms + 31 * 60 * 1000;
    assert!(matches!(
        unseal_json_payload(&doc.envelope, &doc.seed_b64, late),
        Err(FamilyError::Expired)
    ));
    let mut legacy = doc.envelope.clone();
    legacy.version = 1;
    assert!(matches!(
        unseal_json_payload(&legacy, &doc.seed_b64, doc.now_ms),
        Err(FamilyError::LegacyEnvelope)
    ));
    let mut rewritten = doc.envelope.clone();
    rewritten.key_gen = 1;
    assert!(matches!(
        unseal_json_payload(&rewritten, &doc.seed_b64, doc.now_ms),
        Err(FamilyError::OlderGeneration { found: 1 })
    ));
}

#[test]
fn open_committed_invite_fixture_with_password_only() {
    let raw = include_str!("fixtures/invite.json");
    let doc: InviteDoc = serde_json::from_str(raw).expect("parse invite fixture");
    assert_eq!(
        inspect_invite(&doc.invite_code).expect("inspect").key_gen,
        2
    );
    let opened = open_invite(&doc.password, &doc.invite_code).expect("open invite");
    assert_eq!(opened, doc.invite);
    assert_eq!(
        open_invite("not the password", &doc.invite_code).unwrap_err(),
        VaultError::Crypto
    );
    assert_eq!(
        inspect_invite(&doc.legacy_invite_code).unwrap_err(),
        VaultError::LegacyInvite
    );
}

#[test]
fn open_committed_vault_fixture() {
    let raw = include_str!("fixtures/vault.json");
    let fixture: VaultFixture = serde_json::from_str(raw).expect("parse vault fixture");
    let (keys, family) = open_vault(&fixture.password, &fixture.doc).expect("open vault");
    let expected = VaultKeys::from_wire(&fixture.keys).expect("keys");
    assert_eq!(*keys.vault, *expected.vault);
    assert_eq!(*keys.grants, *expected.grants);
    assert_eq!(*keys.invite, *expected.invite);
    let family = family.expect("family");
    assert_eq!(family.family_id, fixture.family_id);
    assert_eq!(family.seed_b64.as_str(), fixture.seed_b64);
}

#[test]
fn committed_grant_macs_verify() {
    let raw = include_str!("fixtures/grants-mac.json");
    let fixture: GrantsMacFixture = serde_json::from_str(raw).expect("parse grants fixture");
    let key = bmxt_vault::VaultKeys::from_wire(&VaultKeysWire {
        vault: fixture.grants_key.clone(),
        grants: fixture.grants_key.clone(),
        invite: fixture.grants_key.clone(),
    })
    .expect("key");

    let peers: BTreeMap<String, PeerGrantFlags> = fixture
        .peer
        .grants
        .iter()
        .map(|(id, g)| {
            (
                id.clone(),
                PeerGrantFlags {
                    dom: g.dom,
                    capture: g.capture,
                },
            )
        })
        .collect();
    let peer_text = canonical_peer_grants(&peers).expect("peer canonical");
    assert_eq!(peer_text, fixture.peer.canonical);
    assert!(verify_grants_mac(
        &key.grants,
        &peer_text,
        &fixture.peer.mac
    ));

    let window: BTreeMap<String, Option<i64>> = fixture
        .window
        .grants
        .iter()
        .map(|(id, g)| (id.clone(), g.expires_at_ms))
        .collect();
    let window_text = canonical_window_grants(&window).expect("window canonical");
    assert_eq!(window_text, fixture.window.canonical);
    assert!(verify_grants_mac(
        &key.grants,
        &window_text,
        &fixture.window.mac
    ));
}
