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
 * Usage: pnpm run kani [-- <crate> ...]
 */

import { spawnSync } from "node:child_process"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

/** EN: Crates that contain `#[cfg(kani)]` proofs and what they prove. */
const PROOF_CRATES = [
  { crate: "bmxt-sync-wire", proves: "settings_apply chunk bounds are exact and overflow-free" },
  { crate: "bmxt-family", proves: "envelope expiry and ISO date parts never overflow" },
  { crate: "bmxt-core", proves: "compound operators follow the exit status; the parser never panics on short lines" }
]

const CRATE_NAME_PATTERN = /^[a-z0-9-]+$/

function kaniAvailable() {
  const probe = spawnSync("cargo", ["kani", "--version"], { cwd: root, encoding: "utf8", shell: false })
  return !probe.error && probe.status === 0
}

function selectCrates(argv) {
  const wanted = argv.filter((arg) => arg !== "--")
  if (wanted.length === 0) {
    return PROOF_CRATES
  }
  const out = []
  for (const name of wanted) {
    if (!CRATE_NAME_PATTERN.test(name)) {
      console.error(`[kani] invalid crate name: ${JSON.stringify(name)}`)
      process.exit(2)
    }
    const entry = PROOF_CRATES.find((candidate) => candidate.crate === name)
    if (entry === undefined) {
      console.error(`[kani] no proofs in ${name}; known: ${PROOF_CRATES.map((c) => c.crate).join(", ")}`)
      process.exit(2)
    }
    out.push(entry)
  }
  return out
}

function main() {
  const crates = selectCrates(process.argv.slice(2))
  if (!kaniAvailable()) {
    console.error("[kani] `cargo kani` was not found. Install it once, then retry:")
    console.error("         cargo install --locked kani-verifier && cargo kani setup")
    console.error("[kani] `cargo kani` が見つかりません。上のコマンドで一度だけ導入してから再実行してください。")
    process.exit(1)
  }
  let failures = 0
  for (const entry of crates) {
    console.log(`\n==> cargo kani -p ${entry.crate}  (${entry.proves})`)
    const result = spawnSync("cargo", ["kani", "-p", entry.crate], {
      cwd: root,
      stdio: "inherit",
      shell: false,
      env: process.env
    })
    if (result.status !== 0) {
      failures += 1
      console.error(`[kani] FAIL — ${entry.crate}`)
    }
  }
  if (failures > 0) {
    console.error(`\n[kani] ${String(failures)} crate(s) had failing proofs`)
    process.exit(1)
  }
  console.log(`\n[kani] all proofs passed in ${String(crates.length)} crate(s)`)
}

main()
