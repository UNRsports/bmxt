//! EN: BMXT-SNAPSHOT/1 conformance — the same fixtures as
//!     `tests/unit/features/snapshot/snapshot-conformance.test.ts`.
//! JA: BMXT-SNAPSHOT/1 適合テスト。TS と同じ fixture を同じ結果にする。

use bmxt_core::snapshot_spec::*;
use bmxt_core::snapshot_watch_merge::assemble_snapshot_watch_captures;
use pretty_assertions::assert_eq;
use serde::Deserialize;
use std::collections::BTreeMap;
use std::fs;
use std::path::PathBuf;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct Fixture {
    documents: Vec<DocumentCase>,
    readers: Vec<ReaderCase>,
    watch_file_names: Vec<FileNameCase>,
    parsed_watch_file_names: Vec<ParsedCase>,
    watch_entries: Vec<EntryCase>,
    listed_paths: Vec<PathCase>,
    merges: Vec<MergeCase>,
}

#[derive(Deserialize)]
struct DocumentCase {
    name: String,
    kind: String,
    input: BTreeMap<String, String>,
    markdown: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReaderCase {
    name: String,
    markdown: String,
    fields: BTreeMap<String, Option<String>>,
    spec_version: Option<u32>,
    writable: bool,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct FileNameCase {
    url: String,
    capture: String,
    host_slug: String,
    url_hash: String,
    file_name: String,
    id: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParsedCase {
    file_name: String,
    parsed: Option<ParsedName>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ParsedName {
    spec_version: u32,
    capture: String,
    host_slug: String,
    url_hash: String,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct EntryCase {
    capture: String,
    file_name: String,
    url: String,
    active: bool,
}

#[derive(Deserialize)]
struct PathCase {
    path: String,
    listed: bool,
}

#[derive(Deserialize)]
struct MergeCase {
    name: String,
    archive: String,
    captures: Vec<String>,
    merged: String,
}

fn load_fixture() -> Fixture {
    let path = PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("../../manifest/snapshot-fixtures/conformance.json");
    let raw = fs::read_to_string(path).expect("read snapshot conformance fixture");
    serde_json::from_str(&raw).expect("parse snapshot conformance fixture")
}

fn frontmatter_keys(markdown: &str) -> Vec<String> {
    markdown
        .lines()
        .skip(1)
        .take_while(|line| *line != "---")
        .filter_map(|line| line.split_once(':').map(|(key, _)| key.to_string()))
        .collect()
}

#[test]
fn documents_carry_the_declared_frontmatter() {
    for case in load_fixture().documents {
        let expected: Vec<&str> = match case.kind.as_str() {
            "save" => SNAPSHOT_FRONTMATTER_COMMON.to_vec(),
            "watch" => SNAPSHOT_FRONTMATTER_COMMON
                .iter()
                .chain(SNAPSHOT_FRONTMATTER_WATCH.iter())
                .copied()
                .collect(),
            "cache" => SNAPSHOT_FRONTMATTER_CACHE.to_vec(),
            other => panic!("unknown document kind {other}"),
        };
        assert_eq!(frontmatter_keys(&case.markdown), expected, "{}", case.name);
        assert_eq!(
            snapshot_spec_version(&case.markdown),
            Some(SNAPSHOT_SPEC_VERSION),
            "{}",
            case.name
        );
        for (key, value) in &case.input {
            if expected.contains(&key.as_str()) {
                assert_eq!(
                    snapshot_frontmatter_value(&case.markdown, key).as_ref(),
                    Some(value),
                    "{} {key}",
                    case.name
                );
            }
        }
    }
}

#[test]
fn readers_match_fixture() {
    for case in load_fixture().readers {
        for (key, expected) in &case.fields {
            assert_eq!(
                &snapshot_frontmatter_value(&case.markdown, key),
                expected,
                "{} {key}",
                case.name
            );
        }
        assert_eq!(
            snapshot_spec_version(&case.markdown),
            case.spec_version,
            "{}",
            case.name
        );
        assert_eq!(
            is_writable_snapshot(&case.markdown),
            case.writable,
            "{}",
            case.name
        );
    }
}

#[test]
fn file_names_match_fixture() {
    let fixture = load_fixture();
    for case in fixture.watch_file_names {
        assert_eq!(snapshot_watch_url_hash(&case.url), case.url_hash);
        assert_eq!(
            snapshot_watch_file_name(&case.capture, &case.host_slug, &case.url),
            case.file_name
        );
        assert_eq!(snapshot_id_for_file_name(&case.file_name), case.id);
    }
    for case in fixture.parsed_watch_file_names {
        let expected = case.parsed.map(|parsed| SnapshotWatchFileName {
            spec_version: parsed.spec_version,
            capture: parsed.capture,
            host_slug: parsed.host_slug,
            url_hash: parsed.url_hash,
        });
        assert_eq!(
            parse_snapshot_watch_file_name(&case.file_name),
            expected,
            "{}",
            case.file_name
        );
    }
}

#[test]
fn entries_and_paths_match_fixture() {
    let fixture = load_fixture();
    for case in fixture.watch_entries {
        assert_eq!(
            is_active_snapshot_watch_entry(&case.capture, &case.file_name, &case.url),
            case.active,
            "{} {}",
            case.capture,
            case.file_name
        );
    }
    for case in fixture.listed_paths {
        assert_eq!(
            is_listed_snapshot_rel_path(&case.path),
            case.listed,
            "{}",
            case.path
        );
    }
}

#[test]
fn merges_match_fixture() {
    for case in load_fixture().merges {
        assert_eq!(
            assemble_snapshot_watch_captures(&case.archive, &case.captures),
            case.merged,
            "{}",
            case.name
        );
    }
}
