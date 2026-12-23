//! EN: Helper for `scripts/fuzz.mjs`:
//!     `bmxt-fuzz-seed --list`                      print target names (one per line)
//!     `bmxt-fuzz-seed --corpus <dir> [target…]`    write seed files to `<dir>/<target>/`
//!     `bmxt-fuzz-seed --dict <file>`               write the libFuzzer dictionary
//!     `bmxt-fuzz-seed --triage <target> <file…>`   replay crash inputs, group by panic site (JSON)
//! JA: `scripts/fuzz.mjs` 用の補助。ターゲット一覧・初期コーパス・libFuzzer 辞書の出力と、
//!     クラッシュ入力の再生・panic 発生箇所ごとの分類（JSON）を行う。

use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::fs;
use std::panic::{catch_unwind, AssertUnwindSafe};
use std::path::{Path, PathBuf};
use std::process::ExitCode;
use std::sync::Mutex;

use bmxt_fuzz::regressions::{regression_inputs_for, MAX_REGRESSION_BYTES};
use bmxt_fuzz::seeds::{seeds_for, DICTIONARY};
use bmxt_fuzz::{find_target, FuzzTarget, TARGETS};
use serde_json::json;

const USAGE: &str = "usage: bmxt-fuzz-seed --list | --corpus <dir> [target...] | --dict <file> \
                     | --triage <target> <file...>";
const MAX_TRIAGE_FILES: usize = 1000;
const MAX_PANIC_MESSAGE_BYTES: usize = 600;
const NO_PANIC_SITE: &str = "(no panic on stable replay)";

/// EN: Last panic (site, message) captured by the triage hook.
static LAST_PANIC: Mutex<Option<(String, String)>> = Mutex::new(None);

fn write_corpus(dir: &Path, names: &[String]) -> Result<usize, String> {
    let mut written = 0usize;
    for name in names {
        let target_dir = dir.join(name);
        fs::create_dir_all(&target_dir)
            .map_err(|err| format!("create {}: {err}", target_dir.display()))?;
        for (index, seed) in seeds_for(name).iter().enumerate() {
            let path = target_dir.join(format!("seed-{index:03}"));
            fs::write(&path, seed).map_err(|err| format!("write {}: {err}", path.display()))?;
            written += 1;
        }
        for (index, input) in regression_inputs_for(name).iter().enumerate() {
            let path = target_dir.join(format!("regression-{index:03}"));
            fs::write(&path, input).map_err(|err| format!("write {}: {err}", path.display()))?;
            written += 1;
        }
    }
    Ok(written)
}

/// EN: libFuzzer dictionary line: printable ASCII kept, `\` / `"` / others hex-escaped.
fn dictionary_entry(token: &str) -> String {
    let mut line = String::from("\"");
    for byte in token.bytes() {
        let printable = (0x20..0x7f).contains(&byte) && byte != b'\\' && byte != b'"';
        if printable {
            line.push(char::from(byte));
        } else {
            let _ = write!(line, "\\x{byte:02X}");
        }
    }
    line.push('"');
    line
}

fn write_dictionary(path: &Path) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).map_err(|err| format!("create {}: {err}", parent.display()))?;
    }
    let mut body = String::new();
    for token in DICTIONARY {
        body.push_str(&dictionary_entry(token));
        body.push('\n');
    }
    fs::write(path, body).map_err(|err| format!("write {}: {err}", path.display()))
}

fn resolve_names(requested: &[String]) -> Result<Vec<String>, String> {
    if requested.is_empty() {
        return Ok(TARGETS
            .iter()
            .map(|target| target.name.to_string())
            .collect());
    }
    let mut names = Vec::new();
    for name in requested {
        if find_target(name).is_none() {
            return Err(format!("unknown fuzz target: {name}"));
        }
        names.push(name.clone());
    }
    Ok(names)
}

fn install_capturing_panic_hook() {
    std::panic::set_hook(Box::new(|info| {
        let site = match info.location() {
            Some(location) => format!(
                "{}:{}:{}",
                location.file(),
                location.line(),
                location.column()
            ),
            None => "(unknown location)".to_string(),
        };
        let payload = info.payload();
        let message = if let Some(text) = payload.downcast_ref::<&str>() {
            (*text).to_string()
        } else if let Some(text) = payload.downcast_ref::<String>() {
            text.clone()
        } else {
            "(non-string panic payload)".to_string()
        };
        let short = bmxt_text::clip_utf8(&message, MAX_PANIC_MESSAGE_BYTES).to_string();
        if let Ok(mut slot) = LAST_PANIC.lock() {
            *slot = Some((site, short));
        }
    }));
}

/// EN: Replay one input; `Some((site, message))` when it panicked.
fn replay(target: &FuzzTarget, data: &[u8]) -> Option<(String, String)> {
    if let Ok(mut slot) = LAST_PANIC.lock() {
        *slot = None;
    }
    let outcome = catch_unwind(AssertUnwindSafe(|| (target.run)(data)));
    if outcome.is_ok() {
        return None;
    }
    let captured = LAST_PANIC.lock().ok().and_then(|mut slot| slot.take());
    Some(captured.unwrap_or_else(|| ("(unknown location)".to_string(), String::new())))
}

struct SiteGroup {
    message: String,
    files: Vec<String>,
}

/**
 * EN: Group crash inputs by panic site so one bug with many inputs reads as one line.
 *     Inputs that do not panic here are timeouts / OOMs / sanitizer-only findings.
 * JA: クラッシュ入力を panic 発生箇所で分類し、多数の入力を持つ 1 件の不具合を 1 行で読めるようにする。
 *     ここで panic しない入力はタイムアウト／OOM／サニタイザ限定の検出。
 */
fn triage(target_name: &str, files: &[String]) -> Result<(), String> {
    let target =
        find_target(target_name).ok_or_else(|| format!("unknown fuzz target: {target_name}"))?;
    if files.len() > MAX_TRIAGE_FILES {
        return Err(format!(
            "too many files for triage (max {MAX_TRIAGE_FILES})"
        ));
    }
    install_capturing_panic_hook();
    let mut groups: BTreeMap<String, SiteGroup> = BTreeMap::new();
    for file in files {
        let path = Path::new(file);
        let meta = fs::metadata(path).map_err(|err| format!("stat {file}: {err}"))?;
        if !meta.is_file() || meta.len() > MAX_REGRESSION_BYTES {
            return Err(format!("not a small regular file: {file}"));
        }
        let data = fs::read(path).map_err(|err| format!("read {file}: {err}"))?;
        let (site, message) =
            replay(target, &data).unwrap_or_else(|| (NO_PANIC_SITE.to_string(), String::new()));
        let group = groups.entry(site).or_insert_with(|| SiteGroup {
            message,
            files: Vec::new(),
        });
        group.files.push(file.clone());
    }
    let _ = std::panic::take_hook();

    let mut sites: Vec<(&String, &SiteGroup)> = groups.iter().collect();
    sites.sort_by(|a, b| {
        b.1.files
            .len()
            .cmp(&a.1.files.len())
            .then_with(|| a.0.cmp(b.0))
    });
    let report: Vec<serde_json::Value> = sites
        .into_iter()
        .map(|(site, group)| {
            json!({
                "site": site,
                "panicked": site != NO_PANIC_SITE,
                "message": group.message,
                "count": group.files.len(),
                "example": group.files.first(),
            })
        })
        .collect();
    let text = serde_json::to_string(&report).map_err(|err| format!("serialize triage: {err}"))?;
    println!("{text}");
    Ok(())
}

fn run(args: &[String]) -> Result<(), String> {
    let Some(command) = args.first() else {
        return Err(USAGE.to_string());
    };
    match command.as_str() {
        "--list" if args.len() == 1 => {
            for target in TARGETS {
                println!("{}", target.name);
            }
            Ok(())
        }
        "--corpus" if args.len() >= 2 => {
            let dir = PathBuf::from(&args[1]);
            let names = resolve_names(&args[2..])?;
            let written = write_corpus(&dir, &names)?;
            println!("wrote {written} seed file(s) under {}", dir.display());
            Ok(())
        }
        "--dict" if args.len() == 2 => write_dictionary(Path::new(&args[1])),
        "--triage" if args.len() >= 3 => triage(&args[1], &args[2..]),
        _ => Err(USAGE.to_string()),
    }
}

fn main() -> ExitCode {
    let args: Vec<String> = std::env::args().skip(1).collect();
    match run(&args) {
        Ok(()) => ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("{message}");
            ExitCode::FAILURE
        }
    }
}
