//! EN: Assemble NonInteractive BMXt grammar lines for typed MCP tools.
//! JA: 型付き MCP ツール向け NonInteractive 文法行の組み立て。

/// EN: Longest single argument token, in UTF-8 bytes.
const TOKEN_MAX_BYTES: usize = 24_000;

/**
 * EN: Reject empty / whitespace / `|` / control chars so assembled lines stay one token per arg.
 * JA: 空・空白・`|`・制御文字を拒否し、組み立て行を引数1トークンずつに保つ。
 */
pub fn require_token(label: &str, value: &str) -> Result<String, String> {
    let trimmed = value.trim();
    if trimmed.is_empty() {
        return Err(format!("{label} must be a non-empty token"));
    }
    if trimmed
        .chars()
        .any(|c| c.is_whitespace() || c == '|' || c == '\0')
    {
        return Err(format!(
            "{label} must not contain whitespace or '|'; use bmxt_run for complex grammar lines"
        ));
    }
    if trimmed.len() > TOKEN_MAX_BYTES {
        return Err(format!("{label} is too long"));
    }
    Ok(trimmed.to_string())
}

fn push_flag(parts: &mut Vec<String>, on: bool, flag: &str) {
    if on {
        parts.push(flag.to_string());
    }
}

fn push_opt_device(parts: &mut Vec<String>, device: Option<&str>) -> Result<(), String> {
    if let Some(raw) = device {
        let id = require_token("device", raw)?;
        parts.push("--device".to_string());
        parts.push(id);
    }
    Ok(())
}

/// EN: `sync -status`
pub fn line_sync_status() -> String {
    "sync -status".to_string()
}

/// EN: `sync -members`
pub fn line_sync_members() -> String {
    "sync -members".to_string()
}

/// EN: `setting -list`
pub fn line_setting_list() -> String {
    "setting -list".to_string()
}

/**
 * EN: `tab -list` with optional `--peers` / `--device <id>` / `-url`.
 * JA: 任意フラグ付き `tab -list`。
 */
pub fn line_tab_list(peers: bool, device: Option<&str>, url: bool) -> Result<String, String> {
    let mut parts = vec!["tab".to_string(), "-list".to_string()];
    push_flag(&mut parts, url, "-url");
    push_flag(&mut parts, peers, "--peers");
    push_opt_device(&mut parts, device)?;
    Ok(parts.join(" "))
}

/**
 * EN: `bookmark -list` with optional `--peers` / `--device` / query token.
 */
pub fn line_bookmark_list(
    peers: bool,
    device: Option<&str>,
    query: Option<&str>,
) -> Result<String, String> {
    let mut parts = vec!["bookmark".to_string(), "-list".to_string()];
    push_flag(&mut parts, peers, "--peers");
    push_opt_device(&mut parts, device)?;
    if let Some(raw) = query {
        parts.push(require_token("query", raw)?);
    }
    Ok(parts.join(" "))
}

/**
 * EN: `history -list` with optional `--peers` / `--device` / query token.
 */
pub fn line_history_list(
    peers: bool,
    device: Option<&str>,
    query: Option<&str>,
) -> Result<String, String> {
    let mut parts = vec!["history".to_string(), "-list".to_string()];
    push_flag(&mut parts, peers, "--peers");
    push_opt_device(&mut parts, device)?;
    if let Some(raw) = query {
        parts.push(require_token("query", raw)?);
    }
    Ok(parts.join(" "))
}

/**
 * EN: `search -list` with optional query / `--peers` / `--device`.
 */
pub fn line_search_list(
    query: Option<&str>,
    peers: bool,
    device: Option<&str>,
) -> Result<String, String> {
    let mut parts = vec!["search".to_string(), "-list".to_string()];
    push_flag(&mut parts, peers, "--peers");
    push_opt_device(&mut parts, device)?;
    if let Some(raw) = query {
        parts.push(require_token("query", raw)?);
    }
    Ok(parts.join(" "))
}

/**
 * EN: Shared-grammar `dom -list --device <id> --tab <n>` plus optional flavor / viewport / scroll-scan.
 */
pub fn line_dom_list(
    device: &str,
    tab: u32,
    viewport: bool,
    html: bool,
    react: bool,
    scroll_scan: bool,
) -> Result<String, String> {
    let device_id = require_token("device", device)?;
    let mut parts = vec![
        "dom".to_string(),
        "-list".to_string(),
        "--device".to_string(),
        device_id,
        "--tab".to_string(),
        tab.to_string(),
    ];
    push_flag(&mut parts, viewport, "--viewport");
    if react {
        parts.push("--react".to_string());
    } else if html {
        parts.push("--html".to_string());
    }
    push_flag(&mut parts, scroll_scan, "--scroll-scan");
    // EN: MCP remote lists default to showing paths (todo §47).
    parts.push("--paths".to_string());
    Ok(parts.join(" "))
}

/**
 * EN: `tab -activate <tabId> [--device <id>] [--focus]`
 */
pub fn line_tab_activate(
    tab_id: &str,
    device: Option<&str>,
    focus: bool,
) -> Result<String, String> {
    let id = require_token("tab_id", tab_id)?;
    let mut parts = vec!["tab".to_string(), "-activate".to_string(), id];
    push_opt_device(&mut parts, device)?;
    push_flag(&mut parts, focus, "--focus");
    Ok(parts.join(" "))
}

/**
 * EN: `tab -shot --device <id> --tab <n> [--quality <0-100>]`
 */
pub fn line_tab_shot(device: &str, tab: u32, quality: Option<u32>) -> Result<String, String> {
    let device_id = require_token("device", device)?;
    let mut parts = vec![
        "tab".to_string(),
        "-shot".to_string(),
        "--device".to_string(),
        device_id,
        "--tab".to_string(),
        tab.to_string(),
    ];
    if let Some(q) = quality {
        if q > 100 {
            return Err("quality must be 0..=100".to_string());
        }
        parts.push("--quality".to_string());
        parts.push(q.to_string());
    }
    Ok(parts.join(" "))
}

/**
 * EN: `tab -send <deviceId> <url>` (mutating).
 */
pub fn line_tab_send(device: &str, url: &str, group: Option<&str>) -> Result<String, String> {
    let device_id = require_token("device", device)?;
    let url_token = require_token("url", url)?;
    let mut parts = vec!["tab".to_string(), "-send".to_string(), device_id, url_token];
    if let Some(raw) = group {
        let g = require_token("group", raw)?;
        parts.push("--group".to_string());
        parts.push(g);
    }
    Ok(parts.join(" "))
}

/**
 * EN: Bare `http(s)://…` open line (mutating on a connected peer via resident rules).
 */
pub fn line_open_url(url: &str) -> Result<String, String> {
    let url_token = require_token("url", url)?;
    let lower = url_token.to_ascii_lowercase();
    if !(lower.starts_with("https://") || lower.starts_with("http://")) {
        return Err("url must start with http:// or https://".to_string());
    }
    Ok(url_token)
}

/**
 * EN: `bookmark -send <deviceId> --open|--save|--both <url>` (mutating).
 */
pub fn line_bookmark_send(device: &str, url: &str, mode: &str) -> Result<String, String> {
    let device_id = require_token("device", device)?;
    let url_token = require_token("url", url)?;
    let mode_token = require_token("mode", mode)?;
    let flag = match mode_token.as_str() {
        "open" => "--open",
        "save" => "--save",
        "both" => "--both",
        _ => {
            return Err("mode must be one of: open, save, both".to_string());
        }
    };
    Ok(format!("bookmark -send {device_id} {flag} {url_token}"))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tab_list_peers_and_device() {
        let line = line_tab_list(true, Some("abc"), false).unwrap();
        assert_eq!(line, "tab -list --peers --device abc");
    }

    #[test]
    fn reject_whitespace_token() {
        assert!(require_token("q", "a b").is_err());
        assert!(require_token("q", "a|b").is_err());
    }

    #[test]
    fn tab_send_with_group() {
        let line = line_tab_send("dev1", "https://example.com", Some("Work")).unwrap();
        assert_eq!(line, "tab -send dev1 https://example.com --group Work");
    }

    #[test]
    fn bookmark_send_modes() {
        assert_eq!(
            line_bookmark_send("d", "https://x.test", "save").unwrap(),
            "bookmark -send d --save https://x.test"
        );
        assert!(line_bookmark_send("d", "https://x.test", "nope").is_err());
    }

    #[test]
    fn open_url_requires_scheme() {
        assert!(line_open_url("example.com").is_err());
        assert_eq!(
            line_open_url("https://example.com").unwrap(),
            "https://example.com"
        );
    }

    #[test]
    fn tab_shot_assembles_flags() {
        let line = line_tab_shot("peer1", 3, None).unwrap();
        assert_eq!(line, "tab -shot --device peer1 --tab 3");
        let with_q = line_tab_shot("peer1", 3, Some(40)).unwrap();
        assert_eq!(with_q, "tab -shot --device peer1 --tab 3 --quality 40");
        assert!(line_tab_shot("peer1", 3, Some(101)).is_err());
    }

    #[test]
    fn dom_list_assembles_cli_flags() {
        let line = line_dom_list("peer1", 3, true, false, true, false).unwrap();
        assert_eq!(
            line,
            "dom -list --device peer1 --tab 3 --viewport --react --paths"
        );
        let scanned = line_dom_list("peer1", 3, false, true, false, true).unwrap();
        assert_eq!(
            scanned,
            "dom -list --device peer1 --tab 3 --html --scroll-scan --paths"
        );
    }
}
