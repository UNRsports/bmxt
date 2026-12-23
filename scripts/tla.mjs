#!/usr/bin/env node
/**
 * EN: Model-check the BMXT-WIRE/2 TLA+ models in docs/spec/tla/ with TLC (todo §39.C).
 *     Local only (not part of `pnpm run verify`); needs Java 11+. The TLA+ tools jar is
 *     downloaded once into .cache/tla/ and must match the pinned SHA-256 before it is run.
 *     Every model has an expected outcome: "pass", or a named invariant that must be violated
 *     (models of the current spec text that document a known gap).
 * JA: docs/spec/tla/ の BMXT-WIRE/2 の TLA+ モデルを TLC で検査する（todo §39.C）。
 *     ローカル専用（`pnpm run verify` には含めない）。Java 11 以上が必要。TLA+ ツールの jar は
 *     .cache/tla/ に一度だけ取得し、固定した SHA-256 と一致したときだけ実行する。
 *     各モデルには期待する結果がある: 「成立」か、違反すべき不変条件名（現行の文面の既知の穴を示すモデル）。
 *
 * Usage: pnpm run tla [-- <model-config-name> ...]
 */

import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const specDir = join(root, "docs", "spec", "tla")
const cacheDir = join(root, ".cache", "tla")

const TLA_TOOLS_VERSION = "1.7.4"
const TLA_TOOLS_URL = `https://github.com/tlaplus/tlaplus/releases/download/v${TLA_TOOLS_VERSION}/tla2tools.jar`
const TLA_TOOLS_SHA256 = "936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88"
const DOWNLOAD_TIMEOUT_MS = 120_000
const TLC_TIMEOUT_MS = 600_000

/**
 * EN: name = config file stem; expect = "pass" or { violated: "<Invariant>" }.
 * JA: name = 設定ファイル名（拡張子なし）。expect = "pass" または { violated: "<不変条件>" }。
 */
const MODELS = [
  { module: "BmxtWireL3", name: "BmxtWireL3_ttl", expect: { violated: "NoDoubleApply" } },
  { module: "BmxtWireL3", name: "BmxtWireL3_cap", expect: { violated: "NoDoubleApply" } },
  { module: "BmxtWireL3", name: "BmxtWireL3_fixed", expect: "pass" },
  { module: "BmxtWireDisconnect", name: "BmxtWireDisconnect", expect: "pass" },
  { module: "BmxtNavLease", name: "BmxtNavLease", expect: "pass" },
  { module: "BmxtNavLease", name: "BmxtNavLease_lossy", expect: { violated: "NoOrphanTyping" } },
  { module: "BmxtNavLease", name: "BmxtNavLease_lossy_fixed", expect: "pass" },
  { module: "BmxtNavLease", name: "BmxtNavLease_slow", expect: { violated: "AliveKeepsLease" } }
]

const MODEL_NAME_PATTERN = /^[A-Za-z0-9_]+$/

function sha256Of(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex")
}

function requireJava() {
  const probe = spawnSync("java", ["-version"], { encoding: "utf8", shell: false })
  if (probe.error || probe.status !== 0) {
    console.error("[tla] Java was not found. Install a JDK (11 or newer) and retry.")
    console.error("[tla] Java が見つかりません。JDK（11 以上）を入れてから再実行してください。")
    process.exit(1)
  }
}

async function ensureTlaTools() {
  const jar = join(cacheDir, `tla2tools-${TLA_TOOLS_VERSION}.jar`)
  if (existsSync(jar)) {
    const actual = sha256Of(jar)
    if (actual === TLA_TOOLS_SHA256) {
      return jar
    }
    console.warn(`[tla] cached jar hash mismatch (${actual}); downloading again`)
    rmSync(jar, { force: true })
  }
  mkdirSync(cacheDir, { recursive: true })
  console.log(`[tla] downloading ${TLA_TOOLS_URL}`)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS)
  let bytes
  try {
    const response = await fetch(TLA_TOOLS_URL, { redirect: "follow", signal: controller.signal })
    if (!response.ok) {
      throw new Error(`HTTP ${String(response.status)}`)
    }
    bytes = Buffer.from(await response.arrayBuffer())
  } catch (err) {
    console.error(`[tla] download failed: ${err instanceof Error ? err.message : String(err)}`)
    process.exit(1)
  } finally {
    clearTimeout(timer)
  }
  const actual = createHash("sha256").update(bytes).digest("hex")
  if (actual !== TLA_TOOLS_SHA256) {
    console.error(`[tla] SHA-256 mismatch: expected ${TLA_TOOLS_SHA256}, got ${actual}. Not running it.`)
    console.error("[tla] SHA-256 が一致しません。実行しません。")
    process.exit(1)
  }
  const partial = `${jar}.partial`
  writeFileSync(partial, bytes)
  renameSync(partial, jar)
  return jar
}

function selectModels(argv) {
  const wanted = argv.filter((arg) => arg !== "--")
  if (wanted.length === 0) {
    return MODELS
  }
  const out = []
  for (const name of wanted) {
    if (!MODEL_NAME_PATTERN.test(name)) {
      console.error(`[tla] invalid model name: ${JSON.stringify(name)}`)
      process.exit(2)
    }
    const model = MODELS.find((candidate) => candidate.name === name)
    if (model === undefined) {
      console.error(`[tla] unknown model ${name}; known: ${MODELS.map((m) => m.name).join(", ")}`)
      process.exit(2)
    }
    out.push(model)
  }
  return out
}

function describeExpect(expect) {
  if (expect === "pass") {
    return "no error"
  }
  return `${expect.violated} violated`
}

/** EN: "pass", { violated }, or { error } from TLC's output. */
function outcomeOf(result) {
  const text = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
  const violated = /Invariant (\w+) is violated/.exec(text)
  if (violated) {
    return { violated: violated[1] }
  }
  if (result.status === 0 && text.includes("Model checking completed. No error has been found.")) {
    return "pass"
  }
  return { error: text.trim().split("\n").slice(-15).join("\n") }
}

function sameOutcome(expect, actual) {
  if (expect === "pass") {
    return actual === "pass"
  }
  return typeof actual === "object" && actual.violated === expect.violated
}

function runModel(jar, model) {
  const metaDir = join(tmpdir(), "bmxt-tla", `${model.name}-${String(process.pid)}`)
  const args = [
    "-XX:+UseParallelGC",
    "-cp",
    jar,
    "tlc2.TLC",
    "-workers",
    "auto",
    "-deadlock",
    "-cleanup",
    "-metadir",
    metaDir,
    "-config",
    `${model.name}.cfg`,
    `${model.module}.tla`
  ]
  const result = spawnSync("java", args, {
    cwd: specDir,
    encoding: "utf8",
    shell: false,
    timeout: TLC_TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024
  })
  rmSync(metaDir, { recursive: true, force: true })
  return { result, outcome: outcomeOf(result) }
}

async function main() {
  const models = selectModels(process.argv.slice(2))
  requireJava()
  const jar = await ensureTlaTools()
  let failures = 0
  for (const model of models) {
    console.log(`\n==> TLC ${model.name} (expect: ${describeExpect(model.expect)})`)
    const { result, outcome } = runModel(jar, model)
    if (sameOutcome(model.expect, outcome)) {
      if (outcome === "pass") {
        console.log(`[tla] ok — ${model.name}: no error`)
      } else {
        console.log(`[tla] ok — ${model.name}: ${outcome.violated} violated as documented (see docs/spec/tla/README.md)`)
        const trace = (result.stdout ?? "").split("\n").filter((line) => /^State \d+:|^\/\\ /.test(line))
        for (const line of trace) {
          console.log(`    ${line}`)
        }
      }
    } else {
      failures += 1
      console.error(`[tla] FAIL — ${model.name}: expected ${describeExpect(model.expect)}, got ${JSON.stringify(outcome)}`)
    }
  }
  if (failures > 0) {
    console.error(`\n[tla] ${String(failures)} model(s) did not match the expected outcome`)
    process.exit(1)
  }
  console.log(`\n[tla] all ${String(models.length)} model(s) matched the expected outcome`)
}

await main()
