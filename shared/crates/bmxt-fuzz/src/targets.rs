//! EN: Fuzz targets (one per external-input boundary). Multi-field targets split UTF-8 input on
//!     NUL (`\0`). Inputs that are not valid UTF-8 are skipped for text targets because every
//!     production caller receives `&str`.
//! JA: ファズターゲット（外部入力境界ごとに 1 つ）。複数フィールドのターゲットは UTF-8 入力を
//!     NUL（`\0`）で分割する。本番の呼び出し元はすべて `&str` を受けるため、テキスト系ターゲットは
//!     不正な UTF-8 を読み飛ばす。

use std::collections::{BTreeMap, HashMap};

use bmxt_cli_input::bookmark_send_payload::parse_bookmark_send_payload;
use bmxt_cli_input::handshake_delivery::{delivery_token, parse_delivery_token};
use bmxt_cli_input::open_payload::parse_open_payload;
use bmxt_cli_input::setup_answers::{parse_answers, ANSWERS_VERSION};
use bmxt_core::complete::complete_json;
use bmxt_core::compound::{
    parse_compound_segments, parse_pipe_segments, plan_compound_line, plan_compound_line_json,
    CompoundPlanResult, ParseCompoundSegmentsResult, ParsePipeSegmentsResult,
};
use bmxt_core::compound_eligibility::classify_segment;
use bmxt_core::line_parse::split_shell_words;
use bmxt_core::pipe_consumer::classify_pipe_consumer;
use bmxt_core::{
    candidate_match_rank, complete_line, filter_candidates_by_match, is_pipe_continuation_token,
    run_line,
};
use bmxt_family::{
    base64url_looks_corrupted, base64url_to_bytes, bytes_to_base64url, claim_token_digest,
    claim_token_matches, compact_rtc_handshake_code, derive_setup_keys_from_shared, envelope_aad,
    envelope_expires_at_ms, extract_rtc_handshake_code, is_envelope_expired,
    is_well_formed_claim_token, is_well_formed_opaque_id, parse_rtc_handshake_code, parse_seed_b64,
    unseal_json_payload, FamilyError, ReplayGuard, SealKind, SealedEnvelope, SetupClaimResultPlain,
    SetupEphemeral, SetupSealedResult, ENVELOPE_VERSION, RTC_HANDSHAKE_PREFIX, SEED_BYTES,
};
use bmxt_gate::json_api::{gate_roster_upsert_json, gate_step_json, gate_view_json};
use bmxt_security::json_api::{audit_append_json, authorize_json, evaluate_json};
use bmxt_security::{
    classify, AdmitOutcome, HoldQueue, InboundMeta, PolicyClass, PolicyState, SenderKind,
    PASSIVE_OPS, SECURITY_HOLD_MAX, SECURITY_HOLD_MAX_PER_SENDER, SECURITY_HOLD_PAUSE_MAX_MS,
    SECURITY_HOLD_TTL_MS,
};
use bmxt_sync_wire::{
    evaluate_compat, normalize_peer_features, CompatAdvert, SyncBusCommand, WireError,
    BMXT_COMPAT_FEATURES,
};
use bmxt_ui_settings::{
    apply_setting_set_patch, default_ui_settings, format_setting_list_lines,
    setting_set_patch_from_args, setting_set_value_candidates, settings_from_file,
    settings_to_file, SettingsFileV2, StoreError, UiSettings,
};
use bmxt_vault::{
    compact_invite, inspect_invite, open_invite_with_keys, open_vault_with_keys, reseal_vault,
    seal_invite, VaultDoc, VaultError, VaultKeys, VaultKeysWire, FAMILY_KEY_GENERATION,
    INVITE_V2_PREFIX, LEGACY_INVITE_PREFIX, NONCE_BYTES,
};

use crate::seeds::{FIXTURE_NOW_MS, FIXTURE_SEED_B64, VAULT_FIXTURE_JSON};

/// EN: Field separator for multi-argument targets.
pub const FIELD_SEPARATOR: char = '\0';

/// EN: Mirrors `MAX_CODE_BYTES` in `bmxt-family/src/handshake.rs` (private there).
const HANDSHAKE_CODE_MIN_BYTES: usize = 16;
const HANDSHAKE_CODE_MAX_BYTES: usize = 48_000;
/// EN: Mirror the payload caps in `bmxt-cli-input` (private there).
const PAYLOAD_MAX_URLS: usize = 20;
const PAYLOAD_MAX_GROUP_TITLE_BYTES: usize = 192;
const PAYLOAD_MAX_PARENT_ID_BYTES: usize = 64;
const CLAIM_TOKEN_LEN: usize = 43;

pub struct FuzzTarget {
    pub name: &'static str,
    pub run: fn(&[u8]),
}

/// EN: Registry; every name must have `fuzz/fuzz_targets/<name>.rs` (checked by `tests/registry.rs`).
pub const TARGETS: &[FuzzTarget] = &[
    FuzzTarget {
        name: "sync_wire_parse_text",
        run: sync_wire_parse_text,
    },
    FuzzTarget {
        name: "sync_wire_compat",
        run: sync_wire_compat,
    },
    FuzzTarget {
        name: "family_invite",
        run: family_invite,
    },
    FuzzTarget {
        name: "vault_open_invite",
        run: vault_open_invite,
    },
    FuzzTarget {
        name: "vault_open_seed",
        run: vault_open_seed,
    },
    FuzzTarget {
        name: "family_handshake_code",
        run: family_handshake_code,
    },
    FuzzTarget {
        name: "family_envelope",
        run: family_envelope,
    },
    FuzzTarget {
        name: "family_base64",
        run: family_base64,
    },
    FuzzTarget {
        name: "family_setup_claim",
        run: family_setup_claim,
    },
    FuzzTarget {
        name: "family_replay_guard",
        run: family_replay_guard,
    },
    FuzzTarget {
        name: "ui_settings_file",
        run: ui_settings_file,
    },
    FuzzTarget {
        name: "ui_settings_set_args",
        run: ui_settings_set_args,
    },
    FuzzTarget {
        name: "core_dispatch",
        run: core_dispatch,
    },
    FuzzTarget {
        name: "core_compound",
        run: core_compound,
    },
    FuzzTarget {
        name: "core_complete",
        run: core_complete,
    },
    FuzzTarget {
        name: "cli_open_payload",
        run: cli_open_payload,
    },
    FuzzTarget {
        name: "cli_bookmark_send_payload",
        run: cli_bookmark_send_payload,
    },
    FuzzTarget {
        name: "cli_delivery_token",
        run: cli_delivery_token,
    },
    FuzzTarget {
        name: "cli_setup_answers",
        run: cli_setup_answers,
    },
    FuzzTarget {
        name: "security_evaluate",
        run: security_evaluate,
    },
    FuzzTarget {
        name: "security_hold_queue",
        run: security_hold_queue,
    },
    FuzzTarget {
        name: "security_authorize",
        run: security_authorize,
    },
    FuzzTarget {
        name: "security_audit_append",
        run: security_audit_append,
    },
    FuzzTarget {
        name: "security_gate_step",
        run: security_gate_step,
    },
    FuzzTarget {
        name: "security_gate_view",
        run: security_gate_view,
    },
    FuzzTarget {
        name: "security_gate_roster_upsert",
        run: security_gate_roster_upsert,
    },
    FuzzTarget {
        name: "security_hold_prompt",
        run: security_hold_prompt,
    },
    FuzzTarget {
        name: "vault_op",
        run: vault_op,
    },
    FuzzTarget {
        name: "password_dialogue",
        run: password_dialogue,
    },
    FuzzTarget {
        name: "sync_dialogue",
        run: sync_dialogue,
    },
    FuzzTarget {
        name: "sync_decide",
        run: sync_decide,
    },
    FuzzTarget {
        name: "core_time_bound",
        run: core_time_bound,
    },
    FuzzTarget {
        name: "core_setting_set",
        run: core_setting_set,
    },
    FuzzTarget {
        name: "core_settings_import",
        run: core_settings_import,
    },
    FuzzTarget {
        name: "core_list_line",
        run: core_list_line,
    },
    FuzzTarget {
        name: "core_tabs_selection",
        run: core_tabs_selection,
    },
];

pub fn find_target(name: &str) -> Option<&'static FuzzTarget> {
    TARGETS.iter().find(|target| target.name == name)
}

fn as_text(data: &[u8]) -> Option<&str> {
    std::str::from_utf8(data).ok()
}

fn split_fields(text: &str, count: usize) -> Vec<&str> {
    let mut fields: Vec<&str> = text.splitn(count, FIELD_SEPARATOR).collect();
    while fields.len() < count {
        fields.push("");
    }
    fields
}

fn is_control_char(ch: char) -> bool {
    let code = ch as u32;
    code < 0x20 || code == 0x7f
}

/// EN: Payload tokens exactly as the parsers see them (shell-style quotes / escapes applied,
///     same as the extension's `splitShellWords`), not plain whitespace splitting.
///     URL candidates are trimmed by the parsers, so an escaped trailing space (`\ `) is dropped.
fn payload_words(payload: &str) -> Vec<String> {
    split_shell_words(payload)
        .into_iter()
        .map(|word| word.value)
        .filter(|value| !value.is_empty())
        .collect()
}

fn assert_http_url_token(url: &str, words: &[String]) {
    assert!(!url.is_empty(), "empty url accepted");
    assert!(
        !url.chars().any(char::is_whitespace),
        "url contains whitespace: {url:?}"
    );
    assert!(
        !url.chars().any(char::is_control),
        "url contains control chars: {url:?}"
    );
    let lower = url.to_ascii_lowercase();
    assert!(
        lower.starts_with("http://") || lower.starts_with("https://"),
        "non-http(s) url accepted: {url:?}"
    );
    assert!(
        words.iter().any(|word| word.trim() == url),
        "url is not a payload token: {url:?}"
    );
}

fn assert_group_title(title: &str) {
    assert!(!title.is_empty(), "empty group title accepted");
    assert!(
        title.len() <= PAYLOAD_MAX_GROUP_TITLE_BYTES,
        "group title too long"
    );
    assert_eq!(title, title.trim(), "group title not trimmed");
    assert!(
        !title.chars().any(is_control_char),
        "group title has control chars"
    );
}

// ---------------------------------------------------------------------------
// bmxt-sync-wire
// ---------------------------------------------------------------------------

/// EN: Remote peer → `SyncBusCommand` (WebRTC DataChannel text).
pub fn sync_wire_parse_text(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let Ok(command) = SyncBusCommand::parse_text(text) else {
        return;
    };
    assert!(
        command.validate().is_ok(),
        "parse_text accepted an invalid command"
    );
    assert!(!command.id().is_empty(), "parse_text accepted an empty id");
    match command.to_text() {
        Ok(encoded) => {
            let again = SyncBusCommand::parse_text(&encoded)
                .expect("parse_text must accept its own to_text output");
            assert_eq!(
                again, command,
                "to_text → parse_text round trip changed the command"
            );
        }
        // EN: Inbound cap (chars) is larger than the outbound soft cap (bytes) by design.
        Err(WireError::TooLarge) => {}
        Err(other) => panic!("to_text failed on an accepted command: {other}"),
    }
}

/// EN: Peer compat advert (`features` list + wire protocol) from door hello / peer_announce.
pub fn sync_wire_compat(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let raw_features: Vec<String> = text.split(FIELD_SEPARATOR).map(str::to_string).collect();
    let normalized = normalize_peer_features(&raw_features);
    for pair in normalized.windows(2) {
        assert!(
            pair[0] < pair[1],
            "normalized features not sorted/unique: {normalized:?}"
        );
    }
    for feature in &normalized {
        assert!(
            BMXT_COMPAT_FEATURES.contains(&feature.as_str()),
            "unknown feature kept"
        );
    }

    let wire_protocol = data.first().map(|byte| u32::from(*byte));
    let advert = CompatAdvert {
        wire_protocol,
        product_version: Some(text.to_string()),
        features: Some(raw_features),
    };
    let verdict = evaluate_compat(&advert);
    assert!(verdict.continue_connection, "compat must stay warn-only");
    for missing in &verdict.missing_features {
        assert!(
            BMXT_COMPAT_FEATURES.contains(&missing.as_str()),
            "unknown missing feature"
        );
    }
    if verdict.ok {
        assert!(!verdict.wire_mismatch, "ok with wire mismatch");
        assert!(
            verdict.missing_features.is_empty(),
            "ok with missing features"
        );
        assert!(!verdict.legacy_peer, "ok for legacy peer");
    }
}

// ---------------------------------------------------------------------------
// bmxt-family
// ---------------------------------------------------------------------------

/// EN: Pasted Family invite code: plain-seed `bmxt1.` must always be refused as legacy, and
///     any accepted code must be a current-generation `bmxt-inv2.` envelope.
pub fn family_invite(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let compact = compact_invite(text);
    match inspect_invite(text) {
        Ok(envelope) => {
            assert!(
                compact.starts_with(INVITE_V2_PREFIX),
                "invite accepted without v2 prefix"
            );
            assert_eq!(envelope.v, 2, "invite with wrong version accepted");
            assert_eq!(
                envelope.key_gen, FAMILY_KEY_GENERATION,
                "other generation accepted"
            );
            assert!(
                envelope.kdf.validate().is_ok(),
                "invite with invalid kdf accepted"
            );
        }
        Err(VaultError::LegacyInvite) => {
            assert!(
                compact.starts_with(LEGACY_INVITE_PREFIX),
                "non-legacy flagged as legacy"
            );
        }
        Err(_) => {
            assert!(
                !compact.starts_with(LEGACY_INVITE_PREFIX),
                "legacy invite not flagged"
            );
        }
    }
}

fn fixture_vault_keys() -> VaultKeys {
    let fixture: serde_json::Value =
        serde_json::from_str(VAULT_FIXTURE_JSON).expect("vault fixture must be JSON");
    let wire: VaultKeysWire =
        serde_json::from_value(fixture["keys"].clone()).expect("vault fixture keys");
    VaultKeys::from_wire(&wire).expect("vault fixture keys must decode")
}

/// EN: `bmxt-inv2.` invite opened with the fixture keys (no Argon2 per input); an opened
///     invite must validate and survive a seal → open round trip.
pub fn vault_open_invite(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let keys = fixture_vault_keys();
    let Ok(plain) = open_invite_with_keys(&keys, text) else {
        return;
    };
    assert!(plain.validate().is_ok(), "opened invite fails validate");
    let envelope = inspect_invite(text).expect("opened invite must inspect");
    let nonce = [7u8; NONCE_BYTES];
    let sealed = seal_invite(&keys, &envelope.kdf, &plain, &nonce)
        .expect("seal_invite must accept an opened invite");
    let again = open_invite_with_keys(&keys, &sealed).expect("own seal must open");
    assert_eq!(again, plain, "seal → open round trip changed the invite");
}

/// EN: Stored vault document (`config.json` `vault` / `bmxt_security_vault_v1`) opened with the
///     fixture keys. Generation is judged before decrypting; an opened seed re-seals losslessly.
pub fn vault_open_seed(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let Ok(doc) = serde_json::from_str::<VaultDoc>(text) else {
        return;
    };
    let keys = fixture_vault_keys();
    let result = open_vault_with_keys(&keys, &doc);
    if doc.key_gen != FAMILY_KEY_GENERATION {
        assert!(
            matches!(
                result,
                Err(VaultError::OlderGeneration { .. }) | Err(VaultError::NewerGeneration { .. })
            ),
            "other generation not refused first"
        );
        return;
    }
    let Ok(family) = result else {
        return;
    };
    if let Some(secret) = &family {
        assert_eq!(Some(secret.family_id.as_str()), doc.family_id.as_deref());
    }
    let nonce = [9u8; NONCE_BYTES];
    let resealed = reseal_vault(&keys, &doc, family.as_ref(), &nonce)
        .expect("reseal must accept a document its keys opened");
    let reopened = open_vault_with_keys(&keys, &resealed).expect("resealed document must open");
    assert_eq!(
        reopened
            .as_ref()
            .map(|s| (s.family_id.clone(), s.seed_b64.to_string())),
        family
            .as_ref()
            .map(|s| (s.family_id.clone(), s.seed_b64.to_string())),
        "reseal → open changed the family secret"
    );
}

/// EN: Pasted RTC handshake code / JSON ticket (offer / answer).
pub fn family_handshake_code(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let compact = compact_rtc_handshake_code(text);
    assert!(
        !compact.chars().any(char::is_whitespace),
        "compact code keeps whitespace"
    );
    assert_eq!(
        compact_rtc_handshake_code(&compact),
        compact,
        "compact is not idempotent"
    );

    if let Some(code) = extract_rtc_handshake_code(text) {
        assert!(
            code.starts_with(RTC_HANDSHAKE_PREFIX),
            "extracted code lacks prefix"
        );
        assert!(
            code.len() >= HANDSHAKE_CODE_MIN_BYTES && code.len() <= HANDSHAKE_CODE_MAX_BYTES,
            "extracted code length out of bounds: {}",
            code.len()
        );
        assert!(
            !code.chars().any(char::is_whitespace),
            "extracted code keeps whitespace"
        );
    }

    if let Ok(parsed) = parse_rtc_handshake_code(text, FIXTURE_SEED_B64, FIXTURE_NOW_MS) {
        assert!(
            parsed.plain.validate().is_ok(),
            "accepted handshake fails validate"
        );
        assert_eq!(parsed.plain.family_id, parsed.envelope.family_id);
        assert_eq!(parsed.plain.from_device_id, parsed.envelope.from_device_id);
        assert!(
            !is_envelope_expired(&parsed.envelope, FIXTURE_NOW_MS),
            "expired handshake accepted"
        );
    }
}

/// EN: Sealed envelope JSON (header parsing, expiry, AAD-bound decrypt, replay guard).
pub fn family_envelope(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let Ok(envelope) = serde_json::from_str::<SealedEnvelope>(text) else {
        return;
    };
    let aad = envelope_aad(&envelope);
    assert!(aad.starts_with("bmxt-env-v2\n"), "aad lost its tag");

    let expires_at = envelope_expires_at_ms(&envelope);
    let expired = is_envelope_expired(&envelope, FIXTURE_NOW_MS);
    match expires_at {
        Some(ms) => assert_eq!(
            expired,
            ms <= FIXTURE_NOW_MS,
            "expiry disagrees with expires_at"
        ),
        None => assert!(expired, "unparsable expiresAt must count as expired"),
    }

    if unseal_json_payload(&envelope, FIXTURE_SEED_B64, FIXTURE_NOW_MS).is_ok() {
        assert_eq!(
            envelope.version, ENVELOPE_VERSION,
            "non-v2 envelope unsealed"
        );
        assert_eq!(
            envelope.key_gen, FAMILY_KEY_GENERATION,
            "other generation unsealed"
        );
        assert!(!expired, "expired envelope unsealed");
        let mut guard = ReplayGuard::new();
        guard
            .check_and_remember(&envelope, FIXTURE_NOW_MS)
            .expect("first use of an unsealed envelope must be accepted");
        assert!(
            matches!(
                guard.check_and_remember(&envelope, FIXTURE_NOW_MS),
                Err(FamilyError::Replayed)
            ),
            "second use of an envelope must be rejected as replay"
        );
    }
}

/// EN: base64url codec shared by seeds, ids, invites, and handshake codes.
pub fn family_base64(data: &[u8]) {
    let encoded = bytes_to_base64url(data);
    let decoded = base64url_to_bytes(&encoded);
    if data.is_empty() {
        assert_eq!(decoded, None, "empty input must decode to None");
    } else {
        assert_eq!(
            decoded.as_deref(),
            Some(data),
            "encode → decode round trip failed"
        );
    }

    let Some(text) = as_text(data) else {
        return;
    };
    if let Some(bytes) = base64url_to_bytes(text) {
        assert!(
            !base64url_looks_corrupted(text),
            "decodable text flagged as corrupted"
        );
        if !bytes.is_empty() {
            let reencoded = bytes_to_base64url(&bytes);
            assert_eq!(base64url_to_bytes(&reencoded), Some(bytes));
        }
    }
    if let Some(seed) = parse_seed_b64(text) {
        assert_eq!(seed.len(), SEED_BYTES, "seed with wrong length accepted");
    }
}

/// EN: `bmxt setup` claim (claim token, extension public key, sealed result).
///     Fields: token \0 presented \0 extPubB64 \0 claimId \0 ivB64 \0 ciphertextB64
pub fn family_setup_claim(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 6);
    let token = fields[0];
    let presented = fields[1];
    let ext_pub_b64 = fields[2];
    let claim_id = fields[3];
    let iv_b64 = fields[4];
    let ciphertext_b64 = fields[5];

    let well_formed = is_well_formed_claim_token(token);
    if well_formed {
        assert_eq!(
            token.len(),
            CLAIM_TOKEN_LEN,
            "claim token with wrong length accepted"
        );
    }
    let digest = claim_token_digest(token);
    assert_eq!(claim_token_matches(&digest, token), well_formed);
    if claim_token_matches(&digest, presented) {
        assert_eq!(presented, token, "different token matched the digest");
    }
    let _ = is_well_formed_opaque_id(claim_id);

    let keys = derive_setup_keys_from_shared(
        token.as_bytes(),
        &digest,
        ext_pub_b64.as_bytes(),
        claim_id.as_bytes(),
    )
    .expect("HKDF expand of 4 + 32 bytes cannot fail");
    assert_eq!(keys.sas.len(), 6, "SAS must be 6 digits");
    assert!(
        keys.sas.chars().all(|ch| ch.is_ascii_digit()),
        "SAS must be digits"
    );

    let forged = SetupSealedResult {
        iv_b64: iv_b64.to_string(),
        ciphertext_b64: ciphertext_b64.to_string(),
    };
    let _ = keys.open_result(claim_id, &forged);

    let plain = SetupClaimResultPlain {
        v: 1,
        key_gen: FAMILY_KEY_GENERATION,
        family_id: token.to_string(),
        seed_b64: presented.to_string(),
        from_device_id: ext_pub_b64.to_string(),
        from_display_name: claim_id.to_string(),
        setup_session_id: iv_b64.to_string(),
        session_expires_at_ms: FIXTURE_NOW_MS,
        cli_version: ciphertext_b64.to_string(),
        features: Vec::new(),
    };
    let sealed = keys
        .seal_result(claim_id, &plain)
        .expect("seal_result must succeed for any serializable plain");
    let opened = keys
        .open_result(claim_id, &sealed)
        .expect("open_result must open its own seal_result output");
    let reopened: SetupClaimResultPlain =
        serde_json::from_value(opened).expect("opened result must deserialize");
    assert_eq!(reopened, plain, "seal → open round trip changed the result");
    let other_claim_id = format!("{claim_id}x");
    assert!(
        keys.open_result(&other_claim_id, &sealed).is_err(),
        "sealed result opened under a different claim id"
    );

    if !ext_pub_b64.is_empty() {
        let ephemeral = SetupEphemeral::generate();
        let _ = ephemeral.derive(&digest, ext_pub_b64);
    }
}

fn replay_test_envelope(envelope_id: String, expires_at: String) -> SealedEnvelope {
    SealedEnvelope {
        version: ENVELOPE_VERSION,
        key_gen: FAMILY_KEY_GENERATION,
        envelope_id,
        family_id: "ZmFtaWx5LWlkLTE2Ynl0ZSE".to_string(),
        from_device_id: "ZGV2aWNlLWFhYS1ieXRlcyE".to_string(),
        to_device_id: "*".to_string(),
        kind: SealKind::Signal,
        created_at: "2026-01-15T12:00:00.000Z".to_string(),
        expires_at,
        ciphertext_b64: String::new(),
        iv_b64: String::new(),
    }
}

/// EN: `ReplayGuard` against a straightforward reference model (differential).
///     Each 3-byte chunk = (envelope id selector, expiry minute, clock advance minutes).
///     Clock and expiry stay within 2026-01-15 (12:00 + up to 255 + 255 minutes ≤ 20:30).
pub fn family_replay_guard(data: &[u8]) {
    const BASE_MINUTE_OF_DAY: i64 = 12 * 60;
    const MINUTE_MS: i64 = 60_000;
    let day_start_ms = FIXTURE_NOW_MS - BASE_MINUTE_OF_DAY * MINUTE_MS;

    let mut guard = ReplayGuard::new();
    let mut model: HashMap<String, i64> = HashMap::new();
    let mut now_minute: i64 = BASE_MINUTE_OF_DAY;

    for chunk in data.chunks(3) {
        let id_selector = chunk[0];
        let expiry_offset = i64::from(chunk.get(1).copied().unwrap_or(0));
        let advance = i64::from(chunk.get(2).copied().unwrap_or(0) % 4);
        now_minute += advance;
        let now_ms = day_start_ms + now_minute * MINUTE_MS;

        let envelope_id = match id_selector % 40 {
            32 => String::new(),
            33 => "   ".to_string(),
            34 => " id1 ".to_string(),
            selector => format!("id{selector}"),
        };
        let expiry_minute = BASE_MINUTE_OF_DAY + expiry_offset;
        let expires_at = format!(
            "2026-01-15T{:02}:{:02}:00.000Z",
            expiry_minute / 60,
            expiry_minute % 60
        );
        let expires_at_ms = day_start_ms + expiry_minute * MINUTE_MS;
        let envelope = replay_test_envelope(envelope_id, expires_at);

        model.retain(|_, expires| *expires > now_ms);
        let key = envelope.envelope_id.trim().to_string();
        let expected = if key.is_empty() {
            "invalid"
        } else {
            match model.entry(key) {
                std::collections::hash_map::Entry::Occupied(_) => "replayed",
                std::collections::hash_map::Entry::Vacant(slot) => {
                    slot.insert(expires_at_ms);
                    "ok"
                }
            }
        };

        let actual = match guard.check_and_remember(&envelope, now_ms) {
            Ok(()) => "ok",
            Err(FamilyError::Replayed) => "replayed",
            Err(FamilyError::InvalidEnvelope) => "invalid",
            Err(other) => panic!("unexpected replay guard error: {other}"),
        };
        assert_eq!(
            actual, expected,
            "ReplayGuard diverged from the reference model"
        );
    }
}

// ---------------------------------------------------------------------------
// bmxt-ui-settings
// ---------------------------------------------------------------------------

fn assert_settings_invariants(settings: &UiSettings) {
    assert!(
        settings.locale == "ja" || settings.locale == "en",
        "locale not normalized: {:?}",
        settings.locale
    );
    assert!(
        matches!(
            settings.search_legend_mode.as_str(),
            "text" | "emoji" | "text_emoji"
        ),
        "search legend not normalized: {:?}",
        settings.search_legend_mode
    );
}

/// EN: Imported / on-disk `settings.json` (v1 / v2).
pub fn ui_settings_file(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let Ok(file) = serde_json::from_str::<SettingsFileV2>(text) else {
        return;
    };
    let version = file.version;
    match settings_from_file(file) {
        Ok(settings) => {
            assert!(
                version == 1 || version == 2,
                "unsupported version accepted: {version}"
            );
            assert_settings_invariants(&settings);
            let exported = settings_to_file(&settings);
            let json = serde_json::to_string(&exported).expect("settings file must serialize");
            let reparsed: SettingsFileV2 =
                serde_json::from_str(&json).expect("exported settings file must parse");
            let again = settings_from_file(reparsed).expect("exported settings file must load");
            assert_eq!(
                again, settings,
                "export → import round trip changed settings"
            );
            assert!(!format_setting_list_lines(&settings).is_empty());
        }
        Err(StoreError::UnsupportedVersion(rejected)) => assert_eq!(rejected, version),
        Err(other) => panic!("unexpected settings_from_file error: {other}"),
    }
}

/// EN: `setting -set <key> <value>`. Fields: key \0 value
pub fn ui_settings_set_args(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 2);
    let key = fields[0];
    let value = fields[1];
    let _ = setting_set_value_candidates(key);
    let Some(patch) = setting_set_patch_from_args(key, value) else {
        return;
    };
    let mut once = default_ui_settings();
    apply_setting_set_patch(&mut once, &patch);
    assert_settings_invariants(&once);
    let mut twice = once.clone();
    apply_setting_set_patch(&mut twice, &patch);
    assert_eq!(
        twice, once,
        "applying the same patch twice is not idempotent"
    );
}

// ---------------------------------------------------------------------------
// bmxt-core
// ---------------------------------------------------------------------------

/// EN: Typed command line → dispatch bundle (extension WASM `run` + CLI).
pub fn core_dispatch(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let bundle = run_line(text);
    serde_json::to_string(&bundle)
        .expect("DispatchBundle must serialize (WASM `run` relies on it)");
    let _ = classify_segment(text);
    let _ = classify_pipe_consumer(text);
}

/// EN: Compound (`&&` / `||` / `;`) and pipe (`|`) splitting + plan.
pub fn core_compound(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let compound = parse_compound_segments(text);
    if let ParseCompoundSegmentsResult::Ok(parsed) = &compound {
        assert_eq!(
            parsed.segments.len(),
            parsed.operators.len() + 1,
            "segments / operators count mismatch"
        );
        for segment in &parsed.segments {
            assert!(!segment.is_empty(), "empty compound segment");
            assert_eq!(
                segment.as_str(),
                segment.trim(),
                "compound segment not trimmed"
            );
        }
        for operator in &parsed.operators {
            assert!(
                matches!(operator.as_str(), "&&" | "||" | ";"),
                "unknown operator"
            );
        }
    }

    let pipe = parse_pipe_segments(text);
    if let ParsePipeSegmentsResult::Ok { segments, .. } = &pipe {
        for segment in segments {
            assert!(!segment.is_empty(), "empty pipe segment");
        }
    }

    let plan = plan_compound_line(text);
    match (&compound, &plan) {
        (ParseCompoundSegmentsResult::Ok(parsed), CompoundPlanResult::Ok(planned)) => {
            assert_eq!(
                planned.pipes.len(),
                parsed.segments.len(),
                "plan lost segments"
            );
            assert_eq!(
                planned.operators, parsed.operators,
                "plan changed operators"
            );
        }
        (ParseCompoundSegmentsResult::Err { .. }, CompoundPlanResult::Ok(_)) => {
            panic!("plan succeeded although compound parsing failed");
        }
        _ => {}
    }

    let plan_json = plan_compound_line_json(text);
    let value: serde_json::Value =
        serde_json::from_str(&plan_json).expect("plan JSON must be valid JSON");
    let ok_flag = value.get("ok").and_then(serde_json::Value::as_bool);
    assert_eq!(
        ok_flag,
        Some(matches!(plan, CompoundPlanResult::Ok(_))),
        "plan JSON ok flag"
    );
}

/// EN: Tab completion. Fields: line \0 needle (cursor = needle byte length, may exceed line).
pub fn core_complete(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 2);
    let line = fields[0];
    let needle = fields[1];
    let cursor = needle.len() % (line.len() + 2);

    if let Some(hit) = complete_line(line, cursor) {
        serde_json::to_string(&hit).expect("CompleteHit must serialize");
    }
    let json = complete_json(line, cursor);
    serde_json::from_str::<serde_json::Value>(&json).expect("complete JSON must be valid JSON");

    let candidates: Vec<String> = line.split_whitespace().map(str::to_string).collect();
    let filtered = filter_candidates_by_match(&candidates, needle);
    assert!(
        filtered.len() <= candidates.len(),
        "filter added candidates"
    );
    for candidate in &filtered {
        assert!(
            candidates.contains(candidate),
            "filter invented a candidate"
        );
        assert!(
            candidate_match_rank(candidate, needle).is_some(),
            "filter kept a non-matching candidate"
        );
    }
    let _ = is_pipe_continuation_token(needle);
}

// ---------------------------------------------------------------------------
// bmxt-cli-input
// ---------------------------------------------------------------------------

/// EN: `tab -send` / SyncOpen trailing payload (remote peer controlled).
pub fn cli_open_payload(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let parsed = parse_open_payload(text);
    let words = payload_words(text);
    assert!(parsed.urls.len() <= PAYLOAD_MAX_URLS, "too many urls");
    for url in &parsed.urls {
        assert_http_url_token(url, &words);
    }
    if let Some(title) = &parsed.group_title {
        assert_group_title(title);
    }
    if parsed.close_after {
        assert!(
            words.iter().any(|word| word == "--close"),
            "close without flag"
        );
    }
    assert_send_plan_matches(
        &bmxt_core::send_payload::send_payload_plan_json("open", "", text),
        &parsed.urls,
        parsed.group_title.as_deref(),
    );
}

/// EN: The host plan (`send_payload_plan_json`) lists exactly the parsed URLs / group, and refuses
///     only when no URL survived.
fn assert_send_plan_matches(raw: &str, urls: &[String], group: Option<&str>) {
    let plan: serde_json::Value = serde_json::from_str(raw).expect("send plan JSON");
    if urls.is_empty() {
        assert_eq!(plan["kind"], "refuse", "send without URLs");
        assert_eq!(plan["line"], bmxt_core::send_payload::NO_URLS_LINE);
        return;
    }
    assert_eq!(plan["kind"], "send");
    let listed: Vec<&str> = plan["urls"]
        .as_array()
        .expect("plan urls")
        .iter()
        .map(|url| url.as_str().expect("url string"))
        .collect();
    assert_eq!(listed, urls.iter().map(String::as_str).collect::<Vec<_>>());
    assert_eq!(plan["groupTitle"].as_str(), group);
}

/// EN: `bookmark -send` / SyncBookmarkSend trailing payload (remote peer controlled).
pub fn cli_bookmark_send_payload(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let parsed = parse_bookmark_send_payload(text);
    let words = payload_words(text);
    assert!(parsed.urls.len() <= PAYLOAD_MAX_URLS, "too many urls");
    for url in &parsed.urls {
        assert_http_url_token(url, &words);
    }
    if let Some(title) = &parsed.group_title {
        assert_group_title(title);
    }
    if let Some(parent_id) = &parsed.parent_id {
        assert!(!parent_id.is_empty(), "empty parent id accepted");
        assert!(
            parent_id.len() <= PAYLOAD_MAX_PARENT_ID_BYTES,
            "parent id too long"
        );
        assert!(
            parent_id
                .chars()
                .all(|ch| ch.is_ascii_alphanumeric() || ch == '_' || ch == '-'),
            "parent id has forbidden chars: {parent_id:?}"
        );
    }
    for mode in ["open", "save", "both"] {
        let raw = bmxt_core::send_payload::send_payload_plan_json("bookmark", mode, text);
        assert_send_plan_matches(&raw, &parsed.urls, parsed.group_title.as_deref());
        if !parsed.urls.is_empty() {
            let plan: serde_json::Value = serde_json::from_str(&raw).expect("send plan JSON");
            assert_eq!(plan["parentId"].as_str(), parsed.parent_id.as_deref());
            assert_eq!(plan["open"], mode != "save");
            assert_eq!(plan["save"], mode != "open");
        }
    }
    assert_eq!(
        bmxt_core::send_payload::send_payload_plan_json("bookmark", "", text),
        r#"{"error":"invalid_input"}"#
    );
}

/// EN: `setting -set handshake-delivery` / interactive delivery prompt.
pub fn cli_delivery_token(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    if let Some(mode) = parse_delivery_token(text) {
        assert_eq!(parse_delivery_token(delivery_token(mode)), Some(mode));
    }
}

/// EN: `bmxt setup --answers <file>` document.
pub fn cli_setup_answers(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let Ok(answers) = parse_answers(text) else {
        return;
    };
    assert_eq!(answers.version, ANSWERS_VERSION);
    assert!(
        !(answers.autostart && answers.remove_autostart),
        "conflicting autostart accepted"
    );
    if let Some(host) = answers.host.as_deref() {
        assert!(host == "daemon" || host == "repl", "invalid host accepted");
    }
    if let Some(locale) = answers.locale.as_deref() {
        assert!(locale == "ja" || locale == "en", "invalid locale accepted");
    }
    let json = serde_json::to_string(&answers).expect("answers must serialize");
    let again = parse_answers(&json).expect("serialized answers must parse");
    assert_eq!(
        again, answers,
        "serialize → parse round trip changed answers"
    );
}

/// EN: Receiver policy over JSON (`meta \0 state \0 now`). Fail-closed invariants:
///     unknown types never allow; non-browser senders never get a non-passive mutate allowed.
pub fn security_evaluate(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 3);
    let now: f64 = fields[2].trim().parse().unwrap_or(0.0);
    let raw = evaluate_json(fields[0], fields[1], now);
    let out: serde_json::Value = serde_json::from_str(&raw).expect("evaluate_json must emit JSON");
    let verdict = out["verdict"].as_str().expect("verdict string");
    assert!(
        matches!(verdict, "allow" | "hold" | "deny"),
        "unexpected verdict {verdict}"
    );
    if verdict == "deny" {
        assert!(out["detail"].is_string(), "deny without detail token");
    }
    if verdict != "allow" {
        assert_eq!(
            out["audit"],
            serde_json::Value::Bool(true),
            "hold / deny must be audited"
        );
    }
    let Ok(meta) = serde_json::from_str::<InboundMeta>(fields[0]) else {
        assert_eq!(verdict, "deny", "unparseable meta must deny");
        return;
    };
    let Ok(mut granted) = serde_json::from_str::<PolicyState>(fields[1]) else {
        assert_eq!(verdict, "deny", "unparseable state must deny");
        return;
    };
    assert!(
        granted.prompt_session_grants.is_empty(),
        "prompt session grants read from JSON"
    );
    let at = now.max(0.0) as u64;
    let without_grant = bmxt_security::evaluate(&meta, &granted, at);
    granted.prompt_session_grants.push(meta.from.clone());
    let with_grant = bmxt_security::evaluate(&meta, &granted, at);
    let destructive = bmxt_security::DESTRUCTIVE_OPS
        .iter()
        .any(|(t, tag)| *t == meta.command_type && Some(*tag) == meta.op_kind.as_deref());
    if destructive && meta.sender_kind != SenderKind::Browser {
        assert_ne!(
            with_grant,
            bmxt_security::Verdict::Allow,
            "prompt session grant let a destructive op through"
        );
    }
    if without_grant != bmxt_security::Verdict::Hold || meta.sender_kind == SenderKind::Browser {
        assert_eq!(
            with_grant, without_grant,
            "prompt session grant may only lift a non-browser hold"
        );
    }
    if verdict != "allow" {
        return;
    }
    let passive = PASSIVE_OPS
        .iter()
        .any(|(t, tag)| *t == meta.command_type && Some(*tag) == meta.op_kind.as_deref());
    match classify(&meta.command_type) {
        Some(PolicyClass::Mutate) => {
            assert!(
                passive || meta.sender_kind == SenderKind::Browser,
                "non-browser mutate allowed without a hold"
            );
        }
        Some(_) => {}
        None => {
            assert!(
                bmxt_security::PASS_THROUGH_TYPES.contains(&meta.command_type.as_str()),
                "unknown request type allowed"
            );
        }
    }
}

/// EN: BMXt-gate authorization over JSON (`input \0 now`). Fail-closed invariants: a granting
///     action is allowed only with `keyOpen: true` and an expiry in `(now, now + 15 min]`.
pub fn security_authorize(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 2);
    let now: f64 = fields[1].trim().parse().unwrap_or(0.0);
    let raw = authorize_json(fields[0], now);
    let out: serde_json::Value = serde_json::from_str(&raw).expect("authorize_json must emit JSON");
    let verdict = out["verdict"].as_str().expect("verdict string");
    assert!(
        matches!(verdict, "allow" | "deny"),
        "unexpected verdict {verdict}"
    );
    if verdict == "deny" {
        assert!(out["reason"].is_string(), "deny without reason token");
        return;
    }
    let input: serde_json::Value =
        serde_json::from_str(fields[0]).expect("allowed input must be JSON");
    let action = input["action"]
        .as_str()
        .expect("allowed input has an action");
    let Some(action) = bmxt_security::GateAction::from_token(action) else {
        panic!("unknown action allowed");
    };
    if !action.grants() {
        return;
    }
    assert_eq!(
        input["keyOpen"],
        serde_json::Value::Bool(true),
        "grant allowed while locked"
    );
    let expires = input["approvalExpiresAtMs"]
        .as_f64()
        .expect("grant allowed without approval");
    assert!(expires > now, "grant allowed after approval expired");
    assert!(
        expires <= now + bmxt_security::APPROVAL_MAX_MS as f64,
        "grant allowed with a far-future approval"
    );
}

/// EN: Audit append over JSON (`records \0 record \0 now`). Invariants: the result is capped,
///     every kept record passes validation (so no URL / free text survives), and the MAC
///     canonical form accepts it.
pub fn security_audit_append(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 3);
    let now: f64 = fields[2].trim().parse().unwrap_or(0.0);
    let raw = audit_append_json(fields[0], fields[1], now);
    let out: serde_json::Value =
        serde_json::from_str(&raw).expect("audit_append_json must emit JSON");
    if out["ok"] != serde_json::Value::Bool(true) {
        return;
    }
    let records: Vec<bmxt_security::AuditRecord> =
        serde_json::from_value(out["records"].clone()).expect("records decode");
    assert!(
        records.len() <= bmxt_security::AUDIT_MAX_RECORDS,
        "audit log over cap"
    );
    for record in &records {
        assert!(
            bmxt_security::audit::validate_record(record).is_ok(),
            "invalid record kept"
        );
    }
    assert!(
        bmxt_security::audit::canonical_audit(&records).is_ok(),
        "canonical rejects kept log"
    );
}

/// EN: Hold queue state machine vs. caps / TTL. Bytes drive (op, id, sender, time advance).
pub fn security_hold_queue(data: &[u8]) {
    let mut queue = HoldQueue::new();
    let mut now: u64 = 1_000;
    for (step, chunk) in data.chunks(3).enumerate() {
        let op = chunk[0] % 6;
        let id = chunk.get(1).copied().unwrap_or(0) % 32;
        let sender = chunk.get(2).copied().unwrap_or(0) % 6;
        let hold_id = format!("h{id}");
        let from = format!("peer{sender}");
        match op {
            0 => {
                let before = queue.entries.len();
                let request_id = format!("r{}", id % 8);
                let outcome = queue.admit(&hold_id, &request_id, &from, "open_tabs", now);
                if outcome == AdmitOutcome::Admitted {
                    assert_eq!(queue.entries.len(), before + 1);
                } else {
                    assert_eq!(
                        queue.entries.len(),
                        before,
                        "rejected admit changed the queue"
                    );
                }
            }
            1 => {
                if let Some(entry) = queue.take(&hold_id, now) {
                    assert!(now < entry.expires_at_ms, "take returned an expired hold");
                    assert_eq!(entry.hold_id, hold_id);
                }
                assert!(queue.entries.iter().all(|e| e.hold_id != hold_id));
            }
            2 => {
                for e in queue.expire(now) {
                    assert!(now >= e.expires_at_ms);
                }
                assert!(queue.entries.iter().all(|e| now < e.expires_at_ms));
            }
            3 => {
                let before = queue.entries.iter().find(|e| e.hold_id == hold_id).cloned();
                if let Some(wait) = queue.pause(&hold_id, now) {
                    let entry = before.expect("paused an unknown hold");
                    assert!(entry.paused_at_ms.is_none(), "paused twice");
                    assert!(now < entry.expires_at_ms, "paused an expired hold");
                    assert!(wait <= SECURITY_HOLD_TTL_MS + SECURITY_HOLD_PAUSE_MAX_MS);
                }
            }
            4 => {
                let before = queue.entries.iter().find(|e| e.hold_id == hold_id).cloned();
                if queue.resume(&hold_id, now) {
                    let old = before.expect("resumed an unknown hold");
                    let new = queue
                        .entries
                        .iter()
                        .find(|e| e.hold_id == hold_id)
                        .expect("resume keeps the hold");
                    assert!(
                        new.expires_at_ms <= old.expires_at_ms,
                        "resume moved the deadline later"
                    );
                    assert!(new.paused_at_ms.is_none());
                }
            }
            _ => {
                let advance = u64::from(chunk.get(1).copied().unwrap_or(0)) * 1_000;
                now = now.saturating_add(advance.min(SECURITY_HOLD_TTL_MS));
            }
        }
        for e in &queue.entries {
            assert!(
                e.paused_total_ms <= SECURITY_HOLD_PAUSE_MAX_MS,
                "pause budget exceeded"
            );
            assert!(
                e.expires_at_ms
                    <= e.created_at_ms + SECURITY_HOLD_TTL_MS + SECURITY_HOLD_PAUSE_MAX_MS,
                "hold outlives TTL + pause budget"
            );
        }
        assert!(
            queue.entries.len() <= SECURITY_HOLD_MAX,
            "step {step}: queue over cap"
        );
        for s in 0..6u8 {
            let name = format!("peer{s}");
            let n = queue.entries.iter().filter(|e| e.from == name).count();
            assert!(
                n <= SECURITY_HOLD_MAX_PER_SENDER,
                "step {step}: sender over cap"
            );
        }
        let mut keys = std::collections::BTreeSet::new();
        for e in &queue.entries {
            assert!(
                keys.insert((e.from.clone(), e.request_id.clone())),
                "duplicate pending hold"
            );
        }
    }
}

const GATE_EFFECT_KINDS: [&str; 8] = [
    "need_snapshot",
    "run",
    "reply",
    "notify",
    "store",
    "timer",
    "view",
    "log",
];

/// EN: BMXt-gate state machine over JSON (`state \0 event \0 snapshot \0 entropy \0 now`).
///     Fail-closed invariants: at most one `run`; without a snapshot only pass-through types run
///     and nothing is stored; `deny` / `tick` never run; `approve` runs only when accepted and
///     never while the snapshot carries no unlocked state.
pub fn security_gate_step(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 5);
    let now: f64 = fields[4].trim().parse().unwrap_or(0.0);
    let raw = gate_step_json(fields[0], fields[1], fields[2], fields[3], now);
    let out: serde_json::Value = serde_json::from_str(&raw).expect("gate_step_json must emit JSON");
    let state = out["state"].as_str().expect("state string");
    let _: serde_json::Value = serde_json::from_str(state).expect("state must be JSON");
    let effects = out["effects"].as_array().expect("effects array");
    let mut runs = Vec::new();
    for effect in effects {
        let kind = effect["kind"].as_str().expect("effect kind");
        assert!(
            GATE_EFFECT_KINDS.contains(&kind),
            "unknown effect kind {kind}"
        );
        if kind == "run" {
            runs.push(effect["command"].clone());
        }
        if kind == "store" && fields[2].is_empty() {
            panic!("store without a snapshot");
        }
        if kind == "log" {
            let entry = &effect["entry"];
            let key = entry["key"].as_str().expect("log key");
            assert!(
                bmxt_gate::activity::ACTIVITY_KEYS.contains(&key),
                "unknown log key {key}"
            );
            let level = entry["level"].as_str().expect("log level");
            let level_known = bmxt_core::log_level::LogLevel::from_token(level).is_some();
            assert!(level_known, "unknown log level {level}");
            let always_shown = [
                bmxt_gate::activity::LOG_AUTO_PASSED,
                bmxt_gate::activity::LOG_HELD,
                bmxt_gate::activity::LOG_APPROVED,
                bmxt_gate::activity::LOG_REJECTED,
                bmxt_gate::activity::LOG_BLOCKED_BY_GATE,
                bmxt_gate::activity::LOG_RESULT_FAILED,
            ];
            if always_shown.contains(&key) {
                assert!(
                    bmxt_core::log_level::log_level_visible(level, ""),
                    "{key} hidden by default"
                );
            }
            for value in [
                &entry["from"],
                &entry["params"]["request"],
                &entry["params"]["detail"],
            ] {
                let shown = value.as_str().expect("log text");
                assert!(
                    !shown.chars().any(char::is_control),
                    "control character in a log line"
                );
            }
        }
        if kind == "view" {
            let sessions = effect["sessions"].as_array().expect("sessions");
            assert_eq!(
                effect["watch"],
                serde_json::Value::Bool(!sessions.is_empty()),
                "the red frame follows the grants"
            );
        }
    }
    gate_session_invariants(fields[0], fields[1], state, &out["accepted"]);
    assert!(runs.len() <= 1, "more than one run effect");
    if let Ok(parsed_event) = serde_json::from_str::<serde_json::Value>(fields[1]) {
        gate_engage_invariants(state, &parsed_event, effects);
    }
    let Some(command) = runs.first() else {
        return;
    };
    let event: serde_json::Value =
        serde_json::from_str(fields[1]).expect("run needs a valid event");
    match event["kind"].as_str() {
        Some("inbound") => {
            if fields[2].is_empty() {
                let command_type = command["type"].as_str().unwrap_or("");
                assert!(
                    bmxt_security::PASS_THROUGH_TYPES.contains(&command_type),
                    "request ran without a snapshot"
                );
            }
        }
        Some("approve") => {
            assert_eq!(
                out["accepted"],
                serde_json::Value::Bool(true),
                "run without acceptance"
            );
            let snapshot: serde_json::Value =
                serde_json::from_str(fields[2]).expect("approval needs a snapshot");
            assert!(
                snapshot.get("unlocked").is_some_and(|v| !v.is_null()),
                "approval ran while locked"
            );
            let held: serde_json::Value =
                serde_json::from_str(fields[0]).expect("approval needs a held record");
            let hold_id = event["holdId"].as_str().expect("hold id");
            let record = held["held"]
                .as_array()
                .and_then(|records| records.iter().find(|r| r["holdId"] == hold_id))
                .expect("approved record");
            assert!(
                bmxt_gate::hold_prompt::confirm_matches(
                    record["confirmCode"].as_str().unwrap_or(""),
                    event["confirm"].as_str().unwrap_or("")
                ),
                "approval ran without the confirmation code"
            );
        }
        other => panic!("run effect for event {other:?}"),
    }
}

fn session_ids(state: &str) -> Vec<String> {
    let Ok(parsed) = serde_json::from_str::<bmxt_gate::gate::GateState>(state) else {
        return Vec::new();
    };
    parsed
        .prompt_sessions
        .into_iter()
        .map(|s| s.device_id)
        .collect()
}

/// EN: A prompt session grant appears only through an accepted approval that asked for it.
fn gate_session_invariants(before: &str, event: &str, after: &str, accepted: &serde_json::Value) {
    let old = session_ids(before);
    let new = session_ids(after);
    let Ok(event) = serde_json::from_str::<bmxt_gate::gate::GateEvent>(event) else {
        assert_eq!(old, new, "an unreadable event changed grants");
        return;
    };
    let asked = match &event {
        bmxt_gate::gate::GateEvent::Approve { grant, .. } => {
            grant.as_deref() == Some(bmxt_security::PROMPT_SESSION_TOKEN)
                && accepted == &serde_json::Value::Bool(true)
        }
        _ => false,
    };
    for id in &new {
        assert!(asked || old.contains(id), "grant appeared without approval");
    }
}

/// EN: `engage` / `release` only stop or restart a clock: they never run anything, reply only to
///     report an expiry, and a `paused` notice is sent only on `engage` for a held request whose
///     sender set `waitExtends` (`state_after` is the state the step returned).
fn gate_engage_invariants(
    state_after: &str,
    event: &serde_json::Value,
    effects: &[serde_json::Value],
) {
    let kind = event["kind"].as_str().unwrap_or("");
    let engage_or_release = kind == "engage" || kind == "release";
    for effect in effects {
        let effect_kind = effect["kind"].as_str().unwrap_or("");
        let paused_notice = effect_kind == "notify" && effect["command"]["state"] == "paused";
        if paused_notice {
            assert_eq!(kind, "engage", "paused notice outside engage");
            let state: serde_json::Value =
                serde_json::from_str(state_after).expect("state must be JSON");
            let hold_for = &effect["command"]["holdFor"];
            let extends = state["held"]
                .as_array()
                .and_then(|records| records.iter().find(|r| &r["command"]["id"] == hold_for))
                .map(|r| r["waitExtends"] == serde_json::Value::Bool(true))
                .unwrap_or(false);
            assert!(extends, "paused notice for a sender without waitExtends");
        }
        if !engage_or_release {
            continue;
        }
        assert!(effect_kind != "run", "{kind} ran a command");
        if effect_kind == "reply" {
            assert_eq!(
                effect["command"]["detail"], "hold_expired",
                "{kind} replied with something other than an expiry"
            );
        }
    }
}

/// EN: Approval picker prompt over JSON (`state \0 event \0 context \0 now`, todo §38.L).
///     Fail-closed invariants: malformed input gives `{"ok":false}`; the state reads back; an
///     approve action names a held request whose code it repeats, inside an approval session,
///     after the arm delay, and only on a line event; a deny action names a held request; every
///     line key and the prompt label exist in `security.json`.
pub fn security_hold_prompt(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 4);
    let now: f64 = fields[3].trim().parse().unwrap_or(0.0);
    let raw = bmxt_gate::json_api::hold_prompt_step_json(fields[0], fields[1], fields[2], now);
    let out: serde_json::Value =
        serde_json::from_str(&raw).expect("hold_prompt_step_json must emit JSON");
    if out["ok"] != serde_json::Value::Bool(true) {
        assert_eq!(
            out,
            serde_json::json!({ "ok": false }),
            "failure carries nothing else"
        );
        return;
    }
    let state_text = out["state"].as_str().expect("state string");
    let state: serde_json::Value = serde_json::from_str(state_text).expect("state must be JSON");
    assert!(
        bmxt_gate::hold_prompt::PromptState::from_value(&state).is_some(),
        "the returned state must read back"
    );
    let security: serde_json::Value =
        serde_json::from_str(SECURITY_I18N_JSON).expect("security.json");
    let turn = &out["turn"];
    let ask = turn["ask"].as_str().expect("ask key");
    assert!(security.get(ask).is_some(), "unknown ask key {ask}");
    for line in turn["lines"].as_array().expect("lines") {
        let key = line["key"].as_str().expect("line key");
        assert!(security.get(key).is_some(), "unknown line key {key}");
    }
    let secret = turn["secret"].as_bool().expect("secret flag");
    assert_eq!(
        secret,
        ask == "security.holdPrompt.ask.password",
        "the masked field is used exactly for the password"
    );
    assert_eq!(
        secret,
        state["step"] == "password",
        "masked field only in the password step"
    );
    for name in ["engage", "release"] {
        let value = &turn[name];
        assert!(
            value.is_null() || value.is_string(),
            "{name} must be a hold id or null"
        );
    }
    if turn["engage"].is_string() {
        assert_eq!(
            turn["engage"], state["holdId"],
            "engage names the dialogue's request"
        );
    }
    let menu_raw = bmxt_gate::json_api::hold_prompt_candidates_json(state_text);
    let menu: serde_json::Value =
        serde_json::from_str(&menu_raw).expect("hold_prompt_candidates_json must emit JSON");
    assert_eq!(
        menu["ok"],
        serde_json::Value::Bool(true),
        "a returned state has a menu"
    );
    let offered = menu["candidates"].as_array().expect("candidates");
    if secret {
        assert!(offered.is_empty(), "nothing is offered for the password");
    }
    for candidate in offered {
        let token = candidate["token"].as_str().expect("candidate token");
        assert!(
            !token.is_empty()
                && token
                    .bytes()
                    .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_'),
            "candidate token {token}"
        );
        let help = candidate["help"].as_str().expect("candidate help");
        assert!(
            security.get(help).is_some(),
            "unknown candidate help {help}"
        );
    }
    let action = &turn["action"];
    if action.is_null() {
        return;
    }
    let event: serde_json::Value = serde_json::from_str(fields[1]).expect("action needs an event");
    let context: serde_json::Value =
        serde_json::from_str(fields[2]).expect("action needs a context");
    let hold_id = action["holdId"].as_str().expect("action hold id");
    let hold = context["holds"]
        .as_array()
        .and_then(|holds| holds.iter().find(|h| h["holdId"] == hold_id))
        .expect("action names a held request");
    match action["kind"].as_str() {
        Some("deny") => {}
        Some("open_session") => {
            assert_eq!(
                event["kind"], "secret",
                "a session opens only from the masked field"
            );
            let minutes = action["minutes"].as_u64().expect("minutes");
            assert!(minutes == 5 || minutes == 15, "session minutes {minutes}");
            assert_eq!(
                state["step"], "opening",
                "open_session waits for its result"
            );
            let now_ms = bmxt_gate::json_api::now_from_js(now).expect("now");
            let created = hold["createdAtMs"].as_i64().expect("created");
            assert!(
                now_ms.saturating_sub(created) >= bmxt_gate::hold_prompt::HOLD_PROMPT_ARM_DELAY_MS,
                "session opened before the arm delay"
            );
        }
        Some("approve") => {
            assert_eq!(event["kind"], "line", "approval only answers a typed line");
            let confirm = action["confirm"].as_str().expect("confirm");
            assert!(
                bmxt_gate::hold_prompt::confirm_matches(
                    hold["confirmCode"].as_str().unwrap_or(""),
                    confirm
                ),
                "approval without the confirmation code"
            );
            let now_ms = bmxt_gate::json_api::now_from_js(now).expect("now");
            let until = context["approvalExpiresAtMs"]
                .as_i64()
                .expect("approval session");
            assert!(until > now_ms, "approval outside the session");
            let created = hold["createdAtMs"].as_i64().expect("created");
            assert!(
                now_ms.saturating_sub(created) >= bmxt_gate::hold_prompt::HOLD_PROMPT_ARM_DELAY_MS,
                "approval before the arm delay"
            );
            if action["grant"] == "prompt_session" {
                assert_eq!(
                    hold["offersPromptSession"],
                    serde_json::Value::Bool(true),
                    "prompt session grant that was not offered"
                );
            } else if let Some(grant) = action["grant"].as_str() {
                assert!(
                    hold["offersWindowGrant"] == serde_json::Value::Bool(true),
                    "grant offered to a one-shot sender"
                );
                assert!(["min15", "hour1", "browser_session"].contains(&grant));
            }
        }
        other => panic!("unknown action {other:?}"),
    }
}

/// EN: Security view over JSON (`snapshot \0 now`). Invariant: without an unlocked state no
///     grant is visible, the audit log is locked and the roster is unverified.
pub fn security_gate_view(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 2);
    let now: f64 = fields[1].trim().parse().unwrap_or(0.0);
    let raw = gate_view_json(fields[0], now);
    let out: serde_json::Value = serde_json::from_str(&raw).expect("gate_view_json must emit JSON");
    if out["ok"] != serde_json::Value::Bool(true) {
        return;
    }
    let snapshot: serde_json::Value = serde_json::from_str(fields[0]).expect("ok needs a snapshot");
    if snapshot.get("unlocked").is_some_and(|v| !v.is_null()) {
        return;
    }
    let view = &out["view"];
    assert_eq!(
        view["peerGrants"],
        serde_json::json!({}),
        "peer grants visible while locked"
    );
    assert_eq!(
        view["windowGrants"],
        serde_json::json!({}),
        "window grants visible while locked"
    );
    assert_eq!(
        view["audit"]["status"], "locked",
        "audit readable while locked"
    );
    assert_eq!(
        view["roster"]["verified"], false,
        "roster verified while locked"
    );
}

/// EN: `deviceId` → sender kind BMXt-gate derives from `snapshot` (empty when unreadable).
fn roster_sender_kinds(snapshot: &serde_json::Value, now: f64) -> BTreeMap<String, String> {
    let raw = gate_view_json(&snapshot.to_string(), now);
    let out: serde_json::Value = serde_json::from_str(&raw).expect("gate_view_json must emit JSON");
    let mut kinds = BTreeMap::new();
    if let Some(members) = out["view"]["roster"]["members"].as_array() {
        for m in members {
            if let (Some(id), Some(kind)) = (m["deviceId"].as_str(), m["senderKind"].as_str()) {
                kinds.insert(id.to_string(), kind.to_string());
            }
        }
    }
    kinds
}

fn declares_browser(value: &serde_json::Value) -> bool {
    matches!(
        value["browser"].as_str(),
        Some("chrome" | "brave" | "firefox")
    )
}

/// EN: Roster merge over JSON (`snapshot \0 self \0 member \0 now`). Invariants: only the roster
///     slot is written, at most once, with at most 256 members; nothing is sealed while locked;
///     and the merge never launders a kind: a device is a `browser` sender after the merge only
///     if it already was one, or it is this device / the incoming member declaring a browser.
pub fn security_gate_roster_upsert(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 4);
    let now: f64 = fields[3].trim().parse().unwrap_or(0.0);
    let raw = gate_roster_upsert_json(fields[0], fields[1], fields[2], now);
    let out: serde_json::Value =
        serde_json::from_str(&raw).expect("gate_roster_upsert_json must emit JSON");
    let effects = out["effects"].as_array().expect("effects array");
    if out["ok"] != serde_json::Value::Bool(true) {
        assert!(effects.is_empty(), "failed upsert must not store");
        return;
    }
    assert!(effects.len() <= 1, "more than one store");
    let Some(effect) = effects.first() else {
        return;
    };
    assert_eq!(effect["kind"], "store");
    assert_eq!(effect["slot"], "roster", "upsert wrote another slot");
    assert_eq!(out["result"]["status"], "done", "store without done");
    let stored = &effect["value"];
    let members = stored["members"].as_array().expect("stored members");
    assert!(members.len() <= 256, "roster over the cap");

    let snapshot: serde_json::Value = serde_json::from_str(fields[0]).expect("ok needs a snapshot");
    if !snapshot.get("unlocked").is_some_and(|v| !v.is_null()) {
        assert!(stored.get("mac").is_none(), "roster sealed while locked");
    }
    let mut after_snapshot = snapshot.clone();
    after_snapshot["roster"] = stored.clone();
    let before = roster_sender_kinds(&snapshot, now);
    let after = roster_sender_kinds(&after_snapshot, now);
    let self_device: serde_json::Value = serde_json::from_str(fields[1]).expect("ok needs self");
    let member: serde_json::Value = serde_json::from_str(fields[2]).expect("ok needs member");
    for (id, kind) in &after {
        if kind != "browser" || before.get(id).is_some_and(|k| k == "browser") {
            continue;
        }
        let is_self = self_device["deviceId"].as_str() == Some(id.as_str());
        let is_incoming = member["deviceId"].as_str() == Some(id.as_str());
        assert!(
            (is_self && declares_browser(&self_device))
                || (is_incoming && !is_self && declares_browser(&member)),
            "roster merge laundered a browser kind for {id}"
        );
    }
}

/// EN: Fixed 96-byte entropy for the vault targets (`VAULT_ENTROPY_BYTES`).
pub const VAULT_OP_ENTROPY_B64: &str =
    "AwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMDAwMD";
const VAULT_EFFECT_KINDS: &[&str] = &["store", "rekey", "joined_peer"];
const VAULT_OWNED_SLOTS: &[&str] = &["vault_record", "unlocked", "pending_join"];
const DIALOGUE_EFFECT_KINDS: &[&str] = &["store", "rekey", "joined_peer", "hold", "forget"];
const SECURITY_I18N_JSON: &str =
    include_str!("../../../lib/features/setting/i18n/namespaces/security.json");

/// EN: Host side of a vault `store` effect on the storage JSON the vault reads (tests / seeds).
pub fn apply_vault_effects(storage: &mut serde_json::Value, effects: &serde_json::Value) {
    let Some(list) = effects.as_array() else {
        return;
    };
    for effect in list {
        if effect["kind"] != "store" {
            continue;
        }
        let value = effect["value"].clone();
        let key = match effect["slot"].as_str() {
            Some("vault_record") => "vaultRecord",
            Some("unlocked") => "unlocked",
            Some("pending_join") => "pendingJoin",
            Some("family_membership") => {
                storage["legacyMembership"] = serde_json::Value::Bool(!value.is_null());
                continue;
            }
            _ => continue,
        };
        storage[key] = value;
    }
}

/// EN: Stand-ins for the secrets in the baseline run of the leak checks.
const LEAK_BASELINE_SECRETS: [&str; 3] = [
    "bmxt-fuzz-baseline-secret-a",
    "bmxt-fuzz-baseline-secret-b",
    "bmxt-fuzz-baseline-secret-c",
];

/// EN: A secret is checked for leaks only when it is long and not already part of the inputs
///     (the fuzzer may copy stored text into the password field). Pass the baseline output (the
///     same call with the secrets replaced) as an input too: text the call emits without the
///     secret, such as JSON framing or an i18n key, is not a leak.
fn secret_to_check<'a>(secret: &'a str, inputs: &[&str]) -> Option<&'a str> {
    if secret.chars().count() < 8 || inputs.iter().any(|input| input.contains(secret)) {
        return None;
    }
    Some(secret)
}

fn assert_vault_effects(effects: &[serde_json::Value], storage: &serde_json::Value) {
    let legacy = storage["legacyMembership"] == serde_json::Value::Bool(true);
    for effect in effects {
        let kind = effect["kind"].as_str().expect("effect kind");
        assert!(
            VAULT_EFFECT_KINDS.contains(&kind),
            "unknown vault effect {kind}"
        );
        if kind != "store" {
            continue;
        }
        let slot = effect["slot"].as_str().expect("store slot");
        if !VAULT_OWNED_SLOTS.contains(&slot) {
            assert!(
                effect["value"].is_null(),
                "vault wrote the protected slot {slot}"
            );
        }
        if legacy && slot == "vault_record" {
            assert!(
                effect["value"].is_null(),
                "a vault was written over legacy data"
            );
        }
    }
}

/// EN: Vault operation over JSON (`storage \0 op \0 secretA \0 secretB \0 now`). Invariants: a
///     refused op stores nothing; passwords never leave; only the vault's own slots get values
///     (every other slot is only removed); `rekey` comes only from `change` and comes first;
///     `purge_legacy` never touches a current vault; nothing is written over legacy data.
pub fn vault_op(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 5);
    let now: f64 = fields[4].trim().parse().unwrap_or(0.0);
    let run = |secret_a: &str, secret_b: &str| {
        bmxt_vault::json_api::vault_op_json_with(
            fields[0],
            fields[1],
            secret_a,
            secret_b,
            VAULT_OP_ENTROPY_B64,
            now,
            bmxt_vault::insecure_test_derive_keys,
        )
    };
    let raw = run(fields[2], fields[3]);
    let out: serde_json::Value = serde_json::from_str(&raw).expect("vault_op_json must emit JSON");
    let effects = out["effects"].as_array().expect("effects array");
    let baseline = run(LEAK_BASELINE_SECRETS[0], LEAK_BASELINE_SECRETS[1]);
    for secret in [fields[2], fields[3]] {
        if let Some(secret) = secret_to_check(secret, &[fields[0], fields[1], &baseline]) {
            assert!(!raw.contains(secret), "a password left the vault");
        }
    }
    if out["ok"] != serde_json::Value::Bool(true)
        || out["result"]["ok"] != serde_json::Value::Bool(true)
    {
        assert!(effects.is_empty(), "a refused op stored something");
        return;
    }
    let storage: serde_json::Value = serde_json::from_str(fields[0]).expect("ok needs storage");
    let op: serde_json::Value = serde_json::from_str(fields[1]).expect("ok needs an op");
    let name = op["op"].as_str().expect("op name");
    assert_vault_effects(effects, &storage);
    for (index, effect) in effects.iter().enumerate() {
        if effect["kind"] == "rekey" {
            assert_eq!(name, "change", "rekey outside change");
            assert_eq!(index, 0, "rekey must precede the new record");
        }
        if effect["kind"] == "joined_peer" {
            assert_eq!(name, "complete_join", "joined_peer outside complete_join");
        }
    }
    if name == "purge_legacy" {
        let present = |key: &str| storage.get(key).filter(|v| !v.is_null());
        let status = bmxt_vault::storage_state::vault_storage_state(
            storage["legacyMembership"] == serde_json::Value::Bool(true),
            present("vaultRecord"),
            present("unlocked"),
        )
        .status;
        if status != bmxt_vault::storage_state::VaultStatus::Legacy {
            assert_eq!(out["result"]["purged"], false, "purged a current vault");
            assert!(effects.is_empty(), "purge touched a current vault");
        }
    }
    if name == "lock" || name == "session_close" || name == "session_state" {
        assert!(
            effects.iter().all(|e| e["slot"] == "unlocked"),
            "{name} wrote something besides the unlocked state"
        );
    }
}

fn assert_dialogue_line(
    line: &serde_json::Value,
    keys: &serde_json::Map<String, serde_json::Value>,
) {
    let key = line["key"].as_str().expect("line key");
    assert!(keys.contains_key(key), "unknown i18n key {key}");
    if let Some(params) = line["params"].as_object() {
        for value in params.values() {
            if value.is_object() {
                assert_dialogue_line(value, keys);
            } else {
                assert!(value.is_string(), "param must be text or a line");
            }
        }
    }
}

/// EN: `password` dialogue over JSON (`state \0 event \0 storage \0 answer \0 heldCurrent \0
///     heldFirst \0 now`). Invariants: the state stays JSON and never holds a secret; secrets never
///     appear in the turn or effects; a question is asked iff the dialogue continues; a finished
///     dialogue always forgets the held secrets; every line uses a known i18n key.
pub fn password_dialogue(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 7);
    let now: f64 = fields[6].trim().parse().unwrap_or(0.0);
    let run = |answer: &str, held_current: &str, held_first: &str| {
        bmxt_vault::json_api::password_dialogue_json_with(
            fields[0],
            fields[1],
            fields[2],
            bmxt_vault::password_dialogue::DialogueInput {
                answer,
                held_current,
                held_first,
            },
            VAULT_OP_ENTROPY_B64,
            now,
            bmxt_vault::insecure_test_derive_keys,
        )
    };
    let raw = run(fields[3], fields[4], fields[5]);
    let out: serde_json::Value =
        serde_json::from_str(&raw).expect("password_dialogue_json must emit JSON");
    let baseline = run(
        LEAK_BASELINE_SECRETS[0],
        LEAK_BASELINE_SECRETS[1],
        LEAK_BASELINE_SECRETS[2],
    );
    for secret in [fields[3], fields[4], fields[5]] {
        if let Some(secret) = secret_to_check(secret, &[fields[0], fields[1], fields[2], &baseline])
        {
            assert!(!raw.contains(secret), "a secret left the dialogue");
        }
    }
    let state = out["state"].as_str().expect("state string");
    let _: serde_json::Value = serde_json::from_str(state).expect("state must be JSON");
    let turn = &out["turn"];
    let outcome = turn["outcome"].as_str().expect("outcome");
    assert_eq!(
        outcome == "continue",
        !turn["ask"].is_null(),
        "ask iff continue"
    );
    let keys: serde_json::Value = serde_json::from_str(SECURITY_I18N_JSON).expect("security.json");
    let keys = keys.as_object().expect("security.json object");
    for line in turn["lines"].as_array().expect("lines") {
        assert_dialogue_line(line, keys);
    }
    if let Some(label) = turn["ask"]["label"].as_str() {
        assert!(keys.contains_key(label), "unknown ask label {label}");
    }
    let effects = out["effects"].as_array().expect("effects array");
    for effect in effects {
        let kind = effect["kind"].as_str().expect("effect kind");
        assert!(
            DIALOGUE_EFFECT_KINDS.contains(&kind),
            "unknown dialogue effect {kind}"
        );
    }
    if outcome != "continue" {
        assert!(
            effects.iter().any(|e| e["kind"] == "forget"),
            "finished without forgetting"
        );
    }
    let vault_effects: Vec<serde_json::Value> = effects
        .iter()
        .filter(|e| VAULT_EFFECT_KINDS.contains(&e["kind"].as_str().unwrap_or("")))
        .cloned()
        .collect();
    if !vault_effects.is_empty() {
        let storage: serde_json::Value =
            serde_json::from_str(fields[2]).expect("vault effects need storage");
        assert_vault_effects(&vault_effects, &storage);
    }
}

const CMD_I18N_JSON: &str = include_str!("../../../lib/features/setting/i18n/namespaces/cmd.json");
const SYNC_DIALOGUE_EFFECT_KINDS: &[&str] = &["set_active", "clear_pending", "watch_connected"];
const SYNC_DIALOGUE_CALLS: &[&str] = &[
    "has_family",
    "create_invite",
    "stage_invite",
    "create_offer",
    "create_answer",
    "accept_answer",
    "connect",
    "copy_outbound",
    "save_outbound",
    "pick_file",
    "password",
];

/// EN: Every string value inside the JSON inputs (text lines must be copied from one of them).
fn collect_strings(value: &serde_json::Value, out: &mut Vec<String>) {
    match value {
        serde_json::Value::String(text) => out.push(text.clone()),
        serde_json::Value::Array(list) => {
            for entry in list {
                collect_strings(entry, out);
            }
        }
        serde_json::Value::Object(map) => {
            for entry in map.values() {
                collect_strings(entry, out);
            }
        }
        _ => {}
    }
}

/// EN: A sync dialogue line: a known key of its namespace, or text copied from the inputs.
fn assert_sync_line(
    line: &serde_json::Value,
    cmd: &serde_json::Map<String, serde_json::Value>,
    security: &serde_json::Map<String, serde_json::Value>,
    input_strings: &[String],
) {
    if let Some(text) = line["text"].as_str() {
        assert!(
            input_strings.iter().any(|input| input == text),
            "text line not taken from the inputs"
        );
        return;
    }
    let key = line["key"].as_str().expect("line key");
    let table = match line["ns"].as_str() {
        Some("cmd") => cmd,
        Some("security") => security,
        other => panic!("unknown line namespace {other:?}"),
    };
    assert!(table.contains_key(key), "unknown i18n key {key}");
    if let Some(params) = line["params"].as_object() {
        for value in params.values() {
            let value = value.as_str().expect("param string");
            assert!(
                !value.chars().any(is_control_char),
                "control char in a param"
            );
        }
    }
}

/// EN: `sync -setup` / `sync -connect` dialogue over JSON (`state \0 event \0 storage`).
///     Invariants: the state stays readable; at most one of turn / call; a call iff a pending call
///     is recorded; a question iff the dialogue continues; a finished dialogue clears the outbound
///     code and goes inactive; lines use known keys or text copied from the inputs.
pub fn sync_dialogue(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 3);
    let raw = bmxt_sync::json_api::sync_dialogue_json(fields[0], fields[1], fields[2]);
    let out: serde_json::Value =
        serde_json::from_str(&raw).expect("sync_dialogue_json must emit JSON");
    assert!(
        bmxt_sync::dialogue::SyncDialogueState::from_value(&out["state"]).is_some(),
        "the returned state must read back"
    );
    let turn = &out["turn"];
    let call = &out["call"];
    assert!(turn.is_null() || call.is_null(), "turn and call together");
    assert_eq!(
        call.is_null(),
        out["state"]["pending"].is_null(),
        "a call iff a pending call is recorded"
    );
    let cmd: serde_json::Value = serde_json::from_str(CMD_I18N_JSON).expect("cmd.json");
    let cmd = cmd.as_object().expect("cmd.json object");
    let security: serde_json::Value =
        serde_json::from_str(SECURITY_I18N_JSON).expect("security.json");
    let security = security.as_object().expect("security.json object");
    let mut inputs = Vec::new();
    for field in [fields[0], fields[1]] {
        if let Ok(value) = serde_json::from_str::<serde_json::Value>(field) {
            collect_strings(&value, &mut inputs);
        }
    }
    let effects = out["effects"].as_array().expect("effects array");
    for effect in effects {
        let kind = effect["kind"].as_str().expect("effect kind");
        assert!(
            SYNC_DIALOGUE_EFFECT_KINDS.contains(&kind),
            "unknown sync dialogue effect {kind}"
        );
    }
    if !call.is_null() {
        let name = call["call"].as_str().expect("call name");
        assert!(SYNC_DIALOGUE_CALLS.contains(&name), "unknown call {name}");
        if let Some(lines) = call["lines"].as_array() {
            for line in lines {
                assert_sync_line(line, cmd, security, &inputs);
            }
        }
    }
    if turn.is_null() {
        return;
    }
    let outcome = turn["outcome"].as_str().expect("outcome");
    assert_eq!(
        outcome == "continue",
        !turn["ask"].is_null(),
        "ask iff continue"
    );
    for line in turn["lines"].as_array().expect("lines") {
        assert_sync_line(line, cmd, security, &inputs);
    }
    if !turn["ask"].is_null() {
        assert_sync_line(&turn["ask"]["label"], cmd, security, &inputs);
        for choice in turn["ask"]["choices"].as_array().expect("choices") {
            assert_sync_line(&choice["label"], cmd, security, &inputs);
        }
    }
    if outcome != "continue" {
        assert!(
            effects.iter().any(|e| e["kind"] == "clear_pending"),
            "finished without clearing the outbound code"
        );
        assert!(
            effects
                .iter()
                .any(|e| e["kind"] == "set_active" && e["active"] == false),
            "finished while still active"
        );
        assert_eq!(out["state"]["step"], "idle", "finished but not idle");
    }
}

fn snapshot_live(input: &serde_json::Value, device_id: &str) -> bool {
    let Some(peers) = input["snapshot"]["peers"].as_array() else {
        return false;
    };
    for peer in peers {
        if peer["deviceId"].as_str() == Some(device_id) {
            return peer["state"].as_str() == Some("connected")
                && peer["channelOpen"].as_bool() == Some(true);
        }
    }
    false
}

fn json_strings(value: &serde_json::Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(list) = value.as_array() {
        for entry in list {
            out.push(entry.as_str().expect("list of strings").to_string());
        }
    }
    out
}

fn peer_ids(value: &serde_json::Value) -> Vec<String> {
    let mut out = Vec::new();
    if let Some(list) = value.as_array() {
        for entry in list {
            out.push(
                entry["deviceId"]
                    .as_str()
                    .expect("peer deviceId")
                    .to_string(),
            );
        }
    }
    out
}

/// EN: Sync service / auto-mesh decisions over JSON (`kind \0 input`).
///     Invariants: the answer is JSON (an error or a decision for a known kind); refusal lines are
///     known `cmd.sync.*` keys; a signal is forwarded / accepted only inside our Family with sync
///     on, forwarded only to a live non-self target, and an offer from a live origin is never
///     accepted; offers / announces / session targets never name ourselves; a connect target or
///     opened handshake passes every check in its input; reconnect needs an unlocked Family.
pub fn sync_decide(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let fields = split_fields(text, 2);
    let kind = fields[0];
    let raw = bmxt_sync::decide::sync_decide_json(kind, fields[1]);
    let out: serde_json::Value =
        serde_json::from_str(&raw).expect("sync_decide_json must emit JSON");
    let out_obj = out.as_object().expect("decision object");
    if out_obj.contains_key("error") {
        assert_eq!(out_obj.len(), 1, "an error answer carries nothing else");
        assert_eq!(out["error"], "invalid_input");
        return;
    }
    assert!(
        bmxt_sync::decide::SYNC_DECIDE_KINDS.contains(&kind),
        "unknown kind {kind} answered"
    );
    let input: serde_json::Value =
        serde_json::from_str(fields[1]).expect("an answered input is JSON");
    if let Some(line) = out["line"].as_str() {
        let cmd: serde_json::Value = serde_json::from_str(CMD_I18N_JSON).expect("cmd.json");
        let key = format!("cmd.{line}");
        assert!(line.starts_with("sync."), "line {line} is not a sync token");
        assert!(cmd.get(&key).is_some(), "unknown i18n key {key}");
    }
    let self_id = input["snapshot"]["selfDeviceId"]
        .as_str()
        .or_else(|| input["selfDeviceId"].as_str())
        .unwrap_or("");
    match kind {
        "mesh_signal" => {
            let route = out["route"].as_str().expect("route");
            if route == "drop" {
                return;
            }
            assert_eq!(input["syncEnabled"], true, "routed with sync off");
            let signal = &input["signal"];
            assert!(input["familyId"].is_string(), "routed without a Family");
            assert_eq!(
                input["familyId"], signal["familyId"],
                "routed across Families"
            );
            let target = signal["targetDeviceId"].as_str().expect("target");
            let origin = signal["originDeviceId"].as_str().expect("origin");
            match route {
                "forward" => {
                    assert_ne!(target, self_id, "forwarded a signal addressed to us");
                    assert_ne!(
                        Some(target),
                        input["via"].as_str(),
                        "forwarded back to the sender"
                    );
                    assert!(
                        snapshot_live(&input, target),
                        "forwarded to a target that is not live"
                    );
                }
                "accept_offer" => {
                    assert_eq!(target, self_id);
                    assert_eq!(signal["role"], "offer");
                    assert!(
                        !snapshot_live(&input, origin),
                        "accepted an offer from a live origin"
                    );
                }
                "apply_answer" => {
                    assert_eq!(target, self_id);
                    assert_eq!(signal["role"], "answer");
                }
                other => panic!("unknown route {other}"),
            }
        }
        "mesh_peers" => {
            let announced: Vec<String> = peer_ids(&input["peers"])
                .iter()
                .map(|id| id.trim().to_string())
                .collect();
            let offers = peer_ids(&out["offers"]);
            assert!(offers.len() <= bmxt_sync::mesh::MAX_MESH_PEERS);
            if input["syncEnabled"] != true {
                assert!(offers.is_empty(), "offers with sync off");
            }
            for id in &offers {
                assert!(announced.contains(id), "offer to a peer nobody announced");
                assert!(self_id < id.as_str(), "offer from the answering side");
                assert!(!snapshot_live(&input, id), "offer to a live peer");
            }
            for id in peer_ids(&out["remember"]) {
                assert_ne!(id, self_id, "remembered ourselves");
                assert!(
                    announced.contains(&id),
                    "remembered a peer nobody announced"
                );
            }
        }
        "mesh_offer_start" => {
            if out["kind"] == "start" {
                let remote = input["remoteDeviceId"].as_str().expect("remote");
                assert_eq!(input["syncEnabled"], true);
                assert_eq!(input["hasFamily"], true);
                assert_ne!(remote, self_id, "offer to ourselves");
                assert!(!snapshot_live(&input, remote), "offer to a live peer");
                let now = input["snapshot"]["nowMs"].as_u64().expect("nowMs");
                assert!(out["busyUntilMs"].as_u64().expect("busyUntilMs") >= now);
            }
        }
        "mesh_announce" => {
            let neighbor = input["neighborDeviceId"].as_str().expect("neighbor");
            let peers = json_strings(&out["peers"]);
            assert!(peers.len() <= bmxt_sync::mesh::MAX_MESH_PEERS);
            for id in &peers {
                assert!(id != self_id && id != neighbor && id != "pending-offer");
                assert!(
                    snapshot_live(&input, id),
                    "announced a peer that is not live"
                );
            }
        }
        "mesh_live" | "mesh_connected" => {
            let key = if kind == "mesh_live" {
                "connected"
            } else {
                "announce"
            };
            for id in json_strings(&out[key]) {
                assert!(snapshot_live(&input, &id), "{kind}: {id} is not live");
            }
        }
        "connect_target" => {
            if out["kind"] == "ok" {
                let id = out["deviceId"].as_str().expect("deviceId");
                assert_ne!(id, self_id, "connect to ourselves");
                let mut members = peer_ids(&input["roster"]);
                members.extend(peer_ids(&input["known"]));
                assert!(members.iter().any(|m| m == id), "connect to a stranger");
                let role = if self_id < id { "offer" } else { "answer" };
                assert_eq!(out["role"], role);
            }
        }
        "inbound_handshake" => {
            if out["ok"] == true {
                let plain = &input["plain"];
                assert!(input["openFailure"].is_null(), "opened despite a failure");
                assert_eq!(input["replayed"], false, "replayed code opened");
                assert_eq!(plain["role"], input["expectedRole"]);
                assert_eq!(plain["familyId"], input["familyId"]);
                let to = &plain["toDeviceId"];
                assert!(
                    to.is_null() || to == "*" || to == &input["selfDeviceId"],
                    "addressed to someone else"
                );
            }
        }
        "door_hello" => {
            if out["kind"] == "ok" {
                assert_eq!(input["envelopePresent"], true);
                assert_eq!(input["opened"]["ok"], true);
                assert_ne!(input["opened"]["deviceId"], input["selfDeviceId"]);
            }
        }
        "door_start" => {
            if out["kind"] == "ok" {
                assert_eq!(input["syncEnabled"], true);
                assert_eq!(input["hasFamily"], true);
            }
        }
        "vault_reaction" => {
            if out["action"] == "reconnect" {
                assert_eq!(input["status"]["kind"], "unlocked");
                assert!(input["status"]["familyId"].is_string());
                assert_eq!(input["syncEnabled"], true);
            }
        }
        "session_targets" => {
            for key in ["refresh", "connected", "disconnect", "sweep"] {
                for id in json_strings(&out[key]) {
                    assert_ne!(id, self_id, "{key} names ourselves");
                }
            }
        }
        "peer_gate" => {
            assert_eq!(out["ready"] == true, input["state"] == "connected");
            assert_eq!(out["wait"] == true, input["state"] == "signaling");
        }
        _ => {}
    }
}

/// EN: `history -delete-range --from/--to` bound → epoch ms. Invariants: digits read back as the
///     same number; otherwise the text has a date (`YYYY-MM-DD`) and the result stays within
///     years 1970..=9999 (plus one day of offset); a date-time must carry `Z` or an offset.
pub fn core_time_bound(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let Some(ms) = bmxt_core::time_bound::parse_time_bound_ms(text) else {
        return;
    };
    let trimmed = text.trim();
    if trimmed.chars().all(|c| c.is_ascii_digit()) {
        assert_eq!(
            trimmed.parse::<u64>().ok(),
            Some(ms),
            "digits changed value"
        );
        return;
    }
    const LAST_MS: u64 = 253_402_300_799_999 + 86_400_000;
    assert!(ms <= LAST_MS, "bound beyond year 9999: {ms}");
    match trimmed.split_once('T') {
        None => assert_eq!(ms % 86_400_000, 0, "a date is UTC midnight"),
        Some((_, rest)) => assert!(
            rest.ends_with('Z') || rest.contains('+') || rest.contains('-'),
            "date-time without an offset accepted: {trimmed}"
        ),
    }
}

fn setting_patch_strings(value: &serde_json::Value, out: &mut Vec<String>) {
    match value {
        serde_json::Value::String(text) => out.push(text.clone()),
        serde_json::Value::Object(map) => {
            for nested in map.values() {
                setting_patch_strings(nested, out);
            }
        }
        _ => {}
    }
}

/// `setting -set <key> <value>` patch (todo §38.K-6): JSON object or `null`; the extension and
/// the CLI accept the same values for the keys both know; patch strings stay CSS-safe.
pub fn core_setting_set(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let (key, value) = text.split_once(' ').unwrap_or((text, ""));
    let json = bmxt_core::setting_set::setting_set_patch_json(key, value);
    let parsed: serde_json::Value = match serde_json::from_str(&json) {
        Ok(parsed) => parsed,
        Err(err) => panic!("setting_set_patch_json not JSON ({err}): {json}"),
    };
    let core_accepts = !parsed.is_null();
    if core_accepts {
        assert!(parsed.is_object(), "patch is not an object: {json}");
        let mut strings = Vec::new();
        setting_patch_strings(&parsed, &mut strings);
        for s in strings {
            assert!(
                !s.chars()
                    .any(|c| matches!(c, '<' | '>' | ';' | '{' | '}' | '\\' | '(' | ')')),
                "unsafe patch string: {s:?}"
            );
        }
    }
    let shared_key = bmxt_ui_settings::SETTING_SET_KEY_TOKENS
        .iter()
        .any(|token| token.eq_ignore_ascii_case(key.trim()))
        && !matches!(
            key.trim().to_ascii_lowercase().as_str(),
            "sync-hold-ms" | "cli-door-retry-ms" | "bg-image" | "picker-bg-image"
        );
    if shared_key {
        let cli_accepts = bmxt_ui_settings::setting_set_patch_from_args(key, value).is_some();
        assert_eq!(
            core_accepts, cli_accepts,
            "extension / CLI disagree on {key:?} {value:?}"
        );
    }
    if let Some(level) = parsed["logLevel"].as_str() {
        assert!(
            bmxt_core::log_level::LogLevel::from_token(level).is_some(),
            "unknown log level patch {level}"
        );
    }
    let _ = bmxt_core::log_level::log_level_visible(key, value);
}

/// Settings bundle import (todo §38.K-6): settings or a known refusal; stored strings stay
/// CSS-safe; image files stay inside the bundle with an allowed MIME type.
pub fn core_settings_import(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let json = bmxt_core::settings_import::settings_import_json(text);
    let reply: serde_json::Value = match serde_json::from_str(&json) {
        Ok(reply) => reply,
        Err(err) => panic!("settings_import_json not JSON ({err}): {json}"),
    };
    match reply["kind"].as_str() {
        Some("refuse") => {
            let reason = reply["reason"].as_str().unwrap_or("");
            assert!(
                [
                    bmxt_core::settings_import::INVALID_JSON,
                    bmxt_core::settings_import::UNSUPPORTED_VERSION,
                    bmxt_core::settings_import::INVALID_LOCALE,
                    bmxt_core::settings_import::INVALID_APPEARANCE,
                ]
                .contains(&reason),
                "unknown refusal: {reason}"
            );
        }
        Some("settings") => {
            let settings = &reply["settings"];
            let level = settings["logLevel"].as_str().unwrap_or("");
            assert!(
                bmxt_core::log_level::LogLevel::from_token(level).is_some(),
                "unknown log level {level}"
            );
            let appearance = &settings["appearance"];
            for layer in [appearance, &appearance["picker"]] {
                let image = &layer["bgImage"];
                if image.is_null() {
                    continue;
                }
                let file = image["file"].as_str().unwrap_or("/");
                assert!(
                    !file.contains('/') && !file.contains(".."),
                    "image escapes bundle: {file}"
                );
                assert!(
                    matches!(
                        image["mime"].as_str(),
                        Some("image/png" | "image/jpeg" | "image/webp")
                    ),
                    "image mime: {image}"
                );
            }
            let mut strings = Vec::new();
            setting_patch_strings(&settings["appearance"], &mut strings);
            for s in strings {
                assert!(
                    !s.chars()
                        .any(|c| matches!(c, '<' | '>' | ';' | '{' | '}' | '\\' | '(' | ')')),
                    "unsafe stored string: {s:?}"
                );
            }
            for key in ["syncHoldIntervalMs", "cliDoorRetryMs"] {
                let ms = settings[key].as_u64().unwrap_or(0);
                assert!((2_000..=300_000).contains(&ms), "{key} out of range: {ms}");
            }
        }
        _ => panic!("unknown kind: {json}"),
    }
}

/// `-list` line match (todo §38.K-6): JSON or `null`; device ids are real ids; the picker for
/// tabs always yields a match; search peer lines never carry the device flags.
pub fn core_list_line(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    for list_id in [
        "tabs", "dom", "search", "bookmark", "history", "session", "setting",
    ] {
        for (mode, show_url) in [("plain", false), ("picker", true)] {
            let json = bmxt_core::list_line::list_match_json(list_id, text, mode, show_url);
            let value: serde_json::Value = match serde_json::from_str(&json) {
                Ok(value) => value,
                Err(err) => panic!("list_match_json not JSON ({err}): {json}"),
            };
            if list_id == "tabs" && mode == "picker" {
                assert_eq!(
                    value["showUrl"],
                    serde_json::Value::Bool(true),
                    "picker -url lost"
                );
            }
            if value.is_null() {
                continue;
            }
            assert!(value.is_object(), "match is not an object: {json}");
            if let Some(device_id) = value["scope"]["deviceId"].as_str() {
                assert!(
                    !device_id.is_empty() && !device_id.starts_with('-'),
                    "bad device id: {device_id:?}"
                );
            }
            if let Some(peer) = value["peerDispatchLine"].as_str() {
                let flags = peer
                    .split_whitespace()
                    .filter(|t| matches!(t.to_lowercase().as_str(), "--device" | "--peers"))
                    .count();
                assert_eq!(flags, 0, "peer line keeps scope flags: {peer}");
            }
        }
    }
}

/// Tab picker selection (todo §38.K-6): `<rows json>\n<request json>` never panics; replies are
/// JSON; an insert-slot marker points at a real row.
pub fn core_tabs_selection(data: &[u8]) {
    let Some(text) = as_text(data) else {
        return;
    };
    let (rows, request) = text.split_once('\n').unwrap_or((text, "{}"));
    let json = bmxt_core::tabs_picker::selection::selection_json(rows, request);
    let reply: serde_json::Value = match serde_json::from_str(&json) {
        Ok(reply) => reply,
        Err(err) => panic!("selection_json not JSON ({err}): {json}"),
    };
    if let Some(index) = reply["value"]["marker"]["rowIndex"].as_u64() {
        // `Value` refuses numbers such as `1e309` and lone `\uDC00` escapes inside fields the
        // typed rows ignore, so count rows as leniently as the core reads them.
        let row_count = serde_json::from_str::<Vec<serde::de::IgnoredAny>>(rows)
            .map(|rows| rows.len())
            .unwrap_or(0);
        assert!((index as usize) < row_count, "marker beyond rows: {json}");
    }
}
