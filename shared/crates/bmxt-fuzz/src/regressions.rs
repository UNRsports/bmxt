//! EN: Regression inputs: committed files under `regressions/<target>/` (typically crash
//!     artifacts promoted with `pnpm run fuzz -- --promote <file>`). Replayed by the stable
//!     `tests/regressions.rs` (CI) and also used as smoke / cargo-fuzz seeds.
//! JA: 回帰入力。`regressions/<target>/` 配下のコミット済みファイル（主に
//!     `pnpm run fuzz -- --promote <file>` で昇格したクラッシュ入力）。stable の
//!     `tests/regressions.rs`（CI）で再生し、スモーク／cargo-fuzz のシードにも使う。

use std::fs;
use std::path::{Path, PathBuf};

/// EN: Inputs larger than this are rejected (regressions must stay small and reviewable).
pub const MAX_REGRESSION_BYTES: u64 = 1024 * 1024;

pub struct RegressionInput {
    pub target: String,
    pub path: PathBuf,
    pub data: Vec<u8>,
}

pub fn regressions_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("regressions")
}

fn read_input(target: &str, path: &Path) -> Result<RegressionInput, String> {
    let meta = fs::metadata(path).map_err(|err| format!("stat {}: {err}", path.display()))?;
    if !meta.is_file() {
        return Err(format!("not a regular file: {}", path.display()));
    }
    if meta.len() > MAX_REGRESSION_BYTES {
        return Err(format!(
            "regression input too large ({} bytes > {MAX_REGRESSION_BYTES}): {}",
            meta.len(),
            path.display()
        ));
    }
    let data = fs::read(path).map_err(|err| format!("read {}: {err}", path.display()))?;
    Ok(RegressionInput {
        target: target.to_string(),
        path: path.to_path_buf(),
        data,
    })
}

fn is_hidden(path: &Path) -> bool {
    path.file_name()
        .and_then(|name| name.to_str())
        .map(|name| name.starts_with('.'))
        .unwrap_or(false)
}

/**
 * EN: Every regression input (sorted by path). Errors on unreadable / oversized files and on
 *     directories that do not name a known target (catches typos and renamed targets).
 * JA: すべての回帰入力（パス順）。読めない／大きすぎるファイル、既知ターゲット名でない
 *     ディレクトリはエラー（綴り誤りやターゲット改名を検出する）。
 */
pub fn all_regression_inputs() -> Result<Vec<RegressionInput>, String> {
    let root = regressions_dir();
    if !root.is_dir() {
        return Ok(Vec::new());
    }
    let mut target_dirs: Vec<PathBuf> = Vec::new();
    for entry in fs::read_dir(&root).map_err(|err| format!("read {}: {err}", root.display()))? {
        let path = entry.map_err(|err| format!("read entry: {err}"))?.path();
        if is_hidden(&path) {
            continue;
        }
        if !path.is_dir() {
            return Err(format!(
                "unexpected file (expected <target>/ dirs): {}",
                path.display()
            ));
        }
        target_dirs.push(path);
    }
    target_dirs.sort();

    let mut inputs = Vec::new();
    for dir in target_dirs {
        let target = dir
            .file_name()
            .and_then(|name| name.to_str())
            .ok_or_else(|| format!("non-UTF-8 directory name: {}", dir.display()))?
            .to_string();
        if crate::find_target(&target).is_none() {
            return Err(format!("regressions/{target}/ does not name a fuzz target"));
        }
        let mut files: Vec<PathBuf> = Vec::new();
        for entry in fs::read_dir(&dir).map_err(|err| format!("read {}: {err}", dir.display()))? {
            let path = entry.map_err(|err| format!("read entry: {err}"))?.path();
            if !is_hidden(&path) {
                files.push(path);
            }
        }
        files.sort();
        for path in files {
            inputs.push(read_input(&target, &path)?);
        }
    }
    Ok(inputs)
}

/// EN: Regression inputs of one target (empty on error; `tests/regressions.rs` reports errors).
pub fn regression_inputs_for(target: &str) -> Vec<Vec<u8>> {
    match all_regression_inputs() {
        Ok(inputs) => inputs
            .into_iter()
            .filter(|input| input.target == target)
            .map(|input| input.data)
            .collect(),
        Err(_) => Vec::new(),
    }
}
