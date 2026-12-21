//! EN: Discard pre-§36 Family data after a typed confirmation on the terminal (todo §36).
//!     Old plain-text keys may already have been read, so they are discarded, not migrated.
//!     Discarded: `config.json` familyId / seedB64 (or an older-generation vault), invite / offer /
//!     answer ticket files (config dir + `handshake-ticket-dir`), `door-token` (regenerated).
//!     Kept: device id, display name, `settings.json`, CLI history.
//! JA: §36 以前の Family データを、端末での確認入力のあとに破棄する（todo §36）。平文だった鍵は
//!     既に読まれた可能性があるため移行せず破棄する。端末 ID・表示名・`settings.json`・履歴は残す。

use std::fs;
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Result};
use bmxt_vault::{compare_generation, GenerationCmp};

use crate::config::CliConfig;
use crate::msgs::t_cli;
use crate::security::password_tty;

/** EN: What an old installation left behind. */
#[derive(Debug, Default, PartialEq, Eq)]
pub struct LegacyFindings {
    pub plaintext_config: bool,
    pub older_vault: bool,
    pub tickets: Vec<PathBuf>,
    pub door_token: Option<PathBuf>,
}

impl LegacyFindings {
    pub fn pending(&self) -> bool {
        self.plaintext_config || self.older_vault
    }
}

/**
 * EN: `bmxt-YYYYMMDD-HHMMSS-{invite|offer|answer}.json` written by `write_ticket_file`.
 * JA: `write_ticket_file` が書くチケットファイル名。
 */
pub fn is_ticket_file_name(name: &str) -> bool {
    let Some(rest) = name.strip_prefix("bmxt-") else {
        return false;
    };
    let Some(stem) = rest.strip_suffix(".json") else {
        return false;
    };
    let mut parts = stem.splitn(3, '-');
    let date = parts.next().unwrap_or("");
    let time = parts.next().unwrap_or("");
    let role = parts.next().unwrap_or("");
    date.len() == 8
        && time.len() == 6
        && date.chars().all(|c| c.is_ascii_digit())
        && time.chars().all(|c| c.is_ascii_digit())
        && matches!(role, "invite" | "offer" | "answer")
}

fn ticket_files_in(dir: &Path) -> Vec<PathBuf> {
    let Ok(entries) = fs::read_dir(dir) else {
        return Vec::new();
    };
    let mut found = Vec::new();
    for entry in entries.flatten() {
        let name = entry.file_name();
        let Some(name) = name.to_str() else {
            continue;
        };
        if !is_ticket_file_name(name) {
            continue;
        }
        // EN: Regular files only — never follow a symlink out of the directory.
        let is_file = fs::symlink_metadata(entry.path())
            .map(|meta| meta.file_type().is_file())
            .unwrap_or(false);
        if is_file {
            found.push(entry.path());
        }
    }
    found.sort();
    found
}

/**
 * EN: Inspect config + ticket directories (read only).
 * JA: 設定とチケットのディレクトリを調べる（読み取りのみ）。
 */
pub fn detect(cfg: &CliConfig) -> Result<LegacyFindings> {
    let older_vault = cfg
        .vault
        .as_ref()
        .is_some_and(|doc| compare_generation(doc.key_gen) == GenerationCmp::Older);
    let plaintext_config = cfg.has_legacy_plaintext();
    let mut findings = LegacyFindings {
        plaintext_config,
        older_vault,
        ..LegacyFindings::default()
    };
    if !findings.pending() {
        return Ok(findings);
    }
    let config_dir = CliConfig::config_dir()?;
    let mut tickets = ticket_files_in(&config_dir);
    if let Some(custom) = cfg.handshake_ticket_dir.as_deref() {
        let custom = PathBuf::from(custom);
        if custom != config_dir {
            tickets.extend(ticket_files_in(&custom));
        }
    }
    findings.tickets = tickets;
    let token = crate::door_auth::door_token_path()?;
    if token.is_file() {
        findings.door_token = Some(token);
    }
    Ok(findings)
}

fn print_warning(findings: &LegacyFindings) {
    eprintln!("{}", t_cli("security.vault.cli.purgeTitle", &[]));
    eprintln!("{}", t_cli("security.vault.cli.purgeReason", &[]));
    eprintln!("{}", t_cli("security.vault.cli.purgeTargets", &[]));
    if findings.plaintext_config || findings.older_vault {
        eprintln!("  - {}", t_cli("security.vault.cli.purgeTargetConfig", &[]));
    }
    for ticket in &findings.tickets {
        eprintln!("  - {}", ticket.display());
    }
    if let Some(token) = &findings.door_token {
        eprintln!(
            "  - {}",
            t_cli(
                "security.vault.cli.purgeTargetDoorToken",
                &[("path", &token.display().to_string())]
            )
        );
    }
    eprintln!("{}", t_cli("security.vault.cli.purgeKept", &[]));
    let settings = crate::ui_settings_host::settings_json_path()
        .map(|p| p.display().to_string())
        .unwrap_or_else(|_| "settings.json".to_string());
    eprintln!(
        "{}",
        t_cli(
            "security.vault.cli.purgeBackup",
            &[("settings", settings.as_str())]
        )
    );
    eprintln!("{}", t_cli("security.vault.cli.purgeAfter", &[]));
}

/**
 * EN: Apply the purge (after confirmation). Removes files first, then rewrites config.json.
 * JA: 破棄を実行する（確認後）。先にファイルを消し、最後に config.json を書き直す。
 */
pub fn purge(cfg: &mut CliConfig, findings: &LegacyFindings) -> Result<()> {
    for ticket in &findings.tickets {
        if let Err(err) = fs::remove_file(ticket) {
            if err.kind() != std::io::ErrorKind::NotFound {
                return Err(anyhow!("remove {}: {err}", ticket.display()));
            }
        }
    }
    if let Some(token) = &findings.door_token {
        if let Err(err) = fs::remove_file(token) {
            if err.kind() != std::io::ErrorKind::NotFound {
                return Err(anyhow!("remove {}: {err}", token.display()));
            }
        }
    }
    cfg.legacy_family_id = None;
    cfg.legacy_seed_b64 = None;
    if findings.older_vault {
        cfg.vault = None;
    }
    cfg.unlocked = None;
    cfg.touch();
    cfg.save()
}

/**
 * EN: Warn → typed confirmation on the terminal → purge. Refuses without a terminal, while a
 *     daemon still runs with the old keys, or when the human declines (nothing is removed).
 * JA: 警告 → 端末での確認入力 → 破棄。端末が無い・旧鍵の daemon が動作中・人が断った場合は
 *     何も消さずに拒否する。
 */
pub fn run_if_needed(cfg: &mut CliConfig) -> Result<()> {
    let findings = detect(cfg)?;
    if !findings.pending() {
        return Ok(());
    }
    print_warning(&findings);
    if !password_tty::has_tty() {
        return Err(anyhow!(t_cli("security.vault.cli.purgeNoTty", &[])));
    }
    if crate::daemon::is_daemon_process_alive() {
        return Err(anyhow!(t_cli("security.vault.cli.purgeDaemonRunning", &[])));
    }
    if !password_tty::confirm_yes("security.vault.cli.purgeConfirm")? {
        return Err(anyhow!(t_cli("security.vault.cli.purgeDeclined", &[])));
    }
    purge(cfg, &findings)?;
    eprintln!("{}", t_cli("security.vault.cli.purgeDone", &[]));
    Ok(())
}

/** EN: Non-interactive callers (daemon child) never purge; they refuse while old data remains. */
pub fn refuse_if_pending(cfg: &CliConfig) -> Result<()> {
    if cfg.has_legacy_plaintext()
        || cfg
            .vault
            .as_ref()
            .is_some_and(|doc| compare_generation(doc.key_gen) == GenerationCmp::Older)
    {
        return Err(anyhow!(t_cli("security.vault.cli.purgeNoTty", &[])));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ticket_names_match_only_written_tickets() {
        assert!(is_ticket_file_name("bmxt-20261117-114205-invite.json"));
        assert!(is_ticket_file_name("bmxt-20261117-114205-offer.json"));
        assert!(is_ticket_file_name("bmxt-20261117-114205-answer.json"));
        assert!(!is_ticket_file_name("bmxt-20261117-114205-settings.json"));
        assert!(!is_ticket_file_name("config.json"));
        assert!(!is_ticket_file_name("bmxt-2026-114205-invite.json"));
        assert!(!is_ticket_file_name("bmxt-20261117-114205-invite.json.bak"));
    }

    #[test]
    fn plaintext_config_is_pending_and_vault_config_is_not() {
        let raw = r#"{"deviceId":"d","displayName":"n","familyId":"f","seedB64":"s",
            "createdAt":"c","updatedAt":"u"}"#;
        let legacy: CliConfig = serde_json::from_str(raw).expect("parse");
        assert!(refuse_if_pending(&legacy).is_err());
        let fresh = CliConfig::new_identity("d".into(), "n".into());
        assert!(refuse_if_pending(&fresh).is_ok());
    }

    #[test]
    fn ticket_scan_skips_symlinks_and_other_files() {
        let dir = std::env::temp_dir().join(format!("bmxt-purge-test-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).expect("dir");
        fs::write(dir.join("bmxt-20260101-000000-invite.json"), "{}").expect("ticket");
        fs::write(dir.join("notes.json"), "{}").expect("other");
        #[cfg(unix)]
        std::os::unix::fs::symlink(
            dir.join("notes.json"),
            dir.join("bmxt-20260101-000001-offer.json"),
        )
        .expect("symlink");
        let found = ticket_files_in(&dir);
        assert_eq!(found, vec![dir.join("bmxt-20260101-000000-invite.json")]);
        let _ = fs::remove_dir_all(&dir);
    }
}
