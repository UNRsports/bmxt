use crate::generated::is_second_token;
use crate::ir::{msg_key, msg_param, msgs, DispatchBundle};
use crate::line_parse::strip_invisible_format_chars;

const MAX_DEVICE_ID_LEN: usize = 64;

pub fn normalize_token(tok: &str) -> String {
    strip_invisible_format_chars(tok.trim()).to_ascii_lowercase()
}

/**
 * EN: Validate a Family device id (base64url alphabet; a single leading `-` is allowed).
 * JA: Family device id を検証（base64url。先頭の単一 `-` は許可）。
 */
pub fn sanitize_device_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_DEVICE_ID_LEN {
        return None;
    }
    if !trimmed
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_')
    {
        return None;
    }
    Some(trimmed.to_string())
}

/**
 * EN: After `--device`, take the next token as id when present and valid.
 *     Bare `--device` stays valid: returns `None` and does not swallow the following flag.
 *     Tokens that start with `--` are flags (`--peers`, `--folder`, …), not device ids.
 *     Short list flags that may follow bare `--device` (e.g. `-url`) are also not ids.
 * JA: `--device` 直後の id を取る。ID なしは `None`（次トークンのフラグは飲み込まない）。
 *     `--` 始まりはフラグ。`-url` など短い list フラグも id にしない。
 *     base64url device id の先頭単一 `-` は許可する。
 */
pub fn optional_device_id_after_device_flag(next: Option<&str>) -> Option<String> {
    let raw = match next {
        Some(s) => s.trim(),
        None => return None,
    };
    if raw.is_empty() {
        return None;
    }
    if raw.starts_with("--") {
        return None;
    }
    if raw == "-url" {
        return None;
    }
    sanitize_device_id(raw)
}

pub fn unknown_option(command: &str, option: &str, usage_keys: &[&str]) -> DispatchBundle {
    let mut keys = vec![match command {
        "dom" => msg_param("cmd.dom.error.unknownOption", "option", option),
        "search" => msg_param("cmd.search.error.unknownOption", "option", option),
        "tab" => msg_param("cmd.tabs.error.unknownOption", "option", option),
        "nav" => msg_param("cmd.nav.error.unknownOption", "option", option),
        "translate" => msg_param("cmd.translate.error.unknownOption", "option", option),
        "session" => msg_param("cmd.session.error.unknownOption", "option", option),
        "snapshot" => msg_param("cmd.snapshot.error.unknownOption", "option", option),
        "setting" => msg_param("cmd.setting.error.unknownOption", "option", option),
        "tutorial" => msg_param("cmd.tutorial.error.unknownOption", "option", option),
        "sync" => msg_param("cmd.sync.error.unknownOption", "option", option),
        "bookmark" => msg_param("cmd.bookmark.error.unknownOption", "option", option),
        "history" => msg_param("cmd.history.error.unknownOption", "option", option),
        _ => msg_param("cmd.error.unknownCommand", "cmdToken", option),
    }];
    for key in usage_keys {
        keys.push(msg_key(key));
    }
    msgs(keys)
}

pub fn require_second_token(
    canonical: &str,
    args: &[String],
    usage_keys: &[&str],
) -> Result<String, DispatchBundle> {
    let Some(first) = args.get(1) else {
        let mut keys = vec![msg_param(
            "cmd.common.availableOptions",
            "command",
            canonical,
        )];
        for key in usage_keys {
            keys.push(msg_key(key));
        }
        return Err(crate::ir::msgs_with_prompt(
            keys,
            format!("{canonical} "),
        ));
    };
    if !is_second_token(canonical, first) {
        return Err(unknown_option(canonical, first, usage_keys));
    }
    Ok(normalize_token(first))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn require_second_token_emits_prompt_prefix() {
        let err = require_second_token("tab", &["tab".to_string()], &["cmd.tabs.usage.line1"])
            .expect_err("missing second");
        let raw = serde_json::to_string(&err).unwrap();
        assert!(raw.contains(r#""promptPrefix":"tab ""#), "{raw}");
        assert!(raw.contains("cmd.common.availableOptions"), "{raw}");
        assert!(raw.contains(r#""exitStatus":2"#), "{raw}");
    }

    #[test]
    fn optional_device_id_allows_single_leading_dash() {
        let id = optional_device_id_after_device_flag(Some("-tDtGd8UJlYbEjru2OhRgw"))
            .expect("leading-dash device id");
        assert_eq!(id, "-tDtGd8UJlYbEjru2OhRgw");
    }

    #[test]
    fn optional_device_id_does_not_swallow_double_dash_flags() {
        assert!(optional_device_id_after_device_flag(Some("--peers")).is_none());
        assert!(optional_device_id_after_device_flag(Some("--folder")).is_none());
        assert!(optional_device_id_after_device_flag(Some("-url")).is_none());
        assert!(optional_device_id_after_device_flag(None).is_none());
    }
}
