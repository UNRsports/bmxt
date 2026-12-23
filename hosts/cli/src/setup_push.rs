//! EN: `bmxt setup` settings push (todo §33.5). The door owner builds the transfer document from the
//!     BMXtCLI UI settings bundle on disk (full `settings.json` v2 + optional background images) and
//!     sends it with `settings_apply` while the setup session is open. The session is single-use.
//! JA: `bmxt setup` の設定 push（todo §33.5）。door 所有プロセスがディスク上の BMXtCLI UI 設定バンドル
//!     （`settings.json` v2 全体と任意の背景画像）から転送文書を作り、セットアップセッション中に
//!     `settings_apply` で送る。セッションは 1 回限り。

use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use bmxt_family::bytes_to_base64url;
use bmxt_ui_settings::{default_ui_settings, settings_to_file, SettingsFileV2};
use serde::{Deserialize, Serialize};

use crate::bus::BusClient;
use crate::config::CliConfig;

/** EN: Transfer document schema version (extension `settings-apply-receiver.ts`). */
pub const SETTINGS_TRANSFER_VERSION: u32 = 1;
const MAX_IMAGE_BYTES: u64 = 4 * 1024 * 1024;
const MAX_IMAGE_NAME_BYTES: usize = 64;
const IMAGE_EXTENSIONS: [&str; 4] = ["png", "jpg", "jpeg", "webp"];

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsTransferFile {
    pub name: String,
    pub data_b64: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsTransferDocument {
    pub v: u32,
    pub settings_json: String,
    pub files: Vec<SettingsTransferFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPushReport {
    pub remote: String,
    pub images: usize,
    pub bytes: usize,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub detail: Option<String>,
}

/** EN: Bundle image names are plain file names with an image extension (no paths). */
pub fn is_safe_bundle_image_name(name: &str) -> bool {
    if name.is_empty() || name.len() > MAX_IMAGE_NAME_BYTES || name.starts_with('.') {
        return false;
    }
    if !name
        .chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
    {
        return false;
    }
    let Some((_, ext)) = name.rsplit_once('.') else {
        return false;
    };
    let lower = ext.to_ascii_lowercase();
    IMAGE_EXTENSIONS.contains(&lower.as_str())
}

fn read_bundle_image(dir: &Path, name: &str) -> Result<Option<SettingsTransferFile>> {
    if !is_safe_bundle_image_name(name) {
        return Ok(None);
    }
    let path: PathBuf = dir.join(name);
    let meta = match std::fs::symlink_metadata(&path) {
        Ok(meta) => meta,
        Err(_) => return Ok(None),
    };
    if !meta.is_file() {
        return Ok(None);
    }
    if meta.len() > MAX_IMAGE_BYTES {
        return Err(anyhow!("background image too large: {name}"));
    }
    let bytes = std::fs::read(&path).with_context(|| format!("read {}", path.display()))?;
    Ok(Some(SettingsTransferFile {
        name: name.to_string(),
        data_b64: bytes_to_base64url(&bytes),
    }))
}

/**
 * EN: Build the transfer document from the CLI bundle dir (missing `settings.json` → defaults).
 * JA: CLI バンドルディレクトリから転送文書を作る（`settings.json` が無ければ既定値）。
 */
pub fn build_transfer_document(
    settings_path: &Path,
    include_images: bool,
) -> Result<SettingsTransferDocument> {
    let file: SettingsFileV2 = if settings_path.is_file() {
        let raw = std::fs::read_to_string(settings_path)
            .with_context(|| format!("read {}", settings_path.display()))?;
        let parsed: SettingsFileV2 = serde_json::from_str(&raw)?;
        let settings = bmxt_ui_settings::settings_from_file(parsed.clone())?;
        let mut normalized = settings_to_file(&settings);
        if let (Some(dst), Some(src)) = (normalized.appearance.as_mut(), parsed.appearance.as_ref())
        {
            dst.layer.bg_image_file = src.layer.bg_image_file.clone();
            dst.picker.bg_image_file = src.picker.bg_image_file.clone();
        }
        normalized
    } else {
        settings_to_file(&default_ui_settings())
    };
    let mut files = Vec::new();
    let mut out_file = file;
    if let Some(appearance) = out_file.appearance.as_mut() {
        let dir = settings_path
            .parent()
            .map(Path::to_path_buf)
            .unwrap_or_default();
        for slot in [
            &mut appearance.layer.bg_image_file,
            &mut appearance.picker.bg_image_file,
        ] {
            let Some(name) = slot.clone() else {
                continue;
            };
            let loaded = if include_images {
                read_bundle_image(&dir, &name)?
            } else {
                None
            };
            match loaded {
                Some(entry) => files.push(entry),
                None => *slot = None,
            }
        }
    }
    Ok(SettingsTransferDocument {
        v: SETTINGS_TRANSFER_VERSION,
        settings_json: serde_json::to_string(&out_file)?,
        files,
    })
}

/**
 * EN: Push to `remote` within the open setup session, then consume the session.
 * JA: 開いているセットアップセッション内で `remote` へ push し、セッションを消費する。
 */
pub async fn push_settings(
    hub: &BusClient,
    remote: &str,
    include_images: bool,
) -> Result<SettingsPushReport> {
    let status = crate::setup_session::status();
    let Some(session_id) = status.setup_session_id.clone() else {
        return Err(anyhow!("no setup session (approve the browser first)"));
    };
    if !crate::setup_session::session_is_open(&session_id) {
        return Err(anyhow!("setup session expired or already used"));
    }
    let cfg = CliConfig::load_or_create()?;
    let settings_path = crate::ui_settings_host::settings_json_path()?;
    let document = build_transfer_document(&settings_path, include_images)?;
    let text = serde_json::to_string(&document)?;
    let detail = hub
        .settings_apply_on(&cfg.device_id, remote, &session_id, &text)
        .await?;
    crate::setup_session::consume_session(&session_id);
    Ok(SettingsPushReport {
        remote: remote.to_string(),
        images: document.files.len(),
        bytes: text.len(),
        detail,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn image_names_are_plain_files() {
        assert!(is_safe_bundle_image_name("background-image.png"));
        assert!(is_safe_bundle_image_name("picker-background-image.WEBP"));
        assert!(!is_safe_bundle_image_name("../secret.png"));
        assert!(!is_safe_bundle_image_name("a/b.png"));
        assert!(!is_safe_bundle_image_name(".hidden.png"));
        assert!(!is_safe_bundle_image_name("notes.txt"));
        assert!(!is_safe_bundle_image_name(""));
    }

    #[test]
    fn missing_settings_uses_defaults_and_images_are_optional() {
        let dir = std::env::temp_dir().join(format!("bmxt-setup-push-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join("settings.json");
        let _ = std::fs::remove_file(&path);
        let doc = build_transfer_document(&path, true).unwrap();
        assert_eq!(doc.v, 1);
        assert!(doc.files.is_empty());
        let parsed: serde_json::Value = serde_json::from_str(&doc.settings_json).unwrap();
        assert_eq!(parsed["version"], 2);

        std::fs::write(
            &path,
            r#"{"version":2,"exportedAt":"2026-01-01T00:00:00.000Z","locale":"en",
               "appearance":{"bgImageFile":"background-image.png","picker":{"bgImageFile":"../x.png"}}}"#,
        )
        .unwrap();
        std::fs::write(dir.join("background-image.png"), [0x89, b'P', b'N', b'G']).unwrap();
        let with_images = build_transfer_document(&path, true).unwrap();
        assert_eq!(with_images.files.len(), 1);
        assert_eq!(with_images.files[0].name, "background-image.png");
        let parsed: serde_json::Value = serde_json::from_str(&with_images.settings_json).unwrap();
        assert_eq!(parsed["appearance"]["bgImageFile"], "background-image.png");
        assert!(parsed["appearance"]["picker"]["bgImageFile"].is_null());

        let without = build_transfer_document(&path, false).unwrap();
        assert!(without.files.is_empty());
        let parsed: serde_json::Value = serde_json::from_str(&without.settings_json).unwrap();
        assert!(parsed["appearance"]["bgImageFile"].is_null());
        let _ = std::fs::remove_dir_all(&dir);
    }
}
