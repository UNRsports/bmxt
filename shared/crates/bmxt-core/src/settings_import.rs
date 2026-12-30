//! EN: Settings bundle import (`settings.json` from a zip, the external folder or `bmxt setup`),
//!     todo §38.K-6. Rust validates every value and names the background image files to read;
//!     the extension only reads those files and stores the result.
//! JA: 設定バンドルの取り込み（zip · 外部フォルダ · `bmxt setup` の `settings.json`）、
//!     todo §38.K-6。値の検証と読む背景画像ファイル名の決定は Rust。拡張はそのファイルを
//!     読んで保存するだけ。

use serde_json::{Map, Value};

use crate::log_level::normalize_log_level;
use crate::setting_set::{
    normalize_search_legend_mode, parse_font_family, parse_font_size_px, parse_hex_color,
    DEFAULT_CLI_DOOR_RETRY_MS, DEFAULT_SYNC_HOLD_INTERVAL_MS, MAX_SYNC_TIMING_MS,
    MIN_SYNC_TIMING_MS,
};

/** EN: Refusal reasons (unchanged wording of the former TS errors). */
pub const INVALID_JSON: &str = "invalid settings.json";
/** EN: `version` is neither 1 nor 2. */
pub const UNSUPPORTED_VERSION: &str = "unsupported settings version";
/** EN: `locale` is neither `ja` nor `en`. */
pub const INVALID_LOCALE: &str = "invalid locale in settings.json";
/** EN: `appearance` is missing or not an object. */
pub const INVALID_APPEARANCE: &str = "invalid appearance in settings.json";

/** EN: Bundle image file name without path parts (`[A-Za-z0-9._-]+`, no `..`). */
pub fn sanitize_bundle_image_file_name(raw: &str) -> Option<String> {
    let normalized = raw.replace('\\', "/");
    let trimmed = normalized.trim();
    if trimmed.is_empty() || trimmed.contains('/') || trimmed.contains("..") || trimmed == "." {
        return None;
    }
    let allowed = |c: char| c.is_ascii_alphanumeric() || matches!(c, '.' | '_' | '-');
    if !trimmed.chars().all(allowed) {
        return None;
    }
    Some(trimmed.to_string())
}

/** EN: MIME type for an allowed bundle image extension (png / jpg / jpeg / webp). */
pub fn bundle_image_mime(file_name: &str) -> Option<&'static str> {
    let (_, ext) = file_name.rsplit_once('.')?;
    match ext.to_ascii_lowercase().as_str() {
        "png" => Some("image/png"),
        "jpg" | "jpeg" => Some("image/jpeg"),
        "webp" => Some("image/webp"),
        _ => None,
    }
}

/** EN: Stored timing ms: non-numbers → `fallback`, numbers rounded and clamped to 2000..=300000. */
pub fn normalize_sync_timing_ms(raw: Option<&Value>, fallback: u64) -> u64 {
    let Some(number) = raw.and_then(Value::as_f64) else {
        return fallback;
    };
    if !number.is_finite() {
        return fallback;
    }
    let rounded = (number + 0.5).floor();
    if rounded < MIN_SYNC_TIMING_MS as f64 {
        return MIN_SYNC_TIMING_MS;
    }
    if rounded > MAX_SYNC_TIMING_MS as f64 {
        return MAX_SYNC_TIMING_MS;
    }
    rounded as u64
}

fn text_field<'a>(map: &'a Map<String, Value>, key: &str) -> Option<&'a str> {
    map.get(key).and_then(Value::as_str)
}

fn checked(map: &Map<String, Value>, key: &str, parse: fn(&str) -> Option<String>) -> Value {
    match text_field(map, key).and_then(parse) {
        Some(value) => Value::String(value),
        None => Value::Null,
    }
}

fn image_ref(map: &Map<String, Value>) -> Value {
    let Some(file) = text_field(map, "bgImageFile").and_then(sanitize_bundle_image_file_name)
    else {
        return Value::Null;
    };
    let Some(mime) = bundle_image_mime(&file) else {
        return Value::Null;
    };
    let mut out = Map::new();
    out.insert("file".into(), Value::String(file));
    out.insert("mime".into(), Value::String(mime.to_string()));
    Value::Object(out)
}

fn layer(map: &Map<String, Value>) -> Map<String, Value> {
    let mut out = Map::new();
    out.insert("fg".into(), checked(map, "fg", parse_hex_color));
    out.insert("bgColor".into(), checked(map, "bgColor", parse_hex_color));
    out.insert(
        "fontSize".into(),
        checked(map, "fontSize", parse_font_size_px),
    );
    out.insert(
        "fontFamily".into(),
        checked(map, "fontFamily", parse_font_family),
    );
    out.insert("bgImage".into(), image_ref(map));
    out
}

fn empty_layer() -> Map<String, Value> {
    layer(&Map::new())
}

fn object_or_empty(value: &Value) -> Map<String, Value> {
    match value {
        Value::Object(map) => map.clone(),
        _ => Map::new(),
    }
}

fn is_truthy(value: Option<&Value>) -> bool {
    match value {
        None | Some(Value::Null) => false,
        Some(Value::Bool(b)) => *b,
        Some(Value::Number(n)) => n.as_f64().is_some_and(|f| f != 0.0 && !f.is_nan()),
        Some(Value::String(s)) => !s.is_empty(),
        Some(Value::Array(_)) | Some(Value::Object(_)) => true,
    }
}

fn appearance(raw: &Map<String, Value>, version: u8) -> Value {
    let mut out = layer(raw);
    for key in [
        "searchHitHighlightBg",
        "searchJumpHighlightBg",
        "syncLinkBg",
        "syncLinkFg",
    ] {
        out.insert(key.into(), checked(raw, key, parse_hex_color));
    }
    let edit_picker = version == 2 && raw.get("editPicker") == Some(&Value::Bool(true));
    out.insert("editPicker".into(), Value::Bool(edit_picker));
    let picker = match raw.get("picker") {
        Some(picker) if version == 2 && is_truthy(Some(picker)) => layer(&object_or_empty(picker)),
        _ => empty_layer(),
    };
    out.insert("picker".into(), Value::Object(picker));
    Value::Object(out)
}

/** EN: Validated settings from `settings.json` text, or the refusal reason. */
pub fn settings_import(raw_text: &str) -> Result<Value, &'static str> {
    let parsed: Value = serde_json::from_str(raw_text).map_err(|_| INVALID_JSON)?;
    let root = match &parsed {
        Value::Object(map) => map.clone(),
        Value::Array(_) => Map::new(),
        _ => return Err(INVALID_JSON),
    };
    let version = match root.get("version").and_then(Value::as_f64) {
        Some(1.0) => 1,
        Some(2.0) => 2,
        _ => return Err(UNSUPPORTED_VERSION),
    };
    let locale = match text_field(&root, "locale") {
        Some(locale @ ("ja" | "en")) => locale,
        _ => return Err(INVALID_LOCALE),
    };
    let appearance_raw = match root.get("appearance") {
        Some(value @ (Value::Object(_) | Value::Array(_))) => object_or_empty(value),
        _ => return Err(INVALID_APPEARANCE),
    };
    let mut out = Map::new();
    out.insert("locale".into(), Value::String(locale.to_string()));
    out.insert("appearance".into(), appearance(&appearance_raw, version));
    let not_false = |key: &str| Value::Bool(root.get(key) != Some(&Value::Bool(false)));
    out.insert("imeCandidateHelp".into(), not_false("imeCandidateHelp"));
    out.insert(
        "promptFire".into(),
        Value::Bool(root.get("promptFire") == Some(&Value::Bool(true))),
    );
    out.insert("sync".into(), not_false("sync"));
    out.insert("syncAutoReconnect".into(), not_false("syncAutoReconnect"));
    let legend = text_field(&root, "searchLegendMode").unwrap_or("");
    out.insert(
        "searchLegendMode".into(),
        Value::String(normalize_search_legend_mode(legend).to_string()),
    );
    let log_level = normalize_log_level(text_field(&root, "logLevel"));
    out.insert(
        "logLevel".into(),
        Value::String(log_level.token().to_string()),
    );
    out.insert(
        "syncHoldIntervalMs".into(),
        Value::from(normalize_sync_timing_ms(
            root.get("syncHoldIntervalMs"),
            DEFAULT_SYNC_HOLD_INTERVAL_MS,
        )),
    );
    out.insert(
        "cliDoorRetryMs".into(),
        Value::from(normalize_sync_timing_ms(
            root.get("cliDoorRetryMs"),
            DEFAULT_CLI_DOOR_RETRY_MS,
        )),
    );
    Ok(Value::Object(out))
}

/** EN: `{"kind":"settings","settings":…}` or `{"kind":"refuse","reason":…}`. */
pub fn settings_import_json(raw_text: &str) -> String {
    let mut out = Map::new();
    match settings_import(raw_text) {
        Ok(settings) => {
            out.insert("kind".into(), Value::String("settings".into()));
            out.insert("settings".into(), settings);
        }
        Err(reason) => {
            out.insert("kind".into(), Value::String("refuse".into()));
            out.insert("reason".into(), Value::String(reason.into()));
        }
    }
    Value::Object(out).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn refused(text: &str) -> &'static str {
        settings_import(text).err().unwrap_or("accepted")
    }

    #[test]
    fn log_level_defaults_when_missing_or_unknown() {
        let level = |extra: &str| {
            let text = format!(r#"{{"version":2,"locale":"en","appearance":{{}}{extra}}}"#);
            settings_import(&text).expect("settings")["logLevel"].clone()
        };
        assert_eq!(level(""), "info");
        assert_eq!(level(r#","logLevel":"off""#), "info");
        assert_eq!(level(r#","logLevel":3"#), "info");
        assert_eq!(level(r#","logLevel":"trace""#), "trace");
    }

    #[test]
    fn refusals_keep_their_reasons() {
        assert_eq!(refused("{"), INVALID_JSON);
        assert_eq!(refused("1"), INVALID_JSON);
        assert_eq!(refused("[]"), UNSUPPORTED_VERSION);
        assert_eq!(refused(r#"{"version":3}"#), UNSUPPORTED_VERSION);
        assert_eq!(refused(r#"{"version":2,"locale":"fr"}"#), INVALID_LOCALE);
        assert_eq!(
            refused(r#"{"version":2,"locale":"ja","appearance":"x"}"#),
            INVALID_APPEARANCE
        );
    }

    #[test]
    fn values_are_validated_and_images_named() {
        let text = r##"{"version":2,"locale":"ja","promptFire":true,"sync":false,
            "syncHoldIntervalMs":1,"cliDoorRetryMs":"9","searchLegendMode":"emoji",
            "appearance":{"fg":"#ABC","bgColor":"url(x)","fontSize":"40px","fontFamily":"a;b",
              "bgImageFile":"background-image.PNG","syncLinkBg":"#112233","editPicker":true,
              "picker":{"fg":"#000","bgImageFile":"../x.png"}}}"##;
        let settings = settings_import(text).unwrap_or(Value::Null);
        let appearance = &settings["appearance"];
        assert_eq!(settings["sync"], Value::Bool(false));
        assert_eq!(settings["imeCandidateHelp"], Value::Bool(true));
        assert_eq!(
            settings["syncHoldIntervalMs"],
            Value::from(MIN_SYNC_TIMING_MS)
        );
        assert_eq!(
            settings["cliDoorRetryMs"],
            Value::from(DEFAULT_CLI_DOOR_RETRY_MS)
        );
        assert_eq!(appearance["fg"], Value::from("#aabbcc"));
        assert_eq!(appearance["bgColor"], Value::Null);
        assert_eq!(appearance["fontSize"], Value::Null);
        assert_eq!(appearance["fontFamily"], Value::Null);
        assert_eq!(appearance["bgImage"]["mime"], Value::from("image/png"));
        assert_eq!(appearance["syncLinkBg"], Value::from("#112233"));
        assert_eq!(appearance["editPicker"], Value::Bool(true));
        assert_eq!(appearance["picker"]["fg"], Value::from("#000000"));
        assert_eq!(appearance["picker"]["bgImage"], Value::Null);
    }

    #[test]
    fn version_one_ignores_the_picker_layer() {
        let text = r##"{"version":1,"locale":"en","appearance":{"editPicker":true,"picker":{"fg":"#fff"}}}"##;
        let settings = settings_import(text).unwrap_or(Value::Null);
        assert_eq!(settings["appearance"]["editPicker"], Value::Bool(false));
        assert_eq!(settings["appearance"]["picker"]["fg"], Value::Null);
    }

    #[test]
    fn image_names_stay_in_the_bundle() {
        assert_eq!(
            sanitize_bundle_image_file_name(" a.png "),
            Some("a.png".into())
        );
        assert_eq!(sanitize_bundle_image_file_name("dir\\a.png"), None);
        assert_eq!(sanitize_bundle_image_file_name("a..png"), None);
        assert_eq!(sanitize_bundle_image_file_name("a b.png"), None);
        assert_eq!(bundle_image_mime("a.gif"), None);
        assert_eq!(bundle_image_mime("a.JPEG"), Some("image/jpeg"));
    }
}
