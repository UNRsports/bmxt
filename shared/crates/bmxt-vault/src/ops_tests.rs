//! EN: Behaviour of the vault operations and the `password` dialogue (todo §38.K steps 2–3).
//!     The former TS tests (`vault-flow.test.ts`, `password-dialogue.test.ts`) moved here; the
//!     cheap test KDF keeps them fast. A small host simulator applies the effects.
//! JA: 金庫の操作と `password` の対話の振る舞い（todo §38.K の 2・3 段目）。旧 TS テストをここへ移した。

use serde_json::{json, Value};

use crate::kdf::insecure_test_derive_keys;
use crate::ops::{
    run_vault_op, Entropy, OpEnv, Secrets, VaultEffect, VaultOp, VaultSlot, VaultStorage,
    PENDING_JOIN_TTL_MS, WIPED_SLOTS,
};
use crate::password_dialogue::{
    password_dialogue_accepts, password_dialogue_step, AskKind, DialogueEffect, DialogueEvent,
    DialogueInput, DialogueState, HeldSlot, Line, Outcome, Param, PasswordOp, SecretEffect, Turn,
    PASSWORD_MAX_ATTEMPTS,
};
use crate::storage_state::{vault_storage_state, VaultStatus};
use crate::vault_doc::FamilySecret;

const PASSWORD: &str = "correct horse battery";
const OTHER: &str = "another long passphrase";
const NOW: i64 = 1_768_478_400_000;
const SECURITY_JSON: &str =
    include_str!("../../../lib/features/setting/i18n/namespaces/security.json");

fn entropy(byte: u8) -> Entropy {
    Entropy::from_bytes(&[byte; 96]).expect("96 bytes")
}

fn fresh() -> VaultStorage {
    VaultStorage {
        session_available: true,
        ..VaultStorage::default()
    }
}

/// EN: What the host does with the effects (only the vault-owned slots are tracked).
fn apply(storage: &mut VaultStorage, effects: &[VaultEffect]) {
    for effect in effects {
        if let VaultEffect::Store { slot, value } = effect {
            let next = if value.is_null() {
                None
            } else {
                Some(value.clone())
            };
            match slot {
                VaultSlot::VaultRecord => storage.vault_record = next,
                VaultSlot::Unlocked => storage.unlocked = next,
                VaultSlot::PendingJoin => storage.pending_join = next,
                VaultSlot::FamilyMembership => storage.legacy_membership = next.is_some(),
                _ => {}
            }
        }
    }
}

struct Run {
    result: Value,
    effects: Vec<VaultEffect>,
}

fn op_at(storage: &mut VaultStorage, op: VaultOp, secrets: Secrets<'_>, now_ms: i64) -> Run {
    let e = entropy(7);
    let env = OpEnv {
        entropy: &e,
        now_ms,
        derive: insecure_test_derive_keys,
    };
    let outcome = run_vault_op(storage, &op, secrets, &env);
    let result = outcome.result_value();
    if result["ok"] == Value::Bool(false) {
        assert!(
            outcome.effects.is_empty(),
            "a failed operation stored something"
        );
    }
    let text = serde_json::to_string(&outcome.effects).expect("effects json");
    for secret in [secrets.first, secrets.second] {
        if secret.len() >= 8 {
            assert!(!text.contains(secret), "a password leaked into the effects");
        }
    }
    apply(storage, &outcome.effects);
    Run {
        result,
        effects: outcome.effects,
    }
}

fn op(storage: &mut VaultStorage, op: VaultOp, secrets: Secrets<'_>) -> Run {
    op_at(storage, op, secrets, NOW)
}

fn status(storage: &VaultStorage) -> VaultStatus {
    vault_storage_state(
        storage.legacy_membership,
        storage.vault_record.as_ref(),
        storage.unlocked.as_ref(),
    )
    .status
}

fn error(run: &Run) -> &str {
    run.result["error"].as_str().unwrap_or("")
}

fn created() -> VaultStorage {
    let mut s = fresh();
    assert_eq!(
        op(&mut s, VaultOp::Create, Secrets::one(PASSWORD)).result["ok"],
        true
    );
    s
}

fn with_family() -> VaultStorage {
    let mut s = created();
    assert_eq!(
        op(&mut s, VaultOp::EnsureFamily, Secrets::NONE).result["ok"],
        true
    );
    s
}

fn invite_from(storage: &mut VaultStorage) -> String {
    let issued = op(
        storage,
        VaultOp::IssueInvite {
            device_id: "ZGV2aWNlLWFhYS1ieXRlcyE".into(),
            display_name: "desk".into(),
        },
        Secrets::NONE,
    );
    issued.result["code"]
        .as_str()
        .expect("invite code")
        .to_string()
}

#[test]
fn create_refuses_legacy_existing_and_missing_session() {
    let mut legacy = fresh();
    legacy.legacy_membership = true;
    assert_eq!(
        error(&op(&mut legacy, VaultOp::Create, Secrets::one(PASSWORD))),
        "legacy_pending"
    );

    let mut s = created();
    assert!(matches!(
        status(&s),
        VaultStatus::Unlocked {
            family_id: None,
            ..
        }
    ));
    assert_eq!(
        error(&op(&mut s, VaultOp::Create, Secrets::one(PASSWORD))),
        "vault_exists"
    );

    let mut no_session = VaultStorage::default();
    assert_eq!(
        error(&op(
            &mut no_session,
            VaultOp::Create,
            Secrets::one(PASSWORD)
        )),
        "session_unavailable"
    );
    let mut short = fresh();
    assert_eq!(
        error(&op(&mut short, VaultOp::Create, Secrets::one("short"))),
        "password_too_short"
    );
    let long = "a".repeat(crate::ops::INPUT_PASSWORD_MAX_BYTES + 1);
    assert_eq!(
        error(&op(&mut short, VaultOp::Create, Secrets::one(&long))),
        "password_too_long_input"
    );
}

#[test]
fn lock_unlock_and_wrong_password() {
    let mut s = with_family();
    let seed = s.unlocked.as_ref().map(|u| u["seedB64"].clone());
    let record_text = s
        .vault_record
        .as_ref()
        .map(Value::to_string)
        .unwrap_or_default();
    assert!(!record_text.contains(seed.as_ref().and_then(Value::as_str).unwrap_or("x")));

    op(&mut s, VaultOp::Lock, Secrets::NONE);
    assert!(s.unlocked.is_none());
    assert!(matches!(status(&s), VaultStatus::Locked { .. }));
    assert_eq!(
        error(&op(
            &mut s,
            VaultOp::Unlock,
            Secrets::one("wrong password!!")
        )),
        "crypto"
    );
    assert_eq!(
        op(&mut s, VaultOp::Unlock, Secrets::one(PASSWORD)).result["ok"],
        true
    );
    assert_eq!(s.unlocked.as_ref().map(|u| u["seedB64"].clone()), seed);
}

#[test]
fn newer_and_older_documents_are_judged_before_crypto() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    let mut newer = s.clone();
    if let Some(record) = newer.vault_record.as_mut() {
        record["doc"]["keyGen"] = json!(3);
    }
    let run = op(&mut newer, VaultOp::Unlock, Secrets::one(PASSWORD));
    assert_eq!(error(&run), "newer_vault");
    assert_eq!(run.result["keyGen"], 3);
    let mut older = s.clone();
    if let Some(record) = older.vault_record.as_mut() {
        record["doc"]["keyGen"] = json!(1);
    }
    assert_eq!(status(&older), VaultStatus::Legacy);
    assert_eq!(
        error(&op(&mut older, VaultOp::Unlock, Secrets::one(PASSWORD))),
        "legacy_pending"
    );
}

#[test]
fn change_rekeys_first_and_keeps_family_and_joined_at() {
    let mut s = with_family();
    op(
        &mut s,
        VaultOp::SessionOpen { minutes: 5 },
        Secrets::one(PASSWORD),
    );
    let before = s.unlocked.clone().unwrap_or(Value::Null);
    let joined_at = s.vault_record.as_ref().map(|r| r["joinedAt"].clone());
    let run = op(
        &mut s,
        VaultOp::Change,
        Secrets {
            first: PASSWORD,
            second: OTHER,
        },
    );
    assert_eq!(run.result["ok"], true);
    match run.effects.first() {
        Some(VaultEffect::Rekey { previous, next }) => {
            assert_eq!(Some(previous.as_str()), before["keys"]["grants"].as_str());
            assert_ne!(previous, next);
        }
        other => panic!("rekey must come first, got {other:?}"),
    }
    let after = s.unlocked.clone().unwrap_or(Value::Null);
    assert_eq!(after["seedB64"], before["seedB64"]);
    assert_eq!(after["approvalExpiresAtMs"], before["approvalExpiresAtMs"]);
    assert_eq!(
        s.vault_record.as_ref().map(|r| r["joinedAt"].clone()),
        joined_at
    );

    op(&mut s, VaultOp::Lock, Secrets::NONE);
    assert_eq!(
        error(&op(&mut s, VaultOp::Unlock, Secrets::one(PASSWORD))),
        "crypto"
    );
    assert_eq!(
        op(&mut s, VaultOp::Unlock, Secrets::one(OTHER)).result["ok"],
        true
    );
}

#[test]
fn change_with_wrong_current_or_weak_next_stores_nothing() {
    let mut s = created();
    let wrong = op(
        &mut s,
        VaultOp::Change,
        Secrets {
            first: "not the password",
            second: OTHER,
        },
    );
    assert_eq!(error(&wrong), "crypto");
    let weak = op(
        &mut s,
        VaultOp::Change,
        Secrets {
            first: PASSWORD,
            second: "short",
        },
    );
    assert_eq!(error(&weak), "password_too_short");
}

#[test]
fn family_only_while_unlocked() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    assert_eq!(
        error(&op(&mut s, VaultOp::EnsureFamily, Secrets::NONE)),
        "locked"
    );
    op(&mut s, VaultOp::Unlock, Secrets::one(PASSWORD));
    let first = op(&mut s, VaultOp::EnsureFamily, Secrets::NONE);
    assert_eq!(first.effects.len(), 2);
    let family_id = s
        .vault_record
        .as_ref()
        .map(|r| r["doc"]["familyId"].clone());
    assert!(family_id.as_ref().is_some_and(Value::is_string));
    assert_eq!(
        s.vault_record.as_ref().map(|r| r["joinedAt"].clone()),
        Some(json!("2026-01-15T12:00:00.000Z"))
    );
    assert!(op(&mut s, VaultOp::EnsureFamily, Secrets::NONE)
        .effects
        .is_empty());

    let other = FamilySecret::new("QkJCQkJCQkJCQkJCQkJCQg", &"A".repeat(43)).expect("family");
    assert_eq!(
        op(&mut s, VaultOp::JoinFamily(other), Secrets::NONE).result["ok"],
        true
    );
    assert_eq!(
        s.unlocked.as_ref().map(|u| u["familyId"].clone()),
        Some(json!("QkJCQkJCQkJCQkJCQkJCQg"))
    );
}

#[test]
fn unlocked_state_of_another_family_is_not_trusted() {
    let mut s = with_family();
    if let Some(u) = s.unlocked.as_mut() {
        u["familyId"] = json!("QkJCQkJCQkJCQkJCQkJCQg");
    }
    assert_eq!(
        error(&op(&mut s, VaultOp::EnsureFamily, Secrets::NONE)),
        "locked"
    );
}

#[test]
fn invite_staging_and_join_with_the_shared_password() {
    let mut inviter = with_family();
    let code = invite_from(&mut inviter);
    assert!(code.starts_with("bmxt-inv2."));
    let family_id = inviter.unlocked.as_ref().map(|u| u["familyId"].clone());

    let mut joiner = fresh();
    let legacy = op(
        &mut joiner,
        VaultOp::StageJoin {
            raw: "bmxt1.eyJ2ZXJzaW9uIjoxfQ".into(),
        },
        Secrets::NONE,
    );
    assert_eq!(error(&legacy), "legacy_invite");
    assert_eq!(
        error(&op(
            &mut joiner,
            VaultOp::StageJoin {
                raw: "hello".into()
            },
            Secrets::NONE
        )),
        "invalid_invite"
    );
    let staged = op(
        &mut joiner,
        VaultOp::StageJoin {
            raw: format!("sync -pair {code}"),
        },
        Secrets::NONE,
    );
    assert_eq!(staged.result["ok"], true);
    assert_eq!(
        op(&mut joiner, VaultOp::PendingJoin, Secrets::NONE).result["state"],
        "waiting"
    );

    let wrong = op(
        &mut joiner,
        VaultOp::CompleteJoin,
        Secrets::one("not the password"),
    );
    assert_eq!(error(&wrong), "crypto");
    assert_eq!(
        status(&joiner),
        VaultStatus::None,
        "a wrong password creates nothing"
    );

    let joined = op(&mut joiner, VaultOp::CompleteJoin, Secrets::one(PASSWORD));
    assert_eq!(joined.result["fromDisplayName"], "desk");
    assert!(
        joined.result.get("seedB64").is_none(),
        "the seed stays inside the vault"
    );
    assert!(joined.effects.iter().any(|e| matches!(
        e,
        VaultEffect::JoinedPeer { from_display_name, .. } if from_display_name == "desk"
    )));
    assert_eq!(
        joiner.unlocked.as_ref().map(|u| u["familyId"].clone()),
        family_id
    );
    assert_eq!(
        op(&mut joiner, VaultOp::PendingJoin, Secrets::NONE).result["state"],
        "joined"
    );
    assert_eq!(
        error(&op(
            &mut joiner,
            VaultOp::CompleteJoin,
            Secrets::one(PASSWORD)
        )),
        "no_pending"
    );
}

#[test]
fn join_into_a_locked_vault_needs_its_password() {
    let mut inviter = with_family();
    let code = invite_from(&mut inviter);
    let mut joiner = fresh();
    op(&mut joiner, VaultOp::Create, Secrets::one(OTHER));
    op(&mut joiner, VaultOp::Lock, Secrets::NONE);
    op(&mut joiner, VaultOp::StageJoin { raw: code }, Secrets::NONE);
    let mismatch = op(&mut joiner, VaultOp::CompleteJoin, Secrets::one(PASSWORD));
    assert_eq!(
        error(&mismatch),
        "crypto",
        "the invite password does not open this vault"
    );
    assert!(matches!(
        status(&joiner),
        VaultStatus::Locked { family_id: None }
    ));
}

#[test]
fn staged_join_expires_and_can_be_cancelled() {
    let mut inviter = with_family();
    let code = invite_from(&mut inviter);
    let mut joiner = fresh();
    op(
        &mut joiner,
        VaultOp::StageJoin { raw: code.clone() },
        Secrets::NONE,
    );
    let later = op_at(
        &mut joiner,
        VaultOp::PendingJoin,
        Secrets::NONE,
        NOW + PENDING_JOIN_TTL_MS + 1,
    );
    assert_eq!(later.result["state"], "none");
    assert!(joiner.pending_join.is_none(), "expired record removed");

    op(&mut joiner, VaultOp::StageJoin { raw: code }, Secrets::NONE);
    op(&mut joiner, VaultOp::CancelJoin, Secrets::NONE);
    assert_eq!(
        error(&op(
            &mut joiner,
            VaultOp::CompleteJoin,
            Secrets::one(PASSWORD)
        )),
        "no_pending"
    );
}

#[test]
fn approval_session_needs_the_password_and_closes_without_locking() {
    let mut s = with_family();
    let state =
        |s: &mut VaultStorage, at: i64| op_at(s, VaultOp::SessionState, Secrets::NONE, at).result;
    assert_eq!(state(&mut s, NOW)["active"], false);
    let wrong = op(
        &mut s,
        VaultOp::SessionOpen { minutes: 5 },
        Secrets::one("wrong password!!"),
    );
    assert_eq!(error(&wrong), "crypto");
    assert_eq!(
        op(
            &mut s,
            VaultOp::SessionOpen { minutes: 15 },
            Secrets::one(PASSWORD)
        )
        .result["ok"],
        true
    );
    assert_eq!(state(&mut s, NOW + 1)["active"], true);
    assert_eq!(state(&mut s, NOW + 15 * 60_000)["active"], false);

    op(&mut s, VaultOp::SessionClose, Secrets::NONE);
    assert_eq!(state(&mut s, NOW + 1)["active"], false);
    assert!(
        matches!(status(&s), VaultStatus::Unlocked { .. }),
        "the vault stays unlocked"
    );
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    assert!(op(&mut s, VaultOp::SessionClose, Secrets::NONE)
        .effects
        .is_empty());
    assert!(
        s.unlocked.is_none(),
        "no unlocked state is created while locked"
    );
}

#[test]
fn purge_only_legacy_and_reset_wipes_every_slot() {
    let mut current = created();
    let kept = op(&mut current, VaultOp::PurgeLegacy, Secrets::NONE);
    assert_eq!(kept.result["purged"], false);
    assert!(kept.effects.is_empty(), "never purges a current vault");

    let mut legacy = fresh();
    legacy.legacy_membership = true;
    let purged = op(&mut legacy, VaultOp::PurgeLegacy, Secrets::NONE);
    assert_eq!(purged.result["purged"], true);
    assert_eq!(purged.effects.len(), WIPED_SLOTS.len());
    assert_eq!(status(&legacy), VaultStatus::None);

    let reset = op(&mut current, VaultOp::Reset, Secrets::NONE);
    for slot in WIPED_SLOTS {
        assert!(reset.effects.contains(&VaultEffect::Store {
            slot,
            value: Value::Null
        }));
    }
    assert_eq!(status(&current), VaultStatus::None);
}

#[test]
fn op_input_is_closed() {
    let parse = |v: Value| VaultOp::from_value(&v).is_some();
    assert!(parse(json!({ "op": "lock" })));
    assert!(!parse(json!({ "op": "lock", "extra": 1 })));
    assert!(!parse(json!({ "op": "sudo" })));
    assert!(!parse(json!({ "op": "session_open", "minutes": 30 })));
    assert!(parse(json!({ "op": "session_open", "minutes": 15 })));
    assert!(!parse(
        json!({ "op": "join_family", "familyId": "x", "seedB64": "y" })
    ));
    assert!(VaultStorage::from_value(&json!({ "legacyMembership": false })).is_none());
    assert!(VaultStorage::from_value(
        &json!({ "legacyMembership": false, "sessionAvailable": true, "x": 1 })
    )
    .is_none());
}

// ---- password dialogue ----

fn known_keys() -> serde_json::Map<String, Value> {
    let parsed: Value = serde_json::from_str(SECURITY_JSON).expect("security.json");
    parsed.as_object().cloned().expect("object")
}

fn assert_line_known(line: &Line, keys: &serde_json::Map<String, Value>) {
    assert!(keys.contains_key(line.key), "unknown i18n key {}", line.key);
    for param in line.params.values() {
        if let Param::Line(inner) = param {
            assert_line_known(inner, keys);
        }
    }
}

struct Dialogue {
    storage: VaultStorage,
    state: DialogueState,
    held_current: String,
    held_first: String,
    now: i64,
}

impl Dialogue {
    fn new(storage: VaultStorage) -> Self {
        Dialogue {
            storage,
            state: DialogueState::default(),
            held_current: String::new(),
            held_first: String::new(),
            now: NOW,
        }
    }

    fn step(&mut self, event: DialogueEvent, answer: &str) -> Turn {
        let e = entropy(9);
        let env = OpEnv {
            entropy: &e,
            now_ms: self.now,
            derive: insecure_test_derive_keys,
        };
        let input = DialogueInput {
            answer,
            held_current: &self.held_current,
            held_first: &self.held_first,
        };
        let out = password_dialogue_step(self.state.clone(), event, &self.storage, input, &env);
        let state_text = serde_json::to_string(&out.state).expect("state json");
        let effects_text = serde_json::to_string(&out.effects).expect("effects json");
        for secret in [answer, self.held_current.as_str(), self.held_first.as_str()] {
            if secret.len() >= 8 {
                assert!(
                    !state_text.contains(secret),
                    "a secret entered the dialogue state"
                );
                assert!(
                    !effects_text.contains(secret),
                    "a secret entered the effects"
                );
            }
        }
        let keys = known_keys();
        for line in &out.turn.lines {
            assert_line_known(line, &keys);
        }
        if let Some(ask) = out.turn.ask {
            assert!(
                keys.contains_key(ask.label),
                "unknown ask label {}",
                ask.label
            );
        }
        let mut vault = Vec::new();
        for effect in &out.effects {
            match effect {
                DialogueEffect::Vault(v) => vault.push(v.clone()),
                DialogueEffect::Secret(SecretEffect::Hold {
                    slot: HeldSlot::Current,
                }) => {
                    self.held_current = answer.to_string();
                }
                DialogueEffect::Secret(SecretEffect::Hold {
                    slot: HeldSlot::First,
                }) => {
                    self.held_first = answer.to_string();
                }
                DialogueEffect::Secret(SecretEffect::Forget) => {
                    self.held_current.clear();
                    self.held_first.clear();
                }
            }
        }
        apply(&mut self.storage, &vault);
        if out.turn.outcome != Outcome::Continue {
            assert!(
                self.held_current.is_empty() && self.held_first.is_empty(),
                "secrets survive the end of the dialogue"
            );
        }
        self.state = out.state;
        out.turn
    }

    fn start(&mut self, op: PasswordOp, minutes: Option<u32>) -> Turn {
        self.step(DialogueEvent::Start { op, minutes }, "")
    }

    fn answer(&mut self, value: &str) -> Turn {
        self.step(DialogueEvent::Answer, value)
    }
}

fn has(turn: &Turn, key: &str) -> bool {
    turn.lines.iter().any(|l| l.key == key)
}

fn secret_label(turn: &Turn) -> &'static str {
    let ask = turn.ask.expect("expected a question");
    assert_eq!(ask.kind, AskKind::Secret);
    ask.label
}

#[test]
fn dialogue_sets_a_password_with_two_matching_entries() {
    let mut d = Dialogue::new(fresh());
    assert_eq!(
        secret_label(&d.start(PasswordOp::Set, None)),
        "security.password.ask.newPassword"
    );
    assert_eq!(
        secret_label(&d.answer(PASSWORD)),
        "security.password.ask.repeat"
    );
    let mismatch = d.answer("other words here");
    assert!(has(&mismatch, "security.password.mismatch"));
    assert_eq!(secret_label(&mismatch), "security.password.ask.newPassword");
    d.answer(PASSWORD);
    let done = d.answer(PASSWORD);
    assert_eq!(done.outcome, Outcome::Done);
    assert!(has(&done, "security.password.set.done"));
    assert!(matches!(status(&d.storage), VaultStatus::Unlocked { .. }));
}

#[test]
fn dialogue_re_asks_after_a_too_short_password() {
    let mut d = Dialogue::new(fresh());
    d.start(PasswordOp::Set, None);
    d.answer("short");
    let turn = d.answer("short");
    assert!(has(&turn, "security.vault.password.password_too_short"));
    assert_eq!(secret_label(&turn), "security.password.ask.newPassword");
    assert_eq!(status(&d.storage), VaultStatus::None);
}

#[test]
fn dialogue_refuses_set_when_a_password_exists() {
    let mut d = Dialogue::new(created());
    let turn = d.start(PasswordOp::Set, None);
    assert_eq!(turn.outcome, Outcome::Failed);
    assert!(has(&turn, "security.vault.error.vault_exists"));
}

#[test]
fn dialogue_stops_unlock_after_too_many_wrong_passwords() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    let mut d = Dialogue::new(s);
    secret_label(&d.start(PasswordOp::Unlock, None));
    let mut turn = d.answer("wrong-password-1");
    for i in 2..=PASSWORD_MAX_ATTEMPTS {
        assert!(turn.ask.is_some());
        turn = d.answer(&format!("wrong-password-{i}"));
    }
    assert_eq!(turn.ask, None);
    assert!(has(&turn, "security.password.tooManyAttempts"));
    let after = d.answer(PASSWORD);
    assert_eq!(
        after.outcome,
        Outcome::Failed,
        "no answer is taken after the end"
    );
    assert!(matches!(status(&d.storage), VaultStatus::Locked { .. }));
}

#[test]
fn dialogue_unlocks_with_the_right_password_and_reports_already_unlocked() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    let mut d = Dialogue::new(s);
    d.start(PasswordOp::Unlock, None);
    assert!(has(&d.answer(PASSWORD), "security.password.unlock.done"));
    assert!(has(
        &d.start(PasswordOp::Unlock, None),
        "security.password.unlock.already"
    ));
}

#[test]
fn dialogue_changes_the_password_and_returns_to_current_when_wrong() {
    let mut d = Dialogue::new(created());
    assert_eq!(
        secret_label(&d.start(PasswordOp::Change, None)),
        "security.password.ask.current"
    );
    d.answer("not the password");
    d.answer("new password 123");
    let wrong = d.answer("new password 123");
    assert_eq!(secret_label(&wrong), "security.password.ask.current");
    d.answer(PASSWORD);
    d.answer("new password 123");
    let done = d.answer("new password 123");
    assert!(has(&done, "security.password.change.done"));
    op(&mut d.storage, VaultOp::Lock, Secrets::NONE);
    assert_eq!(
        op(
            &mut d.storage,
            VaultOp::Unlock,
            Secrets::one("new password 123")
        )
        .result["ok"],
        true
    );
}

#[test]
fn dialogue_opens_a_fifteen_minute_session() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    let mut d = Dialogue::new(s);
    d.start(PasswordOp::Session, Some(15));
    let done = d.answer(PASSWORD);
    let line = done
        .lines
        .iter()
        .find(|l| l.key == "security.password.session.done")
        .expect("done line");
    assert_eq!(line.params.get("minutes"), Some(&Param::Text("15".into())));
    match status(&d.storage) {
        VaultStatus::Unlocked {
            approval_expires_at_ms,
            ..
        } => assert_eq!(approval_expires_at_ms, Some(NOW + 15 * 60_000)),
        other => panic!("expected unlocked, got {other:?}"),
    }
}

#[test]
fn dialogue_join_needs_a_staged_invite_and_sanitises_the_name() {
    let mut d = Dialogue::new(fresh());
    let refused = d.start(PasswordOp::Join, None);
    assert!(has(&refused, "security.vault.error.no_pending"));

    let mut inviter = with_family();
    let code = {
        let issued = op(
            &mut inviter,
            VaultOp::IssueInvite {
                device_id: "ZGV2aWNlLWFhYS1ieXRlcyE".into(),
                display_name: "Lap\u{7}top\u{85}".into(),
            },
            Secrets::NONE,
        );
        assert_eq!(
            issued.result["ok"], false,
            "control characters are refused when sealing"
        );
        invite_from(&mut inviter)
    };
    op(
        &mut d.storage,
        VaultOp::StageJoin { raw: code },
        Secrets::NONE,
    );
    assert_eq!(
        secret_label(&d.start(PasswordOp::Join, None)),
        "security.password.ask.invitePassword"
    );
    let retry = d.answer("not the password");
    assert_eq!(secret_label(&retry), "security.password.ask.invitePassword");
    let done = d.answer(PASSWORD);
    let line = done
        .lines
        .iter()
        .find(|l| l.key == "security.password.join.done")
        .expect("join line");
    assert_eq!(line.params.get("name"), Some(&Param::Text("desk".into())));
}

#[test]
fn dialogue_reset_needs_the_word_then_sets_a_new_password() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    let mut d = Dialogue::new(s.clone());
    let first = d.start(PasswordOp::Reset, None);
    assert_eq!(first.ask.map(|a| a.kind), Some(AskKind::Confirm));
    let declined = d.answer("yes");
    assert!(has(&declined, "security.password.reset.declined"));
    assert!(d.storage.vault_record.is_some(), "nothing removed");

    let mut d = Dialogue::new(s);
    d.start(PasswordOp::Reset, None);
    let after = d.answer(" reset ");
    assert_eq!(status(&d.storage), VaultStatus::None);
    assert_eq!(secret_label(&after), "security.password.ask.newPassword");
    d.answer(OTHER);
    let done = d.answer(OTHER);
    assert!(has(&done, "security.password.reset.after"));
    assert!(matches!(status(&d.storage), VaultStatus::Unlocked { .. }));
}

#[test]
fn dialogue_purges_only_legacy_data() {
    let mut legacy = fresh();
    legacy.legacy_membership = true;
    let mut d = Dialogue::new(legacy);
    let warning = d.start(PasswordOp::PurgeLegacy, None);
    assert!(warning.lines.iter().any(|l| l.bullet));
    let done = d.answer("discard");
    assert!(has(&done, "security.legacy.done"));
    assert_eq!(status(&d.storage), VaultStatus::None);

    let mut current = Dialogue::new(created());
    let turn = current.start(PasswordOp::PurgeLegacy, None);
    assert!(has(&turn, "security.password.purge.notNeeded"));
    assert!(current.storage.vault_record.is_some());
}

#[test]
fn dialogue_cancel_does_not_touch_the_vault() {
    let mut s = created();
    op(&mut s, VaultOp::Lock, Secrets::NONE);
    let mut d = Dialogue::new(s);
    d.start(PasswordOp::Unlock, None);
    let turn = d.step(DialogueEvent::Cancel, "");
    assert_eq!(turn.outcome, Outcome::Failed);
    assert!(has(&turn, "security.password.cancelled"));
    assert!(d.storage.unlocked.is_none());
}

#[test]
fn dialogue_status_reports_the_session_time_left() {
    let mut s = with_family();
    op(
        &mut s,
        VaultOp::SessionOpen { minutes: 5 },
        Secrets::one(PASSWORD),
    );
    let mut d = Dialogue::new(s);
    d.now = NOW + 175_000;
    let turn = d.start(PasswordOp::Status, None);
    let line = turn
        .lines
        .iter()
        .find(|l| l.key == "security.password.status.session")
        .expect("session line");
    assert_eq!(line.remaining_ms, Some(125_000));
    let state = turn.lines.first().and_then(|l| l.params.get("state"));
    assert!(
        matches!(state, Some(Param::Line(inner)) if inner.key == "security.password.state.unlocked")
    );
}

#[test]
fn dialogue_locks_an_unlocked_vault() {
    let mut d = Dialogue::new(created());
    assert!(has(
        &d.start(PasswordOp::Lock, None),
        "security.password.lock.done"
    ));
    assert!(d.storage.unlocked.is_none());
    assert!(has(
        &d.start(PasswordOp::Lock, None),
        "security.password.lock.already"
    ));
}

#[test]
fn dialogue_accepts_only_known_ops() {
    assert!(password_dialogue_accepts("unlock", ""));
    assert!(password_dialogue_accepts("session", "15"));
    assert!(!password_dialogue_accepts("session", "30"));
    assert!(!password_dialogue_accepts("sudo", ""));
}
