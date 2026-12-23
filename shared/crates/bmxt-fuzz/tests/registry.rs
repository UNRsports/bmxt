//! EN: Keep `TARGETS`, `fuzz/Cargo.toml` `[[bin]]` entries, and `fuzz/fuzz_targets/*.rs` in sync.
//! JA: `TARGETS`・`fuzz/Cargo.toml` の `[[bin]]`・`fuzz/fuzz_targets/*.rs` の同期を検査する。

use std::collections::BTreeSet;
use std::fs;
use std::path::PathBuf;

use bmxt_fuzz::TARGETS;

fn fuzz_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("fuzz")
}

#[test]
fn target_names_are_unique_identifiers() {
    let mut seen = BTreeSet::new();
    for target in TARGETS {
        assert!(
            target
                .name
                .chars()
                .all(|ch| ch.is_ascii_lowercase() || ch.is_ascii_digit() || ch == '_'),
            "target name must be snake_case: {}",
            target.name
        );
        assert!(
            seen.insert(target.name),
            "duplicate target: {}",
            target.name
        );
    }
}

#[test]
fn every_target_has_a_cargo_fuzz_binary() {
    let manifest = fs::read_to_string(fuzz_dir().join("Cargo.toml")).expect("read fuzz/Cargo.toml");
    let targets_dir = fuzz_dir().join("fuzz_targets");

    let mut files = BTreeSet::new();
    for entry in fs::read_dir(&targets_dir).expect("read fuzz/fuzz_targets") {
        let path = entry.expect("dir entry").path();
        if path.extension().and_then(|ext| ext.to_str()) == Some("rs") {
            let stem = path
                .file_stem()
                .and_then(|stem| stem.to_str())
                .expect("utf-8 file name")
                .to_string();
            files.insert(stem);
        }
    }

    let expected: BTreeSet<String> = TARGETS
        .iter()
        .map(|target| target.name.to_string())
        .collect();
    assert_eq!(files, expected, "fuzz/fuzz_targets/*.rs must match TARGETS");

    for target in TARGETS {
        let bin_name = format!("name = \"{}\"", target.name);
        let bin_path = format!("path = \"fuzz_targets/{}.rs\"", target.name);
        assert!(
            manifest.contains(&bin_name),
            "fuzz/Cargo.toml lacks [[bin]] {}",
            target.name
        );
        assert!(
            manifest.contains(&bin_path),
            "fuzz/Cargo.toml lacks path for {}",
            target.name
        );

        let source = fs::read_to_string(targets_dir.join(format!("{}.rs", target.name)))
            .expect("read fuzz target source");
        let call = format!("bmxt_fuzz::targets::{}(data)", target.name);
        assert!(
            source.contains(&call),
            "fuzz_targets/{}.rs must call {call}",
            target.name
        );
    }
}
