//! EN: `password` — extension password vault operations (todo §37). Passwords are never command
//!     arguments: every operation that needs one opens a prompt dialogue with secret input.
//! JA: `password` — 拡張のパスワード金庫の操作（todo §37）。パスワードを引数では受け取らない。
//!     パスワードが要る操作は、秘密入力を使うプロンプト対話を開く。

use crate::cmd::helpers;
use crate::ir::{msg_key, msg_param, msgs, ui, DispatchBundle, Msg, UiAction};

const USAGE_KEYS: &[&str] = &[
    "cmd.password.usage.line0",
    "cmd.password.usage.line1",
    "cmd.password.usage.line2",
    "cmd.password.usage.line3",
    "cmd.password.usage.line4",
    "cmd.password.usage.line5",
    "cmd.password.usage.line6",
    "cmd.password.usage.line7",
    "cmd.password.usage.line8",
    "cmd.password.usage.line9",
];

/** EN: Ops without extra arguments (head token → `PasswordOp.op`). */
const SIMPLE_OPS: &[(&str, &str)] = &[
    ("-status", "status"),
    ("-set", "set"),
    ("-unlock", "unlock"),
    ("-lock", "lock"),
    ("-change", "change"),
    ("-join", "join"),
    ("-purge-legacy", "purge_legacy"),
    ("-reset", "reset"),
];

/** EN: Accepted `password -session <minutes>` values (also offered as third-tier completion). */
pub const SESSION_MINUTES: &[&str] = &["5", "15"];

/** EN: Ops that open a dialogue (refused inside compound lines). */
pub const INTERACTIVE_OPS: &[&str] = &[
    "set",
    "unlock",
    "change",
    "session",
    "join",
    "purge_legacy",
    "reset",
];

fn usage_bundle(extra: Vec<Msg>) -> DispatchBundle {
    let mut msgs_vec = extra;
    for key in USAGE_KEYS {
        msgs_vec.push(msg_key(key));
    }
    msgs(msgs_vec)
}

fn op(op: &str, minutes: &str) -> DispatchBundle {
    ui(UiAction::PasswordOp {
        op: op.to_string(),
        minutes: minutes.to_string(),
    })
}

pub fn run(args: &[String]) -> DispatchBundle {
    let sub = match helpers::require_second_token("password", args, USAGE_KEYS) {
        Ok(s) => s,
        Err(bundle) => return bundle,
    };

    if sub == "-session" {
        if args.len() != 3 {
            return usage_bundle(vec![msg_key("cmd.password.error.sessionMinutes")]);
        }
        let minutes = args[2].trim();
        if !SESSION_MINUTES.contains(&minutes) {
            return usage_bundle(vec![msg_key("cmd.password.error.sessionMinutes")]);
        }
        return op("session", minutes);
    }

    for (head, name) in SIMPLE_OPS {
        if sub == *head {
            if args.len() > 2 {
                return usage_bundle(vec![msg_key("cmd.password.error.tooManyArgs")]);
            }
            return op(name, "");
        }
    }

    let option = args.get(1).map(|s| s.as_str()).unwrap_or("");
    usage_bundle(vec![msg_param(
        "cmd.password.error.unknownOption",
        "option",
        option,
    )])
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run_strs(args: &[&str]) -> DispatchBundle {
        let owned: Vec<String> = args.iter().map(|s| s.to_string()).collect();
        run(&owned)
    }

    fn op_of(args: &[&str]) -> Option<(String, String)> {
        match run_strs(args) {
            DispatchBundle::Ui {
                action: UiAction::PasswordOp { op, minutes },
                ..
            } => Some((op, minutes)),
            _ => None,
        }
    }

    #[test]
    fn lone_password_prompts_for_second_token() {
        match run_strs(&["password"]) {
            DispatchBundle::Msgs { prompt_prefix, .. } => {
                assert_eq!(prompt_prefix.as_deref(), Some("password "));
            }
            other => panic!("expected msgs, got {other:?}"),
        }
    }

    #[test]
    fn simple_ops_map_to_ui() {
        let t = |a: &str| Some((a.to_string(), String::new()));
        assert_eq!(op_of(&["password", "-status"]), t("status"));
        assert_eq!(op_of(&["password", "-set"]), t("set"));
        assert_eq!(op_of(&["password", "-unlock"]), t("unlock"));
        assert_eq!(op_of(&["password", "-lock"]), t("lock"));
        assert_eq!(op_of(&["password", "-change"]), t("change"));
        assert_eq!(op_of(&["password", "-join"]), t("join"));
        assert_eq!(op_of(&["password", "-purge-legacy"]), t("purge_legacy"));
        assert_eq!(op_of(&["password", "-reset"]), t("reset"));
    }

    #[test]
    fn password_is_never_an_argument() {
        assert_eq!(op_of(&["password", "-unlock", "hunter2hunter2"]), None);
        assert_eq!(op_of(&["password", "-set", "x"]), None);
    }

    #[test]
    fn session_needs_5_or_15() {
        assert_eq!(
            op_of(&["password", "-session", "5"]),
            Some(("session".to_string(), "5".to_string()))
        );
        assert_eq!(
            op_of(&["password", "-session", "15"]),
            Some(("session".to_string(), "15".to_string()))
        );
        assert_eq!(op_of(&["password", "-session"]), None);
        assert_eq!(op_of(&["password", "-session", "10"]), None);
        assert_eq!(op_of(&["password", "-session", "5", "x"]), None);
    }

    #[test]
    fn unknown_option_is_usage() {
        assert_eq!(op_of(&["password", "-l"]), None);
    }
}
