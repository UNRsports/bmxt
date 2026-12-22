#!/usr/bin/env node
/**
 * EN: Run the Kani proof harnesses (`#[cfg(kani)] mod proofs`, todo §39.D). Local only — not part
 *     of `pnpm run verify` (Kani needs its own toolchain and minutes per crate). The properties the
 *     harnesses prove are also exercised on edge values by `cargo test` (`assert_*_properties`).
 *     Install once: `cargo install --locked kani-verifier && cargo kani setup`.
 *     Out of scope: cryptography (AES-GCM, HKDF, Argon2) and serde_json parsing — far beyond what
 *     bounded model checking handles; fuzzing and property tests cover those boundaries.
 * JA: Kani の証明ハーネス（`#[cfg(kani)] mod proofs`、todo §39.D）を実行する。ローカル専用で
 *     `pnpm run verify` には含めない（専用のツールチェーンとクレートごとに数分が必要）。証明する性質は
 *     `cargo test` でも境界値で確かめている（`assert_*_properties`）。
 *     初回のみ: `cargo install --locked kani-verifier && cargo kani setup`。
 *     対象外: 暗号処理（AES-GCM · HKDF · Argon2）と serde_json の解析（有界モデル検査の範囲を大きく超える。
 *     これらの境界は fuzz とプロパティテストで確かめる）。
 *
 * Usage: pnpm run kani [-- [--heavy] <crate> ...]
 *   --heavy  also run the proofs marked heavy (tens of minutes, several GB of memory).
 *            重いと印をつけた証明（数十分 · 数 GB のメモリ）も実行する。
 */

import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

/**
 * EN: Every `#[kani::proof]` harness (fully qualified name) and what it proves. `heavy` harnesses
 *     run only with `--heavy` (measured 2026-12-22).
 * JA: すべての `#[kani::proof]` ハーネス（完全修飾名）と証明する内容。`heavy` は `--heavy` のときだけ。
 */
const PROOF_HARNESSES = [
  {
    crate: "bmxt-sync-wire",
    harness: "proofs::settings_apply_chunk_check_is_exact_and_overflow_free",
    proves: "settings_apply chunk bounds are exact and overflow-free",
    heavy: false
  },
  {
    crate: "bmxt-family",
    harness: "seal::proofs::envelope_expiry_never_overflows",
    proves: "envelope expiry never overflows",
    heavy: false
  },
  {
    crate: "bmxt-family",
    harness: "seal::proofs::date_parts_never_overflow_for_any_millisecond",
    proves: "ISO date parts never overflow for any millisecond (about 35 min)",
    heavy: true
  },
  {
    crate: "bmxt-core",
    harness: "compound::proofs::operators_follow_the_exit_status",
    proves: "compound operators follow the exit status",
    heavy: false
  }
]

const CRATE_NAME_PATTERN = /^[a-z0-9-]+$/
const HEAVY_FLAG = "--heavy"

function kaniAvailable() {
  const probe = spawnSync("cargo", ["kani", "--version"], { cwd: root, encoding: "utf8", shell: false })
  return !probe.error && probe.status === 0
}

function knownCrates() {
  const names = []
  for (const entry of PROOF_HARNESSES) {
    if (!names.includes(entry.crate)) {
      names.push(entry.crate)
    }
  }
  return names
}

function selectHarnesses(argv) {
  const args = argv.filter((arg) => arg !== "--")
  const includeHeavy = args.includes(HEAVY_FLAG)
  const wanted = args.filter((arg) => arg !== HEAVY_FLAG)
  for (const name of wanted) {
    if (!CRATE_NAME_PATTERN.test(name)) {
      console.error(`[kani] invalid crate name: ${JSON.stringify(name)}`)
      process.exit(2)
    }
    if (!knownCrates().includes(name)) {
      console.error(`[kani] no proofs in ${name}; known: ${knownCrates().join(", ")}`)
      process.exit(2)
    }
  }
  const selected = []
  const skippedHeavy = []
  for (const entry of PROOF_HARNESSES) {
    if (wanted.length > 0 && !wanted.includes(entry.crate)) {
      continue
    }
    if (entry.heavy && !includeHeavy) {
      skippedHeavy.push(entry)
      continue
    }
    selected.push(entry)
  }
  return { selected, skippedHeavy }
}

function main() {
  const { selected, skippedHeavy } = selectHarnesses(process.argv.slice(2))
  if (!kaniAvailable()) {
    console.error("[kani] `cargo kani` was not found. Install it once, then retry:")
    console.error("         cargo install --locked kani-verifier && cargo kani setup")
    console.error("[kani] `cargo kani` が見つかりません。上のコマンドで一度だけ導入してから再実行してください。")
    process.exit(1)
  }
  let failures = 0
  for (const entry of selected) {
    console.log(`\n==> cargo kani -p ${entry.crate} --harness ${entry.harness}  (${entry.proves})`)
    const result = spawnSync(
      "cargo",
      ["kani", "-p", entry.crate, "--harness", entry.harness, "--exact"],
      {
        cwd: root,
        stdio: "inherit",
        shell: false,
        env: process.env
      }
    )
    if (result.status !== 0) {
      failures += 1
      console.error(`[kani] FAIL — ${entry.crate} ${entry.harness}`)
    }
  }
  if (skippedHeavy.length > 0) {
    console.log(`\n[kani] skipped heavy proofs (run with: pnpm run kani -- ${HEAVY_FLAG}):`)
    for (const entry of skippedHeavy) {
      console.log(`         ${entry.crate} ${entry.harness}`)
    }
  }
  if (failures > 0) {
    console.error(`\n[kani] ${String(failures)} proof(s) failed`)
    process.exit(1)
  }
  console.log(`\n[kani] all ${String(selected.length)} proof(s) passed`)
}

main()
