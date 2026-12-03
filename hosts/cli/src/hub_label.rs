//! EN: Hub-facing display-name prefixes so extensions can tell daemon vs direct CLI.
//! JA: 拡張が daemon 直結と CLI 直結を見分けられるよう、ハブ向け表示名に接頭辞を付ける。

/// EN: Role of the process that owns the Family WebRTC hub / door.
/// JA: Family WebRTC ハブ／door を所有するプロセスの役割。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HubConnectionRole {
    /// EN: `bmxt daemon` owns the door and browser tunnels.
    /// JA: `bmxt daemon` が door とブラウザトンネルを所有。
    Daemon,
    /// EN: Interactive CLI owns the door (no daemon).
    /// JA: 対話 CLI が door を所有（daemon なし）。
    DirectCli,
}

const DAEMON_PREFIX: &str = "daemon-";
const CLI_PREFIX: &str = "CLI-";

/**
 * EN: Strip a prior hub role prefix so re-labeling stays idempotent.
 * JA: 既存のハブ役割接頭辞を外し、付け直しを冪等にする。
 */
pub fn strip_hub_role_prefix(name: &str) -> &str {
    let trimmed = name.trim();
    if let Some(rest) = trimmed.strip_prefix(DAEMON_PREFIX) {
        return rest;
    }
    if let Some(rest) = trimmed.strip_prefix(CLI_PREFIX) {
        return rest;
    }
    trimmed
}

/**
 * EN: Build the display name advertised on the hub (door hello / handshake / mesh).
 * JA: ハブ上で広告する表示名（door hello／握手／mesh）を組み立てる。
 */
pub fn hub_connection_display_name(base: &str, role: HubConnectionRole) -> String {
    let stripped = strip_hub_role_prefix(base);
    let body = if stripped.is_empty() {
        "terminal"
    } else {
        stripped
    };
    match role {
        HubConnectionRole::Daemon => format!("{DAEMON_PREFIX}{body}"),
        HubConnectionRole::DirectCli => format!("{CLI_PREFIX}{body}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn prefixes_daemon_and_direct_cli() {
        assert_eq!(
            hub_connection_display_name("terminal@lQTA6W", HubConnectionRole::Daemon),
            "daemon-terminal@lQTA6W"
        );
        assert_eq!(
            hub_connection_display_name("terminal@lQTA6W", HubConnectionRole::DirectCli),
            "CLI-terminal@lQTA6W"
        );
    }

    #[test]
    fn relabel_is_idempotent() {
        let daemon = hub_connection_display_name("terminal@x", HubConnectionRole::Daemon);
        assert_eq!(
            hub_connection_display_name(&daemon, HubConnectionRole::Daemon),
            "daemon-terminal@x"
        );
        assert_eq!(
            hub_connection_display_name(&daemon, HubConnectionRole::DirectCli),
            "CLI-terminal@x"
        );
    }
}
