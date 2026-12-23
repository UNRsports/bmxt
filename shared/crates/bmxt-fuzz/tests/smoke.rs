//! EN: Stable random-input smoke run of every fuzz target (part of `pnpm run verify`).
//!     Deterministic: seeds + N mutations from a fixed PRNG seed. Raise N locally with
//!     `BMXT_FUZZ_SMOKE_ITERS=200000 cargo test -p bmxt-fuzz --release`.
//! JA: 全ファズターゲットの stable ランダム入力スモーク（`pnpm run verify` に含まれる）。
//!     初期コーパス + 固定シード PRNG による N 回の変異で決定的。ローカルで回数を増やすには
//!     `BMXT_FUZZ_SMOKE_ITERS=200000 cargo test -p bmxt-fuzz --release`。

use std::panic::{catch_unwind, AssertUnwindSafe};

use bmxt_fuzz::mutate::{mutate, Rng};
use bmxt_fuzz::regressions::regression_inputs_for;
use bmxt_fuzz::seeds::seeds_for;
use bmxt_fuzz::{FuzzTarget, TARGETS};

const ITERATIONS_ENV: &str = "BMXT_FUZZ_SMOKE_ITERS";
const DEFAULT_ITERATIONS: usize = 1500;
const MAX_ITERATIONS: usize = 100_000_000;
const PRNG_SEED: u64 = 0x424D_5874_465A_5A31;

fn iterations() -> usize {
    let Ok(raw) = std::env::var(ITERATIONS_ENV) else {
        return DEFAULT_ITERATIONS;
    };
    match raw.trim().parse::<usize>() {
        Ok(value) if value >= 1 && value <= MAX_ITERATIONS => value,
        _ => panic!("{ITERATIONS_ENV} must be an integer in 1..={MAX_ITERATIONS}, got {raw:?}"),
    }
}

/// EN: Run one input; return the escaped input when the target panicked.
fn run_input(target: &FuzzTarget, input: &[u8]) -> Option<String> {
    let outcome = catch_unwind(AssertUnwindSafe(|| (target.run)(input)));
    match outcome {
        Ok(()) => None,
        Err(_) => Some(input.escape_ascii().to_string()),
    }
}

/// EN: Seeds first, then mutations; stop at the first failing input of this target.
fn smoke_target(target: &FuzzTarget, rounds: usize, rng: &mut Rng) -> Option<String> {
    let mut corpus = seeds_for(target.name);
    assert!(
        !corpus.is_empty(),
        "fuzz target `{}` has no seeds",
        target.name
    );
    corpus.extend(regression_inputs_for(target.name));
    for seed in &corpus {
        if let Some(failure) = run_input(target, seed) {
            return Some(failure);
        }
    }
    corpus.push(Vec::new());
    for _ in 0..rounds {
        let base = &corpus[rng.below(corpus.len())];
        let other = &corpus[rng.below(corpus.len())];
        let input = mutate(base, other, rng);
        if let Some(failure) = run_input(target, &input) {
            return Some(failure);
        }
    }
    None
}

#[test]
fn every_target_survives_seeds_and_mutations() {
    let rounds = iterations();
    let mut failures: Vec<String> = Vec::new();
    for (index, target) in TARGETS.iter().enumerate() {
        let mut rng = Rng::new(PRNG_SEED ^ (index as u64 + 1));
        if let Some(input) = smoke_target(target, rounds, &mut rng) {
            failures.push(format!("  {}: input b\"{}\"", target.name, input));
        }
    }
    assert!(
        failures.is_empty(),
        "fuzz smoke failures (panic messages above; reproduce with \
         `pnpm run fuzz -- <target>` or add the input as a unit test):\n{}",
        failures.join("\n")
    );
}
