use crate::cmd::helpers::{self, normalize_token};
use crate::ir::{
    effects, msg_key, msg_param, msgs, msgs_with_prompt, ui, DispatchBundle, HostEffect, UiAction,
};
use crate::line_parse::strip_invisible_format_chars;

const USAGE_KEYS: &[&str] = &[
    "cmd.dom.usage.line1",
    "cmd.dom.usage.line2",
    "cmd.dom.usage.line3",
    "cmd.dom.usage.listDetail",
    "cmd.dom.usage.patternDetail",
];

const HOST_PAGE_ACTIVE_TOKEN: &str = "__HOST_DOM_PAGE_ACTIVE__";

const MAX_DEVICE_ID_BYTES: usize = 64;

/** EN: Defaults match `dom-scroll-scan.ts` / CLI peer oneshot. */
const DEFAULT_SCROLL_STEP_VH: i64 = 100;
const DEFAULT_SCROLL_MAX: i64 = 8;
const DEFAULT_SCROLL_STABLE: i64 = 2;

#[derive(Debug, Clone, PartialEq, Eq)]
struct DomListOptions {
    picker_mode: String,
    flavor: String,
    show_tag: bool,
    pattern: String,
    device_id: String,
    tab_id: i64,
    scope: String,
    scroll_scan: bool,
    scroll_step_vh: i64,
    scroll_max: i64,
    scroll_stable: i64,
    show_paths: bool,
}

fn normalize_dom_pattern(raw: &str) -> String {
    let t = strip_invisible_format_chars(raw.trim());
    let chars: Vec<char> = t.chars().collect();
    if chars.len() >= 2 {
        let a = chars[0];
        let b = chars[chars.len() - 1];
        if (a == '"' && b == '"') || (a == '\'' && b == '\'') {
            return strip_invisible_format_chars(
                chars[1..chars.len() - 1].iter().collect::<String>().trim(),
            );
        }
    }
    t
}

fn parse_dom_picker_mode(token: &str) -> Option<&'static str> {
    match token {
        "--normal" => Some("normal"),
        "--with" => Some("with"),
        _ => None,
    }
}

fn parse_dom_flavor(token: &str) -> Option<&'static str> {
    match token {
        "--html" => Some("--html"),
        "--react" => Some("--react"),
        _ => None,
    }
}

fn sanitize_device_id(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_DEVICE_ID_BYTES {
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

fn parse_nonneg_i64(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 16 {
        return None;
    }
    let Ok(n) = trimmed.parse::<i64>() else {
        return None;
    };
    if n < 0 {
        return None;
    }
    Some(n)
}

fn parse_u32_like(raw: &str) -> Option<i64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > 8 {
        return None;
    }
    let Ok(n) = trimmed.parse::<i64>() else {
        return None;
    };
    if n < 0 {
        return None;
    }
    Some(n)
}

fn parse_dom_list_line(trimmed: &str) -> Option<DomListOptions> {
    let parts: Vec<String> = trimmed
        .split_whitespace()
        .filter(|p| !p.is_empty())
        .map(|p| p.to_string())
        .collect();
    if parts.len() < 2 {
        return None;
    }
    if normalize_token(&parts[0]) != "dom" || normalize_token(&parts[1]) != "-list" {
        return None;
    }

    let mut picker_mode = "normal".to_string();
    let mut flavor = "--html".to_string();
    let mut show_tag = false;
    let mut pattern_parts: Vec<String> = Vec::new();
    let mut device_id = String::new();
    let mut tab_id: i64 = -1;
    let mut scope = "document".to_string();
    let mut scroll_scan = false;
    let mut scroll_step_vh = DEFAULT_SCROLL_STEP_VH;
    let mut scroll_max = DEFAULT_SCROLL_MAX;
    let mut scroll_stable = DEFAULT_SCROLL_STABLE;
    let mut show_paths = false;
    let mut i = 2usize;
    while i < parts.len() {
        let token = normalize_token(&parts[i]);
        if let Some(mode) = parse_dom_picker_mode(&token) {
            picker_mode = mode.to_string();
            i += 1;
            continue;
        }
        if let Some(flav) = parse_dom_flavor(&token) {
            flavor = flav.to_string();
            i += 1;
            continue;
        }
        if token == "--tag" {
            show_tag = true;
            i += 1;
            continue;
        }
        if token == "--document" {
            scope = "document".to_string();
            i += 1;
            continue;
        }
        if token == "--viewport" {
            scope = "viewport".to_string();
            i += 1;
            continue;
        }
        if token == "--device" {
            let Some(raw) = parts.get(i + 1) else {
                return None;
            };
            let Some(id) = sanitize_device_id(raw) else {
                return None;
            };
            if !device_id.is_empty() {
                return None;
            }
            device_id = id;
            i += 2;
            continue;
        }
        if token == "--tab" {
            let Some(raw) = parts.get(i + 1) else {
                return None;
            };
            let Some(id) = parse_nonneg_i64(raw) else {
                return None;
            };
            if tab_id >= 0 {
                return None;
            }
            tab_id = id;
            i += 2;
            continue;
        }
        if token == "--scroll-scan" {
            scroll_scan = true;
            i += 1;
            continue;
        }
        if token == "--scroll-step-vh" {
            let Some(raw) = parts.get(i + 1) else {
                return None;
            };
            let Some(n) = parse_u32_like(raw) else {
                return None;
            };
            scroll_step_vh = n;
            i += 2;
            continue;
        }
        if token == "--scroll-max" {
            let Some(raw) = parts.get(i + 1) else {
                return None;
            };
            let Some(n) = parse_u32_like(raw) else {
                return None;
            };
            scroll_max = n;
            i += 2;
            continue;
        }
        if token == "--paths" {
            show_paths = true;
            i += 1;
            continue;
        }
        if token == "--scroll-stable" {
            let Some(raw) = parts.get(i + 1) else {
                return None;
            };
            let Some(n) = parse_u32_like(raw) else {
                return None;
            };
            scroll_stable = n;
            i += 2;
            continue;
        }
        if token.starts_with("--") {
            return None;
        }
        pattern_parts.push(parts[i].clone());
        i += 1;
    }

    // EN: Peer inventory requires both --device and --tab.
    // JA: peer 取得は --device と --tab の両方が必要。
    if !device_id.is_empty() && tab_id < 0 {
        return None;
    }

    if picker_mode != "with" {
        show_tag = false;
    }

    Some(DomListOptions {
        picker_mode,
        flavor,
        show_tag,
        pattern: normalize_dom_pattern(&pattern_parts.join(" ")),
        device_id,
        tab_id,
        scope,
        scroll_scan,
        scroll_step_vh,
        scroll_max,
        scroll_stable,
        show_paths,
    })
}

fn usage_msgs(extra: crate::ir::Msg) -> DispatchBundle {
    let mut msgs_vec = vec![extra];
    for key in USAGE_KEYS {
        msgs_vec.push(msg_key(key));
    }
    msgs(msgs_vec)
}

fn run_list(args: &[String]) -> DispatchBundle {
    let line: String = args
        .iter()
        .map(|a| strip_invisible_format_chars(a))
        .collect::<Vec<_>>()
        .join(" ");
    let Some(parsed) = parse_dom_list_line(&line) else {
        return usage_msgs(msg_key("cmd.dom.error.listUsage"));
    };
    effects(vec![HostEffect::DomList {
        flavor: parsed.flavor,
        pattern: parsed.pattern,
        picker_mode: parsed.picker_mode,
        show_tag: if parsed.show_tag {
            "true".to_string()
        } else {
            "false".to_string()
        },
        device_id: parsed.device_id,
        tab_id: parsed.tab_id,
        scope: parsed.scope,
        scroll_scan: if parsed.scroll_scan {
            "true".to_string()
        } else {
            "false".to_string()
        },
        scroll_step_vh: parsed.scroll_step_vh,
        scroll_max: parsed.scroll_max,
        scroll_stable: parsed.scroll_stable,
        show_paths: if parsed.show_paths {
            "true".to_string()
        } else {
            "false".to_string()
        },
    }])
}

fn run_dom_setting(args: &[String]) -> DispatchBundle {
    if args.len() == 2 {
        return msgs_with_prompt(
            vec![
                msg_key("dom.setting.choose"),
                msg_param(
                    "dom.setting.pageActiveCurrent",
                    "token",
                    HOST_PAGE_ACTIVE_TOKEN,
                ),
            ],
            "dom -setting ",
        );
    }
    if args.len() == 3 {
        if normalize_token(&args[2]) != "-page-active" {
            return usage_msgs(msg_param("cmd.dom.error.unknownOption", "option", &args[2]));
        }
        return msgs_with_prompt(
            vec![
                msg_param("dom.pageActive.choose", "options", "--auto | --manual"),
                msg_param(
                    "dom.setting.pageActiveCurrent",
                    "token",
                    HOST_PAGE_ACTIVE_TOKEN,
                ),
            ],
            "dom -setting -page-active ",
        );
    }
    if args.len() == 4 && normalize_token(&args[2]) == "-page-active" {
        let mode = match normalize_token(&args[3]).as_str() {
            "--auto" => Some("auto"),
            "--manual" => Some("manual"),
            _ => None,
        };
        if let Some(mode) = mode {
            return ui(UiAction::SetMode {
                feature_id: "dom".to_string(),
                mode: mode.to_string(),
            });
        }
    }
    usage_msgs(msg_key("cmd.dom.error.listUsage"))
}

pub fn run(args: &[String]) -> DispatchBundle {
    let first_lc = match helpers::require_second_token("dom", args, USAGE_KEYS) {
        Ok(v) => v,
        Err(bundle) => return bundle,
    };

    match first_lc.as_str() {
        "-list" => run_list(args),
        "-exit" => {
            if args.len() != 3
                || normalize_token(args.get(2).map(String::as_str).unwrap_or("")) != "-list"
            {
                return usage_msgs(msg_key("cmd.dom.error.exitListUsage"));
            }
            ui(UiAction::ClosePicker {
                slot: "dom".to_string(),
            })
        }
        "-setting" => run_dom_setting(args),
        _ => {
            let option = args.get(1).map(String::as_str).unwrap_or("");
            usage_msgs(msg_param("cmd.dom.error.internal", "option", option))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::ir::DispatchBundle;

    fn effect_dom_list(line: &str) -> HostEffect {
        let args: Vec<String> = line.split_whitespace().map(|s| s.to_string()).collect();
        match run(&args) {
            DispatchBundle::Effects { effects, .. } => effects.into_iter().next().expect("effect"),
            other => panic!("expected effects, got {other:?}"),
        }
    }

    #[test]
    fn local_defaults() {
        let HostEffect::DomList {
            flavor,
            pattern,
            picker_mode,
            show_tag,
            device_id,
            tab_id,
            scope,
            scroll_scan,
            scroll_step_vh,
            scroll_max,
            scroll_stable,
            show_paths,
        } = effect_dom_list("dom -list")
        else {
            panic!("DomList");
        };
        assert_eq!(flavor, "--html");
        assert_eq!(pattern, "");
        assert_eq!(picker_mode, "normal");
        assert_eq!(show_tag, "false");
        assert_eq!(device_id, "");
        assert_eq!(tab_id, -1);
        assert_eq!(scope, "document");
        assert_eq!(scroll_scan, "false");
        assert_eq!(scroll_step_vh, DEFAULT_SCROLL_STEP_VH);
        assert_eq!(scroll_max, DEFAULT_SCROLL_MAX);
        assert_eq!(scroll_stable, DEFAULT_SCROLL_STABLE);
        assert_eq!(show_paths, "false");
    }

    #[test]
    fn paths_flag() {
        let HostEffect::DomList { show_paths, .. } = effect_dom_list("dom -list --paths") else {
            panic!("DomList");
        };
        assert_eq!(show_paths, "true");
    }

    #[test]
    fn peer_scroll_scan_flags() {
        let HostEffect::DomList {
            device_id,
            tab_id,
            scope,
            flavor,
            scroll_scan,
            scroll_step_vh,
            scroll_max,
            scroll_stable,
            ..
        } = effect_dom_list(
            "dom -list --device abc123 --tab 9 --viewport --html --scroll-scan --scroll-max 4 --scroll-step-vh 80 --scroll-stable 2",
        )
        else {
            panic!("DomList");
        };
        assert_eq!(device_id, "abc123");
        assert_eq!(tab_id, 9);
        assert_eq!(scope, "viewport");
        assert_eq!(flavor, "--html");
        assert_eq!(scroll_scan, "true");
        assert_eq!(scroll_step_vh, 80);
        assert_eq!(scroll_max, 4);
        assert_eq!(scroll_stable, 2);
    }

    #[test]
    fn device_without_tab_is_usage() {
        let args = vec![
            "dom".to_string(),
            "-list".to_string(),
            "--device".to_string(),
            "abc".to_string(),
        ];
        match run(&args) {
            DispatchBundle::Msgs { .. } => {}
            other => panic!("expected msgs usage, got {other:?}"),
        }
    }

    #[test]
    fn with_react_tag_pattern() {
        let HostEffect::DomList {
            flavor,
            pattern,
            picker_mode,
            show_tag,
            ..
        } = effect_dom_list("dom -list --with --react --tag pat")
        else {
            panic!("DomList");
        };
        assert_eq!(flavor, "--react");
        assert_eq!(pattern, "pat");
        assert_eq!(picker_mode, "with");
        assert_eq!(show_tag, "true");
    }
}
