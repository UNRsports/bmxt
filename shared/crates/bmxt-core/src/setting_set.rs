//! EN: `setting -set <key> <value>` → settings patch (todo §38.K-6). The value rules (hex colors,
//!     font size / family, on / off, timing ms, clear tokens) live here for the extension and the
//!     CLI; the extension only merges the returned patch into its draft.
//! JA: `setting -set <key> <value>` → 設定の差分（todo §38.K-6）。値の規則（色 · 文字の大きさ /
//!     書体 · on / off · 間隔 · 既定に戻す語）は拡張と CLI の共通。拡張は返った差分を下書きに
//!     重ねるだけ。

use serde_json::{Map, Value};

use crate::log_level::parse_log_level_arg;

/** EN: Default sync hold tick (ms). */
pub const DEFAULT_SYNC_HOLD_INTERVAL_MS: u64 = 20_000;
/** EN: Default CLI door retry gap (ms). */
pub const DEFAULT_CLI_DOOR_RETRY_MS: u64 = 12_000;
/** EN: Shortest sync timing interval (ms). */
pub const MIN_SYNC_TIMING_MS: u64 = 2_000;
/** EN: Longest sync timing interval (ms). */
pub const MAX_SYNC_TIMING_MS: u64 = 300_000;
const MIN_FONT_SIZE_PX: u32 = 8;
const MAX_FONT_SIZE_PX: u32 = 32;
const FONT_FAMILY_MAX_BYTES: usize = 600;

fn all_ascii_digits(raw: &str) -> bool {
    !raw.is_empty() && raw.chars().all(|c| c.is_ascii_digit())
}

/** EN: `on|true|1` / `off|false|0` (case-insensitive). */
pub fn parse_bool_token(value: &str) -> Option<bool> {
    match value.trim().to_ascii_lowercase().as_str() {
        "on" | "true" | "1" => Some(true),
        "off" | "false" | "0" => Some(false),
        _ => None,
    }
}

/** EN: Empty, `default`, `null` or `reset` clear a field back to its default. */
pub fn is_clear_token(value: &str) -> bool {
    matches!(
        value.trim().to_ascii_lowercase().as_str(),
        "" | "default" | "null" | "reset"
    )
}

/** EN: `#rgb` / `#rrggbb` / `#rrggbbaa` → lowercase `#rrggbb`. */
pub fn parse_hex_color(raw: &str) -> Option<String> {
    let digits = raw.trim().strip_prefix('#')?;
    if !digits.chars().all(|c| c.is_ascii_hexdigit()) {
        return None;
    }
    let expanded = match digits.len() {
        3 => digits.chars().flat_map(|c| [c, c]).collect::<String>(),
        6 => digits.to_string(),
        8 => digits[..6].to_string(),
        _ => return None,
    };
    Some(format!("#{}", expanded.to_ascii_lowercase()))
}

/** EN: `12` or `12px` within 8..=32 → `12px`. */
pub fn parse_font_size_px(raw: &str) -> Option<String> {
    let lower = raw.trim().to_ascii_lowercase();
    let digits = lower.strip_suffix("px").unwrap_or(lower.as_str());
    if !all_ascii_digits(digits) {
        return None;
    }
    let size: u32 = digits.parse().ok()?;
    if !(MIN_FONT_SIZE_PX..=MAX_FONT_SIZE_PX).contains(&size) {
        return None;
    }
    Some(format!("{size}px"))
}

/** EN: CSS font-family stack of ASCII letters, digits, `_`, space, `-`, `,` and quotes (≤ 200). */
pub fn parse_font_family(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > FONT_FAMILY_MAX_BYTES {
        return None;
    }
    let allowed =
        |c: char| c.is_ascii_alphanumeric() || matches!(c, '_' | ' ' | '-' | ',' | '\'' | '"');
    if !trimmed.chars().all(allowed) {
        return None;
    }
    Some(trimmed.to_string())
}

/** EN: Timing ms token: `default` / `reset` → `fallback`, digits → clamped to 2000..=300000. */
pub fn parse_sync_timing_ms(value: &str, fallback: u64) -> Option<u64> {
    let lower = value.trim().to_ascii_lowercase();
    if lower == "default" || lower == "reset" {
        return Some(fallback);
    }
    if !all_ascii_digits(&lower) {
        return None;
    }
    let ms = lower.parse::<u64>().unwrap_or(u64::MAX);
    Some(ms.clamp(MIN_SYNC_TIMING_MS, MAX_SYNC_TIMING_MS))
}

/** EN: Search legend mode; anything unknown is `text`. */
pub fn normalize_search_legend_mode(raw: &str) -> &'static str {
    match raw {
        "emoji" => "emoji",
        "text_emoji" => "text_emoji",
        _ => "text",
    }
}

fn optional(value: &str, parse: fn(&str) -> Option<String>) -> Option<Value> {
    if is_clear_token(value) {
        return Some(Value::Null);
    }
    parse(value).map(Value::String)
}

fn one(key: &str, value: Value) -> Value {
    let mut map = Map::new();
    map.insert(key.to_string(), value);
    Value::Object(map)
}

/** EN: Patch for `setting -set <key> <value>` in the extension draft shape, or `None` (refuse). */
pub fn setting_set_patch(key: &str, value: &str) -> Option<Value> {
    let k = key.trim().to_ascii_lowercase();
    let v = value.trim();
    let flag = |name: &str| parse_bool_token(v).map(|b| one(name, Value::Bool(b)));
    let layer = |section: &str, field: &str, parse: fn(&str) -> Option<String>| {
        optional(v, parse).map(|value| one(section, one(field, value)))
    };
    match k.as_str() {
        "locale" => match v {
            "ja" | "en" => Some(one("locale", Value::String(v.to_string()))),
            _ => None,
        },
        "edit-picker" => flag("editPicker"),
        "ime-candidate-help" => flag("imeCandidateHelp"),
        "prompt-fire" => flag("promptFire"),
        "sync" => flag("sync"),
        "sync-auto-reconnect" => flag("syncAutoReconnect"),
        "sync-hold-ms" => parse_sync_timing_ms(v, DEFAULT_SYNC_HOLD_INTERVAL_MS)
            .map(|ms| one("syncHoldIntervalMs", Value::from(ms))),
        "cli-door-retry-ms" => parse_sync_timing_ms(v, DEFAULT_CLI_DOOR_RETRY_MS)
            .map(|ms| one("cliDoorRetryMs", Value::from(ms))),
        "search-legend" => Some(one(
            "searchLegendMode",
            Value::String(normalize_search_legend_mode(v).to_string()),
        )),
        "log-level" => parse_log_level_arg(v)
            .map(|level| one("logLevel", Value::String(level.token().to_string()))),
        "fg" => layer("appearance", "fg", parse_hex_color),
        "bg-color" => layer("appearance", "bgColor", parse_hex_color),
        "size" => layer("appearance", "fontSize", parse_font_size_px),
        "font" => layer("appearance", "fontFamily", parse_font_family),
        "search-hit-highlight" => layer("appearance", "searchHitHighlightBg", parse_hex_color),
        "search-jump-highlight" => layer("appearance", "searchJumpHighlightBg", parse_hex_color),
        "sync-link-bg" => layer("appearance", "syncLinkBg", parse_hex_color),
        "sync-link-fg" => layer("appearance", "syncLinkFg", parse_hex_color),
        "picker-fg" => layer("picker", "fg", parse_hex_color),
        "picker-bg-color" => layer("picker", "bgColor", parse_hex_color),
        "picker-size" => layer("picker", "fontSize", parse_font_size_px),
        "picker-font" => layer("picker", "fontFamily", parse_font_family),
        "bg-image" if is_clear_token(v) => {
            Some(one("appearance", one("bgImageDataUrl", Value::Null)))
        }
        "picker-bg-image" if is_clear_token(v) => {
            Some(one("picker", one("bgImageDataUrl", Value::Null)))
        }
        _ => None,
    }
}

/** EN: JSON of `setting_set_patch`, `null` when refused. */
pub fn setting_set_patch_json(key: &str, value: &str) -> String {
    match setting_set_patch(key, value) {
        Some(patch) => patch.to_string(),
        None => String::from("null"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn patch(key: &str, value: &str) -> String {
        setting_set_patch_json(key, value)
    }

    #[test]
    fn value_rules_match_the_extension() {
        assert_eq!(parse_hex_color(" #ABC "), Some("#aabbcc".into()));
        assert_eq!(parse_hex_color("#11223344"), Some("#112233".into()));
        assert_eq!(parse_hex_color("#12345"), None);
        assert_eq!(parse_hex_color("red"), None);
        assert_eq!(parse_font_size_px("12PX"), Some("12px".into()));
        assert_eq!(parse_font_size_px("+12"), None);
        assert_eq!(parse_font_size_px("33"), None);
        assert_eq!(
            parse_font_family("Noto_Sans, 'Fira Code'"),
            Some("Noto_Sans, 'Fira Code'".into())
        );
        assert_eq!(parse_font_family("x;y"), None);
        assert_eq!(parse_sync_timing_ms("1", 9), Some(MIN_SYNC_TIMING_MS));
        assert_eq!(
            parse_sync_timing_ms("99999999999999999999999", 9),
            Some(MAX_SYNC_TIMING_MS)
        );
        assert_eq!(parse_sync_timing_ms("Reset", 9), Some(9));
        assert_eq!(parse_sync_timing_ms("-5", 9), None);
    }

    #[test]
    fn patches_use_the_draft_shape() {
        assert_eq!(patch("sync", "off"), r#"{"sync":false}"#);
        assert_eq!(patch("locale", "fr"), "null");
        assert_eq!(
            patch("sync-hold-ms", "default"),
            r#"{"syncHoldIntervalMs":20000}"#
        );
        assert_eq!(patch("fg", "reset"), r#"{"appearance":{"fg":null}}"#);
        assert_eq!(
            patch("picker-size", "14"),
            r#"{"picker":{"fontSize":"14px"}}"#
        );
        assert_eq!(patch("bg-image", "data:x"), "null");
        assert_eq!(
            patch("picker-bg-image", "default"),
            r#"{"picker":{"bgImageDataUrl":null}}"#
        );
        assert_eq!(
            patch("search-legend", "weird"),
            r#"{"searchLegendMode":"text"}"#
        );
        assert_eq!(patch("log-level", "debug"), r#"{"logLevel":"debug"}"#);
        assert_eq!(patch("log-level", "default"), r#"{"logLevel":"info"}"#);
        assert_eq!(patch("log-level", "off"), "null");
        assert_eq!(patch("unknown", "on"), "null");
    }
}
