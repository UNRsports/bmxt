//! EN: `setup` — the setup wizard is a terminal TUI owned by the CLI host. The interactive CLI REPL
//!     handles `setup` / `setup --answers <file>` before bmxt-core; every other host (extension,
//!     `bmxt exec`) gets guidance here. `setup help` is handled by `help_cmd::try_section_help`.
//! JA: `setup` — セットアップウィザードは CLI ホストが持つ端末 TUI。対話型 CLI REPL は
//!     `setup` / `setup --answers <file>` を bmxt-core より前に処理する。それ以外のホスト
//!     （拡張機能・`bmxt exec`）にはここで案内を返す。`setup help` は `help_cmd::try_section_help`。

use crate::cmd::helpers::normalize_token;
use crate::ir::{msg_key, msgs, DispatchBundle, EXIT_FAILURE};

pub fn run(args: &[String]) -> DispatchBundle {
    let rest: Vec<&String> = args.iter().skip(1).collect();
    let valid = match rest.as_slice() {
        [] => true,
        [flag, path] => normalize_token(flag) == "--answers" && !path.trim().is_empty(),
        _ => false,
    };
    if !valid {
        return msgs(vec![msg_key("cmd.setup.usage")]);
    }
    DispatchBundle::Msgs {
        msgs: vec![msg_key("cmd.setup.terminalOnly")],
        prompt_prefix: None,
        exit_status: EXIT_FAILURE,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::{EXIT_MISUSE, EXIT_SUCCESS};

    fn argv(tokens: &[&str]) -> Vec<String> {
        tokens.iter().map(|t| (*t).to_string()).collect()
    }

    fn key_and_exit(bundle: &DispatchBundle) -> (String, i32) {
        match bundle {
            DispatchBundle::Msgs {
                msgs, exit_status, ..
            } => (msgs[0].key.clone(), *exit_status),
            other => panic!("expected msgs, got {other:?}"),
        }
    }

    #[test]
    fn bare_and_answers_point_to_the_terminal() {
        for tokens in [&["setup"][..], &["setup", "--answers", "a.json"][..]] {
            let (key, exit) = key_and_exit(&run(&argv(tokens)));
            assert_eq!(key, "cmd.setup.terminalOnly");
            assert_eq!(exit, EXIT_FAILURE);
        }
    }

    #[test]
    fn malformed_lines_show_usage() {
        for tokens in [
            &["setup", "--answers"][..],
            &["setup", "foo"][..],
            &["setup", "--answers", "a", "b"][..],
        ] {
            let (key, exit) = key_and_exit(&run(&argv(tokens)));
            assert_eq!(key, "cmd.setup.usage");
            assert_eq!(exit, EXIT_MISUSE);
        }
    }

    #[test]
    fn help_shows_the_setup_section() {
        let bundle = crate::cmd::run_command("setup", &argv(&["setup", "help"]));
        let (key, exit) = key_and_exit(&bundle);
        assert_eq!(key, "help.section.setup");
        assert_eq!(exit, EXIT_SUCCESS);
    }
}
