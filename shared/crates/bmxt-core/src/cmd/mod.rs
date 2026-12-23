use crate::ir::DispatchBundle;

pub mod aboutbmxt;
pub mod back;
pub mod clear;
pub mod close;
pub mod dom;
pub mod exit;
pub mod forward;
pub mod group;
pub mod help_cmd;
pub mod nav;
pub mod picker;
pub mod reload;
pub mod search;
pub mod session;
pub mod setting;
pub mod snapshot;
pub mod tabs;
pub mod translate;

pub mod tutorial;

pub mod sync;

pub mod password;

pub mod bookmark;

pub mod history_cmd;

pub mod open;

pub mod jump;

pub mod move_cmd;

pub mod new_window;

pub mod window_cmd;

pub mod setup;

pub(crate) mod helpers;

pub fn run_command(canonical: &str, args: &[String]) -> DispatchBundle {
    if let Some(bundle) = help_cmd::try_section_help(canonical, args) {
        return bundle;
    }
    match canonical {
        "clear" => clear::run(args),
        "back" => back::run(args),
        "close" => close::run(args),
        "forward" => forward::run(args),
        "reload" => reload::run(args),
        "dom" => dom::run(args),
        "exit" => exit::run(args),
        "search" => search::run(args),
        "group" => group::run(args),
        "help" => help_cmd::run(args),
        "tab" => tabs::run(args),
        "nav" => nav::run(args),
        "translate" => translate::run(args),
        "aboutbmxt" => aboutbmxt::run(args),
        "session" => session::run(args),
        "snapshot" => snapshot::run(args),
        "picker" => picker::run(args),
        "setting" => setting::run(args),
        "tutorial" => tutorial::run(args),
        "sync" => sync::run(args),
        "password" => password::run(args),
        "bookmark" => bookmark::run(args),
        "history" => history_cmd::run(args),
        "open" => open::run(args),
        "jump" => jump::run(args),
        "move" => move_cmd::run(args),
        "new-window" => new_window::run(args),
        "window" => window_cmd::run(args),
        "setup" => setup::run(args),
        _ => crate::ir::msgs(vec![crate::ir::msg_param(
            "cmd.error.internalUnhandled",
            "command",
            canonical,
        )]),
    }
}

pub fn all_completion_tokens() -> Vec<String> {
    let mut tokens = Vec::new();
    for meta in crate::generated::all_command_metas() {
        tokens.push(meta.name.to_string());
        for alias in meta.aliases {
            tokens.push((*alias).to_string());
        }
    }
    tokens.sort();
    tokens.dedup();
    tokens
}
