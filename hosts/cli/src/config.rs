use std::fs;
use std::path::PathBuf;

use anyhow::{anyhow, Context, Result};
use bmxt_family::{bytes_to_base64url, generate_family_seed};
use bmxt_vault::{reseal_vault, FamilySecret, VaultDoc, VaultKeys, NONCE_BYTES};
use rand::RngCore;
use serde::{Deserialize, Serialize};

use crate::hub_label::{hub_connection_display_name, HubConnectionRole};
use crate::msgs::t_cli;

/**
 * EN: Keys + Family secret after a successful unlock. Lives only in process memory (zeroized on
 *     drop by `bmxt-vault` types); never serialized.
 * JA: 解錠後の鍵と Family 秘密。プロセスのメモリにだけ置く（`bmxt-vault` の型が破棄時にゼロ化）。
 *     シリアライズしない。
 */
#[derive(Debug, Clone)]
pub struct UnlockedVault {
    pub keys: VaultKeys,
    pub family: Option<FamilySecret>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CliConfig {
    pub device_id: String,
    pub display_name: String,
    /// EN: Password-sealed Family secret (todo §36). The seed is never written in plain text.
    /// JA: パスワードで封印した Family 秘密（todo §36）。seed を平文で書かない。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub vault: Option<VaultDoc>,
    /// EN: Pre-§36 plain-text fields — read only to detect old data for the purge; never written.
    /// JA: §36 以前の平文項目。旧データ破棄の検出にだけ読み、書き出さない。
    #[serde(default, rename = "familyId", skip_serializing)]
    pub legacy_family_id: Option<String>,
    #[serde(default, rename = "seedB64", skip_serializing)]
    pub legacy_seed_b64: Option<String>,
    pub created_at: String,
    pub updated_at: String,
    /// EN: Remembered outbound handshake delivery: `code` | `file`. Missing → ask.
    /// JA: 送信握手の配送方法の記憶。`code` | `file`。未設定なら毎回尋ねる。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handshake_delivery: Option<String>,
    /// EN: Remembered directory for handshake / invite ticket files.
    /// JA: 握手・招待チケットの保存先ディレクトリ。
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub handshake_ticket_dir: Option<String>,
    #[serde(skip)]
    pub unlocked: Option<UnlockedVault>,
}

impl CliConfig {
    pub fn config_dir() -> Result<PathBuf> {
        let base = dirs::config_dir().ok_or_else(|| anyhow!("no config dir"))?;
        Ok(base.join("bmxt"))
    }

    pub fn config_path() -> Result<PathBuf> {
        Ok(Self::config_dir()?.join("config.json"))
    }

    /** EN: Fresh identity with no vault (also used by tests). */
    pub fn new_identity(device_id: String, display_name: String) -> Self {
        let now = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
        CliConfig {
            device_id,
            display_name,
            vault: None,
            legacy_family_id: None,
            legacy_seed_b64: None,
            created_at: now.clone(),
            updated_at: now,
            handshake_delivery: None,
            handshake_ticket_dir: None,
            unlocked: None,
        }
    }

    pub fn load_or_create() -> Result<Self> {
        let path = Self::config_path()?;
        if path.is_file() {
            crate::door_auth::tighten_private_file(&path)?;
            let raw =
                fs::read_to_string(&path).with_context(|| format!("read {}", path.display()))?;
            let cfg: CliConfig = serde_json::from_str(&raw)?;
            return Ok(cfg);
        }
        let mut id_bytes = [0u8; 16];
        rand::thread_rng().fill_bytes(&mut id_bytes);
        let device_id = bytes_to_base64url(&id_bytes);
        let short = device_id.chars().take(6).collect::<String>();
        let cfg = CliConfig::new_identity(device_id, format!("terminal@{short}"));
        cfg.save()?;
        Ok(cfg)
    }

    pub fn save(&self) -> Result<()> {
        // EN: Saving would silently drop the old plain-text fields; only the confirmed purge may.
        if self.has_legacy_plaintext() {
            return Err(anyhow!(t_cli("security.vault.cli.legacyPending", &[])));
        }
        let path = Self::config_path()?;
        let raw = serde_json::to_string_pretty(self)?;
        crate::door_auth::write_private_file_atomic(&path, raw.as_bytes())
            .with_context(|| format!("write {}", path.display()))?;
        Ok(())
    }

    /** EN: Plain-text seed / Family id left by a pre-§36 build. */
    pub fn has_legacy_plaintext(&self) -> bool {
        self.legacy_seed_b64.is_some() || self.legacy_family_id.is_some()
    }

    /** EN: Family id from the vault header (readable while locked). */
    pub fn family_id(&self) -> Option<&str> {
        self.vault.as_ref().and_then(|doc| doc.family_id.as_deref())
    }

    /** EN: Unlocked and in a Family — the seed is usable. */
    pub fn family_ready(&self) -> bool {
        self.unlocked
            .as_ref()
            .is_some_and(|unlocked| unlocked.family.is_some())
    }

    fn unlocked_or_err(&self) -> Result<&UnlockedVault> {
        if self.vault.is_none() {
            return Err(anyhow!(t_cli("security.vault.cli.noVault", &[])));
        }
        self.unlocked
            .as_ref()
            .ok_or_else(|| anyhow!(t_cli("security.vault.cli.locked", &[])))
    }

    /**
     * EN: Seal `family` into the vault under the unlocked keys and persist.
     * JA: 解錠中の鍵で `family` を金庫に封印して保存する。
     */
    fn store_family(&mut self, family: FamilySecret) -> Result<()> {
        let unlocked = self.unlocked_or_err()?.clone();
        let current = self
            .vault
            .as_ref()
            .ok_or_else(|| anyhow!(t_cli("security.vault.cli.noVault", &[])))?;
        let mut nonce = [0u8; NONCE_BYTES];
        rand::thread_rng().fill_bytes(&mut nonce);
        let doc = reseal_vault(&unlocked.keys, current, Some(&family), &nonce)
            .map_err(|e| anyhow!("vault reseal failed: {e}"))?;
        self.vault = Some(doc);
        self.unlocked = Some(UnlockedVault {
            keys: unlocked.keys,
            family: Some(family),
        });
        self.touch();
        self.save()
    }

    pub fn ensure_family(&mut self) -> Result<()> {
        if self.unlocked_or_err()?.family.is_some() {
            return Ok(());
        }
        let (family_id, seed_b64) = generate_family_seed();
        let family = FamilySecret::new(&family_id, &seed_b64).map_err(|e| anyhow!(e))?;
        self.store_family(family)
    }

    pub fn join_family(&mut self, family: FamilySecret) -> Result<()> {
        self.store_family(family)
    }

    pub fn touch(&mut self) {
        self.updated_at = chrono::Utc::now().to_rfc3339_opts(chrono::SecondsFormat::Millis, true);
    }

    pub fn require_family(&self) -> Result<(&str, &str)> {
        let unlocked = self.unlocked_or_err()?;
        let family = unlocked.family.as_ref().ok_or_else(|| {
            anyhow!("not in a Family — run: bmxt sync pair <invite> or sync setup")
        })?;
        Ok((family.family_id.as_str(), family.seed_b64.as_str()))
    }

    /**
     * EN: Clone for hub/door/handshake advertising — does not persist the role prefix.
     * JA: ハブ／door／握手広告用の複製。役割接頭辞は永続化しない。
     */
    pub fn for_hub_role(&self, role: HubConnectionRole) -> Self {
        let mut cloned = self.clone();
        cloned.display_name = hub_connection_display_name(&self.display_name, role);
        cloned
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn legacy_plaintext_is_read_but_never_written() {
        let raw = r#"{"deviceId":"d","displayName":"n","familyId":"fam","seedB64":"seed",
            "createdAt":"c","updatedAt":"u"}"#;
        let cfg: CliConfig = serde_json::from_str(raw).expect("parse");
        assert!(cfg.has_legacy_plaintext());
        let written = serde_json::to_string(&cfg).expect("json");
        assert!(!written.contains("seedB64"));
        assert!(!written.contains("familyId"));
        assert!(!written.contains("seed"));
    }

    #[test]
    fn locked_vault_refuses_family_use() {
        let mut cfg = CliConfig::new_identity("d".into(), "n".into());
        assert!(cfg.require_family().is_err());
        assert!(cfg.ensure_family().is_err());
        assert!(!cfg.family_ready());
    }
}
