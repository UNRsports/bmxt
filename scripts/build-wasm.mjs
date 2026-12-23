#!/usr/bin/env node
/**
 * EN: Build bmxt-core WASM via wasm-pack into shared/lib/wasm/bmxt-core/ (gitignored);
 *     copy binary to shared/public/ for extension packaging (also gitignored).
 * JA: wasm-pack で bmxt-core を shared/lib/wasm/bmxt-core/（gitignore）へ出力し、
 *     拡張梱包用に shared/public/ へ .wasm をコピーする（こちらも gitignore）。
 */

import { execFileSync } from "node:child_process"
import {
  copyFileSync,
  existsSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync
} from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const __dirname = dirname(fileURLToPath(import.meta.url))
const root = join(__dirname, "..")
const crateDir = join(root, "shared", "crates", "bmxt-core")
const outDir = join(root, "shared", "lib", "wasm", "bmxt-core")
const wasmSrc = join(outDir, "bmxt_core_bg.wasm")
const wasmDest = join(root, "shared", "public", "bmxt_core_bg.wasm")
// EN: 400 → 448 KiB when the receiver security core (`bmxt-security`, todo §35) joined this
//     single WASM (~37 KiB). 448 → 640 KiB for the password vault (`bmxt-vault`, todo §36):
//     measured 435 → 617.5 KiB (crypto primitives ~35 KiB, the rest JSON boundary / serde).
//     Kept in one WASM because grant MAC checks need it on every lookup while unlocked.
//     640 → 1024 KiB for BMXt-gate in Rust (`bmxt-gate`, todo §38.E–H): every security decision
//     moved out of TypeScript (measured 634 → 771 KiB). Vault operations and the `password`
//     dialogue in Rust (todo §38.K-2/3) measured 786 → 880 KiB. The sync setup / connect
//     dialogue (`bmxt-sync`, todo §38.K-4) measured 880 → 917.3 KiB with hand-written JSON
//     (derived serde for its tagged enums cost ~120 KiB) and `opt-level = "z"` for that crate
//     only. Sync connect / auto-mesh decisions (todo §38.K-5, `sync_decide`) measured
//     917.3 → 941.9 KiB (output built without `json!`, no set types). Command execution
//     (todo §38.K-6: send payloads, settings set / import, list lines, picker selection)
//     measured 941.9 → 1007.6 KiB. The approval picker prompt (todo §38.L) measured 1000.5 KiB;
//     1024 → 2048 KiB by the user's decision (2026-12-21). The extension loads the
//     WASM asynchronously (`ensureBmxtCore`), so no synchronous-compile limit applies; the cost
//     is launch time (`benchmark:launch`). 2 MiB is a project ceiling, not a platform limit.
//     Raise only with a measured reason.
const maxKiB = 2048

execFileSync(
  "wasm-pack",
  ["build", crateDir, "--target", "web", "--out-dir", outDir, "--release"],
  { cwd: root, stdio: "inherit" }
)

const gitignorePath = join(outDir, ".gitignore")
if (existsSync(gitignorePath)) {
  unlinkSync(gitignorePath)
}

if (!existsSync(wasmSrc)) {
  console.error("wasm-pack did not produce", wasmSrc)
  process.exit(1)
}

copyFileSync(wasmSrc, wasmDest)

// Extension SW bundles as IIFE: strip glue fallback that references import.meta.url.
const glueJs = join(outDir, "bmxt_core.js")
if (existsSync(glueJs)) {
  const src = readFileSync(glueJs, "utf8")
  const patched = src.replace(
    /if \(module_or_path === undefined\) \{\s*module_or_path = new URL\('bmxt_core_bg\.wasm', import\.meta\.url\);\s*\}/,
    "if (module_or_path === undefined) { throw new Error('bmxt-core: module_or_path is required'); }"
  )
  if (patched !== src) {
    writeFileSync(glueJs, patched, "utf8")
  }
}

const bytes = statSync(wasmDest).size
const kib = bytes / 1024
console.log(`bmxt_core_bg.wasm: ${kib.toFixed(1)} KiB (${bytes} bytes)`)
if (kib > maxKiB) {
  console.error(`WASM size ${kib.toFixed(1)} KiB exceeds ${maxKiB} KiB budget`)
  process.exit(1)
}

execFileSync(process.execPath, [join(root, "scripts", "verify-wasm-boundary.mjs")], {
  cwd: root,
  stdio: "inherit"
})

