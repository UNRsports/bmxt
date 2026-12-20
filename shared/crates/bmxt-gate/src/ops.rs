//! EN: Read view and local changes outside the inbound state machine: `sync -allow` / `-deny`,
//!     revoking a window grant, sealing the roster, and re-MAC after a password change.
//! JA: 受信の状態機械の外の読み取りと変更。`sync -allow` / `-deny` · 期限付き許可の取り消し ·
//!     名簿の封印 · パスワード変更後の MAC の付け直し。

use std::collections::BTreeMap;

use serde_json::{json, Map, Value};

use bmxt_security::{authorize, ApprovalState, AuditVerdict, AuthorizeVerdict, GateAction};

use crate::audit_log::{audit_doc, AuditWriter};
use crate::effect::{Effect, Slot};
use crate::mac::{self, Scope};
use crate::snapshot::{
    is_grantable_device_id, load_audit, normalize_peer_grants, normalize_window_grants,
    peer_grants_value, roster_kinds_value, roster_members, sender_kind_token, stored_parts,
    tamper_record, window_grants_value, AuditLoad, Context, PeerFlags, Snapshot, Stored,
    PEER_GRANTS_DOC_VERSION, WINDOW_GRANTS_DOC_VERSION,
};

fn alert_effects(ctx: &Context) -> Vec<Effect> {
    match ctx.alert_update() {
        Some(alert) => vec![Effect::Store {
            slot: Slot::GrantAlert,
            value: Some(alert),
        }],
        None => Vec::new(),
    }
}

/**
 * EN: Everything the host may display: vault state, verified grants, roster (with the sender
 *     kind BMXt-gate will use), audit log, the grant alert and the remote-nav switch.
 * JA: ホストが表示してよい内容。金庫の状態 · 検証済みの許可 · 名簿（BMXt-gate が使う送り主の種類つき）·
 *     監査記録 · 許可の警告 · remote-nav の設定。
 */
pub fn view(snapshot: &Snapshot, now_ms: i64) -> (Value, Vec<Effect>) {
    let ctx = Context::derive(snapshot, now_ms);
    let members: Vec<Value> = ctx
        .roster
        .members
        .iter()
        .map(|(id, m)| {
            json!({
                "deviceId": id,
                "displayName": m.display_name,
                "senderKind": sender_kind_token(ctx.roster.sender_kind(id)),
            })
        })
        .collect();
    let audit = match &ctx.audit {
        AuditLoad::Ok(records) => json!({ "status": "ok", "records": records }),
        AuditLoad::Locked => json!({ "status": "locked" }),
        AuditLoad::Tampered => json!({ "status": "tampered" }),
    };
    let alert = match &ctx.alert {
        Some(a) => json!({ "scopes": a.scopes, "detectedAtMs": a.detected_at_ms }),
        None => Value::Null,
    };
    let out = json!({
        "vault": ctx.vault,
        "peerGrants": peer_grants_value(&ctx.peer_grants),
        "windowGrants": window_grants_value(&ctx.window_grants),
        "roster": { "verified": ctx.roster.verified, "members": members },
        "audit": audit,
        "grantAlert": alert,
        "remoteNavAccept": ctx.remote_nav_accept,
    });
    (out, alert_effects(&ctx))
}

fn peer_doc(key: &str, grants: &BTreeMap<String, PeerFlags>) -> Option<Value> {
    let map = peer_grants_value(grants);
    let mac = mac::mac_of(key, Scope::Peer, &map)?;
    Some(json!({ "version": PEER_GRANTS_DOC_VERSION, "peers": map, "mac": mac }))
}

fn window_doc(key: &str, grants: &BTreeMap<String, Option<i64>>) -> Option<Value> {
    let map = window_grants_value(grants);
    let mac = mac::mac_of(key, Scope::Window, &map)?;
    Some(json!({ "v": WINDOW_GRANTS_DOC_VERSION, "grants": map, "mac": mac }))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PeerGrantKinds {
    Dom,
    Capture,
    All,
}

impl PeerGrantKinds {
    pub fn from_token(token: &str) -> Option<Self> {
        match token {
            "dom" => Some(Self::Dom),
            "capture" => Some(Self::Capture),
            "all" => Some(Self::All),
            _ => None,
        }
    }

    fn token(self) -> &'static str {
        match self {
            Self::Dom => "dom",
            Self::Capture => "capture",
            Self::All => "all",
        }
    }
}

/**
 * EN: `sync -allow` / `sync -deny` typed on this browser. Authorization (key open + approval for
 *     allow), the change itself (only the named kinds change) and the audit record are decided
 *     here. Result: `done` with the new flags, `invalid`, `blocked` with a reason, or `locked`.
 * JA: このブラウザで入力された `sync -allow` / `sync -deny`。認可（allow は鍵と承認が必要）· 変更
 *     （指定した種類だけ変わる）· 監査記録をここで決める。
 */
pub fn peer_grant_command(
    snapshot: &Snapshot,
    device_id: &str,
    action: &str,
    kinds: &str,
    now_ms: i64,
) -> (Value, Vec<Effect>) {
    let id = device_id.trim();
    let allow = match action {
        "allow" => true,
        "deny" => false,
        _ => return (json!({ "status": "invalid" }), Vec::new()),
    };
    let Some(kinds) = PeerGrantKinds::from_token(kinds) else {
        return (json!({ "status": "invalid" }), Vec::new());
    };
    if !is_grantable_device_id(id) {
        return (json!({ "status": "invalid" }), Vec::new());
    }
    let ctx = Context::derive(snapshot, now_ms);
    let mut effects = alert_effects(&ctx);
    let mut audit = AuditWriter::new(&ctx);
    let gate_action = if allow {
        GateAction::PeerAllow
    } else {
        GateAction::PeerDeny
    };
    let state = ApprovalState {
        key_open: ctx.grants_key().is_some(),
        approval_expires_at_ms: ctx.approval_expires_at_ms(),
    };
    if let AuthorizeVerdict::Deny(reason) = authorize(gate_action, state, now_ms) {
        audit.record(
            id,
            gate_action.token(),
            AuditVerdict::Blocked,
            Some(reason.token()),
        );
        audit.finish(&mut effects);
        return (
            json!({ "status": "blocked", "reason": reason.token() }),
            effects,
        );
    }
    let Some(key) = ctx.grants_key().map(str::to_string) else {
        return (json!({ "status": "locked" }), effects);
    };
    let mut grants = ctx.peer_grants.clone();
    let prev = grants.get(id).copied().unwrap_or(PeerFlags {
        dom: false,
        capture: false,
    });
    let next = PeerFlags {
        dom: if matches!(kinds, PeerGrantKinds::Dom | PeerGrantKinds::All) {
            allow
        } else {
            prev.dom
        },
        capture: if matches!(kinds, PeerGrantKinds::Capture | PeerGrantKinds::All) {
            allow
        } else {
            prev.capture
        },
    };
    if next.dom || next.capture {
        grants.insert(id.to_string(), next);
    } else {
        grants.remove(id);
    }
    let Some(doc) = peer_doc(&key, &grants) else {
        return (json!({ "status": "locked" }), effects);
    };
    effects.push(Effect::Store {
        slot: Slot::PeerGrants,
        value: Some(doc),
    });
    let verdict = if allow {
        AuditVerdict::Grant
    } else {
        AuditVerdict::Revoke
    };
    audit.record(id, gate_action.token(), verdict, Some(kinds.token()));
    audit.finish(&mut effects);
    (
        json!({ "status": "done", "dom": next.dom, "capture": next.capture }),
        effects,
    )
}

/**
 * EN: Revoke one window grant. While locked every grant is already inactive; the stored map is
 *     then removed so it cannot come back after unlock.
 * JA: 期限付き許可を 1 件取り消す。ロック中はどれも無効のため、保存分を消して解錠後に戻らないようにする。
 */
pub fn window_grant_revoke(snapshot: &Snapshot, device_id: &str, now_ms: i64) -> Vec<Effect> {
    let ctx = Context::derive(snapshot, now_ms);
    let mut effects = alert_effects(&ctx);
    let Some(key) = ctx.grants_key().map(str::to_string) else {
        effects.push(Effect::Store {
            slot: Slot::WindowGrants,
            value: None,
        });
        return effects;
    };
    let mut grants = ctx.window_grants.clone();
    if grants.remove(device_id).is_none() {
        return effects;
    }
    if let Some(doc) = window_doc(&key, &grants) {
        effects.push(Effect::Store {
            slot: Slot::WindowGrants,
            value: Some(doc),
        });
    }
    effects
}

fn strip_mac(doc: &Value) -> Option<Map<String, Value>> {
    let mut obj = doc.as_object()?.clone();
    obj.remove("mac");
    Some(obj)
}

/**
 * EN: Seal a roster document the host is about to store. With the key open the sender kinds get
 *     a MAC; while locked (or for a malformed document) it is stored without one, and BMXt-gate
 *     then treats every member as `unknown` until the next seal.
 * JA: ホストが保存する名簿を封印する。鍵が開いていれば送り主の種類に MAC を付ける。ロック中
 *     （や不正な文書）では MAC なしで保存し、次に封印されるまで全員を `unknown` として扱う。
 */
pub fn roster_seal(snapshot: &Snapshot, doc: &Value, now_ms: i64) -> Vec<Effect> {
    let ctx = Context::derive(snapshot, now_ms);
    let Some(mut obj) = strip_mac(doc) else {
        return Vec::new();
    };
    let plain = Value::Object(obj.clone());
    if let (Some(key), Some(members)) = (ctx.grants_key(), roster_members(&plain)) {
        if let Some(mac) = mac::mac_of(key, Scope::Roster, &roster_kinds_value(&members)) {
            obj.insert("mac".to_string(), Value::String(mac));
        }
    }
    vec![Effect::Store {
        slot: Slot::Roster,
        value: Some(Value::Object(obj)),
    }]
}

/**
 * EN: Re-MAC every protected slot after a password change. Values that do not verify under the
 *     previous key are dropped (grants), restarted with a `tamper` record (audit), or left
 *     unsealed (roster).
 * JA: パスワード変更後に保護された保存値すべての MAC を付け直す。以前の鍵で検証できない値は、許可なら
 *     捨て、監査記録なら `tamper` から始め直し、名簿なら封印しないまま残す。
 */
pub fn rekey(snapshot: &Snapshot, previous_key: &str, next_key: &str, now_ms: i64) -> Vec<Effect> {
    let mut effects = Vec::new();

    if let Stored::Parts { map, mac } = stored_parts(
        snapshot.peer_grants.as_ref(),
        "version",
        PEER_GRANTS_DOC_VERSION,
        "peers",
    ) {
        if !map.is_empty() {
            let valid = mac::verify(previous_key, Scope::Peer, &Value::Object(map.clone()), mac);
            let grants = if valid {
                normalize_peer_grants(map)
            } else {
                BTreeMap::new()
            };
            if let Some(doc) = peer_doc(next_key, &grants) {
                effects.push(Effect::Store {
                    slot: Slot::PeerGrants,
                    value: Some(doc),
                });
            }
        }
    }

    if let Stored::Parts { map, mac } = stored_parts(
        snapshot.window_grants.as_ref(),
        "v",
        WINDOW_GRANTS_DOC_VERSION,
        "grants",
    ) {
        if !map.is_empty() {
            let valid = mac::verify(
                previous_key,
                Scope::Window,
                &Value::Object(map.clone()),
                mac,
            );
            let grants = if valid {
                normalize_window_grants(map, now_ms)
            } else {
                BTreeMap::new()
            };
            if let Some(doc) = window_doc(next_key, &grants) {
                effects.push(Effect::Store {
                    slot: Slot::WindowGrants,
                    value: Some(doc),
                });
            }
        }
    }

    let audit_records = match load_audit(snapshot.audit.as_ref(), Some(previous_key)) {
        AuditLoad::Ok(records) => records,
        AuditLoad::Tampered | AuditLoad::Locked => vec![tamper_record(now_ms)],
    };
    if !audit_records.is_empty() {
        if let Some(doc) = audit_doc(next_key, &audit_records) {
            effects.push(Effect::Store {
                slot: Slot::Audit,
                value: Some(doc),
            });
        }
    }

    if let Some(raw) = snapshot.roster.as_ref() {
        if let (Some(members), Some(mut obj)) = (roster_members(raw), strip_mac(raw)) {
            let kinds = roster_kinds_value(&members);
            if mac::verify(previous_key, Scope::Roster, &kinds, raw.get("mac")) {
                if let Some(mac) = mac::mac_of(next_key, Scope::Roster, &kinds) {
                    obj.insert("mac".to_string(), Value::String(mac));
                    effects.push(Effect::Store {
                        slot: Slot::Roster,
                        value: Some(Value::Object(obj)),
                    });
                }
            }
        }
    }

    effects
}
