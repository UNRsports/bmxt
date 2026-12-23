//! EN: Fuzz harness bodies. Each target takes raw bytes and must never panic; invariants are
//!     asserted so violations surface as crashes. The same functions back:
//!     - `fuzz/` (cargo-fuzz / libFuzzer, nightly, started locally via `pnpm run fuzz`)
//!     - `tests/smoke.rs` (stable, deterministic mutation; part of `pnpm run verify`)
//! JA: ファズハーネス本体。各ターゲットは生バイト列を受け取り、panic してはならない。
//!     不変条件は assert で検査し、違反はクラッシュとして表に出す。同じ関数を次の両方が使う:
//!     - `fuzz/`（cargo-fuzz / libFuzzer、nightly。ローカルで `pnpm run fuzz` から起動）
//!     - `tests/smoke.rs`（stable、決定的な変異。`pnpm run verify` に含まれる）

pub mod mutate;
pub mod regressions;
pub mod seeds;
pub mod targets;

pub use targets::{find_target, FuzzTarget, TARGETS};
