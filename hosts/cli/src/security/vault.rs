//! EN: CLI password vault (todo §36): `config.json` `vault` document, unlock, invite v2, and the
//!     one-shot key hand-off to `bmxt daemon run` over its stdin pipe.
//! JA: CLI のパスワード金庫（todo §36）。`config.json` の `vault` 文書・解錠・招待 v2・
//!     `bmxt daemon run` へ stdin パイプで一度だけ鍵を渡す処理。

use std::io::{BufRead, Read};

use anyhow::{anyhow, Result};
use bmxt_vault::{
    check_doc_header, create_vault, inspect_invite, open_invite, open_vault, open_vault_with_keys,
    seal_invite, InvitePlain, VaultError, VaultKeys, VaultKeysWire, NONCE_BYTES, SALT_BYTES,
};
use rand::RngCore;
use serde::{Deserialize, Serialize};
use zeroize::Zeroizing;

use crate::config::{CliConfig, UnlockedVault};
use crate::msgs::t_cli;
use crate::security::password_tty;

/// EN: Version of the daemon stdin hand-off line.
const DAEMON_KEYS_VERSION: u32 = 1;
/// EN: Upper bound for the hand-off line (three base64url keys + JSON framing).
const DAEMON_KEYS_MAX_BYTES: u64 = 1024;

/**
 * EN: User-facing text for a vault error (i18n key per error).
 * JA: 金庫エラーの利用者向け文言（エラーごとの i18n キー）。
 */
pub fn vault_error_text(err: VaultError) -> String {
    let found = match err {
        VaultError::OlderGeneration { found } | VaultError::NewerGeneration { found } => {
            found.to_string()
        }
        _ => String::new(),
    };
    let key = match err {
        VaultError::Crypto => "security.vault.wrongPassword",
        VaultError::LegacyInvite => "security.vault.inviteLegacy",
        VaultError::InvalidInvite => "security.vault.inviteInvalid",
        VaultError::OlderGeneration { .. } => "security.vault.olderGeneration",
        VaultError::NewerGeneration { .. } => "security.vault.newerGeneration",
        VaultError::Password(issue) => {
            return t_cli(&format!("security.vault.password.{}", issue.code()), &[]);
        }
        _ => "security.vault.invalidDocument",
    };
    t_cli(key, &[("found", found.as_str())])
}

fn random_array<const N: usize>() -> [u8; N] {
    let mut out = [0u8; N];
    rand::thread_rng().fill_bytes(&mut out);
    out
}

/**
 * EN: First run (no vault): set the password on the terminal and store an empty vault.
 * JA: 初回（金庫なし）: 端末でパスワードを設定し、空の金庫を保存する。
 */
pub fn create_interactive(cfg: &mut CliConfig) -> Result<()> {
    let password = password_tty::read_new_password()?;
    let salt = random_array::<SALT_BYTES>();
    let nonce = random_array::<NONCE_BYTES>();
    let (doc, keys) = create_vault(password.as_str(), None, &salt, &nonce)
        .map_err(|e| anyhow!(vault_error_text(e)))?;
    cfg.vault = Some(doc);
    cfg.unlocked = Some(UnlockedVault { keys, family: None });
    cfg.touch();
    cfg.save()?;
    eprintln!("{}", t_cli("security.vault.cli.created", &[]));
    Ok(())
}

/**
 * EN: Unlock with the password from the terminal (generation is judged before any decrypt).
 * JA: 端末から入力したパスワードで解錠する（復号前に世代を判定）。
 */
pub fn unlock_interactive(cfg: &mut CliConfig) -> Result<()> {
    let doc = cfg
        .vault
        .clone()
        .ok_or_else(|| anyhow!(t_cli("security.vault.cli.noVault", &[])))?;
    check_doc_header(&doc).map_err(|e| anyhow!(vault_error_text(e)))?;
    for _ in 0..password_tty::UNLOCK_ATTEMPTS {
        let password = password_tty::read_password("security.vault.cli.unlockPrompt")?;
        match open_vault(password.as_str(), &doc) {
            Ok((keys, family)) => {
                cfg.unlocked = Some(UnlockedVault { keys, family });
                return Ok(());
            }
            Err(VaultError::Crypto) => {
                eprintln!("{}", vault_error_text(VaultError::Crypto));
            }
            Err(other) => return Err(anyhow!(vault_error_text(other))),
        }
    }
    Err(anyhow!(t_cli("security.vault.cli.tooManyAttempts", &[])))
}

/**
 * EN: Startup gate for commands that use the Family: purge old data (confirmed), then create or
 *     unlock the vault on the terminal. Without a terminal this refuses with guidance.
 * JA: Family を使うコマンドの起動ゲート。旧データを確認のうえ破棄し、端末で金庫を作成または
 *     解錠する。端末が無ければ案内付きで拒否する。
 */
pub fn prepare_interactive(cfg: &mut CliConfig) -> Result<()> {
    crate::security::legacy_purge::run_if_needed(cfg)?;
    if cfg.unlocked.is_some() {
        return Ok(());
    }
    if !password_tty::has_tty() {
        return Err(anyhow!(t_cli("security.vault.cli.noTty", &[])));
    }
    if cfg.vault.is_none() {
        return create_interactive(cfg);
    }
    unlock_interactive(cfg)
}

/**
 * EN: Issue a `bmxt-inv2.` invite sealed with the unlocked invite key (no password re-entry).
 * JA: 解錠中の招待用鍵で `bmxt-inv2.` 招待を発行する（パスワード再入力なし）。
 */
pub fn issue_invite(cfg: &CliConfig) -> Result<String> {
    let (family_id, seed_b64) = cfg.require_family()?;
    let unlocked = cfg
        .unlocked
        .as_ref()
        .ok_or_else(|| anyhow!(t_cli("security.vault.cli.locked", &[])))?;
    let doc = cfg
        .vault
        .as_ref()
        .ok_or_else(|| anyhow!(t_cli("security.vault.cli.noVault", &[])))?;
    let plain = InvitePlain {
        family_id: family_id.to_string(),
        seed_b64: seed_b64.to_string(),
        from_device_id: cfg.device_id.clone(),
        from_display_name: cfg.display_name.clone(),
    };
    let nonce = random_array::<NONCE_BYTES>();
    seal_invite(&unlocked.keys, &doc.kdf, &plain, &nonce).map_err(|e| anyhow!(vault_error_text(e)))
}

/**
 * EN: Join from a `bmxt-inv2.` invite: header checks first (legacy / generation), then the Family
 *     password on the terminal, then seal the Family into this device's vault.
 * JA: `bmxt-inv2.` 招待で参加する。先にヘッダ（旧形式・世代）を判定し、端末で Family の
 *     パスワードを入力させ、この端末の金庫に Family を封印する。
 */
pub fn join_from_invite_interactive(cfg: &mut CliConfig, raw: &str) -> Result<()> {
    inspect_invite(raw).map_err(|e| anyhow!(vault_error_text(e)))?;
    if cfg.unlocked.is_none() {
        return Err(anyhow!(t_cli("security.vault.cli.locked", &[])));
    }
    for _ in 0..password_tty::UNLOCK_ATTEMPTS {
        let password = password_tty::read_password("security.vault.cli.invitePasswordPrompt")?;
        match open_invite(password.as_str(), raw) {
            Ok(plain) => {
                let family = plain
                    .family_secret()
                    .map_err(|e| anyhow!(vault_error_text(e)))?;
                return cfg.join_family(family);
            }
            Err(VaultError::Crypto) => {
                eprintln!("{}", vault_error_text(VaultError::Crypto));
            }
            Err(other) => return Err(anyhow!(vault_error_text(other))),
        }
    }
    Err(anyhow!(t_cli("security.vault.cli.tooManyAttempts", &[])))
}

#[derive(Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
struct DaemonKeysLine {
    v: u32,
    keys: VaultKeysWire,
}

/**
 * EN: One JSON line for the daemon child's stdin (`daemon -start` → `daemon run`).
 * JA: daemon 子プロセスの stdin へ渡す 1 行 JSON（`daemon -start` → `daemon run`）。
 */
pub fn daemon_keys_line(cfg: &CliConfig) -> Result<Zeroizing<String>> {
    let unlocked = cfg
        .unlocked
        .as_ref()
        .ok_or_else(|| anyhow!(t_cli("security.vault.cli.locked", &[])))?;
    let line = DaemonKeysLine {
        v: DAEMON_KEYS_VERSION,
        keys: unlocked.keys.to_wire(),
    };
    let mut text = Zeroizing::new(serde_json::to_string(&line)?);
    text.push('\n');
    Ok(text)
}

fn parse_daemon_keys_line(line: &str) -> Result<VaultKeys> {
    let parsed: DaemonKeysLine = serde_json::from_str(line.trim())
        .map_err(|_| anyhow!(t_cli("security.vault.cli.daemonKeysInvalid", &[])))?;
    if parsed.v != DAEMON_KEYS_VERSION {
        return Err(anyhow!(t_cli("security.vault.cli.daemonKeysInvalid", &[])));
    }
    VaultKeys::from_wire(&parsed.keys)
        .map_err(|_| anyhow!(t_cli("security.vault.cli.daemonKeysInvalid", &[])))
}

/**
 * EN: `daemon run`: unlock from the stdin hand-off line, or from the terminal when run by hand.
 *     A closed / empty stdin (e.g. login autostart) stays locked and refuses.
 * JA: `daemon run`: stdin の受け渡し行で解錠する。手で起動した場合は端末から入力させる。
 *     stdin が閉じている・空（ログイン時の自動起動など）なら解錠できず拒否する。
 */
pub fn unlock_daemon_child(cfg: &mut CliConfig) -> Result<()> {
    crate::security::legacy_purge::refuse_if_pending(cfg)?;
    let doc = cfg
        .vault
        .clone()
        .ok_or_else(|| anyhow!(t_cli("security.vault.cli.noVault", &[])))?;
    check_doc_header(&doc).map_err(|e| anyhow!(vault_error_text(e)))?;
    if password_tty::has_tty() {
        return unlock_interactive(cfg);
    }
    let mut line = Zeroizing::new(String::new());
    std::io::stdin()
        .lock()
        .take(DAEMON_KEYS_MAX_BYTES)
        .read_line(&mut line)
        .map_err(|e| anyhow!("read daemon keys: {e}"))?;
    if line.trim().is_empty() {
        return Err(anyhow!(t_cli("security.vault.cli.daemonLocked", &[])));
    }
    let keys = parse_daemon_keys_line(line.as_str())?;
    let family = open_vault_with_keys(&keys, &doc).map_err(|e| match e {
        VaultError::Crypto => anyhow!(t_cli("security.vault.cli.daemonKeysInvalid", &[])),
        other => anyhow!(vault_error_text(other)),
    })?;
    cfg.unlocked = Some(UnlockedVault { keys, family });
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unlocked_cfg() -> CliConfig {
        let mut cfg = CliConfig::new_identity("dev".into(), "terminal@dev".into());
        let (doc, keys) = create_vault(
            "long enough password",
            None,
            &[1u8; SALT_BYTES],
            &[2u8; NONCE_BYTES],
        )
        .expect("create");
        cfg.vault = Some(doc);
        cfg.unlocked = Some(UnlockedVault { keys, family: None });
        cfg
    }

    #[test]
    fn daemon_keys_line_round_trips_and_rejects_extras() {
        let cfg = unlocked_cfg();
        let line = daemon_keys_line(&cfg).expect("line");
        assert!(line.ends_with('\n'));
        let keys = parse_daemon_keys_line(line.as_str()).expect("parse");
        let original = &cfg.unlocked.as_ref().expect("unlocked").keys;
        assert_eq!(*keys.vault, *original.vault);
        assert!(open_vault_with_keys(&keys, cfg.vault.as_ref().expect("doc")).is_ok());

        assert!(parse_daemon_keys_line(r#"{"v":1,"keys":{},"password":"x"}"#).is_err());
        assert!(parse_daemon_keys_line("").is_err());
        let wrong_version = line.replace("\"v\":1", "\"v\":2");
        assert!(parse_daemon_keys_line(&wrong_version).is_err());
    }

    #[test]
    fn invite_issued_here_opens_with_the_vault_password() {
        let mut cfg = unlocked_cfg();
        let (family_id, seed_b64) = bmxt_family::generate_family_seed();
        let family = bmxt_vault::FamilySecret::new(&family_id, &seed_b64).expect("family");
        cfg.unlocked = Some(UnlockedVault {
            keys: cfg.unlocked.as_ref().expect("unlocked").keys.clone(),
            family: Some(family),
        });
        let code = issue_invite(&cfg).expect("invite");
        assert!(code.starts_with(bmxt_vault::INVITE_V2_PREFIX));
        let plain = open_invite("long enough password", &code).expect("open");
        assert_eq!(plain.family_id, family_id);
        assert_eq!(plain.from_device_id, "dev");
        assert_eq!(
            open_invite("other password!!", &code).unwrap_err(),
            VaultError::Crypto
        );
    }

    #[test]
    fn locked_config_cannot_issue_or_hand_off_keys() {
        let mut cfg = unlocked_cfg();
        cfg.unlocked = None;
        assert!(issue_invite(&cfg).is_err());
        assert!(daemon_keys_line(&cfg).is_err());
    }
}
