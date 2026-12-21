//! EN: Kickstart-style answer file for `bmxt setup --answers <file>` (todo §33.7). Preselects
//!     choices only — the browser SAS approval always stays interactive.
//!     Document parsing / validation lives in `bmxt-cli-input` (fuzzable).
//! JA: `bmxt setup --answers <file>` 用のキックスタート風応答ファイル（todo §33.7）。選択肢の
//!     事前指定のみで、ブラウザの SAS 承認は常に対話で行う。
//!     文書の解析・検証は `bmxt-cli-input`（ファズ対象）にある。

use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};

use super::model::{AutostartChoice, Choices, HostChoice};
use crate::config::CliConfig;

use bmxt_cli_input::setup_answers::MAX_ANSWERS_BYTES;
pub use bmxt_cli_input::setup_answers::{SetupAnswers, ANSWERS_FILE_NAME, ANSWERS_VERSION};

pub fn answers_to_choices(answers: &SetupAnswers) -> Choices {
    Choices {
        push_settings: answers.push_settings,
        include_images: answers.include_background_image,
        autostart: if answers.autostart {
            AutostartChoice::Register
        } else if answers.remove_autostart {
            AutostartChoice::Remove
        } else {
            AutostartChoice::Unchanged
        },
        mcp_cursor: answers.mcp_cursor,
        save_answers: false,
        locale: answers.locale.clone(),
        host: match answers.host.as_deref() {
            Some("daemon") => Some(HostChoice::Daemon),
            Some("repl") => Some(HostChoice::Repl),
            _ => None,
        },
    }
}

pub fn answers_from_choices(choices: &Choices, open_browser: bool) -> SetupAnswers {
    SetupAnswers {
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

pub fn parse_answers(raw: &str) -> Result<SetupAnswers> {
    let answers = bmxt_cli_input::setup_answers::parse_answers(raw)?;
    Ok(answers)
}

pub fn load_answers(path: &Path) -> Result<SetupAnswers> {
    let meta = std::fs::metadata(path).with_context(|| format!("stat {}", path.display()))?;
    if !meta.is_file() || meta.len() > MAX_ANSWERS_BYTES {
        return Err(anyhow!(
            "answer file must be a small regular file: {}",
            path.display()
        ));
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
        let choices = answers_to_choices(&parsed);
        assert_eq!(answers_from_choices(&choices, false), parsed);
    }

    #[test]
    fn maps_host_locale_and_removal() {
        assert!(parse_answers(r#"{"version":1,"runCommand":"rm -rf /"}"#).is_err());
        let daemon = parse_answers(r#"{"version":1,"host":"daemon"}"#).unwrap();
        assert_eq!(answers_to_choices(&daemon).host, Some(HostChoice::Daemon));
        let ja = parse_answers(r#"{"version":1,"locale":"ja"}"#).unwrap();
        assert_eq!(answers_to_choices(&ja).locale.as_deref(), Some("ja"));
        let removal = parse_answers(r#"{"version":1,"removeAutostart":true}"#).unwrap();
        assert_eq!(
            answers_to_choices(&removal).autostart,
            AutostartChoice::Remove
        );
    }
}
