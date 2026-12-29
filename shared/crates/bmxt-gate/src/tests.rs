//! EN: BMXt-gate behaviour (ported from the former TS `gate.test.ts`, plus §38.E–G cases).
//! JA: BMXt-gate の振る舞い（旧 TS `gate.test.ts` からの移植と §38.E–G のケース）。

use pretty_assertions::assert_eq;
use serde_json::{json, Value};

use bmxt_security::{SECURITY_HOLD_PAUSE_MAX_MS, SECURITY_HOLD_TTL_MS};

use crate::effect::{Effect, Slot};
use crate::gate::{step, GateEvent, GateState, StepResult};
use crate::ids::{encode_b64url, IdSource, ENTROPY_BYTES};
use crate::mac::{self, Scope};
use crate::ops::{peer_grant_command, rekey, roster_seal, view, window_grant_revoke};
use crate::roster::{roster_upsert, UpsertStatus};
use crate::snapshot::Snapshot;

const KEY: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
const NEXT_KEY: &str = "BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBA";
const FAMILY: &str = "family-0001";
const PEER: &str = "peer-a";
const SELF: &str = "self-device";
const START: i64 = 1_700_000_000_000;

fn vault_record() -> Value {
    json!({
        "version": 1,
        "joinedAt": "",
        "doc": {
            "v": 1, "keyGen": 2, "familyId": FAMILY,
            "kdf": { "alg": "argon2id", "mKib": 19456, "t": 2, "p": 1, "salt": "AAAAAAAAAAAAAAAAAAAAAA" },
            "nonce": "AAAAAAAAAAAAAAAA",
            "ct": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
        }
    })
}

fn unlocked(approval_until: Option<i64>) -> Value {
    json!({
        "v": 1, "keyGen": 2, "familyId": FAMILY, "seedB64": KEY,
        "keys": { "vault": KEY, "grants": KEY, "invite": KEY },
        "approvalExpiresAtMs": approval_until, "unlockedAt": 1
    })
}

fn roster_doc(browser: &str) -> Value {
    json!({
        "version": 1, "familyId": FAMILY, "updatedAt": "",
        "members": [{ "deviceId": PEER, "displayName": "Laptop", "browser": browser, "familyId": FAMILY, "updatedAt": "", "endpointHint": null }]
    })
}

fn sealed_roster(browser: &str) -> Value {
    let snap = base_snapshot(None);
    match roster_seal(&snap, &roster_doc(browser), START).pop() {
        Some(Effect::Store {
            value: Some(doc), ..
        }) => doc,
        other => panic!("seal failed: {other:?}"),
    }
}

fn base_snapshot(approval_until: Option<i64>) -> Snapshot {
    Snapshot {
        self_id: SELF.to_string(),
        vault_record: Some(vault_record()),
        unlocked: Some(unlocked(approval_until)),
        ..Snapshot::default()
    }
}

struct Harness {
    state: GateState,
    snap: Snapshot,
    now: i64,
    runs: Vec<Value>,
    replies: Vec<(String, Value)>,
    notices: Vec<(String, Value)>,
    holds: Vec<Value>,
    sessions: Vec<Value>,
    watch: bool,
    logs: Vec<Value>,
    seed: u8,
}

impl Harness {
    fn new(browser: &str) -> Harness {
        let mut snap = base_snapshot(Some(START + 600_000));
        snap.roster = Some(sealed_roster(browser));
        Harness {
            state: GateState::default(),
            snap,
            now: START,
            runs: Vec::new(),
            replies: Vec::new(),
            notices: Vec::new(),
            holds: Vec::new(),
            sessions: Vec::new(),
            watch: false,
            logs: Vec::new(),
            seed: 0,
        }
    }

    fn ids(&mut self) -> IdSource {
        self.seed = self.seed.wrapping_add(1);
        IdSource::from_b64(&encode_b64url(&[self.seed; ENTROPY_BYTES])).expect("ids")
    }

    /// EN: Acts as the host: step without a snapshot, retry with one when asked, apply effects.
    fn send(&mut self, event: GateEvent) -> StepResult {
        let first = step(&mut self.state, event.clone(), None, None, self.now);
        let result = if first.effects == vec![Effect::NeedSnapshot] {
            let ids = self.ids();
            let snap = self.snap.clone();
            step(&mut self.state, event, Some(&snap), Some(ids), self.now)
        } else {
            first
        };
        for effect in &result.effects {
            match effect {
                Effect::Run { command } => self.runs.push(command.clone()),
                Effect::Reply { to, command } => self.replies.push((to.clone(), command.clone())),
                Effect::Notify { to, command } => self.notices.push((to.clone(), command.clone())),
                Effect::View {
                    holds,
                    sessions,
                    watch,
                } => {
                    self.holds = holds.clone();
                    self.sessions = sessions.clone();
                    self.watch = *watch;
                }
                Effect::Log { entry } => self.logs.push(entry.clone()),
                Effect::Store { slot, value } => {
                    let target = match slot {
                        Slot::Audit => &mut self.snap.audit,
                        Slot::PeerGrants => &mut self.snap.peer_grants,
                        Slot::WindowGrants => &mut self.snap.window_grants,
                        Slot::Roster => &mut self.snap.roster,
                        Slot::GrantAlert => &mut self.snap.grant_alert,
                    };
                    *target = value.clone();
                }
                Effect::Timer { .. } | Effect::NeedSnapshot => {}
            }
        }
        result
    }

    fn inbound(&mut self, command: Value) -> StepResult {
        self.send(GateEvent::Inbound { command })
    }

    fn approve(&mut self, hold_id: &str, grant: Option<&str>) -> Option<bool> {
        let code = self
            .holds
            .iter()
            .find(|h| h["holdId"] == hold_id)
            .and_then(|h| h["confirmCode"].as_str())
            .unwrap_or("")
            .to_string();
        self.approve_with_code(hold_id, grant, &code)
    }

    fn approve_with_code(
        &mut self,
        hold_id: &str,
        grant: Option<&str>,
        confirm: &str,
    ) -> Option<bool> {
        self.send(GateEvent::Approve {
            hold_id: hold_id.to_string(),
            grant: grant.map(str::to_string),
            confirm: confirm.to_string(),
        })
        .accepted
    }

    fn deny(&mut self, hold_id: &str) -> Option<bool> {
        self.send(GateEvent::Deny {
            hold_id: hold_id.to_string(),
        })
        .accepted
    }

    fn hold_id(&self, index: usize) -> String {
        self.holds[index]["holdId"]
            .as_str()
            .expect("hold id")
            .to_string()
    }

    fn audit(&self) -> Vec<(String, String, Value)> {
        let Some(doc) = &self.snap.audit else {
            return Vec::new();
        };
        doc["records"]
            .as_array()
            .expect("records")
            .iter()
            .map(|r| {
                (
                    r["kind"].as_str().unwrap_or("").to_string(),
                    r["verdict"].as_str().unwrap_or("").to_string(),
                    r["reason"].clone(),
                )
            })
            .collect()
    }

    fn last_detail(&self) -> Value {
        self.replies
            .last()
            .map(|(_, c)| c["detail"].clone())
            .unwrap_or(Value::Null)
    }
}

fn open_tabs(id: &str, extra: Value) -> Value {
    let mut command = json!({
        "type": "open_tabs", "id": id, "from": PEER,
        "urls": ["https://example.com/"], "groupTitle": null, "windowId": null
    });
    if let (Some(obj), Value::Object(more)) = (command.as_object_mut(), extra) {
        for (k, v) in more {
            obj.insert(k, v);
        }
    }
    command
}

fn dom_list(id: &str) -> Value {
    json!({ "type": "dom_list", "id": id, "from": PEER, "tabId": 1, "scope": "page", "flavor": "plain", "showTag": false, "pattern": "secret text" })
}

#[test]
fn runs_non_requests_without_reading_storage() {
    let mut h = Harness::new("cli");
    let notice = json!({ "type": "hold_notice", "id": "n1", "from": PEER, "holdFor": "x", "requestType": "open_tabs", "state": "held" });
    let first = step(
        &mut h.state,
        GateEvent::Inbound {
            command: notice.clone(),
        },
        None,
        None,
        h.now,
    );
    assert_eq!(first.effects.len(), 2);
    assert!(matches!(first.effects[0], Effect::Log { .. }));
    assert_eq!(first.effects[1], Effect::Run { command: notice });
    let ping = json!({ "type": "ping", "id": "p1", "from": PEER, "at": 1 });
    h.inbound(ping.clone());
    assert_eq!(h.runs.last(), Some(&ping));
    assert!(h.replies.is_empty());
    assert!(h.audit().is_empty(), "reads are not audit-worthy");
}

#[test]
fn malformed_or_unknown_messages_never_run() {
    let mut h = Harness::new("chrome");
    h.inbound(json!({ "type": "open_tabs", "from": PEER }));
    h.inbound(json!("not an object"));
    h.inbound(json!({ "type": "evil_type", "id": "e1", "from": PEER }));
    assert!(h.runs.is_empty());
    assert_eq!(
        h.audit(),
        vec![(
            "evil_type".into(),
            "deny".into(),
            json!("security_unknown_request")
        )]
    );
}

#[test]
fn denies_dom_list_without_a_grant_and_tells_the_sender_why() {
    let mut h = Harness::new("chrome");
    h.inbound(dom_list("d1"));
    assert!(h.runs.is_empty());
    assert_eq!(h.replies.len(), 1);
    let (to, reply) = &h.replies[0];
    assert_eq!(to, PEER);
    assert_eq!(reply["type"], "dom_list_result");
    assert_eq!(reply["replyTo"], "d1");
    assert_eq!(reply["from"], SELF);
    assert_eq!(reply["detail"], "peer_grant_denied:dom");
}

#[test]
fn holds_a_cli_mutation_then_runs_exactly_the_held_command() {
    let mut h = Harness::new("cli");
    let original = open_tabs("o1", json!({ "reason": "Open docs" }));
    h.inbound(original.clone());
    assert!(h.runs.is_empty());
    assert_eq!(h.holds.len(), 1);
    let hold = h.holds[0].clone();
    assert_eq!(hold["offersWindowGrant"], false);
    assert_eq!(hold["senderKind"], "unknown");
    assert_eq!(hold["reason"], "Open docs");
    assert_eq!(hold["displayName"], "Laptop");
    let fields = hold["summary"]["fields"].as_array().expect("fields");
    assert!(fields
        .iter()
        .any(|f| f["path"] == "urls[0]" && f["value"] == "\"https://example.com/\""));
    assert!(!fields
        .iter()
        .any(|f| f["path"] == "reason" || f["path"] == "id"));
    assert_eq!(h.notices[0].1["type"], "hold_notice");
    assert_eq!(h.notices[0].1["state"], "held");
    assert!(h
        .notices
        .iter()
        .chain(h.replies.iter())
        .all(|(to, _)| to == PEER));

    let id = h.hold_id(0);
    assert_eq!(h.approve(&id, Some("hour1")), Some(true));
    assert_eq!(h.runs, vec![original]);
    assert!(
        h.snap.window_grants.is_none(),
        "a non-browser sender never receives a window grant"
    );
    assert!(h.holds.is_empty());
    assert_eq!(
        h.approve(&id, None),
        Some(false),
        "a second click is a no-op"
    );
    assert_eq!(h.runs.len(), 1);
}

#[test]
fn browser_sender_from_a_sealed_roster_may_receive_a_window_grant() {
    let mut h = Harness::new("chrome");
    h.inbound(open_tabs("o2", json!({})));
    assert_eq!(h.holds[0]["offersWindowGrant"], true);
    let id = h.hold_id(0);
    assert_eq!(h.approve(&id, Some("min15")), Some(true));
    let doc = h.snap.window_grants.clone().expect("window grants stored");
    assert_eq!(
        doc["grants"][PEER]["expiresAtMs"],
        json!(START + 15 * 60 * 1000)
    );
    h.inbound(open_tabs("o3", json!({})));
    assert_eq!(h.runs.len(), 2, "the window grant lets the next change run");
    assert!(h.holds.is_empty());
}

#[test]
fn a_tampered_or_unsealed_roster_makes_the_sender_unknown() {
    let mut h = Harness::new("chrome");
    let mut doc = h.snap.roster.clone().expect("roster");
    doc["members"][0]["browser"] = json!("cli");
    doc["members"][0]["browser"] = json!("firefox");
    doc["mac"] = json!("AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA");
    h.snap.roster = Some(doc);
    h.inbound(open_tabs("o4", json!({})));
    assert_eq!(h.holds[0]["senderKind"], "unknown");
    assert_eq!(h.holds[0]["offersWindowGrant"], false);

    let mut locked = Harness::new("chrome");
    locked.snap.unlocked = None;
    locked.inbound(open_tabs("o5", json!({})));
    assert_eq!(locked.holds[0]["senderKind"], "unknown");
}

#[test]
fn approval_needs_the_confirmation_code_shown_in_this_browser() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("c1", json!({})));
    let id = h.hold_id(0);
    let code = h.holds[0]["confirmCode"]
        .as_str()
        .expect("confirm code")
        .to_string();
    assert_eq!(code.len(), 4);
    assert!(
        h.notices
            .iter()
            .chain(h.replies.iter())
            .all(|(_, c)| !c.to_string().contains(&code)),
        "the code never leaves this browser"
    );
    assert_eq!(h.approve_with_code(&id, None, ""), Some(false));
    let wrong = if code == "AAAA" { "CCCC" } else { "AAAA" };
    assert_eq!(h.approve_with_code(&id, None, wrong), Some(false));
    assert!(h.runs.is_empty());
    assert_eq!(h.holds.len(), 1, "a wrong code keeps the request pending");
    assert!(h
        .audit()
        .iter()
        .any(|(_, verdict, reason)| verdict == "blocked" && reason == &json!("confirm_mismatch")));
    assert_eq!(
        h.approve_with_code(&id, None, &code.to_ascii_lowercase()),
        Some(true)
    );
    assert_eq!(h.runs.len(), 1);
}

#[test]
fn refusal_replies_hold_denied_and_never_runs() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("o3", json!({})));
    let id = h.hold_id(0);
    assert_eq!(h.deny(&id), Some(true));
    assert!(h.runs.is_empty());
    assert_eq!(
        h.replies.last().map(|(_, c)| c["type"].clone()),
        Some(json!("open_tabs_result"))
    );
    assert_eq!(h.last_detail(), "hold_denied");
}

#[test]
fn a_click_after_the_ttl_does_not_run_the_command() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("o4", json!({})));
    let id = h.hold_id(0);
    h.now += SECURITY_HOLD_TTL_MS as i64;
    assert_eq!(h.approve(&id, None), Some(false));
    assert!(h.runs.is_empty());
    assert_eq!(h.last_detail(), "hold_expired");
}

fn engage(h: &mut Harness, hold_id: &str) {
    h.send(GateEvent::Engage {
        hold_id: hold_id.to_string(),
    });
}

fn release(h: &mut Harness, hold_id: &str) {
    h.send(GateEvent::Release {
        hold_id: hold_id.to_string(),
    });
}

#[test]
fn engaging_a_wait_extends_request_stops_its_clock_and_tells_the_sender() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("w1", json!({ "waitExtends": true })));
    let id = h.hold_id(0);
    h.now += 10_000;
    engage(&mut h, &id);
    assert_eq!(h.holds[0]["paused"], true);
    let (to, notice) = h.notices.last().cloned().expect("paused notice");
    assert_eq!(to, PEER);
    assert_eq!(notice["state"], "paused");
    assert_eq!(notice["holdFor"], "w1");
    let wait = notice["waitMs"].as_u64().expect("waitMs");
    assert_eq!(
        wait,
        SECURITY_HOLD_TTL_MS - 10_000 + SECURITY_HOLD_PAUSE_MAX_MS
    );
    h.now += SECURITY_HOLD_TTL_MS as i64;
    h.send(GateEvent::Tick);
    assert_eq!(h.holds.len(), 1, "a stopped clock does not expire");
    assert_eq!(h.approve(&id, None), Some(true));
    assert_eq!(h.runs.len(), 1);
}

#[test]
fn releasing_restarts_the_clock_with_the_time_that_was_left() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("w2", json!({ "waitExtends": true })));
    let id = h.hold_id(0);
    h.now += 50_000;
    engage(&mut h, &id);
    h.now += 120_000;
    release(&mut h, &id);
    assert_eq!(h.holds[0]["paused"], false);
    assert_eq!(
        h.holds[0]["expiresAtMs"].as_i64(),
        Some(h.now + SECURITY_HOLD_TTL_MS as i64 - 50_000)
    );
    h.now += SECURITY_HOLD_TTL_MS as i64;
    h.send(GateEvent::Tick);
    assert!(h.holds.is_empty());
    assert_eq!(h.last_detail(), "hold_expired");
}

#[test]
fn the_clock_keeps_running_for_senders_without_wait_extends() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("w3", json!({})));
    let id = h.hold_id(0);
    let notices = h.notices.len();
    engage(&mut h, &id);
    assert_eq!(h.holds[0]["paused"], false);
    assert_eq!(h.notices.len(), notices, "no paused notice");
    h.now += SECURITY_HOLD_TTL_MS as i64;
    assert_eq!(h.approve(&id, None), Some(false));
    assert_eq!(h.last_detail(), "hold_expired");
}

#[test]
fn a_paused_request_still_expires_after_the_pause_budget() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("w4", json!({ "waitExtends": true })));
    let id = h.hold_id(0);
    engage(&mut h, &id);
    h.now += (SECURITY_HOLD_TTL_MS + SECURITY_HOLD_PAUSE_MAX_MS) as i64;
    h.send(GateEvent::Tick);
    assert!(h.holds.is_empty());
    assert_eq!(h.last_detail(), "hold_expired");
}

#[test]
fn the_timer_expires_holds() {
    let mut h = Harness::new("cli");
    let result = h.inbound(open_tabs("o4", json!({})));
    let at = result
        .effects
        .iter()
        .find_map(|e| match e {
            Effect::Timer { at_ms } => *at_ms,
            _ => None,
        })
        .expect("timer");
    h.now = at;
    h.send(GateEvent::Tick);
    assert!(h.holds.is_empty());
    assert_eq!(h.last_detail(), "hold_expired");
    assert_eq!(
        h.notices.last().map(|(_, c)| c["state"].clone()),
        Some(json!("expired"))
    );
}

#[test]
fn rejects_an_invalid_reason_instead_of_displaying_it() {
    let mut h = Harness::new("cli");
    h.inbound(open_tabs("o5", json!({ "reason": "line1\nline2" })));
    assert!(h.holds.is_empty());
    assert_eq!(h.last_detail(), "security_invalid_reason");
    h.inbound(open_tabs("o6", json!({ "reason": 7 })));
    assert_eq!(h.last_detail(), "security_invalid_reason");
}

#[test]
fn rejects_holds_beyond_the_per_sender_cap() {
    let mut h = Harness::new("cli");
    for i in 0..6 {
        h.inbound(open_tabs(&format!("c{i}"), json!({})));
    }
    assert_eq!(h.holds.len(), 5);
    assert_eq!(h.last_detail(), "hold_rejected");
}

#[test]
fn approve_needs_approval_and_leaves_the_hold_in_place() {
    let mut h = Harness::new("cli");
    h.snap.unlocked = Some(unlocked(None));
    h.inbound(open_tabs("o6", json!({})));
    let id = h.hold_id(0);
    assert_eq!(h.approve(&id, None), Some(false));
    assert!(h.runs.is_empty());
    assert_eq!(h.holds.len(), 1, "the hold stays for a later approval");
    assert_eq!(
        h.audit().last(),
        Some(&(
            "open_tabs".into(),
            "blocked".into(),
            json!("approval_required")
        ))
    );
    assert_eq!(h.deny(&id), Some(true), "refusing never needs approval");
    assert_eq!(
        h.audit().last().map(|a| a.1.clone()),
        Some("refuse".to_string())
    );
}

#[test]
fn audits_every_decision_with_tokens_only() {
    let mut h = Harness::new("chrome");
    h.inbound(json!({ "type": "ping", "id": "p3", "from": PEER, "at": 1 }));
    h.inbound(dom_list("d2"));
    h.inbound(open_tabs("o7", json!({ "reason": "Open docs" })));
    let id = h.hold_id(0);
    h.approve(&id, Some("min15"));
    assert_eq!(
        h.audit(),
        vec![
            (
                "dom_list".into(),
                "deny".into(),
                json!("peer_grant_denied:dom")
            ),
            ("open_tabs".into(), "hold".into(), Value::Null),
            ("open_tabs".into(), "approve".into(), json!("grant:min15")),
        ]
    );
    let text = serde_json::to_string(&h.snap.audit).expect("audit");
    assert!(
        !text.contains("example.com") && !text.contains("Open docs") && !text.contains("secret")
    );
}

#[test]
fn a_tampered_audit_log_restarts_with_a_tamper_record() {
    let mut h = Harness::new("chrome");
    h.snap.audit = Some(
        json!({ "version": 1, "records": [], "mac": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
    );
    h.inbound(dom_list("d3"));
    let kinds: Vec<String> = h.audit().into_iter().map(|a| a.1).collect();
    assert_eq!(kinds, vec!["tamper".to_string(), "deny".to_string()]);
}

#[test]
fn an_audit_log_holding_an_invalid_record_restarts_instead_of_jamming() {
    let mut h = Harness::new("chrome");
    let records = json!([{ "atMs": 1, "from": PEER, "kind": "dom_list ", "verdict": "deny", "approval": false, "reason": null }]);
    let sealed = mac::mac_of(KEY, Scope::Audit, &records);
    h.snap.audit = Some(json!({ "version": 1, "records": records, "mac": sealed }));
    h.inbound(dom_list("d5"));
    let kinds: Vec<String> = h.audit().into_iter().map(|a| a.1).collect();
    assert_eq!(kinds, vec!["tamper".to_string(), "deny".to_string()]);
}

#[test]
fn tampered_grants_are_none_and_raise_the_alert() {
    let mut h = Harness::new("chrome");
    h.snap.peer_grants = Some(
        json!({ "version": 2, "peers": { PEER: { "dom": true, "capture": false } }, "mac": "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA" }),
    );
    h.inbound(dom_list("d4"));
    assert!(h.runs.is_empty());
    assert_eq!(
        h.snap.grant_alert.as_ref().map(|a| a["scopes"].clone()),
        Some(json!(["peer"]))
    );
}

#[test]
fn peer_grant_command_needs_approval_and_changes_only_named_kinds() {
    let snap = base_snapshot(Some(START + 60_000));
    let (result, effects) = peer_grant_command(&snap, PEER, "allow", "dom", START);
    assert_eq!(
        result,
        json!({ "status": "done", "dom": true, "capture": false })
    );
    let mut snap = snap;
    for effect in effects {
        if let Effect::Store { slot, value } = effect {
            match slot {
                Slot::PeerGrants => snap.peer_grants = value,
                Slot::Audit => snap.audit = value,
                _ => {}
            }
        }
    }
    let (out, _) = view(&snap, START);
    assert_eq!(
        out["peerGrants"],
        json!({ PEER: { "dom": true, "capture": false } })
    );
    assert_eq!(out["audit"]["records"][0]["verdict"], "grant");

    let (result, _) = peer_grant_command(&snap, PEER, "deny", "all", START);
    assert_eq!(
        result,
        json!({ "status": "done", "dom": false, "capture": false })
    );

    let no_approval = base_snapshot(None);
    let (blocked, _) = peer_grant_command(&no_approval, PEER, "allow", "capture", START);
    assert_eq!(
        blocked,
        json!({ "status": "blocked", "reason": "approval_required" })
    );
    let mut locked = base_snapshot(None);
    locked.unlocked = None;
    let (blocked, effects) = peer_grant_command(&locked, PEER, "allow", "all", START);
    assert_eq!(
        blocked,
        json!({ "status": "blocked", "reason": "key_locked" })
    );
    assert!(effects.is_empty(), "nothing is written while locked");
    let (invalid, _) = peer_grant_command(&snap, "", "allow", "all", START);
    assert_eq!(invalid, json!({ "status": "invalid" }));
}

#[test]
fn window_revoke_while_locked_clears_the_slot() {
    let mut snap = base_snapshot(None);
    snap.unlocked = None;
    assert_eq!(
        window_grant_revoke(&snap, PEER, START),
        vec![Effect::Store {
            slot: Slot::WindowGrants,
            value: None
        }]
    );
}

#[test]
fn rekey_moves_every_protected_slot_to_the_new_key() {
    let mut h = Harness::new("chrome");
    h.inbound(open_tabs("o8", json!({})));
    let id = h.hold_id(0);
    h.approve(&id, Some("browser_session"));
    let effects = rekey(&h.snap, KEY, NEXT_KEY, h.now);
    let slots: Vec<Slot> = effects
        .iter()
        .filter_map(|e| match e {
            Effect::Store {
                slot,
                value: Some(_),
            } => Some(*slot),
            _ => None,
        })
        .collect();
    assert_eq!(slots, vec![Slot::WindowGrants, Slot::Audit, Slot::Roster]);
    for effect in effects {
        if let Effect::Store {
            slot: Slot::Roster,
            value: Some(doc),
        } = effect
        {
            let kinds = json!({ PEER: "browser" });
            assert!(mac::verify(NEXT_KEY, Scope::Roster, &kinds, doc.get("mac")));
        }
    }
}

#[test]
fn view_reports_vault_state_and_effective_sender_kinds() {
    let mut snap = base_snapshot(None);
    snap.roster = Some(sealed_roster("brave"));
    let (out, _) = view(&snap, START);
    assert_eq!(out["vault"]["status"]["kind"], "unlocked");
    assert_eq!(out["roster"]["verified"], true);
    assert_eq!(out["roster"]["members"][0]["senderKind"], "browser");
    snap.unlocked = None;
    let (locked, _) = view(&snap, START);
    assert_eq!(locked["vault"]["status"]["kind"], "locked");
    assert_eq!(locked["roster"]["members"][0]["senderKind"], "unknown");
    assert_eq!(locked["audit"]["status"], "locked");
}

fn self_device() -> Value {
    json!({ "deviceId": SELF, "displayName": "Desk", "browser": "chrome" })
}

fn announce(device_id: &str, browser: &str) -> Value {
    json!({
        "deviceId": device_id, "displayName": "Laptop", "browser": browser,
        "familyId": "claimed-family", "updatedAt": "", "endpointHint": null
    })
}

/// EN: Run one upsert and return the stored roster document.
fn upsert_stored(snap: &Snapshot, member: &Value) -> Value {
    let (status, effects) = roster_upsert(snap, &self_device(), member, START);
    assert_eq!(status, UpsertStatus::Done);
    match effects.as_slice() {
        [Effect::Store {
            slot: Slot::Roster,
            value: Some(doc),
        }] => doc.clone(),
        other => panic!("expected one roster store: {other:?}"),
    }
}

fn browser_of(doc: &Value, device_id: &str) -> Value {
    doc["members"]
        .as_array()
        .expect("members")
        .iter()
        .find(|m| m["deviceId"] == device_id)
        .map(|m| m["browser"].clone())
        .unwrap_or(Value::Null)
}

#[test]
fn upsert_keeps_a_verified_kind_when_a_mesh_announce_says_unknown() {
    let mut snap = base_snapshot(None);
    snap.roster = Some(sealed_roster("chrome"));
    let doc = upsert_stored(&snap, &announce(PEER, "unknown"));
    assert_eq!(browser_of(&doc, PEER), "chrome");
    assert_eq!(browser_of(&doc, SELF), "chrome");
    assert_eq!(doc["familyId"], FAMILY, "the unlocked vault's Family wins");
    let kinds = json!({ PEER: "browser", SELF: "browser" });
    assert!(mac::verify(KEY, Scope::Roster, &kinds, doc.get("mac")));

    snap.roster = Some(doc);
    let (out, _) = view(&snap, START);
    assert_eq!(out["roster"]["verified"], true);
}

#[test]
fn upsert_never_launders_kinds_from_an_unverified_roster() {
    let mut snap = base_snapshot(None);
    let mut forged = sealed_roster("cli");
    forged["members"][0]["browser"] = json!("chrome");
    snap.roster = Some(forged);
    let doc = upsert_stored(&snap, &announce(PEER, "unknown"));
    assert_eq!(browser_of(&doc, PEER), "unknown");

    let mut unsealed = roster_doc("firefox");
    unsealed["members"]
        .as_array_mut()
        .expect("members")
        .push(json!({ "deviceId": "peer-b", "displayName": "Tablet", "browser": "brave", "familyId": FAMILY, "updatedAt": "", "endpointHint": null }));
    snap.roster = Some(unsealed);
    let doc = upsert_stored(&snap, &announce(PEER, "unknown"));
    assert_eq!(browser_of(&doc, PEER), "unknown");
    assert_eq!(
        browser_of(&doc, "peer-b"),
        "unknown",
        "unverified members stay listed, without their kind"
    );
}

#[test]
fn upsert_while_locked_stores_an_unsealed_roster_of_unknowns() {
    let mut snap = base_snapshot(None);
    snap.roster = Some(sealed_roster("chrome"));
    snap.unlocked = None;
    let doc = upsert_stored(&snap, &announce("peer-b", "unknown"));
    assert!(doc.get("mac").is_none());
    assert_eq!(doc["familyId"], "claimed-family");
    assert_eq!(
        doc["members"].as_array().map(Vec::len),
        Some(2),
        "another Family's roster is not carried over"
    );
}

#[test]
fn upsert_rejects_malformed_input_and_a_full_roster() {
    let snap = base_snapshot(None);
    for bad in [
        announce("", "unknown"),
        json!({ "displayName": "no id", "browser": "chrome" }),
        json!("peer-a"),
    ] {
        let (status, effects) = roster_upsert(&snap, &self_device(), &bad, START);
        assert_eq!(status, UpsertStatus::Invalid);
        assert!(effects.is_empty());
    }

    let members: Vec<Value> = (0..256)
        .map(|i| json!({ "deviceId": format!("p{i:03}"), "displayName": "", "browser": "unknown", "familyId": FAMILY, "updatedAt": "", "endpointHint": null }))
        .collect();
    let mut full = base_snapshot(None);
    full.roster =
        Some(json!({ "version": 1, "familyId": FAMILY, "updatedAt": "", "members": members }));
    let (status, effects) = roster_upsert(
        &full,
        &self_device(),
        &announce("new-peer", "unknown"),
        START,
    );
    assert_eq!(status, UpsertStatus::Full);
    assert!(effects.is_empty());
}

fn upsert_and_reload(snap: &mut Snapshot, member: &Value) -> Value {
    let doc = upsert_stored(snap, member);
    snap.roster = Some(doc.clone());
    doc
}

fn name_of(doc: &Value, device_id: &str) -> Value {
    doc["members"]
        .as_array()
        .expect("members")
        .iter()
        .find(|m| m["deviceId"] == device_id)
        .map(|m| m["displayName"].clone())
        .unwrap_or(Value::Null)
}

#[test]
fn a_peer_announce_records_the_declared_kind_and_name() {
    let mut snap = base_snapshot(None);
    let doc = upsert_and_reload(
        &mut snap,
        &json!({ "deviceId": PEER, "displayName": "  Living room  ", "browser": "brave" }),
    );
    assert_eq!(browser_of(&doc, PEER), "brave");
    assert_eq!(name_of(&doc, PEER), "Living room");
    let (out, _) = view(&snap, START);
    assert_eq!(out["roster"]["verified"], true);
    let peer_kind = out["roster"]["members"]
        .as_array()
        .expect("members")
        .iter()
        .find(|m| m["deviceId"] == PEER)
        .map(|m| m["senderKind"].clone());
    assert_eq!(peer_kind, Some(json!("browser")));

    let doc = upsert_and_reload(&mut snap, &json!({ "deviceId": PEER }));
    assert_eq!(
        browser_of(&doc, PEER),
        "brave",
        "a mesh introduction keeps the kind"
    );
    assert_eq!(name_of(&doc, PEER), "Living room", "and the name");

    let doc = upsert_and_reload(
        &mut snap,
        &json!({ "deviceId": PEER, "displayName": "Study", "browser": "edge-future" }),
    );
    assert_eq!(
        browser_of(&doc, PEER),
        "brave",
        "an unrecognised kind is not recorded"
    );
    assert_eq!(name_of(&doc, PEER), "Study", "a rename replaces the name");

    let doc = upsert_and_reload(
        &mut snap,
        &json!({ "deviceId": "peer-new", "displayName": "" }),
    );
    assert_eq!(name_of(&doc, "peer-new"), "peer-new");
    assert_eq!(browser_of(&doc, "peer-new"), "unknown");
}

#[test]
fn upsert_of_this_device_uses_its_own_identity() {
    let snap = base_snapshot(None);
    let doc = upsert_stored(&snap, &announce(SELF, "unknown"));
    assert_eq!(doc["members"].as_array().map(Vec::len), Some(1));
    assert_eq!(browser_of(&doc, SELF), "chrome");
    assert_eq!(doc["members"][0]["displayName"], "Desk");
    assert_eq!(doc["updatedAt"], "2023-11-14T22:13:20.000Z");
}

#[test]
fn idempotency_busy_reply_matches_the_request_type_and_rejects_junk() {
    use crate::json_api::idempotency_busy_reply_json;
    let request = json!({ "type": "nav_control", "id": "req-1", "from": PEER, "tabId": 3, "op": { "kind": "apply_typing", "text": "x" }, "idempotencyKey": "k1" });
    let raw = idempotency_busy_reply_json(&request.to_string(), SELF, "rep-1");
    let reply: Value = serde_json::from_str(&raw).expect("reply json");
    assert_eq!(reply["type"], "nav_control_result");
    assert_eq!(reply["id"], "rep-1");
    assert_eq!(reply["replyTo"], "req-1");
    assert_eq!(reply["from"], SELF);
    assert_eq!(reply["ok"], false);
    assert_eq!(reply["detail"], "busy");

    let open = open_tabs("o-busy", json!({}));
    let raw = idempotency_busy_reply_json(&open.to_string(), SELF, "rep-2");
    let reply: Value = serde_json::from_str(&raw).expect("reply json");
    assert_eq!(reply["type"], "open_tabs_result");
    assert_eq!(reply["openedUrls"], json!([]));

    assert_eq!(idempotency_busy_reply_json("not json", SELF, "r"), "null");
    let ping = json!({ "type": "ping", "id": "p", "from": PEER, "at": 1 });
    assert_eq!(
        idempotency_busy_reply_json(&ping.to_string(), SELF, "r"),
        "null"
    );
    let no_from = json!({ "type": "open_tabs", "id": "x", "from": "" });
    assert_eq!(
        idempotency_busy_reply_json(&no_from.to_string(), SELF, "r"),
        "null"
    );
    assert_eq!(
        idempotency_busy_reply_json(&open.to_string(), "", "r"),
        "null"
    );
    assert_eq!(
        idempotency_busy_reply_json(&open.to_string(), SELF, "a\nb"),
        "null"
    );
}

/// EN: Property tests (todo §39.B1): random event sequences against the invariants of the gate.
/// JA: プロパティテスト（todo §39.B1）。ランダムな出来事の列に対して gate の不変条件を確かめる。
mod properties {
    use std::collections::HashSet;

    use proptest::prelude::*;

    use super::{open_tabs, Harness, PEER};
    use crate::gate::{GateEvent, GateState};

    const OTHER_PEER: &str = "peer-b";

    #[derive(Debug, Clone)]
    enum Op {
        Inbound { id: u8, other_sender: bool },
        Approve { pick: usize, right_code: bool },
        Deny { pick: usize },
        Engage { pick: usize },
        Release { pick: usize },
        Tick,
        Advance { ms: i64 },
    }

    fn op_strategy() -> impl Strategy<Value = Op> {
        prop_oneof![
            4 => (0u8..12, any::<bool>()).prop_map(|(id, other_sender)| Op::Inbound { id, other_sender }),
            3 => (0usize..8, any::<bool>()).prop_map(|(pick, right_code)| Op::Approve { pick, right_code }),
            1 => (0usize..8).prop_map(|pick| Op::Deny { pick }),
            1 => (0usize..8).prop_map(|pick| Op::Engage { pick }),
            1 => (0usize..8).prop_map(|pick| Op::Release { pick }),
            1 => Just(Op::Tick),
            2 => (1i64..400_000).prop_map(|ms| Op::Advance { ms }),
        ]
    }

    fn picked_hold(h: &Harness, pick: usize) -> Option<(String, String)> {
        if h.holds.is_empty() {
            return None;
        }
        let hold = &h.holds[pick % h.holds.len()];
        let id = hold["holdId"].as_str()?.to_string();
        let code = hold["confirmCode"].as_str()?.to_string();
        Some((id, code))
    }

    fn wrong_code(code: &str) -> String {
        if code == "AAAA" {
            "CCCC".to_string()
        } else {
            "AAAA".to_string()
        }
    }

    fn check_invariants(h: &Harness) -> Result<(), TestCaseError> {
        let mut seen = HashSet::new();
        for hold in &h.holds {
            let id = hold["holdId"].as_str().unwrap_or("").to_string();
            prop_assert!(!id.is_empty(), "every shown hold has an id");
            prop_assert!(seen.insert(id), "hold ids are unique");
        }
        for record in &h.state.held {
            prop_assert!(
                h.state
                    .queue
                    .entries
                    .iter()
                    .any(|entry| entry.hold_id == record.hold_id),
                "every held record has a queue entry"
            );
        }
        let encoded =
            serde_json::to_string(&h.state).map_err(|e| TestCaseError::fail(e.to_string()))?;
        let decoded: GateState =
            serde_json::from_str(&encoded).map_err(|e| TestCaseError::fail(e.to_string()))?;
        prop_assert_eq!(&decoded, &h.state, "the state survives a JSON round-trip");
        Ok(())
    }

    proptest! {
        #![proptest_config(ProptestConfig::with_cases(256))]

        #[test]
        fn only_an_accepted_approval_with_the_shown_code_runs_a_command(
            ops in proptest::collection::vec(op_strategy(), 1..60)
        ) {
            let mut h = Harness::new("cli");
            let mut accepted_approvals = 0usize;
            for op in ops {
                let runs_before = h.runs.len();
                match op {
                    Op::Inbound { id, other_sender } => {
                        let mut command = open_tabs(&format!("m{id}"), serde_json::json!({}));
                        if other_sender {
                            command["from"] = serde_json::json!(OTHER_PEER);
                        } else {
                            command["from"] = serde_json::json!(PEER);
                        }
                        h.inbound(command);
                        prop_assert_eq!(h.runs.len(), runs_before, "an inbound change never runs unapproved");
                    }
                    Op::Approve { pick, right_code } => {
                        let Some((hold_id, code)) = picked_hold(&h, pick) else {
                            continue;
                        };
                        let typed = if right_code { code } else { wrong_code(&code) };
                        let accepted = h.approve_with_code(&hold_id, None, &typed);
                        if accepted == Some(true) {
                            prop_assert!(right_code, "a wrong code is never accepted");
                            accepted_approvals += 1;
                            prop_assert_eq!(h.runs.len(), runs_before + 1, "an approval runs exactly one command");
                            prop_assert!(
                                h.holds.iter().all(|hold| hold["holdId"] != hold_id.as_str()),
                                "an approved hold leaves the queue"
                            );
                        } else {
                            prop_assert_eq!(h.runs.len(), runs_before, "a refused approval runs nothing");
                        }
                    }
                    Op::Deny { pick } => {
                        let Some((hold_id, _)) = picked_hold(&h, pick) else {
                            continue;
                        };
                        h.deny(&hold_id);
                        prop_assert_eq!(h.runs.len(), runs_before, "a refusal never runs");
                    }
                    Op::Engage { pick } => {
                        if let Some((hold_id, _)) = picked_hold(&h, pick) {
                            h.send(GateEvent::Engage { hold_id });
                        }
                        prop_assert_eq!(h.runs.len(), runs_before);
                    }
                    Op::Release { pick } => {
                        if let Some((hold_id, _)) = picked_hold(&h, pick) {
                            h.send(GateEvent::Release { hold_id });
                        }
                        prop_assert_eq!(h.runs.len(), runs_before);
                    }
                    Op::Tick => {
                        h.send(GateEvent::Tick);
                        prop_assert_eq!(h.runs.len(), runs_before, "expiry never runs");
                    }
                    Op::Advance { ms } => {
                        h.now += ms;
                    }
                }
                check_invariants(&h)?;
            }
            prop_assert_eq!(h.runs.len(), accepted_approvals);
        }

        #[test]
        fn a_tick_after_every_deadline_clears_all_holds(
            count in 1u8..5,
            engaged in any::<bool>()
        ) {
            let mut h = Harness::new("cli");
            for id in 0..count {
                let command = open_tabs(&format!("t{id}"), serde_json::json!({ "waitExtends": true }));
                h.inbound(command);
            }
            prop_assert_eq!(h.holds.len(), usize::from(count));
            if engaged {
                let hold_id = h.hold_id(0);
                h.send(GateEvent::Engage { hold_id });
            }
            let far = bmxt_security::SECURITY_HOLD_TTL_MS as i64
                + bmxt_security::SECURITY_HOLD_PAUSE_MAX_MS as i64
                + 1_000;
            h.now += far;
            h.send(GateEvent::Tick);
            prop_assert!(h.holds.is_empty(), "no hold outlives its deadline plus the pause budget");
            prop_assert!(h.state.held.is_empty());
            prop_assert!(h.runs.is_empty());
        }
    }
}

#[cfg(test)]
mod prompt_session_tests {
    use pretty_assertions::assert_eq;

    use super::*;
    use crate::activity;

    const SESSION: Option<&str> = Some("prompt_session");

    fn close_tabs(id: &str) -> Value {
        json!({ "type": "tabs_ops", "id": id, "from": PEER, "op": { "kind": "close_tabs", "tabIds": [1] } })
    }

    fn granted() -> Harness {
        let mut h = Harness::new("cli");
        h.inbound(open_tabs("s1", json!({})));
        let id = h.hold_id(0);
        assert_eq!(h.approve(&id, SESSION), Some(true));
        assert!(h.watch);
        h
    }

    fn logged(h: &Harness) -> Vec<String> {
        h.logs
            .iter()
            .map(|l| l["key"].as_str().unwrap_or("").to_string())
            .collect()
    }

    fn revoke() -> GateEvent {
        GateEvent::SessionRevoke {
            device_id: PEER.to_string(),
        }
    }

    fn gone() -> GateEvent {
        GateEvent::PeerGone {
            device_id: PEER.to_string(),
        }
    }

    #[test]
    fn a_granted_peer_passes_until_revoked() {
        let mut h = Harness::new("cli");
        h.inbound(open_tabs("s1", json!({})));
        assert_eq!(h.holds[0]["offersPromptSession"], true);
        assert!(!h.watch);
        let code = h.holds[0]["confirmCode"]
            .as_str()
            .expect("code")
            .to_string();
        let id = h.hold_id(0);
        assert_eq!(h.approve(&id, SESSION), Some(true));
        assert_eq!(
            h.sessions,
            vec![json!({ "deviceId": PEER, "displayName": "Laptop" })]
        );
        assert!(h.watch);
        assert!(h.snap.window_grants.is_none(), "kept in gate state only");

        h.now += 3_600_000;
        h.inbound(open_tabs("s2", json!({})));
        assert_eq!(h.runs.len(), 2, "outlives the approval session");

        h.inbound(open_tabs("s3", json!({ "from": "peer-b" })));
        assert_eq!(h.holds.len(), 1, "other peers are still held");
        let other = h.hold_id(0);
        h.deny(&other);

        h.send(revoke());
        assert!(!h.watch);
        h.inbound(open_tabs("s4", json!({})));
        assert_eq!(h.runs.len(), 2);
        assert_eq!(h.holds.len(), 1);

        let audit = h.audit();
        assert!(audit.contains(&(
            "open_tabs".into(),
            "approve".into(),
            json!("grant:prompt_session")
        )));
        assert!(audit.contains(&("open_tabs".into(), "allow".into(), json!("prompt_session"))));
        assert!(audit.contains(&(
            "prompt_session".into(),
            "revoke".into(),
            json!("prompt_session:revoked")
        )));
        let keys = logged(&h);
        assert_eq!(keys[0], activity::LOG_HELD);
        for key in [
            activity::LOG_SESSION_STARTED,
            activity::LOG_APPROVED,
            activity::LOG_AUTO_PASSED,
            activity::LOG_DENIED,
            activity::LOG_SESSION_REVOKED,
        ] {
            assert!(keys.iter().any(|k| k == key), "{key}");
        }
        for line in &h.logs {
            let text = line.to_string();
            assert!(!text.contains(&format!("\"{code}")) && !text.contains(&format!(" {code}")));
        }
    }

    #[test]
    fn disconnect_and_lock_end_the_grant() {
        let mut h = granted();
        h.send(gone());
        assert!(!h.watch);
        assert!(h
            .audit()
            .iter()
            .any(|(_, _, r)| r == &json!("prompt_session:disconnected")));
        assert_eq!(
            logged(&h).last().map(String::as_str),
            Some(activity::LOG_SESSION_DISCONNECTED)
        );

        let mut h = granted();
        h.send(GateEvent::VaultChanged);
        assert!(h.watch, "still unlocked");
        h.snap.unlocked = None;
        h.send(GateEvent::VaultChanged);
        assert!(!h.watch);
        assert_eq!(
            logged(&h).last().map(String::as_str),
            Some(activity::LOG_SESSION_LOCKED)
        );
        h.snap.unlocked = Some(unlocked(None));
        h.inbound(open_tabs("s2", json!({})));
        assert_eq!(h.holds.len(), 1, "unlocking does not bring it back");
    }

    #[test]
    fn destructive_ops_browsers_and_stale_holds_never_get_it() {
        let mut h = granted();
        h.inbound(close_tabs("c1"));
        assert_eq!(h.holds.len(), 1);
        assert_eq!(h.holds[0]["offersPromptSession"], false);

        let mut h = Harness::new("cli");
        h.inbound(close_tabs("c2"));
        let id = h.hold_id(0);
        assert_eq!(h.approve(&id, SESSION), Some(true));
        assert!(!h.watch);

        let mut h = Harness::new("chrome");
        h.inbound(open_tabs("b1", json!({})));
        assert_eq!(h.holds[0]["offersPromptSession"], false);
        let id = h.hold_id(0);
        assert_eq!(h.approve(&id, SESSION), Some(true));
        assert!(!h.watch);

        let mut h = Harness::new("chrome");
        h.snap.unlocked = None;
        h.inbound(open_tabs("b2", json!({})));
        h.snap.unlocked = Some(unlocked(Some(START + 600_000)));
        h.send(GateEvent::VaultChanged);
        assert_eq!(h.holds[0]["offersPromptSession"], false);

        let mut h = Harness::new("cli");
        h.inbound(open_tabs("d1", json!({})));
        h.send(gone());
        assert_eq!(h.holds[0]["offersPromptSession"], false);
        let id = h.hold_id(0);
        assert_eq!(h.approve(&id, SESSION), Some(true));
        assert!(!h.watch);
    }

    #[test]
    fn granting_needs_the_code_and_an_approval_session() {
        let mut h = Harness::new("cli");
        h.inbound(open_tabs("n1", json!({})));
        let id = h.hold_id(0);
        assert_eq!(h.approve_with_code(&id, SESSION, ""), Some(false));
        h.snap.unlocked = Some(unlocked(None));
        assert_eq!(h.approve(&id, SESSION), Some(false));
        assert!(!h.watch);
        assert_eq!(h.holds.len(), 1);
    }

    #[test]
    fn quiet_events_and_replies_need_no_storage() {
        let mut state = GateState::default();
        for event in [gone(), revoke(), GateEvent::VaultChanged] {
            assert!(step(&mut state, event, None, None, START)
                .effects
                .is_empty());
        }
        let reply = json!({ "type": "open_tabs_result", "id": "r1", "from": SELF, "ok": true });
        let out = step(
            &mut state,
            GateEvent::Replied {
                to: PEER.to_string(),
                command: reply,
            },
            None,
            None,
            START,
        );
        assert!(matches!(out.effects.as_slice(), [Effect::Log { .. }]));
    }
}

mod log_levels {
    use super::*;
    use crate::activity;
    use pretty_assertions::assert_eq;

    fn reply(h: &mut Harness, kind: &str, to: &str) -> Value {
        let command = json!({ "type": kind, "id": "r", "replyTo": to, "from": SELF, "ok": true });
        h.send(GateEvent::Replied {
            to: PEER.to_string(),
            command,
        });
        let last = h.logs.last().expect("log").clone();
        assert_eq!(last["key"], activity::LOG_RESULT_OK);
        last["level"].clone()
    }

    #[test]
    fn replies_inherit_the_level_of_their_request() {
        let mut h = Harness::new("cli");
        h.inbound(json!({ "type": "ping", "id": "p1", "from": PEER, "at": 1 }));
        assert_eq!(h.logs.last().expect("log")["level"], "trace");
        assert_eq!(reply(&mut h, "ack", "p1"), "trace");
        assert!(h.state.running_logs.is_empty());
        assert_eq!(reply(&mut h, "ack", "p1"), "info", "no matching request");

        h.inbound(json!({ "type": "tabs_list", "id": "t1", "from": PEER }));
        assert_eq!(reply(&mut h, "tabs_list_result", "t1"), "debug");

        h.inbound(open_tabs("o1", json!({})));
        assert!(h.state.running_logs.is_empty(), "held requests do not run");
        let id = h.hold_id(0);
        assert_eq!(h.approve(&id, None), Some(true));
        assert_eq!(reply(&mut h, "open_tabs_result", "o1"), "info");

        h.inbound(json!({ "type": "ping", "id": "p2", "from": PEER, "at": 1 }));
        h.send(GateEvent::PeerGone {
            device_id: PEER.to_string(),
        });
        assert!(h.state.running_logs.is_empty());
    }
}
