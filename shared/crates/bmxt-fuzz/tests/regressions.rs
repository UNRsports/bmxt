//! EN: Replay every committed regression input (`regressions/<target>/*`) — part of verify / CI.
//! JA: コミット済みの回帰入力（`regressions/<target>/*`）をすべて再生する（verify / CI に含まれる）。

use std::panic::{catch_unwind, AssertUnwindSafe};

use bmxt_fuzz::find_target;
use bmxt_fuzz::regressions::all_regression_inputs;

#[test]
fn every_regression_input_passes() {
    let inputs = match all_regression_inputs() {
        Ok(inputs) => inputs,
        Err(message) => panic!("invalid regressions/ layout: {message}"),
    };
    let mut failures: Vec<String> = Vec::new();
    for input in &inputs {
        let Some(target) = find_target(&input.target) else {
            failures.push(format!("  unknown target {}", input.target));
            continue;
        };
        let outcome = catch_unwind(AssertUnwindSafe(|| (target.run)(&input.data)));
        if outcome.is_err() {
            failures.push(format!("  {}: {}", input.target, input.path.display()));
        }
    }
    assert!(
        failures.is_empty(),
        "regression inputs crashed again (panic messages above):\n{}",
        failures.join("\n")
    );
}
