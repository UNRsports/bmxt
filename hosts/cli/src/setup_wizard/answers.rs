//! EN: Kickstart-style answer file for `bmxt setup --answers <file>` (todo §33.7). Preselects
//!     choices only — the browser SAS approval always stays interactive.
//! JA: `bmxt setup --answers <file>` 用のキックスタート風応答ファイル（todo §33.7）。選択肢の
//!     事前指定のみで、ブラウザの SAS 承認は常に対話で行う。

use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use serde::{Deserialize, Serialize};

use super::model::{AutostartChoice, Choices, HostChoice};
use crate::config::CliConfig;

pub const ANSWERS_VERSION: u32 = 1;
pub const ANSWERS_FILE_NAME: &str = "setup-answers.json";
const MAX_ANSWERS_BYTES: u64 = 16 * 1024;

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

impl SetupAnswers {
    pub fn to_choices(&self) -> Choices {
        Choices {
            push_settings: self.push_settings,
            include_images: self.include_background_image,
            autostart: if self.autostart {
                AutostartChoice::Register
            } else if self.remove_autostart {
                AutostartChoice::Remove
            } else {
                AutostartChoice::Unchanged
            },
            mcp_cursor: self.mcp_cursor,
            save_answers: false,
            locale: self.locale.clone(),
            host: match self.host.as_deref() {
                Some("daemon") => Some(HostChoice::Daemon),
                Some("repl") => Some(HostChoice::Repl),
                _ => None,
            },
        }
    }

    pub fn from_choices(choices: &Choices, open_browser: bool) -> Self {
        Self {
            version: ANSWERS_VERSION,
            push_settings: choices.push_settings,
            include_background_image: choices.include_images,
            autostart: choices.autostart == AutostartChoice::Register,
            remove_autostart: choices.autostart == AutostartChoice::Remove,
            mcp_cursor: choices.mcp_cursor,
            open_browser,
            locale: choices.locale.clone(),
            host: choices.host.map(|choice| match choice {
                HostChoice::Daemon => "daemon".to_string(),
                HostChoice::Repl => "repl".to_string(),
            }),
        }
    }
}

pub fn parse_answers(raw: &str) -> Result<SetupAnswers> {
    let answers: SetupAnswers = serde_json::from_str(raw).context("parse answer file")?;
    if answers.version != ANSWERS_VERSION {
        return Err(anyhow!("unsupported answer file version: {}", answers.version));
    }
    if answers.autostart && answers.remove_autostart {
        return Err(anyhow!("autostart and removeAutostart cannot both be true"));
    }
    if let Some(host) = answers.host.as_deref() {
        if host != "daemon" && host != "repl" {
            return Err(anyhow!("host must be \"daemon\" or \"repl\""));
        }
    }
    if let Some(locale) = answers.locale.as_deref() {
        if locale != "ja" && locale != "en" {
            return Err(anyhow!("locale must be \"ja\" or \"en\""));
        }
    }
    Ok(answers)
}

pub fn load_answers(path: &Path) -> Result<SetupAnswers> {
    let meta = std::fs::metadata(path).with_context(|| format!("stat {}", path.display()))?;
    if !meta.is_file() || meta.len() > MAX_ANSWERS_BYTES {
        return Err(anyhow!("answer file must be a small regular file: {}", path.display()));
    }
    let raw = std::fs::read_to_string(path).with_context(|| format!("read {}", path.display()))?;
    parse_answers(&raw)
}

pub fn default_answers_path() -> Result<PathBuf> {
    Ok(CliConfig::config_dir()?.join(ANSWERS_FILE_NAME))
}

pub fn save_answers(path: &Path, answers: &SetupAnswers) -> Result<()> {
    let raw = serde_json::to_string_pretty(answers)?;
    crate::door_auth::write_private_file_atomic(path, raw.as_bytes())
        .with_context(|| format!("write {}", path.display()))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_and_defaults() {
        let parsed = parse_answers(r#"{"version":1,"autostart":true}"#).unwrap();
        assert!(parsed.push_settings);
        assert!(parsed.autostart);
        assert!(!parsed.include_background_image);
        let choices = parsed.to_choices();
        assert_eq!(SetupAnswers::from_choices(&choices, false), parsed);
    }

    #[test]
    fn rejects_unknown_fields_and_versions() {
        assert!(parse_answers(r#"{"version":2}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"runCommand":"rm -rf /"}"#).is_err());
        assert!(parse_answers("nope").is_err());
        assert!(parse_answers(r#"{"version":1,"autostart":true,"removeAutostart":true}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"locale":"fr"}"#).is_err());
        assert!(parse_answers(r#"{"version":1,"host":"server"}"#).is_err());
        let daemon = parse_answers(r#"{"version":1,"host":"daemon"}"#).unwrap();
        assert_eq!(daemon.to_choices().host, Some(HostChoice::Daemon));
        let ja = parse_answers(r#"{"version":1,"locale":"ja"}"#).unwrap();
        assert_eq!(ja.to_choices().locale.as_deref(), Some("ja"));
        let removal = parse_answers(r#"{"version":1,"removeAutostart":true}"#).unwrap();
        assert_eq!(removal.to_choices().autostart, AutostartChoice::Remove);
    }
}
