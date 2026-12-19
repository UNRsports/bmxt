//! EN: Kickstart-style answer file document for `bmxt setup --answers <file>` (todo §33.7).
//!     Parsing and validation only; file I/O and wizard mapping stay in `hosts/cli`.
//! JA: `bmxt setup --answers <file>` 用の応答ファイル文書（todo §33.7）。
//!     解析と検証のみ。ファイル I/O とウィザードへの対応付けは `hosts/cli` に残す。

use serde::{Deserialize, Serialize};
use thiserror::Error;

pub const ANSWERS_VERSION: u32 = 1;
pub const ANSWERS_FILE_NAME: &str = "setup-answers.json";
pub const MAX_ANSWERS_BYTES: u64 = 16 * 1024;

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct SetupAnswers {
    pub version: u32,
    #[serde(default = "default_true")]
    pub push_settings: bool,
    #[serde(default)]
    pub include_background_image: bool,
    #[serde(default)]
    pub autostart: bool,
    /// EN: Remove an existing autostart entry (exclusive with `autostart`).
    #[serde(default)]
    pub remove_autostart: bool,
    #[serde(default)]
    pub mcp_cursor: bool,
    /// EN: Open the setup URL in the default browser automatically.
    #[serde(default)]
    pub open_browser: bool,
    /// EN: UI language (`ja` / `en`). Set → the language screen is skipped.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub locale: Option<String>,
    /// EN: Connection host (`daemon` / `repl`). Unset → daemon if running, else this process.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub host: Option<String>,
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Error)]
pub enum AnswersError {
    #[error("parse answer file: {0}")]
    Json(#[from] serde_json::Error),
    #[error("unsupported answer file version: {0}")]
    UnsupportedVersion(u32),
    #[error("autostart and removeAutostart cannot both be true")]
    ConflictingAutostart,
    #[error("host must be \"daemon\" or \"repl\"")]
    InvalidHost,
    #[error("locale must be \"ja\" or \"en\"")]
    InvalidLocale,
}

pub fn parse_answers(raw: &str) -> Result<SetupAnswers, AnswersError> {
    let answers: SetupAnswers = serde_json::from_str(raw)?;
    if answers.version != ANSWERS_VERSION {
        return Err(AnswersError::UnsupportedVersion(answers.version));
    }
    if answers.autostart && answers.remove_autostart {
        return Err(AnswersError::ConflictingAutostart);
    }
    if let Some(host) = answers.host.as_deref() {
        if host != "daemon" && host != "repl" {
            return Err(AnswersError::InvalidHost);
        }
    }
    if let Some(locale) = answers.locale.as_deref() {
        if locale != "ja" && locale != "en" {
            return Err(AnswersError::InvalidLocale);
        }
    }
    Ok(answers)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn defaults_apply() {
        let parsed = parse_answers(r#"{"version":1,"autostart":true}"#).unwrap();
        assert!(parsed.push_settings);
        assert!(parsed.autostart);
        assert!(!parsed.include_background_image);
    }

    #[test]
    fn rejects_unknown_fields_and_versions() {
        assert!(parse_answers(r#"{"version":2}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"runCommand":"rm -rf /"}"#).is_err());
        assert!(parse_answers("nope").is_err());
        assert!(parse_answers(r#"{"version":1,"autostart":true,"removeAutostart":true}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"locale":"fr"}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"host":"server"}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"host":"daemon","locale":"ja"}"#).is_ok());
    }
}
