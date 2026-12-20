//! EN: Family roster update (todo §38.K step 1). Merging a member into the stored roster decides
//!     which sender kinds survive, so it belongs to BMXt-gate: the host passes the raw snapshot,
//!     its own device identity and the member to record, then stores what this returns.
//! JA: Family 名簿の更新（todo §38.K の 1 段目）。名簿への結合はどの送り主の種類が残るかを決めるため
//!     BMXt-gate が受け持つ。ホストは生の保存値 · 自端末の情報 · 記録する端末を渡し、返された値を保存するだけ。

use serde_json::{json, Map, Value};

use crate::effect::Effect;
use crate::ops::roster_seal;
use crate::snapshot::{is_grantable_device_id, roster_members, Context, Snapshot};

const MAX_ROSTER_MEMBERS: usize = 256;
const DISPLAY_NAME_MAX_CHARS: usize = 256;
const FAMILY_ID_MAX_CHARS: usize = 128;
const ENDPOINT_HINT_MAX_CHARS: usize = 256;
const UPDATED_AT_MAX_CHARS: usize = 64;
/// EN: Browser kinds a roster member may carry (`unknown` = not known to this browser).
const MEMBER_BROWSERS: [&str; 4] = ["chrome", "brave", "firefox", "unknown"];
const UNKNOWN_BROWSER: &str = "unknown";
/// EN: Last millisecond of year 9999; later times do not fit the 4-digit ISO form.
const MAX_ISO_MS: i64 = 253_402_300_799_999;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum UpsertStatus {
    Done,
    Invalid,
    Full,
}

impl UpsertStatus {
    pub fn token(self) -> &'static str {
        match self {
            Self::Done => "done",
            Self::Invalid => "invalid",
            Self::Full => "full",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct Member {
    device_id: String,
    display_name: String,
    browser: &'static str,
    family_id: String,
    updated_at: String,
    endpoint_hint: Option<String>,
}

impl Member {
    fn to_value(&self) -> Value {
        json!({
            "deviceId": self.device_id,
            "displayName": self.display_name,
            "browser": self.browser,
            "familyId": self.family_id,
            "updatedAt": self.updated_at,
            "endpointHint": self.endpoint_hint,
        })
    }
}

/// EN: JS `Date.prototype.toISOString()` for whole milliseconds in years 1970–9999.
pub fn iso_from_ms(ms: i64) -> Option<String> {
    if !(0..=MAX_ISO_MS).contains(&ms) {
        return None;
    }
    let secs = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let time_of_day = secs.rem_euclid(86_400);
    let hour = time_of_day / 3600;
    let minute = (time_of_day % 3600) / 60;
    let second = time_of_day % 60;
    let (year, month, day) = civil_from_days(days);
    Some(format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z"
    ))
}

/// EN: Howard Hinnant's `civil_from_days` (days since 1970-01-01, proleptic Gregorian, UTC).
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

fn browser_token(value: Option<&Value>) -> Option<&'static str> {
    let text = value?.as_str()?;
    MEMBER_BROWSERS.iter().copied().find(|b| *b == text)
}

/// EN: A peer's declared kind: absent or not a kind this build knows → `unknown` (a newer peer
///     may name a browser this build has never heard of; it is not trusted as one).
fn declared_browser(value: Option<&Value>) -> &'static str {
    browser_token(value).unwrap_or(UNKNOWN_BROWSER)
}

/// EN: Display names come from peers: control characters are dropped, surrounding blanks
///     trimmed and the length capped.
fn clean_display_name(value: Option<&Value>) -> Option<String> {
    let text = value?.as_str()?;
    let cleaned: String = text.chars().filter(|c| !c.is_control()).collect();
    Some(
        cleaned
            .trim()
            .chars()
            .take(DISPLAY_NAME_MAX_CHARS)
            .collect(),
    )
}

/// EN: A non-empty cleaned display name, if the value carries one.
fn announced_name(value: Option<&Value>) -> Option<String> {
    clean_display_name(value).filter(|name| !name.is_empty())
}

fn bounded_text(value: Option<&Value>, max_chars: usize) -> Option<String> {
    let text = value?.as_str()?;
    let len = text.chars().count();
    if len == 0 || len > max_chars || text.chars().any(char::is_control) {
        return None;
    }
    Some(text.to_string())
}

fn endpoint_hint(value: Option<&Value>) -> Option<String> {
    bounded_text(value, ENDPOINT_HINT_MAX_CHARS)
}

fn device_id(value: Option<&Value>) -> Option<String> {
    let text = value?.as_str()?;
    if is_grantable_device_id(text) {
        Some(text.to_string())
    } else {
        None
    }
}

/**
 * EN: Members carried over from the stored roster. Only a MAC-verified roster keeps its browser
 *     kinds; an unverified one (unsealed, tampered, or read while locked) keeps its members as
 *     `unknown`, so re-sealing never launders a kind nobody verified. A malformed roster, or one
 *     of another Family, contributes nothing.
 * JA: 保存済みの名簿から引き継ぐ端末。ブラウザの種類を引き継ぐのは MAC を検証できた名簿だけで、
 *     検証できない名簿（未封印 · 改ざん · ロック中）の端末は `unknown` として残す。誰も検証していない
 *     種類を封印し直して正規の値にしないため。形の不正な名簿や別の Family の名簿からは何も引き継がない。
 */
fn carried_members(raw: Option<&Value>, family_id: &str, verified: bool) -> Vec<Member> {
    let Some(raw) = raw else {
        return Vec::new();
    };
    if roster_members(raw).is_none() {
        return Vec::new();
    }
    let Some(doc) = raw.as_object() else {
        return Vec::new();
    };
    if doc.get("familyId").and_then(Value::as_str) != Some(family_id) {
        return Vec::new();
    }
    let Some(list) = doc.get("members").and_then(Value::as_array) else {
        return Vec::new();
    };
    let mut out = Vec::new();
    for entry in list {
        let Some(m) = entry.as_object() else {
            continue;
        };
        let Some(id) = device_id(m.get("deviceId")) else {
            continue;
        };
        let browser = if verified {
            browser_token(m.get("browser")).unwrap_or(UNKNOWN_BROWSER)
        } else {
            UNKNOWN_BROWSER
        };
        out.push(Member {
            device_id: id,
            display_name: clean_display_name(m.get("displayName")).unwrap_or_default(),
            browser,
            family_id: family_id.to_string(),
            updated_at: bounded_text(m.get("updatedAt"), UPDATED_AT_MAX_CHARS).unwrap_or_default(),
            endpoint_hint: endpoint_hint(m.get("endpointHint")),
        });
    }
    out
}

/// EN: Family of the unlocked vault when it holds one; otherwise the member's own claim.
fn resolve_family_id(ctx: &Context, claimed: Option<&Value>) -> Option<String> {
    let from_vault = ctx
        .vault
        .trusted
        .as_ref()
        .filter(|u| u.seed_b64.is_some())
        .and_then(|u| u.family_id.clone());
    match from_vault {
        Some(id) => Some(id),
        None => bounded_text(claimed, FAMILY_ID_MAX_CHARS),
    }
}

/**
 * EN: Record `member` in the roster, add this device (`self_device`: `deviceId`, `displayName`,
 *     `browser`), and store the result sealed (when the key is open). Rules:
 *     - carried-over kinds follow `carried_members`;
 *     - the member's kind is what the device declared about itself (`peer_announce`); an
 *       absent, unknown or unrecognised kind keeps the kind already recorded for that device
 *       (mesh introductions carry no kind and must not erase one);
 *     - an absent or blank display name keeps the recorded one (else the device id);
 *     - this device always uses its own identity;
 *     - more than 256 members → `full`, nothing stored.
 * JA: `member` を名簿に記録し、自端末（`self_device`）を加え、（鍵が開いていれば）封印して保存する。
 *     - 引き継ぐ種類は `carried_members` に従う
 *     - 端末の種類はその端末が自分について告知した値（`peer_announce`）。無い · `unknown` · 知らない値は
 *       記録済みの種類を消さない（メッシュの紹介は種類を持たない）
 *     - 表示名が無い · 空なら記録済みの名前（無ければ端末 ID）を使う
 *     - 自端末は常に自分の情報を使う
 *     - 256 件を超えるなら `full` を返し、何も保存しない
 */
pub fn roster_upsert(
    snapshot: &Snapshot,
    self_device: &Value,
    member: &Value,
    now_ms: i64,
) -> (UpsertStatus, Vec<Effect>) {
    let ctx = Context::derive(snapshot, now_ms);
    let Some(now_iso) = iso_from_ms(now_ms) else {
        return (UpsertStatus::Invalid, Vec::new());
    };
    let (Some(self_obj), Some(member_obj)) = (self_device.as_object(), member.as_object()) else {
        return (UpsertStatus::Invalid, Vec::new());
    };
    let Some(family_id) = resolve_family_id(&ctx, member_obj.get("familyId")) else {
        return (UpsertStatus::Invalid, Vec::new());
    };

    let Some(self_id) = device_id(self_obj.get("deviceId")) else {
        return (UpsertStatus::Invalid, Vec::new());
    };
    let Some(incoming_id) = device_id(member_obj.get("deviceId")) else {
        return (UpsertStatus::Invalid, Vec::new());
    };
    let self_name = announced_name(self_obj.get("displayName")).unwrap_or_else(|| self_id.clone());
    let self_browser = declared_browser(self_obj.get("browser"));
    let incoming_browser = declared_browser(member_obj.get("browser"));

    let carried = carried_members(snapshot.roster.as_ref(), &family_id, ctx.roster.verified);
    let recorded = carried.iter().find(|m| m.device_id == incoming_id);
    let recorded_browser = recorded.map(|m| m.browser);
    let incoming_name = announced_name(member_obj.get("displayName"))
        .or_else(|| {
            recorded
                .map(|m| m.display_name.clone())
                .filter(|n| !n.is_empty())
        })
        .unwrap_or_else(|| incoming_id.clone());

    let mut merged: Vec<Member> = carried
        .into_iter()
        .filter(|m| m.device_id != incoming_id && m.device_id != self_id)
        .collect();
    if incoming_id != self_id {
        let browser = match (incoming_browser, recorded_browser) {
            (UNKNOWN_BROWSER, Some(recorded)) => recorded,
            (declared, _) => declared,
        };
        merged.push(Member {
            device_id: incoming_id,
            display_name: incoming_name,
            browser,
            family_id: family_id.clone(),
            updated_at: now_iso.clone(),
            endpoint_hint: endpoint_hint(member_obj.get("endpointHint")),
        });
    }
    merged.push(Member {
        device_id: self_id,
        display_name: self_name,
        browser: self_browser,
        family_id: family_id.clone(),
        updated_at: now_iso.clone(),
        endpoint_hint: None,
    });
    if merged.len() > MAX_ROSTER_MEMBERS {
        return (UpsertStatus::Full, Vec::new());
    }
    merged.sort_by(|a, b| a.device_id.cmp(&b.device_id));

    let mut doc = Map::new();
    doc.insert("version".to_string(), json!(1));
    doc.insert("familyId".to_string(), Value::String(family_id));
    doc.insert(
        "members".to_string(),
        Value::Array(merged.iter().map(Member::to_value).collect()),
    );
    doc.insert("updatedAt".to_string(), Value::String(now_iso));
    let effects = roster_seal(snapshot, &Value::Object(doc), now_ms);
    (UpsertStatus::Done, effects)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_matches_js_date() {
        assert_eq!(iso_from_ms(0).as_deref(), Some("1970-01-01T00:00:00.000Z"));
        assert_eq!(
            iso_from_ms(1_700_000_000_123).as_deref(),
            Some("2023-11-14T22:13:20.123Z")
        );
        assert_eq!(
            iso_from_ms(951_782_400_000).as_deref(),
            Some("2000-02-29T00:00:00.000Z")
        );
        assert_eq!(
            iso_from_ms(MAX_ISO_MS).as_deref(),
            Some("9999-12-31T23:59:59.999Z")
        );
        assert_eq!(iso_from_ms(MAX_ISO_MS + 1), None);
        assert_eq!(iso_from_ms(-1), None);
    }

    #[test]
    fn display_name_drops_control_characters() {
        let name = clean_display_name(Some(&json!("Lap\u{0}top\n"))).unwrap_or_default();
        assert_eq!(name, "Laptop");
    }
}
