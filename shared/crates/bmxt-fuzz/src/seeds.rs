//! EN: Seed corpus (valid examples) per target + a mutation dictionary. Seeds come from the
//!     committed cross-language fixtures where possible so fuzzing starts from real wire shapes.
//! JA: ターゲットごとの初期コーパス（正しい入力例）と変異用辞書。可能な限りコミット済みの
//!     言語間共通フィクスチャを使い、実際のワイヤ形状から探索を始める。

use bmxt_ui_settings::SETTING_SET_KEY_TOKENS;
use serde_json::Value;

use crate::targets::FIELD_SEPARATOR;

/// EN: Family seed of `_context/cli-peer/fixtures/sealed-handshake.json`.
pub const FIXTURE_SEED_B64: &str = "ASNFZ4mrze8BI0VniavN7wEjRWeJq83vASNFZ4mrze8";
/// EN: `nowMs` of the same fixture (2026-01-15T12:00:00.000Z).
pub const FIXTURE_NOW_MS: i64 = 1_768_478_400_000;

const PING_JSON: &str = include_str!("../../../../_context/cli-peer/fixtures/ping.json");
const ACK_JSON: &str = include_str!("../../../../_context/cli-peer/fixtures/ack.json");
const INVITE_JSON: &str = include_str!("../../../../_context/cli-peer/fixtures/invite.json");
const SEALED_HANDSHAKE_JSON: &str =
    include_str!("../../../../_context/cli-peer/fixtures/sealed-handshake.json");
const SETUP_CLAIM_VECTOR_JSON: &str =
    include_str!("../../../../_context/cli-peer/fixtures/setup-claim-vector.json");
/// EN: Password vault fixture; its unlocked keys let the vault targets skip Argon2 per input.
pub const VAULT_FIXTURE_JSON: &str = include_str!("../../../../_context/cli-peer/fixtures/vault.json");

/**
 * EN: Tokens the mutator splices in (structure characters, boundary numbers, multi-byte and
 *     bidi characters, protocol prefixes, command-line operators).
 * JA: 変異で差し込むトークン（構造文字・境界値・マルチバイト／双方向制御文字・
 *     プロトコル接頭辞・コマンドライン演算子）。
 */
pub const DICTIONARY: &[&str] = &[
    "\0", "{", "}", "[", "]", "\"", ":", ",", "null", "true", "false", "0", "-1",
    "4294967296", "9223372036854775807", "-9223372036854775808", "99999999999999999999",
    "1e309", "é", "あ", "😀", "\u{202E}", "\u{FEFF}", " ", "\t", "\n", "&&", "||", ";", "|",
    "'", "\\", "--group", "--close", "--parent", "https://", "http://", "bmxt1.", "bmxt-inv2.", "bmxt-rtc1.", "keyGen", "argon2id",
    "T", "Z", ".", "-", "_", "=",
];

fn fixture(raw: &str) -> Value {
    serde_json::from_str(raw).expect("committed fixture must be valid JSON")
}

fn fixture_str(value: &Value, key: &str) -> String {
    value
        .get(key)
        .and_then(Value::as_str)
        .unwrap_or_else(|| panic!("fixture field `{key}` must be a string"))
        .to_string()
}

fn join_fields(fields: &[&str]) -> Vec<u8> {
    let separator = FIELD_SEPARATOR.to_string();
    fields.join(separator.as_str()).into_bytes()
}

fn text_seeds(items: &[&str]) -> Vec<Vec<u8>> {
    items.iter().map(|item| item.as_bytes().to_vec()).collect()
}

const WIRE_VALID_FIXTURES_JSON: &str =
    include_str!("../../../manifest/wire-fixtures/valid.json");

/// EN: Every BMXT-WIRE/1 conformance "valid" message as a parse_text seed.
fn wire_conformance_valid_seeds() -> Vec<Vec<u8>> {
    let root = fixture(WIRE_VALID_FIXTURES_JSON);
    let Some(cases) = root.get("cases").and_then(Value::as_array) else {
        return Vec::new();
    };
    cases
        .iter()
        .filter_map(|case| case.get("message"))
        .map(|message| message.to_string().into_bytes())
        .collect()
}

/// EN: Seeds for one target (empty for unknown names).
pub fn seeds_for(target: &str) -> Vec<Vec<u8>> {
    match target {
        "sync_wire_parse_text" => {
            let mut seeds = text_seeds(&[
                PING_JSON.trim(),
                ACK_JSON.trim(),
                r#"{"type":"settings_apply","id":"a","from":"cli","setupSessionId":"s","transferId":"t","seq":0,"total":2,"data":"{}"}"#,
                r#"{"type":"settings_apply_result","id":"r","replyTo":"a","from":"ext","ok":true,"detail":null,"applied":true}"#,
            ]);
            seeds.extend(wire_conformance_valid_seeds());
            seeds
        }
        "sync_wire_compat" => {
            let all: Vec<&str> = bmxt_sync_wire::BMXT_COMPAT_FEATURES.to_vec();
            vec![join_fields(&all), join_fields(&["dom_list", "future_token_xyz", "dom_list"])]
        }
        "family_invite" => {
            let invite = fixture(INVITE_JSON);
            vec![
                fixture_str(&invite, "legacyInviteCode").into_bytes(),
                fixture_str(&invite, "inviteCode").into_bytes(),
            ]
        }
        "vault_open_invite" => {
            let invite = fixture(INVITE_JSON);
            vec![fixture_str(&invite, "inviteCode").into_bytes()]
        }
        "vault_open_seed" => {
            let vault = fixture(VAULT_FIXTURE_JSON);
            let doc = vault
                .get("doc")
                .expect("fixture field `doc` must exist")
                .to_string();
            vec![doc.into_bytes()]
        }
        "family_handshake_code" => {
            let sealed = fixture(SEALED_HANDSHAKE_JSON);
            let code = fixture_str(&sealed, "handshakeCode");
            let ticket = serde_json::json!({
                "v": 1,
                "kind": "bmxt-rtc-handshake",
                "role": "offer",
                "code": code,
            });
            vec![
                code.clone().into_bytes(),
                ticket.to_string().into_bytes(),
                format!("pasted: {code}\n").into_bytes(),
            ]
        }
        "family_envelope" => {
            let sealed = fixture(SEALED_HANDSHAKE_JSON);
            let envelope = sealed
                .get("envelope")
                .expect("fixture field `envelope` must exist")
                .to_string();
            vec![envelope.into_bytes()]
        }
        "family_base64" => text_seeds(&[FIXTURE_SEED_B64, "AA", "ZW52ZWxvcGUtaWQtMTZiIQ", "@@"]),
        "family_setup_claim" => {
            let vector = fixture(SETUP_CLAIM_VECTOR_JSON);
            let token = fixture_str(&vector, "token");
            let ext_public = fixture_str(&vector, "extPublicB64");
            vec![join_fields(&[
                token.as_str(),
                token.as_str(),
                ext_public.as_str(),
                "ZW52ZWxvcGUtaWQtMTZiIQ",
                "AAAAAAAAAAAAAAAA",
                "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
            ])]
        }
        "family_replay_guard" => vec![vec![
            1, 10, 0, 1, 10, 1, 2, 0, 3, 32, 5, 0, 34, 9, 0, 1, 200, 0, 3, 255, 3,
        ]],
        "ui_settings_file" => text_seeds(&[
            r##"{"version":2,"exportedAt":"2026-01-15T12:00:00.000Z","locale":"en","imeCandidateHelp":false,"promptFire":true,"sync":false,"syncAutoReconnect":false,"searchLegendMode":"emoji","appearance":{"fg":"#ffffff","bgColor":"#000000","fontSize":"14px","fontFamily":"monospace","searchHitHighlightBg":"#333333","editPicker":true,"picker":{"fg":"#eeeeee"}}}"##,
            r#"{"version":1,"exportedAt":"","locale":"ja","hostUiMode":"legacy","extraKeysMode":{"x":1}}"#,
            r#"{"version":3,"exportedAt":"","locale":"ja"}"#,
        ]),
        "ui_settings_set_args" => {
            let mut seeds = Vec::new();
            for key in SETTING_SET_KEY_TOKENS.iter().copied() {
                let values = bmxt_ui_settings::setting_set_value_candidates(key).unwrap_or(&[]);
                for value in values.iter().copied() {
                    seeds.push(join_fields(&[key, value]));
                }
            }
            seeds.push(join_fields(&["fg", "#ff0000"]));
            seeds.push(join_fields(&["picker-font", "Noto Sans JP"]));
            seeds
        }
        "core_dispatch" => {
            let mut seeds: Vec<Vec<u8>> = bmxt_core::all_completion_tokens()
                .into_iter()
                .map(String::into_bytes)
                .collect();
            seeds.extend(text_seeds(&[
                "tab -list",
                "tab -list | browse",
                "tab -send dev https://example.com/ --group g --close",
                "bookmark -send dev https://example.com/ --parent folder1",
                "setting -set locale en",
                "help",
            ]));
            seeds
        }
        "core_compound" => text_seeds(&[
            "tab -list && help",
            "a || b ; c",
            "'x && y' | z",
            "\"q\" \\&& r \\; s \\|| t",
            "a &&",
            "&& a",
            "tab -list | browse | close",
        ]),
        "core_complete" => vec![
            join_fields(&["tab -l", "tab -l"]),
            join_fields(&["tab -list | b", "tab -list | b"]),
            join_fields(&["setting -set ", "setting -set "]),
            join_fields(&["", ""]),
        ],
        "cli_open_payload" => text_seeds(&[
            "https://a.example/ https://b.example/ --group MyGroup --close",
            "ftp://x https://ok.example/ javascript:alert(1)",
        ]),
        "cli_bookmark_send_payload" => text_seeds(&[
            "https://a.example/ https://b.example/ --group MyGroup --parent folder1",
            "--parent ../etc --group",
        ]),
        "cli_delivery_token" => text_seeds(&["code", "file", "c", "2", " F ", "ask"]),
        "cli_setup_answers" => text_seeds(&[
            r#"{"version":1,"autostart":true}"#,
            r#"{"version":1,"pushSettings":false,"includeBackgroundImage":true,"removeAutostart":true,"mcpCursor":true,"openBrowser":true,"locale":"en","host":"repl"}"#,
        ]),
        "security_evaluate" => {
            let state = r#"{"remoteNavAccept":true,"peerGrants":[{"deviceId":"dev-a","dom":true}],"windowGrants":[{"deviceId":"dev-a","expiresAtMs":1800000000000}]}"#;
            vec![
                join_fields(&[r#"{"commandType":"open_tabs","from":"dev-a","senderKind":"browser"}"#, state, "1768478400000"]),
                join_fields(&[r#"{"commandType":"open_tabs","from":"dev-a","senderKind":"cli"}"#, state, "1768478400000"]),
                join_fields(&[r#"{"commandType":"nav_control","from":"dev-b","senderKind":"cli","opKind":"move"}"#, state, "1"]),
                join_fields(&[r#"{"commandType":"dom_list","from":"dev-a","senderKind":"unknown"}"#, "{}", "1"]),
                join_fields(&[r#"{"commandType":"evil","from":"dev-a","senderKind":"browser"}"#, "{}", "1"]),
            ]
        }
        "security_authorize" => vec![
            join_fields(&[r#"{"action":"approve_hold","keyOpen":true,"approvalExpiresAtMs":1768478460000}"#, "1768478400000"]),
            join_fields(&[r#"{"action":"peer_allow","keyOpen":false,"approvalExpiresAtMs":1768478460000}"#, "1768478400000"]),
            join_fields(&[r#"{"action":"grant_window","keyOpen":true,"approvalExpiresAtMs":9000000000000}"#, "1768478400000"]),
            join_fields(&[r#"{"action":"peer_deny","keyOpen":false,"approvalExpiresAtMs":null}"#, "1"]),
            join_fields(&[r#"{"action":"sudo","keyOpen":true,"approvalExpiresAtMs":null}"#, "1"]),
        ],
        "security_audit_append" => vec![
            join_fields(&["", r#"{"atMs":1768478400000,"from":"dev-a","kind":"open_tabs","verdict":"hold","approval":false,"reason":null}"#, "1768478400000"]),
            join_fields(&[r#"[{"atMs":1,"from":"dev-a","kind":"dom_list","verdict":"deny","approval":false,"reason":"peer_grant_denied:dom"}]"#, r#"{"atMs":1768478400000,"from":"dev-a","kind":"approve_hold","verdict":"approve","approval":true,"reason":"grant:min15"}"#, "1768478400000"]),
            join_fields(&["", r#"{"atMs":5,"from":"dev-a","kind":"open_tabs","verdict":"deny","approval":false,"reason":"https://evil.example/"}"#, "5"]),
        ],
        "security_gate_step" => {
            let open = r#"{"type":"open_tabs","id":"r1","from":"dev-a","urls":["https://a.example/"]}"#;
            let ack = r#"{"type":"ack","id":"a1","from":"dev-a","replyTo":"r0"}"#;
            let snapshot = r#"{"selfId":"self","legacyMembership":false,"remoteNav":{"accept":true}}"#;
            let entropy = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
            vec![
                join_fields(&["", &format!(r#"{{"kind":"inbound","command":{ack}}}"#), "", "", "1768478400000"]),
                join_fields(&["", &format!(r#"{{"kind":"inbound","command":{open}}}"#), "", "", "1768478400000"]),
                join_fields(&["", &format!(r#"{{"kind":"inbound","command":{open}}}"#), snapshot, entropy, "1768478400000"]),
                join_fields(&["", r#"{"kind":"approve","holdId":"h1","grant":"min15"}"#, snapshot, entropy, "1768478400000"]),
                join_fields(&["", r#"{"kind":"deny","holdId":"h1"}"#, snapshot, entropy, "1"]),
                join_fields(&["", r#"{"kind":"tick"}"#, snapshot, entropy, "1"]),
            ]
        }
        "security_gate_view" => vec![
            join_fields(&[r#"{"selfId":"self","legacyMembership":false}"#, "1768478400000"]),
            join_fields(&[r#"{"selfId":"self","peerGrants":{"version":2,"peers":{"dev-a":{"dom":true,"capture":false}}},"audit":null,"roster":{"version":1,"familyId":"fam","members":[]}}"#, "1"]),
        ],
        "security_gate_roster_upsert" => {
            let key = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
            let vault = format!(
                r#""vaultRecord":{{"version":1,"joinedAt":"","doc":{{"v":1,"keyGen":2,"familyId":"fam","kdf":{{"alg":"argon2id","mKib":19456,"t":2,"p":1,"salt":"AAAAAAAAAAAAAAAAAAAAAA"}},"nonce":"AAAAAAAAAAAAAAAA","ct":"AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"}}}},"unlocked":{{"v":1,"keyGen":2,"familyId":"fam","seedB64":"{key}","keys":{{"vault":"{key}","grants":"{key}","invite":"{key}"}},"approvalExpiresAtMs":null,"unlockedAt":1}}"#
            );
            let forged = format!(
                r#""roster":{{"version":1,"familyId":"fam","updatedAt":"","members":[{{"deviceId":"dev-a","displayName":"desk","browser":"chrome","familyId":"fam","updatedAt":"","endpointHint":null}}],"mac":"{key}"}}"#
            );
            let self_device = r#"{"deviceId":"self","displayName":"me","browser":"firefox"}"#;
            let announce = r#"{"deviceId":"dev-a","displayName":"desk","browser":"unknown","familyId":"fam","updatedAt":"","endpointHint":null}"#;
            vec![
                join_fields(&[r#"{"selfId":"self"}"#, self_device, announce, "1768478400000"]),
                join_fields(&[&format!("{{\"selfId\":\"self\",{vault},{forged}}}"), self_device, announce, "1768478400000"]),
                join_fields(&[&format!("{{\"selfId\":\"self\",{vault}}}"), self_device, r#"{"deviceId":"self","displayName":"x","browser":"chrome","familyId":"f"}"#, "1"]),
            ]
        }
        "vault_op" => vault_op_seeds(),
        "password_dialogue" => password_dialogue_seeds(),
        "security_hold_queue" => vec![vec![
            0, 1, 0, 0, 1, 0, 0, 2, 0, 1, 1, 0, 3, 61, 0, 1, 2, 0, 0, 9, 1, 2, 0, 0,
        ]],
        _ => Vec::new(),
    }
}

const SEED_PASSWORD: &str = "correct horse battery";
const SEED_NOW: &str = "1768478400000";

/// EN: Run one vault op with the test KDF and apply its stores (seed building only).
fn seed_vault_op(storage: &mut Value, op: &str, secret: &str) -> Value {
    let raw = bmxt_vault::json_api::vault_op_json_with(
        &storage.to_string(),
        op,
        secret,
        "",
        crate::targets::VAULT_OP_ENTROPY_B64,
        FIXTURE_NOW_MS as f64,
        bmxt_vault::insecure_test_derive_keys,
    );
    let out: Value = serde_json::from_str(&raw).expect("seed vault op");
    crate::targets::apply_vault_effects(storage, &out["effects"]);
    out
}

/// EN: Stored states: empty, legacy, unlocked with a family and session, locked, staged join.
fn vault_seed_storages() -> Vec<Value> {
    let empty = serde_json::json!({ "legacyMembership": false, "sessionAvailable": true });
    let legacy = serde_json::json!({ "legacyMembership": true, "sessionAvailable": true });
    let mut unlocked = empty.clone();
    seed_vault_op(&mut unlocked, r#"{"op":"create"}"#, SEED_PASSWORD);
    seed_vault_op(&mut unlocked, r#"{"op":"ensure_family"}"#, "");
    seed_vault_op(
        &mut unlocked,
        r#"{"op":"session_open","minutes":5}"#,
        SEED_PASSWORD,
    );
    let mut locked = unlocked.clone();
    seed_vault_op(&mut locked, r#"{"op":"lock"}"#, "");
    let invite = seed_vault_op(
        &mut unlocked.clone(),
        r#"{"op":"issue_invite","deviceId":"ZGV2aWNlLWFhYS1ieXRlcyE","displayName":"desk"}"#,
        "",
    );
    let code = invite["result"]["code"].as_str().unwrap_or("").to_string();
    let mut staged = empty.clone();
    let stage = serde_json::json!({ "op": "stage_join", "raw": code }).to_string();
    seed_vault_op(&mut staged, &stage, "");
    vec![empty, legacy, unlocked, locked, staged]
}

fn vault_op_seeds() -> Vec<Vec<u8>> {
    let ops = [
        r#"{"op":"create"}"#,
        r#"{"op":"unlock"}"#,
        r#"{"op":"lock"}"#,
        r#"{"op":"change"}"#,
        r#"{"op":"ensure_family"}"#,
        r#"{"op":"issue_invite","deviceId":"ZGV2aWNlLWFhYS1ieXRlcyE","displayName":"desk"}"#,
        r#"{"op":"session_open","minutes":15}"#,
        r#"{"op":"session_close"}"#,
        r#"{"op":"session_state"}"#,
        r#"{"op":"cancel_join"}"#,
        r#"{"op":"complete_join"}"#,
        r#"{"op":"pending_join"}"#,
        r#"{"op":"purge_legacy"}"#,
        r#"{"op":"reset"}"#,
    ];
    let mut seeds = Vec::new();
    for storage in vault_seed_storages() {
        let storage = storage.to_string();
        for op in ops {
            seeds.push(join_fields(&[
                &storage,
                op,
                SEED_PASSWORD,
                "another long passphrase",
                SEED_NOW,
            ]));
        }
    }
    seeds.push(join_fields(&[
        r#"{"legacyMembership":false,"sessionAvailable":true}"#,
        r#"{"op":"stage_join","raw":"sync -pair bmxt1.eyJ2ZXJzaW9uIjoxfQ"}"#,
        "",
        "",
        SEED_NOW,
    ]));
    seeds
}

fn password_dialogue_seeds() -> Vec<Vec<u8>> {
    let starts = [
        r#"{"kind":"start","op":"status"}"#,
        r#"{"kind":"start","op":"set"}"#,
        r#"{"kind":"start","op":"unlock"}"#,
        r#"{"kind":"start","op":"lock"}"#,
        r#"{"kind":"start","op":"change"}"#,
        r#"{"kind":"start","op":"session","minutes":"5"}"#,
        r#"{"kind":"start","op":"join"}"#,
        r#"{"kind":"start","op":"reset"}"#,
        r#"{"kind":"start","op":"purge_legacy"}"#,
    ];
    let mut seeds = Vec::new();
    for storage in vault_seed_storages() {
        let storage = storage.to_string();
        for start in starts {
            seeds.push(join_fields(&["", start, &storage, "", "", "", SEED_NOW]));
            let raw = bmxt_vault::json_api::password_dialogue_json_with(
                "",
                start,
                &storage,
                bmxt_vault::password_dialogue::DialogueInput {
                    answer: "",
                    held_current: "",
                    held_first: "",
                },
                crate::targets::VAULT_OP_ENTROPY_B64,
                FIXTURE_NOW_MS as f64,
                bmxt_vault::insecure_test_derive_keys,
            );
            let out: Value = serde_json::from_str(&raw).expect("seed dialogue step");
            let state = out["state"].as_str().unwrap_or("").to_string();
            for answer in [SEED_PASSWORD, "reset", "discard"] {
                seeds.push(join_fields(&[
                    &state,
                    r#"{"kind":"answer"}"#,
                    &storage,
                    answer,
                    SEED_PASSWORD,
                    SEED_PASSWORD,
                    SEED_NOW,
                ]));
            }
            seeds.push(join_fields(&[
                &state,
                r#"{"kind":"cancel"}"#,
                &storage,
                "",
                "",
                "",
                SEED_NOW,
            ]));
        }
    }
    seeds
}
