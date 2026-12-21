//! EN: Optional `bmxt setup` spokes (todo §33.7): autostart registration for `bmxt daemon run`
//!     (systemd user unit / launchd agent / HKCU Run key) and Cursor MCP client config.
//!     External programs are spawned with fixed names and separate arguments (no shell).
//! JA: `bmxt setup` の任意スポーク（todo §33.7）。`bmxt daemon run` の自動起動登録（systemd user /
//!     launchd / HKCU Run）と Cursor の MCP 設定。外部プログラムは固定名・個別引数で起動（シェル不使用）。

use std::path::{Path, PathBuf};
use std::process::Command;

use anyhow::{anyhow, Context, Result};

const SYSTEMD_UNIT_NAME: &str = "bmxt-daemon.service";
const LAUNCHD_LABEL: &str = "com.bmxt.daemon";
const WINDOWS_RUN_VALUE: &str = "BMXt";
const MCP_SERVER_KEY: &str = "bmxt";
const MAX_MCP_CONFIG_BYTES: u64 = 1024 * 1024;

fn home_dir() -> Result<PathBuf> {
    dirs::home_dir().ok_or_else(|| anyhow!("no home directory"))
}

fn current_exe() -> Result<PathBuf> {
    std::env::current_exe().context("resolve bmxt executable")
}

/** EN: Executable path must be absolute and free of characters that need unit/plist escaping tricks. */
pub fn is_registrable_exe_path(path: &Path) -> bool {
    let Some(text) = path.to_str() else {
        return false;
    };
    if text.is_empty() || !path.is_absolute() {
        return false;
    }
    for ch in text.chars() {
        if ch.is_control() || ch == '"' || ch == '%' {
            return false;
        }
        if !cfg!(windows) && matches!(ch, '\\' | '$' | '`') {
            return false;
        }
    }
    true
}

pub fn systemd_unit_path() -> Result<PathBuf> {
    Ok(dirs::config_dir()
        .ok_or_else(|| anyhow!("no config dir"))?
        .join("systemd")
        .join("user")
        .join(SYSTEMD_UNIT_NAME))
}

pub fn launchd_plist_path() -> Result<PathBuf> {
    Ok(home_dir()?
        .join("Library")
        .join("LaunchAgents")
        .join(format!("{LAUNCHD_LABEL}.plist")))
}

pub fn render_systemd_unit(exe: &Path) -> String {
    format!(
        "[Unit]\nDescription=BMXt connection host (bmxt daemon)\n\n[Service]\nExecStart=\"{}\" daemon run\nRestart=on-failure\n\n[Install]\nWantedBy=default.target\n",
        exe.display()
    )
}

fn xml_escape(raw: &str) -> String {
    crate::setup_page::escape_html(raw)
}

pub fn render_launchd_plist(exe: &Path) -> String {
    format!(
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<!DOCTYPE plist PUBLIC \"-//Apple//DTD PLIST 1.0//EN\" \"http://www.apple.com/DTDs/PropertyList-1.0.dtd\">\n<plist version=\"1.0\">\n<dict>\n  <key>Label</key><string>{LAUNCHD_LABEL}</string>\n  <key>ProgramArguments</key>\n  <array><string>{}</string><string>daemon</string><string>run</string></array>\n  <key>RunAtLoad</key><true/>\n</dict>\n</plist>\n",
        xml_escape(&exe.display().to_string())
    )
}

/** EN: Whether an autostart entry already exists (shown as a warning before overwriting). */
pub fn autostart_exists() -> bool {
    if cfg!(target_os = "linux") {
        return systemd_unit_path().map(|p| p.exists()).unwrap_or(false);
    }
    if cfg!(target_os = "macos") {
        return launchd_plist_path().map(|p| p.exists()).unwrap_or(false);
    }
    if cfg!(windows) {
        return Command::new("reg")
            .args([
                "query",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                WINDOWS_RUN_VALUE,
            ])
            .output()
            .map(|o| o.status.success())
            .unwrap_or(false);
    }
    false
}

fn run_checked(program: &str, args: &[&str]) -> Result<()> {
    let status = Command::new(program)
        .args(args)
        .status()
        .with_context(|| format!("spawn {program}"))?;
    if !status.success() {
        return Err(anyhow!("{program} exited with {status}"));
    }
    Ok(())
}

/**
 * EN: Register `bmxt daemon run` to start at login. Returns a human-readable location.
 * JA: ログイン時に `bmxt daemon run` を起動するよう登録する。登録先の説明を返す。
 */
pub fn register_autostart() -> Result<String> {
    let exe = current_exe()?;
    if !is_registrable_exe_path(&exe) {
        return Err(anyhow!(
            "unsupported executable path for autostart: {}",
            exe.display()
        ));
    }
    if cfg!(target_os = "linux") {
        let path = systemd_unit_path()?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&path, render_systemd_unit(&exe))
            .with_context(|| format!("write {}", path.display()))?;
        run_checked("systemctl", &["--user", "daemon-reload"])?;
        run_checked("systemctl", &["--user", "enable", SYSTEMD_UNIT_NAME])?;
        return Ok(path.display().to_string());
    }
    if cfg!(target_os = "macos") {
        let path = launchd_plist_path()?;
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)?;
        }
        std::fs::write(&path, render_launchd_plist(&exe))
            .with_context(|| format!("write {}", path.display()))?;
        return Ok(path.display().to_string());
    }
    if cfg!(windows) {
        let value = format!("\"{}\" daemon run", exe.display());
        run_checked(
            "reg",
            &[
                "add",
                r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                "/v",
                WINDOWS_RUN_VALUE,
                "/t",
                "REG_SZ",
                "/d",
                value.as_str(),
                "/f",
            ],
        )?;
        return Ok(format!(r"HKCU\...\Run\{WINDOWS_RUN_VALUE}"));
    }
    Err(anyhow!("autostart is not supported on this platform"))
}

/**
 * EN: Remove the login autostart entry created by `register_autostart`. Returns its location.
 *     A running daemon is not stopped (use `bmxt daemon -close`).
 * JA: `register_autostart` で作った自動起動を解除する。登録先の説明を返す。
 *     稼働中の daemon は止めない（`bmxt daemon -close` を使う）。
 */
pub fn unregister_autostart() -> Result<String> {
    if cfg!(target_os = "linux") {
        let path = systemd_unit_path()?;
        if path.exists() {
            run_checked("systemctl", &["--user", "disable", SYSTEMD_UNIT_NAME])?;
            std::fs::remove_file(&path).with_context(|| format!("remove {}", path.display()))?;
            run_checked("systemctl", &["--user", "daemon-reload"])?;
        }
        return Ok(path.display().to_string());
    }
    if cfg!(target_os = "macos") {
        let path = launchd_plist_path()?;
        if path.exists() {
            std::fs::remove_file(&path).with_context(|| format!("remove {}", path.display()))?;
        }
        return Ok(path.display().to_string());
    }
    if cfg!(windows) {
        if autostart_exists() {
            run_checked(
                "reg",
                &[
                    "delete",
                    r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run",
                    "/v",
                    WINDOWS_RUN_VALUE,
                    "/f",
                ],
            )?;
        }
        return Ok(format!(r"HKCU\...\Run\{WINDOWS_RUN_VALUE}"));
    }
    Err(anyhow!("autostart is not supported on this platform"))
}

pub fn cursor_mcp_config_path() -> Result<PathBuf> {
    Ok(home_dir()?.join(".cursor").join("mcp.json"))
}

fn read_mcp_config(path: &Path) -> Result<serde_json::Map<String, serde_json::Value>> {
    if !path.exists() {
        return Ok(serde_json::Map::new());
    }
    let meta = std::fs::metadata(path)?;
    if !meta.is_file() || meta.len() > MAX_MCP_CONFIG_BYTES {
        return Err(anyhow!("unexpected MCP config file: {}", path.display()));
    }
    let raw = std::fs::read_to_string(path).with_context(|| format!("read {}", path.display()))?;
    if raw.trim().is_empty() {
        return Ok(serde_json::Map::new());
    }
    match serde_json::from_str::<serde_json::Value>(&raw)? {
        serde_json::Value::Object(map) => Ok(map),
        _ => Err(anyhow!(
            "MCP config is not a JSON object: {}",
            path.display()
        )),
    }
}

pub fn mcp_entry_exists() -> bool {
    let Ok(path) = cursor_mcp_config_path() else {
        return false;
    };
    let Ok(map) = read_mcp_config(&path) else {
        return false;
    };
    map.get("mcpServers")
        .and_then(|v| v.get(MCP_SERVER_KEY))
        .is_some()
}

/**
 * EN: Merge `mcpServers.bmxt = { command: <exe>, args: ["mcp"] }`, keeping other entries.
 *     The previous file is kept as `mcp.json.bmxt-backup`.
 * JA: 他の項目を保ったまま `mcpServers.bmxt` を書き込む。旧ファイルは `mcp.json.bmxt-backup`。
 */
pub fn merge_mcp_config(
    map: &mut serde_json::Map<String, serde_json::Value>,
    exe: &Path,
) -> Result<()> {
    let servers = map
        .entry("mcpServers")
        .or_insert_with(|| serde_json::Value::Object(serde_json::Map::new()));
    let Some(servers) = servers.as_object_mut() else {
        return Err(anyhow!("mcpServers is not an object"));
    };
    servers.insert(
        MCP_SERVER_KEY.to_string(),
        serde_json::json!({ "command": exe.display().to_string(), "args": ["mcp"] }),
    );
    Ok(())
}

pub fn write_cursor_mcp_config() -> Result<String> {
    let exe = current_exe()?;
    let path = cursor_mcp_config_path()?;
    let mut map = read_mcp_config(&path)?;
    if path.exists() {
        let backup = path.with_extension("json.bmxt-backup");
        std::fs::copy(&path, &backup).with_context(|| format!("backup {}", path.display()))?;
    }
    merge_mcp_config(&mut map, &exe)?;
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)?;
    }
    let raw = serde_json::to_string_pretty(&serde_json::Value::Object(map))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, raw)?;
    std::fs::rename(&tmp, &path)?;
    Ok(path.display().to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn systemd_unit_quotes_exe_and_runs_daemon() {
        let unit = render_systemd_unit(Path::new("/usr/local/bin/bmxt"));
        assert!(unit.contains("ExecStart=\"/usr/local/bin/bmxt\" daemon run"));
        assert!(unit.contains("WantedBy=default.target"));
    }

    #[test]
    fn launchd_plist_escapes_path() {
        let plist = render_launchd_plist(Path::new("/Apps/a&b/bmxt"));
        assert!(plist.contains("<string>/Apps/a&amp;b/bmxt</string>"));
    }

    #[cfg(unix)]
    #[test]
    fn exe_path_guard() {
        assert!(is_registrable_exe_path(Path::new("/usr/bin/bmxt")));
        assert!(!is_registrable_exe_path(Path::new("relative/bmxt")));
        assert!(!is_registrable_exe_path(Path::new("/tmp/a\"b")));
        assert!(!is_registrable_exe_path(Path::new("/tmp/%h/bmxt")));
    }

    #[test]
    fn mcp_merge_keeps_other_servers() {
        let mut map: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(r#"{"mcpServers":{"other":{"command":"x"}},"keep":1}"#).unwrap();
        merge_mcp_config(&mut map, Path::new("/usr/bin/bmxt")).unwrap();
        assert_eq!(map["keep"], 1);
        assert_eq!(map["mcpServers"]["other"]["command"], "x");
        assert_eq!(map["mcpServers"]["bmxt"]["args"][0], "mcp");

        let mut bad: serde_json::Map<String, serde_json::Value> =
            serde_json::from_str(r#"{"mcpServers":[]}"#).unwrap();
        assert!(merge_mcp_config(&mut bad, Path::new("/usr/bin/bmxt")).is_err());
    }
}
