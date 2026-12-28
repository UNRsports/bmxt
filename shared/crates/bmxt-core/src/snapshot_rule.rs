//! EN: Snapshot capture rules: validation, URL scope matching, and candidate order (todo §45).
//! JA: snapshot 取得ルールの検証、URL 範囲の一致判定、候補の並び順（todo §45）。

use crate::snapshot_spec::*;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SnapshotRule {
    pub version: u32,
    pub id: String,
    pub scope: String,
    pub url: String,
    pub include: Vec<String>,
    #[serde(default)]
    pub exclude: Vec<String>,
    #[serde(default)]
    pub updated_at: String,
}

struct HttpsUrl {
    host: String,
    origin: String,
    path: String,
    rest: String,
}

fn is_host_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '.' || c == '-' || c == '_'
}

fn parse_https_url(raw: &str) -> Option<HttpsUrl> {
    let url = raw.trim();
    if url.len() < 9 || url.len() > SNAPSHOT_WATCH_URL_MAX_BYTES {
        return None;
    }
    if url
        .chars()
        .any(|c| c.is_whitespace() || c.is_control() || c == '\\')
    {
        return None;
    }
    if !url.get(..8)?.eq_ignore_ascii_case("https://") {
        return None;
    }
    let after = &url[8..];
    let authority_end = after.find(['/', '?', '#']).unwrap_or(after.len());
    let authority = &after[..authority_end];
    if authority.is_empty() || authority.contains('@') {
        return None;
    }
    let (host_raw, port_raw) = if authority.starts_with('[') {
        let close = authority.find(']')?;
        let host = &authority[..=close];
        let tail = &authority[close + 1..];
        let inner = &host[1..close];
        if inner.is_empty()
            || !inner
                .chars()
                .all(|c| c.is_ascii_hexdigit() || c == ':' || c == '.')
        {
            return None;
        }
        if tail.is_empty() {
            (host, None)
        } else {
            (host, Some(tail.strip_prefix(':')?))
        }
    } else {
        let (host, port) = match authority.split_once(':') {
            Some((host, port)) => (host, Some(port)),
            None => (authority, None),
        };
        if host.is_empty() || !host.chars().all(is_host_char) {
            return None;
        }
        (host, port)
    };
    let host = host_raw.to_ascii_lowercase();
    let mut origin = format!("https://{host}");
    if let Some(port) = port_raw {
        if !port.is_empty() {
            if !port.bytes().all(|b| b.is_ascii_digit()) {
                return None;
            }
            let number = port.parse::<u16>().ok()?;
            if number != 443 {
                origin.push_str(&format!(":{number}"));
            }
        }
    }
    let remainder = &after[authority_end..];
    let path_end = remainder.find(['?', '#']).unwrap_or(remainder.len());
    let path = if path_end == 0 {
        "/".to_string()
    } else {
        remainder[..path_end].to_string()
    };
    let tail = &remainder[path_end..];
    let (query, hash) = match tail.find('#') {
        Some(at) => (&tail[..at], &tail[at..]),
        None => (tail, ""),
    };
    let mut rest = String::new();
    if query.len() > 1 {
        rest.push_str(query);
    }
    if hash.len() > 1 {
        rest.push_str(hash);
    }
    Some(HttpsUrl {
        host,
        origin,
        path,
        rest,
    })
}

fn full_url(url: &HttpsUrl) -> String {
    format!("{}{}{}", url.origin, url.path, url.rest)
}

fn trimmed_path(path: &str) -> &str {
    let trimmed = path.trim_end_matches('/');
    if trimmed.is_empty() {
        "/"
    } else {
        trimmed
    }
}

pub fn is_snapshot_rule_scope(scope: &str) -> bool {
    SNAPSHOT_RULE_SCOPES.contains(&scope)
}

/// EN: Canonical URL stored for a rule of this scope.
/// JA: この範囲のルールに保存する正規化 URL。
pub fn snapshot_rule_scope_url(scope: &str, raw: &str) -> Option<String> {
    let url = parse_https_url(raw)?;
    match scope {
        "exact" => Some(full_url(&url)),
        "path" => Some(format!("{}{}", url.origin, trimmed_path(&url.path))),
        "host" => Some(format!("{}/", url.origin)),
        "domain" => Some(format!("https://{}/", url.host)),
        _ => None,
    }
}

pub fn snapshot_rule_matches(scope: &str, rule_url: &str, target_url: &str) -> bool {
    let (Some(rule), Some(target)) = (parse_https_url(rule_url), parse_https_url(target_url))
    else {
        return false;
    };
    match scope {
        "exact" => full_url(&rule) == full_url(&target),
        "path" => {
            if rule.origin != target.origin {
                return false;
            }
            let base = trimmed_path(&rule.path);
            if base == "/" || target.path == base {
                return true;
            }
            target
                .path
                .strip_prefix(base)
                .map(|tail| tail.starts_with('/'))
                .unwrap_or(false)
        }
        "host" => rule.origin == target.origin,
        "domain" => {
            target.host == rule.host
                || target
                    .host
                    .strip_suffix(rule.host.as_str())
                    .map(|head| head.ends_with('.'))
                    .unwrap_or(false)
        }
        _ => false,
    }
}

pub fn is_snapshot_rule_id(id: &str) -> bool {
    if id.is_empty() || id.len() > SNAPSHOT_RULE_ID_MAX_BYTES {
        return false;
    }
    id.bytes()
        .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'-')
}

pub fn snapshot_rule_id_from_file_name(file_name: &str) -> Option<&str> {
    let id = file_name.strip_suffix(".json")?;
    if is_snapshot_rule_id(id) {
        Some(id)
    } else {
        None
    }
}

/// EN: Shape check only. The page checks that the selector is valid CSS.
/// JA: 形だけを確かめる。CSS として正しいかはページ側で確かめる。
pub fn is_snapshot_rule_selector(selector: &str) -> bool {
    let trimmed = selector.trim();
    if trimmed.is_empty() || trimmed.len() > SNAPSHOT_RULE_SELECTOR_MAX_BYTES {
        return false;
    }
    if trimmed.chars().any(char::is_control) {
        return false;
    }
    !trimmed.contains('{') && !trimmed.contains('}')
}

pub fn are_snapshot_rule_selectors(selectors: &[String], required: bool) -> bool {
    if required && selectors.is_empty() {
        return false;
    }
    if selectors.len() > SNAPSHOT_RULE_MAX_SELECTORS {
        return false;
    }
    selectors.iter().all(|s| is_snapshot_rule_selector(s))
}

pub fn snapshot_rule_file_text(rule: &SnapshotRule) -> String {
    let mut text = serde_json::to_string_pretty(rule).unwrap_or_default();
    text.push('\n');
    text
}

pub fn is_valid_snapshot_rule(rule: &SnapshotRule) -> bool {
    rule.version == SNAPSHOT_RULE_VERSION
        && is_snapshot_rule_id(&rule.id)
        && is_snapshot_rule_scope(&rule.scope)
        && snapshot_rule_scope_url(&rule.scope, &rule.url).as_deref() == Some(rule.url.as_str())
        && are_snapshot_rule_selectors(&rule.include, true)
        && are_snapshot_rule_selectors(&rule.exclude, false)
        && rule.updated_at.len() <= 64
        && snapshot_rule_file_text(rule).len() <= SNAPSHOT_RULE_FILE_MAX_BYTES
}

/// EN: Hash of what a rule captures, so an edited rule does not resume an older file.
/// JA: 取得内容のハッシュ。編集したルールが古い統合ファイルを引き継がないようにする。
pub fn snapshot_rule_hash(rule: &SnapshotRule) -> String {
    let content = json!([rule.include, rule.exclude]).to_string();
    snapshot_watch_url_hash(&content)
}

fn host_slug(url: &str) -> String {
    let host = parse_https_url(url).map(|u| u.host).unwrap_or_default();
    let host = host.strip_prefix("www.").unwrap_or(&host).to_string();
    let mut slug = String::new();
    for c in host.chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() {
            slug.push(c);
        } else if !slug.is_empty() && !slug.ends_with('-') {
            slug.push('-');
        }
    }
    slug.truncate(SNAPSHOT_WATCH_HOST_SLUG_MAX);
    let slug = slug.trim_end_matches('-').to_string();
    if slug.is_empty() {
        "page".to_string()
    } else {
        slug
    }
}

fn scope_rank(scope: &str) -> usize {
    SNAPSHOT_RULE_SCOPES
        .iter()
        .position(|s| *s == scope)
        .unwrap_or(SNAPSHOT_RULE_SCOPES.len())
}

/// EN: Rules matching `target`, narrowest scope first, then the longer URL.
/// JA: `target` に一致するルールを、範囲の狭い順、同じなら URL の長い順に並べる。
pub fn matching_snapshot_rules<'a>(
    rules: &'a [SnapshotRule],
    target: &str,
) -> Vec<&'a SnapshotRule> {
    let mut matched: Vec<&SnapshotRule> = rules
        .iter()
        .filter(|rule| snapshot_rule_matches(&rule.scope, &rule.url, target))
        .collect();
    matched.sort_by(|a, b| {
        scope_rank(&a.scope)
            .cmp(&scope_rank(&b.scope))
            .then(b.url.len().cmp(&a.url.len()))
            .then(a.id.cmp(&b.id))
    });
    matched
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Request {
    op: String,
    #[serde(default)]
    rules: Vec<Value>,
    #[serde(default)]
    rule: Value,
    #[serde(default)]
    id: String,
    #[serde(default)]
    url: String,
    #[serde(default)]
    nonce: String,
    #[serde(default)]
    now: String,
}

fn valid_rules(values: Vec<Value>) -> Vec<SnapshotRule> {
    let mut out: Vec<SnapshotRule> = Vec::new();
    for value in values {
        let Ok(rule) = serde_json::from_value::<SnapshotRule>(value) else {
            continue;
        };
        if !is_valid_snapshot_rule(&rule) || out.iter().any(|r| r.id == rule.id) {
            continue;
        }
        out.push(rule);
        if out.len() >= SNAPSHOT_RULE_MAX_ENTRIES {
            break;
        }
    }
    out
}

fn rule_json(rule: &SnapshotRule) -> Value {
    json!({
        "rule": rule,
        "hash": snapshot_rule_hash(rule),
        "fileName": format!("{}.json", rule.id),
        "text": snapshot_rule_file_text(rule),
    })
}

fn fail(reason: &str) -> Value {
    json!({ "ok": false, "reason": reason })
}

fn upsert(req: Request) -> Value {
    let rules = valid_rules(req.rules);
    let Ok(mut draft) = serde_json::from_value::<SnapshotRule>(req.rule) else {
        return fail("invalid");
    };
    let updating = !draft.id.is_empty();
    if updating {
        if !rules.iter().any(|r| r.id == draft.id) {
            return fail("not_found");
        }
    } else {
        if rules.len() >= SNAPSHOT_RULE_MAX_ENTRIES {
            return fail("limit");
        }
        let nonce_ok = req.nonce.len() == 8
            && req
                .nonce
                .bytes()
                .all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b));
        if !nonce_ok {
            return fail("invalid");
        }
        draft.id = format!("{}-{}", host_slug(&draft.url), req.nonce);
        if rules.iter().any(|r| r.id == draft.id) {
            return fail("invalid");
        }
    }
    let Some(url) = snapshot_rule_scope_url(&draft.scope, &draft.url) else {
        return fail("invalid");
    };
    draft.version = SNAPSHOT_RULE_VERSION;
    draft.url = url;
    draft.updated_at = req.now;
    if !is_valid_snapshot_rule(&draft) {
        return fail("invalid");
    }
    let mut next: Vec<SnapshotRule> = rules.into_iter().filter(|r| r.id != draft.id).collect();
    next.push(draft.clone());
    next.sort_by(|a, b| a.id.cmp(&b.id));
    json!({ "ok": true, "updated": updating, "saved": rule_json(&draft), "rules": next })
}

fn handle(req: Request) -> Value {
    match req.op.as_str() {
        "list" => {
            let rules = valid_rules(req.rules);
            let items: Vec<Value> = rules.iter().map(rule_json).collect();
            json!({ "ok": true, "items": items })
        }
        "upsert" => upsert(req),
        "delete" => {
            let rules = valid_rules(req.rules);
            let Some(found) = rules.iter().find(|r| r.id == req.id).cloned() else {
                return fail("not_found");
            };
            let next: Vec<SnapshotRule> = rules.into_iter().filter(|r| r.id != req.id).collect();
            json!({ "ok": true, "removed": rule_json(&found), "rules": next })
        }
        "resolve" => {
            let rules = valid_rules(req.rules);
            let Some(found) = rules.iter().find(|r| r.id == req.id) else {
                return fail("not_found");
            };
            if !snapshot_rule_matches(&found.scope, &found.url, &req.url) {
                return fail("out_of_scope");
            }
            json!({ "ok": true, "item": rule_json(found) })
        }
        "candidates" => {
            let rules = valid_rules(req.rules);
            let items: Vec<Value> = matching_snapshot_rules(&rules, &req.url)
                .into_iter()
                .map(rule_json)
                .collect();
            json!({ "ok": true, "items": items })
        }
        "scopes" => {
            let mut items = Vec::new();
            for scope in SNAPSHOT_RULE_SCOPES {
                let Some(url) = snapshot_rule_scope_url(scope, &req.url) else {
                    return fail("invalid");
                };
                items.push(json!({ "scope": scope, "url": url }));
            }
            json!({ "ok": true, "items": items, "default": SNAPSHOT_RULE_SCOPE_DEFAULT })
        }
        "merge" => {
            // Disk rules overlay internal ones with the same id.
            let incoming = match req.rule {
                Value::Array(items) => valid_rules(items),
                _ => Vec::new(),
            };
            let mut next = valid_rules(req.rules);
            let mut changed: Vec<String> = Vec::new();
            for rule in incoming {
                if let Some(slot) = next.iter_mut().find(|r| r.id == rule.id) {
                    if *slot != rule {
                        changed.push(rule.id.clone());
                        *slot = rule;
                    }
                } else if next.len() < SNAPSHOT_RULE_MAX_ENTRIES {
                    next.push(rule);
                }
            }
            next.sort_by(|a, b| a.id.cmp(&b.id));
            json!({ "ok": true, "rules": next, "changed": changed })
        }
        _ => fail("invalid"),
    }
}

pub fn snapshot_rule_json(payload_json: &str) -> String {
    let response = match serde_json::from_str::<Request>(payload_json) {
        Ok(req) => handle(req),
        Err(_) => fail("invalid"),
    };
    response.to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn call(value: Value) -> Value {
        serde_json::from_str(&snapshot_rule_json(&value.to_string())).unwrap()
    }

    fn draft(id: &str, scope: &str, url: &str) -> Value {
        json!({ "version": 1, "id": id, "scope": scope, "url": url, "include": ["main"] })
    }

    #[test]
    fn scopes_match_their_ranges() {
        let base = "https://example.com/app/1?x=1";
        assert!(snapshot_rule_matches("exact", base, base));
        assert!(!snapshot_rule_matches(
            "exact",
            base,
            "https://example.com/app/1"
        ));
        assert!(snapshot_rule_matches(
            "path",
            "https://example.com/app",
            base
        ));
        assert!(!snapshot_rule_matches(
            "path",
            "https://example.com/app",
            "https://example.com/apple"
        ));
        assert!(snapshot_rule_matches("host", "https://example.com/", base));
        assert!(!snapshot_rule_matches(
            "host",
            "https://example.com/",
            "https://a.example.com/"
        ));
        assert!(snapshot_rule_matches(
            "domain",
            "https://example.com/",
            "https://a.example.com/"
        ));
        assert!(!snapshot_rule_matches(
            "domain",
            "https://example.com/",
            "https://badexample.com/"
        ));
    }

    #[test]
    fn scope_urls_are_canonical() {
        assert_eq!(
            snapshot_rule_scope_url("exact", "HTTPS://Example.com:443").as_deref(),
            Some("https://example.com/")
        );
        assert_eq!(
            snapshot_rule_scope_url("path", "https://example.com/app/?q=1").as_deref(),
            Some("https://example.com/app")
        );
        assert_eq!(snapshot_rule_scope_url("host", "http://example.com/"), None);
        assert_eq!(
            snapshot_rule_scope_url("host", "https://u@example.com/"),
            None
        );
    }

    #[test]
    fn upsert_creates_and_updates() {
        let created = call(json!({
            "op": "upsert", "rules": [], "nonce": "1a2b3c4d", "now": "t",
            "rule": draft("", "host", "https://www.example.com/a")
        }));
        assert_eq!(created["saved"]["rule"]["id"], "example-com-1a2b3c4d");
        assert_eq!(created["saved"]["rule"]["url"], "https://www.example.com/");
        let updated = call(json!({
            "op": "upsert", "rules": created["rules"], "now": "u",
            "rule": draft("example-com-1a2b3c4d", "exact", "https://www.example.com/a")
        }));
        assert_eq!(updated["updated"], true);
        let missing = call(json!({
            "op": "upsert", "rules": [], "rule": draft("nope", "exact", "https://example.com/")
        }));
        assert_eq!(missing["reason"], "not_found");
    }

    #[test]
    fn candidates_put_narrow_scopes_first() {
        let rules = json!([
            draft("c", "domain", "https://example.com/"),
            draft("b", "path", "https://example.com/app"),
            draft("a", "exact", "https://example.com/app/1"),
            draft("d", "host", "https://other.com/")
        ]);
        let out =
            call(json!({ "op": "candidates", "rules": rules, "url": "https://example.com/app/1" }));
        let ids: Vec<&str> = out["items"]
            .as_array()
            .unwrap()
            .iter()
            .map(|i| i["rule"]["id"].as_str().unwrap())
            .collect();
        assert_eq!(ids, vec!["a", "b", "c"]);
        let refused = call(
            json!({ "op": "resolve", "rules": rules, "id": "d", "url": "https://example.com/" }),
        );
        assert_eq!(refused["reason"], "out_of_scope");
    }
}
