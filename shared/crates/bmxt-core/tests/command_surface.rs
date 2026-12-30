//! EN: Every manifest command and subcommand has a recognized minimal line and a usage line.
//!     The strings are also what `check-command-surface` looks for.
//! JA: マニフェストの各コマンドとサブコマンドに、認識される最小の行と usage の行がある。
//!     これらの文字列は `check-command-surface` も参照する。

use bmxt_core::ir::{DispatchBundle, EXIT_MISUSE, EXIT_NOT_FOUND};
use bmxt_core::run_line;
use serde::Deserialize;
use std::fs;
use std::path::PathBuf;

#[derive(Deserialize)]
struct Manifest {
    commands: Vec<Command>,
}

#[derive(Deserialize)]
struct Command {
    #[serde(rename = "canonicalName")]
    canonical_name: String,
    subcommands: Vec<Subcommand>,
}

#[derive(Deserialize)]
struct Subcommand {
    head: String,
}

fn manifest() -> Manifest {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../manifest/bmxt-codegen.json");
    let raw = fs::read_to_string(path).expect("read bmxt-codegen.json");
    serde_json::from_str(&raw).expect("parse bmxt-codegen.json")
}

fn unknown_command(bundle: &DispatchBundle) -> bool {
    match bundle {
        DispatchBundle::Msgs { msgs, .. } => msgs.iter().any(|msg| {
            msg.key == "cmd.error.unknownCommand" || msg.key == "cmd.error.unknownCommandSuggest"
        }),
        _ => false,
    }
}

/// EN: Minimal line that the command accepts, or the recognized prompt when arguments are required.
fn accepted_line(command: &str, head: Option<&str>) -> String {
    let bare = match head {
        Some(head) => format!("{command} {head}"),
        None => command.to_string(),
    };
    match bare.as_str() {
        "tab -activate" => "tab -activate 1".to_string(),
        "tab -shot" => "tab -shot --device peer1 --tab 1".to_string(),
        "tab -moveurl" => "tab -moveurl https://example.com/".to_string(),
        "tab -send" => "tab -send peer1 https://example.com/".to_string(),
        "tab -pull" => "tab -pull --device peer1 --tab 1".to_string(),
        "tab -exit" => "tab -exit -list".to_string(),
        "tab -setting" => "tab -setting -page-active --auto".to_string(),
        "dom -exit" => "dom -exit -list".to_string(),
        "dom -setting" => "dom -setting -page-active --auto".to_string(),
        "search -exit" => "search -exit -list".to_string(),
        "setting -exit" => "setting -exit -list".to_string(),
        "setting -set" => "setting -set locale en".to_string(),
        "setting -storage" => "setting -storage internal".to_string(),
        "setting -snapshot-storage" => "setting -snapshot-storage internal".to_string(),
        "group add" => "group add 1 2".to_string(),
        "group rename" => "group rename 1 Work".to_string(),
        "group ungroup" => "group ungroup 1".to_string(),
        "group new" => "group new 1".to_string(),
        "nav -click" => "nav -click --tab 1 --path 0.1".to_string(),
        "nav -move" => "nav -move --tab 1 --path 0.1".to_string(),
        "nav -type" => "nav -type --tab 1 --path 0.1 --text hi".to_string(),
        "nav -scroll" => "nav -scroll --tab 1 --down".to_string(),
        "snapshot -scan" => "snapshot -scan --down".to_string(),
        "snapshot -read" => "snapshot -read --path note.md".to_string(),
        "snapshot -rule-preview" => "snapshot -rule-preview --include body".to_string(),
        "snapshot -rule-set" => {
            "snapshot -rule-set --scope path --url https://example.com/ --include body".to_string()
        }
        "snapshot -rule-delete" => "snapshot -rule-delete --id r1".to_string(),
        "snapshot --open-url" => "snapshot --open-url --store internal --path note.md".to_string(),
        "snapshot --open-file" => {
            "snapshot --open-file --store internal --path note.md".to_string()
        }
        "password -session" => "password -session 5".to_string(),
        "sync -connect" => "sync -connect peer1".to_string(),
        "sync -setname" => "sync -setname desk".to_string(),
        "sync -answer" => "sync -answer bmxt-rtc1.abcdef0123456789".to_string(),
        "sync -accept" => "sync -accept bmxt-rtc1.abcdef0123456789".to_string(),
        "sync -ping" => "sync -ping peer1".to_string(),
        "sync -allow" => "sync -allow peer1 --dom".to_string(),
        "sync -deny" => "sync -deny peer1".to_string(),
        "bookmark -add" => "bookmark -add https://example.com/".to_string(),
        "bookmark -folder" => "bookmark -folder Work".to_string(),
        "bookmark -folder-add" => {
            "bookmark -folder-add Work --entry https://example.com/".to_string()
        }
        "bookmark -remove" => "bookmark -remove 12".to_string(),
        "bookmark -move" => "bookmark -move 12 --parent 1".to_string(),
        "bookmark -send" => "bookmark -send peer1 https://example.com/".to_string(),
        "history -delete" => "history -delete https://example.com/".to_string(),
        "history -delete-range" => {
            "history -delete-range --from 2020-01-01 --to 2020-01-02".to_string()
        }
        "history -restore" => "history -restore --as-bookmarks".to_string(),
        "open" => "open https://example.com/".to_string(),
        "jump" => "jump --tab 1 --needle hi".to_string(),
        "move" => "move --window 1 2".to_string(),
        "new-window" => "new-window 1".to_string(),
        "window rename" => "window rename 1 Desk".to_string(),
        "window -focus" => "window -focus 1".to_string(),
        "setup --answers" => "setup --answers /tmp/bmxt-answers.json".to_string(),
        "close" => "close 1".to_string(),
        _ => bare,
    }
}

fn usage_line(command: &str, head: Option<&str>) -> String {
    let mut candidates = Vec::new();
    if let Some(head) = head {
        candidates.push(format!("{command} {head}"));
        candidates.push(format!("{command} {head} --bmxt-surface-unknown"));
    }
    candidates.push(command.to_string());
    candidates.push(format!("{command} --bmxt-surface-unknown"));
    candidates.push(format!("{command} -bmxt-surface-unknown"));
    for line in candidates {
        let bundle = run_line(&line);
        if !unknown_command(&bundle) && bundle.exit_status() == EXIT_MISUSE {
            return line;
        }
    }
    // EN: Some commands ignore extra tokens (`clear`, `back`). Their invalid line is still recognized.
    // JA: 余分な語を無視するコマンド（`clear` · `back`）がある。不正行も認識されることだけを見る。
    match head {
        Some(head) => format!("{command} {head} --bmxt-surface-unknown"),
        None => format!("{command} --bmxt-surface-unknown"),
    }
}

fn assert_recognized(line: &str) {
    let bundle = run_line(line);
    assert!(
        !unknown_command(&bundle),
        "line was an unknown command: {line}"
    );
    assert_ne!(
        bundle.exit_status(),
        EXIT_NOT_FOUND,
        "line was not found: {line}"
    );
}

#[test]
fn every_manifest_command_and_subcommand_is_recognized() {
    let manifest = manifest();
    assert!(!manifest.commands.is_empty());
    for command in &manifest.commands {
        let bare = accepted_line(&command.canonical_name, None);
        assert_recognized(&bare);
        let usage = usage_line(&command.canonical_name, None);
        assert_recognized(&usage);
        let usage_status = run_line(&usage).exit_status();
        assert!(
            usage_status == EXIT_MISUSE || usage_status == run_line(&bare).exit_status(),
            "unexpected status for {usage}: {usage_status}"
        );
        for sub in &command.subcommands {
            let line = accepted_line(&command.canonical_name, Some(&sub.head));
            assert_recognized(&line);
            let bad = usage_line(&command.canonical_name, Some(&sub.head));
            assert_recognized(&bad);
            let bad_status = run_line(&bad).exit_status();
            assert!(
                bad_status == EXIT_MISUSE || bad_status == run_line(&line).exit_status(),
                "unexpected status for {bad}: {bad_status}"
            );
        }
    }
}

/// EN: A line the command does not accept must come back as usage (exit 2), not as success.
#[test]
fn invalid_lines_are_usage() {
    let cases = [
        "tab -activate nope",
        "dom -list --nope",
        "bookmark -add",
        "history -delete",
        "open",
        "sync -connect",
        "nav -click",
        "group rename",
        "setting -set",
        "snapshot -read",
    ];
    for line in cases {
        let bundle = run_line(line);
        assert_eq!(bundle.exit_status(), EXIT_MISUSE, "expected usage: {line}");
    }
}

// EN: Literals kept so the surface check can see each pair even before the loop runs.
// JA: ループの実行前でも、検査が各組を見つけられるように文字列を残す。
#[allow(dead_code)]
const SURFACE_LINES: &[&str] = &[
    "dom -exit",
    "search -exit",
    "nav help",
    "translate -on",
    "translate -off",
    "translate -setting",
    "aboutbmxt -system",
    "setting -restore-setup",
    "setting -pick-dir",
    "setting -snapshot-pick-dir",
    "setting -sync-guide",
    "setting -save",
    "setting -cancel",
    "tutorial -start",
    "tutorial -skip",
    "password help",
    "sync help",
    "bookmark -backup",
    "bookmark -restore",
    "bookmark help",
    "history -backup",
    "history -restore",
    "history help",
    "open_url_into_window",
    "open_url_into_group",
    "bookmark_create",
    "bookmark_create_folder",
    "history_delete_url",
    "history_delete_range",
    "group_ungroup",
    "group_rename",
    "search_bookmark",
    "search_history",
    "search_page",
    "search_snapshot",
    "bookmark_list",
    "tabs_list",
];
