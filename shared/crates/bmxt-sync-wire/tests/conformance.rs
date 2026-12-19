//! EN: BMXT-WIRE/1 conformance — the same fixtures as
//!     `tests/unit/features/sync/wire-conformance.test.ts` must be accepted / rejected
//!     identically by this crate.
//! JA: BMXT-WIRE/1 適合テスト。TS と同じ fixture を同じ判定にする。

use std::fs;
use std::path::PathBuf;

use bmxt_sync_wire::SyncBusCommand;
use serde_json::Value;

struct FixtureCase {
    name: String,
    message: Value,
    unknown_type: bool,
}

fn fixtures_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("../../manifest/wire-fixtures")
}

/// EN: `repeat` builds long strings so fixtures stay small on disk.
fn expand_repeat(message: &mut Value, repeat: &Value) -> Result<(), String> {
    let path = repeat
        .get("path")
        .and_then(Value::as_array)
        .ok_or("repeat.path")?;
    let ch = repeat
        .get("char")
        .and_then(Value::as_str)
        .ok_or("repeat.char")?;
    let count = repeat
        .get("count")
        .and_then(Value::as_u64)
        .ok_or("repeat.count")?;
    let count = usize::try_from(count).map_err(|_| "repeat.count range")?;
    let mut cursor = message;
    for segment in path {
        let key = segment.as_str().ok_or("repeat.path segment")?;
        cursor = cursor.get_mut(key).ok_or("repeat.path missing")?;
    }
    *cursor = Value::String(ch.repeat(count));
    Ok(())
}

fn load_cases(file: &str) -> Vec<FixtureCase> {
    let path = fixtures_dir().join(file);
    let text = fs::read_to_string(&path).unwrap_or_else(|e| panic!("read {path:?}: {e}"));
    let root: Value = serde_json::from_str(&text).expect("fixture json");
    let cases = root
        .get("cases")
        .and_then(Value::as_array)
        .expect("cases array");
    cases
        .iter()
        .map(|c| {
            let name = c
                .get("name")
                .and_then(Value::as_str)
                .expect("case name")
                .to_string();
            let mut message = c.get("message").cloned().expect("case message");
            if let Some(repeat) = c.get("repeat") {
                expand_repeat(&mut message, repeat).unwrap_or_else(|e| panic!("{name}: {e}"));
            }
            let unknown_type = c.get("unknownType").and_then(Value::as_bool) == Some(true);
            FixtureCase {
                name,
                message,
                unknown_type,
            }
        })
        .collect()
}

#[test]
fn valid_fixtures_are_accepted() {
    for case in load_cases("valid.json") {
        let text = serde_json::to_string(&case.message).expect("serialize");
        if let Err(err) = SyncBusCommand::parse_text(&text) {
            panic!("{}: expected accept, got {err:?}", case.name);
        }
    }
}

#[test]
fn invalid_fixtures_are_rejected() {
    for case in load_cases("invalid.json") {
        let text = serde_json::to_string(&case.message).expect("serialize");
        match SyncBusCommand::parse_text(&text) {
            Ok(cmd) => panic!("{}: expected reject, got {cmd:?}", case.name),
            Err(err) => assert_eq!(
                err.is_unknown_type(),
                case.unknown_type,
                "{}: unknown_type classification ({err:?})",
                case.name
            ),
        }
    }
}

#[test]
fn valid_fixtures_round_trip() {
    for case in load_cases("valid.json") {
        let text = serde_json::to_string(&case.message).expect("serialize");
        let cmd = SyncBusCommand::parse_text(&text).expect("parse");
        let again = cmd.to_text().expect("to_text");
        let reparsed = SyncBusCommand::parse_text(&again).expect("reparse");
        assert_eq!(cmd, reparsed, "{}: round trip", case.name);
    }
}
