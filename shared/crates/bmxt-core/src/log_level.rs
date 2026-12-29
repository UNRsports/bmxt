//! EN: Severity of the prompt's activity log and the `setting -set log-level` threshold
//!     (todo §50). Tokens and order match `bmxt_gate::activity_level::LogLevel`.
//! JA: プロンプトの活動ログの重要度と `setting -set log-level` の閾値（todo §50）。
//!     名前と順序は `bmxt_gate::activity_level::LogLevel` と同じ。

use serde::{Deserialize, Serialize};

/// EN: Most severe first.
#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LogLevel {
    Warn,
    #[default]
    Info,
    Debug,
    Trace,
}

impl LogLevel {
    pub const ALL: [LogLevel; 4] = [
        LogLevel::Warn,
        LogLevel::Info,
        LogLevel::Debug,
        LogLevel::Trace,
    ];

    pub fn token(self) -> &'static str {
        match self {
            LogLevel::Warn => "warn",
            LogLevel::Info => "info",
            LogLevel::Debug => "debug",
            LogLevel::Trace => "trace",
        }
    }

    pub fn from_token(raw: &str) -> Option<LogLevel> {
        match raw {
            "warn" => Some(LogLevel::Warn),
            "info" => Some(LogLevel::Info),
            "debug" => Some(LogLevel::Debug),
            "trace" => Some(LogLevel::Trace),
            _ => None,
        }
    }

    /// EN: Whether an entry of this level is shown under `threshold`.
    pub fn shown_under(self, threshold: LogLevel) -> bool {
        self <= threshold
    }
}

/// EN: Value of `setting -set log-level`: one of the four levels, or `default`.
pub fn parse_log_level_arg(value: &str) -> Option<LogLevel> {
    let trimmed = value.trim();
    if trimmed.len() > "default".len() {
        return None;
    }
    let lower = trimmed.to_ascii_lowercase();
    if lower == "default" {
        return Some(LogLevel::default());
    }
    LogLevel::from_token(&lower)
}

/// EN: A stored `logLevel`; anything missing or unknown is the default.
pub fn normalize_log_level(raw: Option<&str>) -> LogLevel {
    raw.and_then(LogLevel::from_token).unwrap_or_default()
}

/// EN: Whether the prompt shows an activity entry. An unknown entry level is always shown.
pub fn log_level_visible(level: &str, threshold: &str) -> bool {
    match LogLevel::from_token(level) {
        Some(entry) => entry.shown_under(normalize_log_level(Some(threshold))),
        None => true,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn threshold_shows_more_severe_entries() {
        assert!(log_level_visible("warn", "warn"));
        assert!(!log_level_visible("info", "warn"));
        assert!(log_level_visible("info", "info"));
        assert!(!log_level_visible("debug", "info"));
        assert!(log_level_visible("trace", "trace"));
        assert!(log_level_visible("mystery", "warn"));
        assert!(!log_level_visible("trace", "mystery"));
    }

    #[test]
    fn only_known_values_are_accepted() {
        for level in LogLevel::ALL {
            assert_eq!(LogLevel::from_token(level.token()), Some(level));
        }
        assert_eq!(parse_log_level_arg(" Trace "), Some(LogLevel::Trace));
        assert_eq!(parse_log_level_arg("default"), Some(LogLevel::Info));
        for bad in ["", "off", "error", "reset", "info debug"] {
            assert_eq!(parse_log_level_arg(bad), None, "{bad}");
        }
        assert_eq!(normalize_log_level(Some("loud")), LogLevel::Info);
        assert_eq!(normalize_log_level(None), LogLevel::Info);
    }

    #[cfg(feature = "vault")]
    #[test]
    fn tokens_match_the_gate() {
        let core: Vec<&str> = LogLevel::ALL.iter().map(|l| l.token()).collect();
        let gate: Vec<&str> = bmxt_gate::activity_level::LogLevel::ALL
            .iter()
            .map(|l| l.token())
            .collect();
        assert_eq!(core, gate);
        for level in LogLevel::ALL {
            assert_eq!(serde_json::json!(level), level.token());
        }
    }
}
