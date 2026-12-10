//! EN: Local bearer token for CLI-only door routes (`/v1/exec`, `/v1/hub/rpc`, `/v1/daemon/shutdown`)
//!     plus owner-only file helpers shared with `config.json`.
//! JA: CLI 専用 door 経路（`/v1/exec`・`/v1/hub/rpc`・`/v1/daemon/shutdown`）向けローカル Bearer トークンと、
//!     `config.json` と共用する所有者限定ファイル操作。
//!
//! Unix: directory 0700, files 0600. Windows: inherits the per-user `%APPDATA%` profile ACL.

use std::fs::{self, OpenOptions};
use std::io::{ErrorKind, Write};
use std::path::{Path, PathBuf};

use anyhow::{anyhow, Context, Result};
use bmxt_family::bytes_to_base64url;
use rand::rngs::OsRng;
use rand::RngCore;
use subtle::ConstantTimeEq;

use crate::config::CliConfig;

/// EN: File name under the CLI config dir (`~/.config/bmxt/door-token` on Linux).
pub const DOOR_TOKEN_FILE_NAME: &str = "door-token";

const DOOR_TOKEN_RANDOM_BYTES: usize = 32;
/// EN: base64url (no padding) length of 32 random bytes.
const DOOR_TOKEN_LEN: usize = 43;

/**
 * EN: Path of the door token file.
 * JA: door トークンファイルのパス。
 */
pub fn door_token_path() -> Result<PathBuf> {
    Ok(CliConfig::config_dir()?.join(DOOR_TOKEN_FILE_NAME))
}

/**
 * EN: Door owner — load the token, or create it when missing. Invalid content is an error.
 * JA: door 所有者用。トークンを読み込み、無ければ生成する。内容が不正ならエラー。
 */
pub fn load_or_create_door_token() -> Result<String> {
    let dir = CliConfig::config_dir()?;
    load_or_create_door_token_in(&dir)
}

fn load_or_create_door_token_in(dir: &Path) -> Result<String> {
    ensure_private_dir(dir)?;
    let path = dir.join(DOOR_TOKEN_FILE_NAME);
    if path.is_file() {
        return read_token_file(&path);
    }

    let mut random = [0u8; DOOR_TOKEN_RANDOM_BYTES];
    OsRng.fill_bytes(&mut random);
    let token = bytes_to_base64url(&random);

    match create_private_file_new(&path, token.as_bytes()) {
        Ok(()) => Ok(token),
        Err(err) => {
            let already_exists = err
                .downcast_ref::<std::io::Error>()
                .map(|io_err| io_err.kind() == ErrorKind::AlreadyExists)
                .unwrap_or(false);
            if already_exists {
                read_token_file(&path)
            } else {
                Err(err)
            }
        }
    }
}

fn read_token_file(path: &Path) -> Result<String> {
    tighten_private_file(path)?;
    let raw = fs::read_to_string(path).with_context(|| format!("read {}", path.display()))?;
    let token = raw.trim().to_string();
    if !is_valid_token_format(&token) {
        return Err(anyhow!("invalid door token format in {}", path.display()));
    }
    Ok(token)
}

/**
 * EN: Client side — read the token if present and well-formed. `None` → send no header
 *     (old daemons ignore it; a new daemon will answer 401 with guidance).
 * JA: クライアント用。存在し形式が正しければトークンを返す。`None` ならヘッダーを送らない
 *     （旧 daemon は無視、新 daemon は案内付き 401）。
 */
pub fn read_door_token_for_client() -> Option<String> {
    let path = door_token_path().ok()?;
    let raw = fs::read_to_string(path).ok()?;
    let token = raw.trim().to_string();
    if is_valid_token_format(&token) {
        Some(token)
    } else {
        None
    }
}

/**
 * EN: `Authorization` header line (with CRLF) for raw HTTP/1.1 door requests, or empty.
 * JA: raw HTTP/1.1 の door リクエスト用 `Authorization` ヘッダー行（CRLF 付き）。無ければ空文字。
 */
pub fn authorization_header_line() -> String {
    match read_door_token_for_client() {
        Some(token) => format!("Authorization: Bearer {token}\r\n"),
        None => String::new(),
    }
}

/**
 * EN: Expected token shape: 43 base64url characters.
 * JA: 想定形式: base64url 43 文字。
 */
pub fn is_valid_token_format(token: &str) -> bool {
    if token.len() != DOOR_TOKEN_LEN {
        return false;
    }
    token
        .bytes()
        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
}

/**
 * EN: Constant-time token comparison (length mismatch returns false).
 * JA: 定数時間のトークン比較（長さ不一致は false）。
 */
pub fn tokens_match(expected: &str, presented: &str) -> bool {
    let expected_bytes = expected.as_bytes();
    let presented_bytes = presented.as_bytes();
    if expected_bytes.len() != presented_bytes.len() {
        return false;
    }
    let equal = expected_bytes.ct_eq(presented_bytes);
    bool::from(equal)
}

/**
 * EN: Create `dir` if needed; on Unix restrict it to the owner (0700).
 * JA: 必要なら `dir` を作成し、Unix では所有者のみ（0700）に制限する。
 */
pub fn ensure_private_dir(dir: &Path) -> Result<()> {
    fs::create_dir_all(dir).with_context(|| format!("create {}", dir.display()))?;
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let meta = fs::metadata(dir).with_context(|| format!("stat {}", dir.display()))?;
        let mode = meta.permissions().mode() & 0o777;
        if mode & 0o077 != 0 {
            fs::set_permissions(dir, fs::Permissions::from_mode(0o700))
                .with_context(|| format!("chmod 700 {}", dir.display()))?;
        }
    }
    Ok(())
}

/**
 * EN: On Unix, tighten an existing file to 0600 when group/other bits are set. No-op elsewhere.
 * JA: Unix では group/other のビットがあれば既存ファイルを 0600 にする。他 OS では何もしない。
 */
pub fn tighten_private_file(path: &Path) -> Result<()> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        let meta = fs::metadata(path).with_context(|| format!("stat {}", path.display()))?;
        let mode = meta.permissions().mode() & 0o777;
        if mode & 0o077 != 0 {
            fs::set_permissions(path, fs::Permissions::from_mode(0o600))
                .with_context(|| format!("chmod 600 {}", path.display()))?;
        }
    }
    #[cfg(not(unix))]
    {
        let _ = path;
    }
    Ok(())
}

fn private_open_options() -> OpenOptions {
    let mut options = OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
}

/**
 * EN: Create a new owner-only file; fails with `AlreadyExists` when `path` exists.
 * JA: 所有者限定の新規ファイルを作成する。既存なら `AlreadyExists` で失敗。
 */
pub fn create_private_file_new(path: &Path, contents: &[u8]) -> Result<()> {
    let mut file = private_open_options().open(path)?;
    file.write_all(contents)
        .with_context(|| format!("write {}", path.display()))?;
    file.sync_all()
        .with_context(|| format!("sync {}", path.display()))?;
    Ok(())
}

/**
 * EN: Replace `path` atomically with an owner-only file (temp file in the same dir + rename).
 * JA: 所有者限定ファイルで `path` を原子的に置き換える（同一ディレクトリの一時ファイル + rename）。
 */
pub fn write_private_file_atomic(path: &Path, contents: &[u8]) -> Result<()> {
    let dir = path
        .parent()
        .ok_or_else(|| anyhow!("no parent dir for {}", path.display()))?;
    ensure_private_dir(dir)?;
    let file_name = path
        .file_name()
        .and_then(|name| name.to_str())
        .ok_or_else(|| anyhow!("invalid file name {}", path.display()))?;
    let mut suffix = [0u8; 6];
    OsRng.fill_bytes(&mut suffix);
    let tmp_name = format!(".{file_name}.tmp-{}", bytes_to_base64url(&suffix));
    let tmp_path = dir.join(tmp_name);

    if let Err(err) = create_private_file_new(&tmp_path, contents) {
        let _ = fs::remove_file(&tmp_path);
        return Err(err);
    }
    if let Err(err) = fs::rename(&tmp_path, path) {
        let _ = fs::remove_file(&tmp_path);
        return Err(anyhow!("rename to {}: {err}", path.display()));
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn unique_temp_dir(label: &str) -> PathBuf {
        let mut random = [0u8; 8];
        OsRng.fill_bytes(&mut random);
        std::env::temp_dir().join(format!(
            "bmxt-door-auth-{label}-{}",
            bytes_to_base64url(&random)
        ))
    }

    #[test]
    fn create_then_reload_same_token() {
        let dir = unique_temp_dir("reload");
        let first = load_or_create_door_token_in(&dir).unwrap();
        assert!(is_valid_token_format(&first));
        let second = load_or_create_door_token_in(&dir).unwrap();
        assert_eq!(first, second);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn invalid_token_file_is_error() {
        let dir = unique_temp_dir("invalid");
        fs::create_dir_all(&dir).unwrap();
        fs::write(dir.join(DOOR_TOKEN_FILE_NAME), "short").unwrap();
        assert!(load_or_create_door_token_in(&dir).is_err());
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn token_file_and_dir_are_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = unique_temp_dir("perm");
        fs::create_dir_all(&dir).unwrap();
        fs::set_permissions(&dir, fs::Permissions::from_mode(0o755)).unwrap();
        load_or_create_door_token_in(&dir).unwrap();
        let dir_mode = fs::metadata(&dir).unwrap().permissions().mode() & 0o777;
        assert_eq!(dir_mode, 0o700);
        let file_mode = fs::metadata(dir.join(DOOR_TOKEN_FILE_NAME))
            .unwrap()
            .permissions()
            .mode()
            & 0o777;
        assert_eq!(file_mode, 0o600);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn loose_existing_token_file_is_tightened() {
        use std::os::unix::fs::PermissionsExt;
        let dir = unique_temp_dir("tighten");
        let token = load_or_create_door_token_in(&dir).unwrap();
        let path = dir.join(DOOR_TOKEN_FILE_NAME);
        fs::set_permissions(&path, fs::Permissions::from_mode(0o644)).unwrap();
        let reloaded = load_or_create_door_token_in(&dir).unwrap();
        assert_eq!(token, reloaded);
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[cfg(unix)]
    #[test]
    fn atomic_write_is_owner_only() {
        use std::os::unix::fs::PermissionsExt;
        let dir = unique_temp_dir("atomic");
        let path = dir.join("config.json");
        write_private_file_atomic(&path, b"{}").unwrap();
        write_private_file_atomic(&path, b"{\"a\":1}").unwrap();
        assert_eq!(fs::read_to_string(&path).unwrap(), "{\"a\":1}");
        let mode = fs::metadata(&path).unwrap().permissions().mode() & 0o777;
        assert_eq!(mode, 0o600);
        let leftovers = fs::read_dir(&dir).unwrap().count();
        assert_eq!(leftovers, 1);
        fs::remove_dir_all(&dir).unwrap();
    }

    #[test]
    fn tokens_match_rules() {
        let token = "a".repeat(DOOR_TOKEN_LEN);
        assert!(tokens_match(&token, &token));
        assert!(!tokens_match(&token, &"b".repeat(DOOR_TOKEN_LEN)));
        assert!(!tokens_match(&token, "a"));
        assert!(!tokens_match(&token, ""));
    }

    #[test]
    fn token_format_rules() {
        let valid = format!("{}{}", "A-_9".repeat(10), "abc");
        assert!(is_valid_token_format(&valid));
        assert!(!is_valid_token_format(&"a".repeat(42)));
        assert!(!is_valid_token_format(&format!("{}=", "a".repeat(42))));
    }
}
