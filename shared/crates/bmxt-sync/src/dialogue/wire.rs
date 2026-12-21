//! EN: The dialogue's JSON shapes, read and written by hand. Derived serde code for tagged enums
//!     costs far more WASM than these few checks (todo §38.K-4 size budget).
//! JA: 対話の JSON の形を手で読み書きする。タグ付き enum の serde 派生はこの程度の検査より
//!     WASM をずっと大きくする（todo §38.K-4 のサイズ予算）。

use std::collections::BTreeMap;

use serde_json::{Map, Value};

use super::{
    After, Ask, Call, CallResult, Echo, Effect, FileTarget, Line, Ns, OutboundKind, Outcome,
    PasswordOp, Pending, PickedFile, PickedKind, Session, SessionRole, StartMode, Step,
    SyncDialogueEvent, SyncDialogueState, SyncDialogueStep, Turn,
};

type Obj = Map<String, Value>;

fn only_keys(obj: &Obj, allowed: &[&str]) -> bool {
    obj.keys().all(|key| allowed.contains(&key.as_str()))
}

/// EN: Missing or null → `Some(None)`; a string → `Some(Some)`; anything else → None.
fn opt_string(obj: &Obj, key: &str) -> Option<Option<String>> {
    match obj.get(key) {
        None | Some(Value::Null) => Some(None),
        Some(Value::String(text)) => Some(Some(text.clone())),
        Some(_) => None,
    }
}

fn opt_bool(obj: &Obj, key: &str) -> Option<bool> {
    match obj.get(key) {
        None => Some(false),
        Some(Value::Bool(flag)) => Some(*flag),
        Some(_) => None,
    }
}

fn u32_field(value: &Value) -> Option<u32> {
    value.as_u64().and_then(|n| u32::try_from(n).ok())
}

fn string_list(obj: &Obj, key: &str) -> Option<Vec<String>> {
    let Some(value) = obj.get(key) else {
        return Some(Vec::new());
    };
    let mut out = Vec::new();
    for entry in value.as_array()? {
        out.push(entry.as_str()?.to_string());
    }
    Some(out)
}

fn str_of<'a>(obj: &'a Obj, key: &str) -> Option<&'a str> {
    obj.get(key)?.as_str()
}

fn line_from(value: &Value) -> Option<Line> {
    let obj = value.as_object()?;
    if obj.contains_key("text") {
        if !only_keys(obj, &["text"]) {
            return None;
        }
        return Some(Line::Text {
            text: str_of(obj, "text")?.to_string(),
        });
    }
    if !only_keys(obj, &["ns", "key", "params"]) {
        return None;
    }
    let ns = match str_of(obj, "ns")? {
        "cmd" => Ns::Cmd,
        "security" => Ns::Security,
        _ => return None,
    };
    let key = str_of(obj, "key")?.to_string();
    let mut params = BTreeMap::new();
    if let Some(raw) = obj.get("params") {
        for (name, entry) in raw.as_object()? {
            let value = entry.as_str()?;
            if value.chars().any(super::is_control) {
                return None;
            }
            params.insert(name.clone(), value.to_string());
        }
    }
    Some(Line::Key { ns, key, params })
}

fn step_from(raw: &str) -> Option<Step> {
    match raw {
        "idle" => Some(Step::Idle),
        "family" => Some(Step::Family),
        "invite_in" => Some(Step::InviteIn),
        "invite_out" => Some(Step::InviteOut),
        "role" => Some(Step::Role),
        "offer_out" => Some(Step::OfferOut),
        "offer_in" => Some(Step::OfferIn),
        "answer_out" => Some(Step::AnswerOut),
        _ => None,
    }
}

fn outbound_from(raw: &str) -> Option<OutboundKind> {
    match raw {
        "invite" => Some(OutboundKind::Invite),
        "offer" => Some(OutboundKind::Offer),
        "answer" => Some(OutboundKind::Answer),
        _ => None,
    }
}

fn target_from(raw: &str) -> Option<FileTarget> {
    match raw {
        "invite" => Some(FileTarget::Invite),
        "offer" => Some(FileTarget::Offer),
        "answer" => Some(FileTarget::Answer),
        _ => None,
    }
}

fn after_from(raw: &str) -> Option<After> {
    match raw {
        "create" => Some(After::Create),
        "continue" => Some(After::Continue),
        "role" => Some(After::Role),
        "connect" => Some(After::Connect),
        _ => None,
    }
}

fn pending_from(value: &Value) -> Option<Pending> {
    let obj = value.as_object()?;
    let name = str_of(obj, "for")?;
    let (pending, extra) = match name {
        "has_family" => (Pending::HasFamily, None),
        "create_invite" => (Pending::CreateInvite, None),
        "stage_invite" => (Pending::StageInvite, None),
        "create_offer" => (Pending::CreateOffer, None),
        "create_answer" => (Pending::CreateAnswer, None),
        "accept_answer" => (Pending::AcceptAnswer, None),
        "connect" => (Pending::Connect, None),
        "copy" => (Pending::Copy, None),
        "save" => (
            Pending::Save {
                kind: outbound_from(str_of(obj, "kind")?)?,
            },
            Some("kind"),
        ),
        "pick_file" => (
            Pending::PickFile {
                target: target_from(str_of(obj, "target")?)?,
            },
            Some("target"),
        ),
        "password" => (
            Pending::Password {
                then: after_from(str_of(obj, "then")?)?,
            },
            Some("then"),
        ),
        _ => return None,
    };
    let allowed: &[&str] = match extra {
        Some(key) => &[key],
        None => &[],
    };
    let ok = obj
        .keys()
        .all(|key| key == "for" || allowed.contains(&key.as_str()));
    if !ok {
        return None;
    }
    Some(pending)
}

impl SyncDialogueState {
    /// EN: The state written by [`super::sync_dialogue_step`]; unknown keys or bad values → None.
    pub fn from_value(value: &Value) -> Option<Self> {
        let obj = value.as_object()?;
        let allowed = [
            "connectDeviceId",
            "step",
            "hasFamily",
            "peerName",
            "peerDeviceId",
            "generation",
            "pending",
            "carry",
        ];
        if !only_keys(obj, &allowed) {
            return None;
        }
        let step = match obj.get("step") {
            None => Step::Idle,
            Some(raw) => step_from(raw.as_str()?)?,
        };
        let generation = match obj.get("generation") {
            None => 0,
            Some(raw) => u32_field(raw)?,
        };
        let pending = match obj.get("pending") {
            None | Some(Value::Null) => None,
            Some(raw) => Some(pending_from(raw)?),
        };
        let mut carry = Vec::new();
        if let Some(raw) = obj.get("carry") {
            for entry in raw.as_array()? {
                carry.push(line_from(entry)?);
            }
        }
        Some(SyncDialogueState {
            connect_device_id: opt_string(obj, "connectDeviceId")?,
            step,
            has_family: opt_bool(obj, "hasFamily")?,
            peer_name: opt_string(obj, "peerName")?,
            peer_device_id: opt_string(obj, "peerDeviceId")?,
            generation,
            pending,
            carry,
        })
    }
}

fn picked_from(value: &Value) -> Option<PickedFile> {
    let obj = value.as_object()?;
    if !only_keys(obj, &["kind", "text"]) {
        return None;
    }
    let kind = match str_of(obj, "kind")? {
        "text" => PickedKind::Text,
        "cancelled" => PickedKind::Cancelled,
        "unavailable" => PickedKind::Unavailable,
        "failed" => PickedKind::Failed,
        _ => return None,
    };
    Some(PickedFile {
        kind,
        text: opt_string(obj, "text")?,
    })
}

fn session_from(value: &Value) -> Option<Session> {
    let obj = value.as_object()?;
    if !only_keys(obj, &["role", "peerDeviceId", "peerDisplayName"]) {
        return None;
    }
    let role = match str_of(obj, "role")? {
        "offer" => SessionRole::Offer,
        "answer" => SessionRole::Answer,
        _ => return None,
    };
    Some(Session {
        role,
        peer_device_id: opt_string(obj, "peerDeviceId")?,
        peer_display_name: str_of(obj, "peerDisplayName")?.to_string(),
    })
}

fn call_result_from(value: &Value) -> Option<CallResult> {
    let obj = value.as_object()?;
    let allowed = [
        "ok",
        "lines",
        "hasFamily",
        "pendingPassword",
        "peerDeviceId",
        "spent",
        "alreadyConnected",
        "session",
        "file",
        "savedName",
        "immediate",
        "unavailable",
    ];
    if !only_keys(obj, &allowed) {
        return None;
    }
    let session = match obj.get("session") {
        None | Some(Value::Null) => None,
        Some(raw) => Some(session_from(raw)?),
    };
    let file = match obj.get("file") {
        None | Some(Value::Null) => None,
        Some(raw) => Some(picked_from(raw)?),
    };
    Some(CallResult {
        ok: opt_bool(obj, "ok")?,
        lines: string_list(obj, "lines")?,
        has_family: opt_bool(obj, "hasFamily")?,
        pending_password: opt_bool(obj, "pendingPassword")?,
        peer_device_id: opt_string(obj, "peerDeviceId")?,
        spent: opt_bool(obj, "spent")?,
        already_connected: opt_bool(obj, "alreadyConnected")?,
        session,
        file,
        saved_name: opt_string(obj, "savedName")?,
        immediate: opt_bool(obj, "immediate")?,
        unavailable: opt_bool(obj, "unavailable")?,
    })
}

impl SyncDialogueEvent {
    /// EN: `{ kind: start | answer | back | cancel | result | connected, ... }`; unknown keys → None.
    pub fn from_value(value: &Value) -> Option<Self> {
        let obj = value.as_object()?;
        match str_of(obj, "kind")? {
            "start" => {
                if !only_keys(obj, &["kind", "mode", "deviceId"]) {
                    return None;
                }
                let mode = match str_of(obj, "mode")? {
                    "setup" => StartMode::Setup,
                    "connect" => StartMode::Connect,
                    _ => return None,
                };
                Some(SyncDialogueEvent::Start {
                    mode,
                    device_id: opt_string(obj, "deviceId")?,
                })
            }
            "answer" => {
                if !only_keys(obj, &["kind", "value"]) {
                    return None;
                }
                Some(SyncDialogueEvent::Answer {
                    value: str_of(obj, "value")?.to_string(),
                })
            }
            "back" if only_keys(obj, &["kind"]) => Some(SyncDialogueEvent::Back),
            "cancel" if only_keys(obj, &["kind"]) => Some(SyncDialogueEvent::Cancel),
            "result" => {
                if !only_keys(obj, &["kind", "result"]) {
                    return None;
                }
                Some(SyncDialogueEvent::Result {
                    result: call_result_from(obj.get("result")?)?,
                })
            }
            "connected" => {
                if !only_keys(obj, &["kind", "generation"]) {
                    return None;
                }
                Some(SyncDialogueEvent::Connected {
                    generation: u32_field(obj.get("generation")?)?,
                })
            }
            _ => None,
        }
    }
}

// --- writing --------------------------------------------------------------------------------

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

fn opt_text(raw: &Option<String>) -> Value {
    match raw {
        Some(value) => text(value),
        None => Value::Null,
    }
}

fn lines_value(lines: &[Line]) -> Value {
    Value::Array(lines.iter().map(Line::to_value).collect())
}

impl Line {
    pub fn to_value(&self) -> Value {
        match self {
            Line::Text { text: body } => object(vec![("text", text(body))]),
            Line::Key { ns, key, params } => {
                let ns_name = match ns {
                    Ns::Cmd => "cmd",
                    Ns::Security => "security",
                };
                let mut pairs = vec![("ns", text(ns_name)), ("key", text(key))];
                if !params.is_empty() {
                    let mut map = Map::new();
                    for (name, value) in params {
                        map.insert(name.clone(), text(value));
                    }
                    pairs.push(("params", Value::Object(map)));
                }
                object(pairs)
            }
        }
    }
}

fn step_name(step: Step) -> &'static str {
    match step {
        Step::Idle => "idle",
        Step::Family => "family",
        Step::InviteIn => "invite_in",
        Step::InviteOut => "invite_out",
        Step::Role => "role",
        Step::OfferOut => "offer_out",
        Step::OfferIn => "offer_in",
        Step::AnswerOut => "answer_out",
    }
}

fn outbound_name(kind: OutboundKind) -> &'static str {
    match kind {
        OutboundKind::Invite => "invite",
        OutboundKind::Offer => "offer",
        OutboundKind::Answer => "answer",
    }
}

fn target_name(target: FileTarget) -> &'static str {
    match target {
        FileTarget::Invite => "invite",
        FileTarget::Offer => "offer",
        FileTarget::Answer => "answer",
    }
}

fn after_name(after: After) -> &'static str {
    match after {
        After::Create => "create",
        After::Continue => "continue",
        After::Role => "role",
        After::Connect => "connect",
    }
}

fn pending_value(pending: Pending) -> Value {
    match pending {
        Pending::HasFamily => object(vec![("for", text("has_family"))]),
        Pending::CreateInvite => object(vec![("for", text("create_invite"))]),
        Pending::StageInvite => object(vec![("for", text("stage_invite"))]),
        Pending::CreateOffer => object(vec![("for", text("create_offer"))]),
        Pending::CreateAnswer => object(vec![("for", text("create_answer"))]),
        Pending::AcceptAnswer => object(vec![("for", text("accept_answer"))]),
        Pending::Connect => object(vec![("for", text("connect"))]),
        Pending::Copy => object(vec![("for", text("copy"))]),
        Pending::Save { kind } => object(vec![
            ("for", text("save")),
            ("kind", text(outbound_name(kind))),
        ]),
        Pending::PickFile { target } => object(vec![
            ("for", text("pick_file")),
            ("target", text(target_name(target))),
        ]),
        Pending::Password { then } => object(vec![
            ("for", text("password")),
            ("then", text(after_name(then))),
        ]),
    }
}

impl SyncDialogueState {
    pub fn to_value(&self) -> Value {
        let pending = match self.pending {
            Some(pending) => pending_value(pending),
            None => Value::Null,
        };
        object(vec![
            ("connectDeviceId", opt_text(&self.connect_device_id)),
            ("step", text(step_name(self.step))),
            ("hasFamily", Value::Bool(self.has_family)),
            ("peerName", opt_text(&self.peer_name)),
            ("peerDeviceId", opt_text(&self.peer_device_id)),
            ("generation", Value::from(self.generation)),
            ("pending", pending),
            ("carry", lines_value(&self.carry)),
        ])
    }
}

fn ask_value(ask: &Ask) -> Value {
    let echo = match ask.echo {
        Echo::Plain => "plain",
        Echo::Code => "code",
    };
    let choices = ask
        .choices
        .iter()
        .map(|choice| {
            object(vec![
                ("key", text(choice.key)),
                ("label", choice.label.to_value()),
            ])
        })
        .collect();
    object(vec![
        ("label", ask.label.to_value()),
        ("echo", text(echo)),
        ("choices", Value::Array(choices)),
        ("canGoBack", Value::Bool(ask.can_go_back)),
    ])
}

fn turn_value(turn: &Turn) -> Value {
    let outcome = match turn.outcome {
        Outcome::Continue => "continue",
        Outcome::Done => "done",
        Outcome::Failed => "failed",
    };
    let ask = match &turn.ask {
        Some(ask) => ask_value(ask),
        None => Value::Null,
    };
    object(vec![
        ("outcome", text(outcome)),
        ("lines", lines_value(&turn.lines)),
        ("ask", ask),
    ])
}

fn call_value(call: &Call) -> Value {
    match call {
        Call::HasFamily => object(vec![("call", text("has_family"))]),
        Call::CreateInvite => object(vec![("call", text("create_invite"))]),
        Call::StageInvite { code } => {
            object(vec![("call", text("stage_invite")), ("code", text(code))])
        }
        Call::CreateOffer => object(vec![("call", text("create_offer"))]),
        Call::CreateAnswer { offer } => object(vec![
            ("call", text("create_answer")),
            ("offer", text(offer)),
        ]),
        Call::AcceptAnswer { answer } => object(vec![
            ("call", text("accept_answer")),
            ("answer", text(answer)),
        ]),
        Call::Connect { device_id } => object(vec![
            ("call", text("connect")),
            ("deviceId", text(device_id)),
        ]),
        Call::CopyOutbound => object(vec![("call", text("copy_outbound"))]),
        Call::SaveOutbound { kind } => object(vec![
            ("call", text("save_outbound")),
            ("kind", text(outbound_name(*kind))),
        ]),
        Call::PickFile => object(vec![("call", text("pick_file"))]),
        Call::Password { op, lines } => {
            let op_name = match op {
                PasswordOp::Set => "set",
                PasswordOp::Unlock => "unlock",
                PasswordOp::Join => "join",
            };
            object(vec![
                ("call", text("password")),
                ("op", text(op_name)),
                ("lines", lines_value(lines)),
            ])
        }
    }
}

fn effect_value(effect: &Effect) -> Value {
    match effect {
        Effect::SetActive { active } => object(vec![
            ("kind", text("set_active")),
            ("active", Value::Bool(*active)),
        ]),
        Effect::ClearPending => object(vec![("kind", text("clear_pending"))]),
        Effect::WatchConnected {
            peer_device_id,
            generation,
        } => object(vec![
            ("kind", text("watch_connected")),
            ("peerDeviceId", text(peer_device_id)),
            ("generation", Value::from(*generation)),
        ]),
    }
}

impl SyncDialogueStep {
    /// EN: `{ state, turn, call, effects }` for the host.
    pub fn to_value(&self) -> Value {
        let turn = match &self.turn {
            Some(turn) => turn_value(turn),
            None => Value::Null,
        };
        let call = match &self.call {
            Some(call) => call_value(call),
            None => Value::Null,
        };
        object(vec![
            ("state", self.state.to_value()),
            ("turn", turn),
            ("call", call),
            (
                "effects",
                Value::Array(self.effects.iter().map(effect_value).collect()),
            ),
        ])
    }
}
