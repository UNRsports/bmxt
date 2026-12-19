#!/usr/bin/env node
/**
 * EN: Local coverage-guided fuzzing (cargo-fuzz / libFuzzer, nightly). Not part of CI.
 * JA: ローカル用のカバレッジ誘導ファジング（cargo-fuzz / libFuzzer、nightly）。CI には含めない。
 *
 * Usage:
 *   pnpm run fuzz -- --list                       list targets
 *   pnpm run fuzz -- --check                      check nightly + cargo-fuzz + C++ compiler
 *   pnpm run fuzz -- <target...|all> [--time <sec>] [--jobs <n>] [--keep-going]
 *                                    [--sanitizer address|none]
 *       --time        per-target budget (required for `all` / several targets)
 *       --keep-going  libFuzzer fork mode: record crashes and keep fuzzing until --time
 *   pnpm run fuzz -- --promote <artifact> [--target <name>] [--name <file-name>]
 *       copy a crash input into shared/crates/bmxt-fuzz/regressions/<target>/ (replayed by CI)
 *
 * Every run writes shared/crates/bmxt-fuzz/fuzz/logs/<run-id>/{<target>.log,summary.txt};
 * `fuzz/logs/latest` points at the newest run. A crash in one target never stops the others.
 *
 * Needs: nightly toolchain, cargo-fuzz, and a C++ compiler (`c++` on PATH or `CXX`) because
 *        libfuzzer-sys compiles libFuzzer itself.
 * Env: BMXT_FUZZ_TOOLCHAIN (default `nightly`; e.g. `nightly-2026-12-15` to pin)
 */

import { spawn, spawnSync } from "node:child_process"
import {
  constants as fsConstants,
  copyFileSync,
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from "node:fs"
import { availableParallelism } from "node:os"
import { basename, dirname, join, relative, resolve } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const crateDir = join(root, "shared", "crates", "bmxt-fuzz")
const fuzzDir = join(crateDir, "fuzz")
const corpusDir = join(fuzzDir, "corpus")
const artifactsDir = join(fuzzDir, "artifacts")
const logsDir = join(fuzzDir, "logs")
const regressionsDir = join(crateDir, "regressions")
const dictPath = join(fuzzDir, "dict", "bmxt.dict")

const MAX_TIME_SEC = 7 * 24 * 60 * 60
/** EN: Same cap as `MAX_REGRESSION_BYTES` in `bmxt-fuzz/src/regressions.rs`. */
const MAX_REGRESSION_BYTES = 1024 * 1024
const MAX_PENDING_LINE_CHARS = 65536
const MAX_TRIAGE_FILES = 1000
const TOOLCHAIN_PATTERN = /^nightly(-\d{4}-\d{2}-\d{2})?$/
const TARGET_NAME_PATTERN = /^[a-z0-9_]+$/
const REGRESSION_NAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/
const SANITIZERS = ["address", "none"]

const USAGE = [
  "usage:",
  "  pnpm run fuzz -- --list",
  "  pnpm run fuzz -- --check",
  "  pnpm run fuzz -- <target...|all> [--time <sec>] [--jobs <n>] [--keep-going] [--sanitizer address|none]",
  "  pnpm run fuzz -- --promote <artifact> [--target <name>] [--name <file-name>]"
].join("\n")

function fail(message) {
  console.error(message)
  process.exit(1)
}

/**
 * EN: Parse a bounded positive integer option value (rejects signs, decimals, junk).
 * JA: 範囲付き正整数のオプション値を解釈する（符号・小数・余計な文字は拒否）。
 */
function parseBoundedInt(flag, raw, max) {
  if (raw === undefined || !/^\d{1,9}$/.test(raw)) {
    fail(`${flag} needs an integer in 1..${max}\n\n${USAGE}`)
  }
  const value = Number.parseInt(raw, 10)
  if (value < 1 || value > max) {
    fail(`${flag} must be in 1..${max} (got ${value})`)
  }
  return value
}

function requireValue(flag, raw) {
  if (raw === undefined || raw.length === 0 || raw.startsWith("--")) {
    fail(`${flag} needs a value\n\n${USAGE}`)
  }
  return raw
}

function parseArgs(argv) {
  const options = {
    mode: "run",
    targets: [],
    timeSec: null,
    jobs: 1,
    sanitizer: "address",
    keepGoing: false,
    promoteFile: null,
    promoteTarget: null,
    promoteName: null
  }
  let i = 0
  while (i < argv.length) {
    const arg = argv[i]
    if (arg === "--") {
      i += 1
      continue
    }
    if (arg === "--list") {
      options.mode = "list"
      i += 1
      continue
    }
    if (arg === "--check") {
      options.mode = "check"
      i += 1
      continue
    }
    if (arg === "--keep-going") {
      options.keepGoing = true
      i += 1
      continue
    }
    if (arg === "--time") {
      options.timeSec = parseBoundedInt("--time", argv[i + 1], MAX_TIME_SEC)
      i += 2
      continue
    }
    if (arg === "--jobs") {
      options.jobs = parseBoundedInt("--jobs", argv[i + 1], availableParallelism())
      i += 2
      continue
    }
    if (arg === "--sanitizer") {
      const value = argv[i + 1]
      if (!SANITIZERS.includes(value)) {
        fail(`--sanitizer must be one of: ${SANITIZERS.join(", ")}\n\n${USAGE}`)
      }
      options.sanitizer = value
      i += 2
      continue
    }
    if (arg === "--promote") {
      options.mode = "promote"
      options.promoteFile = requireValue("--promote", argv[i + 1])
      i += 2
      continue
    }
    if (arg === "--target") {
      options.promoteTarget = requireValue("--target", argv[i + 1])
      i += 2
      continue
    }
    if (arg === "--name") {
      options.promoteName = requireValue("--name", argv[i + 1])
      i += 2
      continue
    }
    if (arg.startsWith("-")) {
      fail(`unknown option: ${arg}\n\n${USAGE}`)
    }
    if (arg !== "all" && !TARGET_NAME_PATTERN.test(arg)) {
      fail(`invalid target name: ${JSON.stringify(arg)}`)
    }
    options.targets.push(arg)
    i += 1
  }
  return options
}

function resolveToolchain() {
  const raw = (process.env.BMXT_FUZZ_TOOLCHAIN ?? "nightly").trim()
  if (!TOOLCHAIN_PATTERN.test(raw)) {
    fail(`BMXT_FUZZ_TOOLCHAIN must be "nightly" or "nightly-YYYY-MM-DD" (got ${JSON.stringify(raw)})`)
  }
  return raw
}

function capture(command, args, opts = {}) {
  return spawnSync(command, args, { cwd: root, encoding: "utf8", shell: false, ...opts })
}

function runSync(command, args, opts = {}) {
  console.log(`\n==> ${[command, ...args].join(" ")}`)
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", shell: false, ...opts })
  return result.status ?? 1
}

/**
 * EN: Ensure nightly toolchain + cargo-fuzz + C++ compiler exist; print install commands otherwise.
 * JA: nightly・cargo-fuzz・C++ コンパイラの有無を確認し、無ければ導入コマンドを表示する。
 */
function checkPrerequisites(toolchain) {
  // EN: Probing must not install anything (rustup auto-installs missing toolchains by default).
  const probeEnv = { ...process.env, RUSTUP_AUTO_INSTALL: "0" }
  const missing = []
  const rustc = capture("rustup", ["run", toolchain, "rustc", "--version"], { env: probeEnv })
  if (rustc.status !== 0) {
    missing.push(`rustup toolchain install ${toolchain}`)
  }
  const cargoFuzz = capture("cargo", [`+${toolchain}`, "fuzz", "--version"], { env: probeEnv })
  if (cargoFuzz.status !== 0) {
    missing.push("cargo install cargo-fuzz")
  }
  const cxxFromEnv = (process.env.CXX ?? "").trim()
  if (cxxFromEnv.length === 0 && capture("c++", ["--version"]).status !== 0) {
    missing.push("a C++ compiler for libFuzzer, e.g. `sudo dnf install gcc-c++` (Fedora) / `sudo apt install g++` (Debian/Ubuntu), or set CXX")
  }
  if (missing.length > 0) {
    fail(
      [
        `fuzz prerequisites missing for toolchain "${toolchain}". Install with:`,
        ...missing.map((line) => `  ${line}`),
        "(stable stays the default toolchain; nightly is used only via `cargo +nightly`)"
      ].join("\n")
    )
  }
  return `${rustc.stdout.trim()} / ${cargoFuzz.stdout.trim()}`
}

/**
 * EN: Environment for cargo-fuzz. On Linux the host linker is pinned to the system `cc` because
 *     custom linkers from a user cargo config (e.g. zig cc) cannot link the sanitizer runtimes.
 *     An explicit `CARGO_TARGET_<HOST>_LINKER` in the environment always wins.
 * JA: cargo-fuzz 用の環境変数。Linux ではユーザー設定の独自リンカ（zig cc 等）がサニタイザの
 *     ランタイムをリンクできないため、ホストのリンカをシステムの `cc` に固定する。環境変数で明示済みならそれを優先。
 */
function fuzzEnvironment(toolchain) {
  const env = { ...process.env }
  const unchanged = { env, pinnedLinker: null }
  if (process.platform !== "linux") {
    return unchanged
  }
  const probe = capture("rustc", [`+${toolchain}`, "-vV"], { env: { ...env, RUSTUP_AUTO_INSTALL: "0" } })
  const hostLine = (probe.stdout ?? "").split("\n").find((line) => line.startsWith("host: "))
  if (probe.status !== 0 || hostLine === undefined) {
    return unchanged
  }
  const host = hostLine.slice("host: ".length).trim()
  if (!/^[a-z0-9_]+(-[a-z0-9_]+)+$/.test(host)) {
    return unchanged
  }
  const linkerVar = `CARGO_TARGET_${host.toUpperCase().replaceAll("-", "_")}_LINKER`
  if ((env[linkerVar] ?? "").trim().length > 0) {
    return unchanged
  }
  env[linkerVar] = "cc"
  console.log(`note: ${linkerVar}=cc for this fuzz run (set it yourself to use another linker)`)
  return { env, pinnedLinker: `${linkerVar}=cc` }
}

function listTargets() {
  const result = capture("cargo", ["run", "-q", "-p", "bmxt-fuzz", "--bin", "bmxt-fuzz-seed", "--", "--list"])
  if (result.status !== 0) {
    fail(`failed to list fuzz targets:\n${result.stderr}`)
  }
  return result.stdout
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
}

function resolveTargets(requested, known, timeSec) {
  if (requested.length === 0) {
    fail(`no target given\n\n${USAGE}\n\ntargets:\n  ${known.join("\n  ")}`)
  }
  if (requested.includes("all")) {
    if (requested.length !== 1) {
      fail('"all" cannot be combined with target names')
    }
    if (timeSec === null) {
      fail('"all" needs --time <sec> (time budget per target)')
    }
    return known
  }
  for (const name of requested) {
    if (!known.includes(name)) {
      fail(`unknown fuzz target: ${name}\n\ntargets:\n  ${known.join("\n  ")}`)
    }
  }
  if (requested.length > 1 && timeSec === null) {
    fail("several targets need --time <sec> (time budget per target)")
  }
  return requested
}

function prepareCorpusAndDictionary(targets) {
  const seedBin = ["run", "-q", "-p", "bmxt-fuzz", "--bin", "bmxt-fuzz-seed", "--"]
  if (runSync("cargo", [...seedBin, "--corpus", corpusDir, ...targets]) !== 0) {
    fail("failed to write seed corpus")
  }
  if (runSync("cargo", [...seedBin, "--dict", dictPath]) !== 0) {
    fail("failed to write fuzz dictionary")
  }
}

function listArtifacts(target) {
  const dir = join(artifactsDir, target)
  if (!existsSync(dir)) {
    return new Set()
  }
  return new Set(readdirSync(dir).filter((name) => !name.startsWith(".")))
}

/**
 * EN: Executions reported by one libFuzzer output line (`Done N runs`, or `#N:` progress lines
 *     which fork mode prints instead), else null.
 * JA: libFuzzer の 1 行から実行回数を取り出す（`Done N runs`、または fork モードの `#N:` 進捗行）。
 */
function execCountFromLine(line) {
  const done = /Done (\d+) runs/.exec(line)
  if (done !== null) {
    return done[1]
  }
  const progress = /^#(\d+)[:\s]/.exec(line)
  if (progress !== null) {
    return progress[1]
  }
  return null
}

/**
 * EN: Replay new crash inputs with the stable harness and group them by panic site.
 * JA: 新しいクラッシュ入力を stable ハーネスで再生し、panic 発生箇所ごとに分類する。
 */
function triageArtifacts(target, names) {
  const files = names.map((name) => join(artifactsDir, target, name))
  const result = capture("cargo", [
    "run", "-q", "-p", "bmxt-fuzz", "--bin", "bmxt-fuzz-seed", "--", "--triage", target, ...files
  ])
  if (result.status !== 0) {
    return { error: (result.stderr ?? "").trim().split("\n").slice(-3).join(" | "), groups: [] }
  }
  try {
    return { error: null, groups: JSON.parse(result.stdout) }
  } catch {
    return { error: "triage output was not JSON", groups: [] }
  }
}

function buildCargoArgs(toolchain, target, options) {
  const cargoArgs = [`+${toolchain}`, "fuzz", "run", "--sanitizer", options.sanitizer, target]
  const libfuzzerArgs = [`-dict=${dictPath}`]
  if (options.keepGoing) {
    libfuzzerArgs.push(
      `-fork=${options.jobs}`,
      "-ignore_crashes=1",
      "-ignore_timeouts=1",
      "-ignore_ooms=1"
    )
  } else if (options.jobs > 1) {
    cargoArgs.push("--jobs", String(options.jobs))
  }
  if (options.timeSec !== null) {
    libfuzzerArgs.push(`-max_total_time=${options.timeSec}`)
  }
  return [...cargoArgs, "--", ...libfuzzerArgs]
}

/**
 * EN: Run one target; tee stdout/stderr to the terminal and `<logDir>/<target>.log`.
 * JA: 1 ターゲットを実行し、標準出力／標準エラーを端末と `<logDir>/<target>.log` へ二重に流す。
 */
function fuzzTarget(toolchain, target, options, logPath, env) {
  const args = buildCargoArgs(toolchain, target, options)
  const commandLine = ["cargo", ...args].join(" ")
  console.log(`\n==> ${commandLine}\n    log: ${logPath}`)
  return new Promise((resolvePromise) => {
    const log = createWriteStream(logPath, { flags: "w" })
    log.write(`$ (cd ${crateDir} && ${commandLine})\n\n`)
    let execs = "-"
    const child = spawn("cargo", args, {
      cwd: crateDir,
      env,
      stdio: ["inherit", "pipe", "pipe"],
      shell: false
    })
    const forward = (terminal) => {
      let pending = ""
      return (chunk) => {
        terminal.write(chunk)
        log.write(chunk)
        pending += chunk.toString("utf8")
        const lines = pending.split("\n")
        pending = lines.pop().slice(-MAX_PENDING_LINE_CHARS)
        for (const line of lines) {
          const count = execCountFromLine(line)
          if (count !== null) {
            execs = count
          }
        }
      }
    }
    child.stdout.on("data", forward(process.stdout))
    child.stderr.on("data", forward(process.stderr))
    child.on("error", (err) => {
      log.write(`\nspawn error: ${err.message}\n`)
    })
    child.on("close", (code, signal) => {
      log.end(() => resolvePromise({ code, signal, execs }))
    })
  })
}

function formatDuration(ms) {
  const totalSec = Math.round(ms / 1000)
  const hours = Math.floor(totalSec / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  if (hours > 0) {
    return `${hours}h${String(minutes).padStart(2, "0")}m`
  }
  if (minutes > 0) {
    return `${minutes}m${String(seconds).padStart(2, "0")}s`
  }
  return `${seconds}s`
}

function writeSummary(context, results) {
  const needsLook = results.filter((result) => result.status === "CRASH" || result.status === "ERROR")
  const crashed = results.filter((result) => result.status === "CRASH")
  let overall = "OK — every target finished without crashes"
  if (context.interrupted) {
    overall = `INTERRUPTED — ${results.length}/${context.targets.length} target(s) ran`
  }
  if (needsLook.length > 0) {
    overall = `ATTENTION — ${needsLook.length} target(s) need a look (${crashed.length} with crash inputs)`
  }

  const lines = [
    `BMXt fuzz run ${context.runId}`,
    `toolchain: ${context.toolchain} | sanitizer: ${context.options.sanitizer} | ` +
      `time/target: ${context.options.timeSec === null ? "unbounded" : `${context.options.timeSec}s`} | ` +
      `jobs: ${context.options.jobs} | keep-going: ${context.options.keepGoing ? "yes" : "no"}`,
    `started: ${context.startedAt.toISOString()}  finished: ${new Date().toISOString()}`,
    "",
    `overall: ${overall}`,
    "",
    `${"target".padEnd(28)}${"status".padEnd(13)}${"duration".padEnd(10)}${"execs".padEnd(14)}artifacts`
  ]
  for (const result of results) {
    lines.push(
      `${result.target.padEnd(28)}${result.status.padEnd(13)}${formatDuration(result.durationMs).padEnd(10)}` +
        `${result.execs.padEnd(14)}${result.newArtifacts.length === 0 ? "-" : result.newArtifacts.length}`
    )
  }
  const finished = new Set(results.filter((result) => result.status !== "INTERRUPTED").map((result) => result.target))
  const remaining = context.targets.filter((target) => !finished.has(target))
  if (context.interrupted && remaining.length > 0) {
    const flags = [
      context.options.timeSec === null ? null : `--time ${context.options.timeSec}`,
      `--jobs ${context.options.jobs}`,
      context.options.keepGoing ? "--keep-going" : null,
      `--sanitizer ${context.options.sanitizer}`
    ].filter((flag) => flag !== null)
    lines.push("", `not finished: ${remaining.join(" ")}`, `resume: pnpm run fuzz -- ${remaining.join(" ")} ${flags.join(" ")}`)
  }
  for (const result of results) {
    if (result.status === "OK") {
      continue
    }
    lines.push("", `[${result.target}] ${result.status} (exit ${result.exitLabel})`, `  log: ${result.logPath}`)
    if (result.newArtifacts.length === 0) {
      continue
    }
    const triage = result.triage
    const panicSites = triage.groups.filter((group) => group.panicked).length
    lines.push(
      `  ${result.newArtifacts.length} new crash input(s) in ${join(artifactsDir, result.target)}` +
        (triage.error === null ? ` — ${panicSites} distinct panic site(s)` : "")
    )
    if (triage.error !== null) {
      lines.push(`  triage failed: ${triage.error}`)
    }
    triage.groups.forEach((group, index) => {
      const example = group.example
      lines.push(`  ${index + 1}) ${group.site} — ${group.count} input(s)`)
      if (group.message.length > 0) {
        lines.push(`     message:   ${group.message.replaceAll("\n", " ")}`)
      }
      lines.push(`     example:   ${example}`)
      const envPrefix = context.pinnedLinker === null ? "" : `${context.pinnedLinker} `
      lines.push(`     reproduce: (cd ${crateDir} && ${envPrefix}cargo +${context.toolchain} fuzz run --sanitizer ${context.options.sanitizer} ${result.target} ${relative(crateDir, example)})`)
      lines.push(`     promote:   pnpm run fuzz -- --promote ${example}`)
    })
  }
  const text = `${lines.join("\n")}\n`
  const summaryPath = join(context.logDir, "summary.txt")
  writeFileSync(summaryPath, text)

  const latest = join(logsDir, "latest")
  rmSync(latest, { force: true })
  symlinkSync(context.runId, latest)

  console.log(`\n${text}\nsummary: ${summaryPath}\nlatest:  ${latest}/summary.txt`)
}

async function runFuzz(options) {
  const toolchain = resolveToolchain()
  const targets = resolveTargets(options.targets, listTargets(), options.timeSec)
  checkPrerequisites(toolchain)
  const { env, pinnedLinker } = fuzzEnvironment(toolchain)
  prepareCorpusAndDictionary(targets)

  const startedAt = new Date()
  const runId = startedAt.toISOString().replace(/\.\d{3}Z$/, "Z").replaceAll(":", "-")
  const logDir = join(logsDir, runId)
  mkdirSync(logDir, { recursive: true })
  const context = { runId, logDir, startedAt, toolchain, pinnedLinker, options, targets, interrupted: false }

  // EN: Ctrl+C also reaches cargo (same process group); keep node alive to write the summary.
  process.on("SIGINT", () => {
    context.interrupted = true
  })

  const results = []
  for (const target of targets) {
    if (context.interrupted) {
      break
    }
    const logPath = join(logDir, `${target}.log`)
    const before = listArtifacts(target)
    const began = Date.now()
    const outcome = await fuzzTarget(toolchain, target, options, logPath, env)
    const after = listArtifacts(target)
    const newArtifacts = [...after].filter((name) => !before.has(name)).sort()

    let status = "ERROR"
    if (newArtifacts.length > 0) {
      status = "CRASH"
    } else if (outcome.code === 0) {
      status = "OK"
    } else if (context.interrupted) {
      status = "INTERRUPTED"
    }
    const triage =
      newArtifacts.length > 0
        ? triageArtifacts(target, newArtifacts.slice(0, MAX_TRIAGE_FILES))
        : { error: null, groups: [] }
    results.push({
      target,
      status,
      durationMs: Date.now() - began,
      execs: outcome.execs,
      newArtifacts,
      triage,
      logPath,
      exitLabel: outcome.signal ?? String(outcome.code)
    })
  }

  writeSummary(context, results)
  if (results.some((result) => result.status === "CRASH" || result.status === "ERROR")) {
    process.exit(1)
  }
  process.exit(context.interrupted ? 130 : 0)
}

/**
 * EN: Copy a crash artifact into regressions/<target>/ so the stable test replays it in CI.
 * JA: クラッシュ入力を regressions/<target>/ へコピーし、CI の stable テストで再生させる。
 */
function promote(options) {
  const baseDir = process.env.INIT_CWD ?? process.cwd()
  const source = resolve(baseDir, options.promoteFile)
  let stat
  try {
    stat = lstatSync(source)
  } catch {
    fail(`artifact not found: ${source}`)
  }
  if (!stat.isFile()) {
    fail(`artifact must be a regular file (not a symlink or directory): ${source}`)
  }
  if (stat.size > MAX_REGRESSION_BYTES) {
    fail(`artifact too large for a regression input (${stat.size} > ${MAX_REGRESSION_BYTES} bytes)`)
  }

  const known = listTargets()
  const target = options.promoteTarget ?? basename(dirname(source))
  if (!known.includes(target)) {
    fail(`cannot tell the fuzz target of ${source}; pass --target <name>\n\ntargets:\n  ${known.join("\n  ")}`)
  }
  const name = options.promoteName ?? basename(source)
  if (!REGRESSION_NAME_PATTERN.test(name)) {
    fail(`invalid regression file name ${JSON.stringify(name)} (use [A-Za-z0-9._-], max 128 chars; pass --name)`)
  }

  const destDir = join(regressionsDir, target)
  const dest = join(destDir, name)
  mkdirSync(destDir, { recursive: true })
  if (existsSync(dest)) {
    if (Buffer.compare(readFileSync(dest), readFileSync(source)) === 0) {
      console.log(`already promoted: ${dest}`)
      return
    }
    fail(`a different regression input already exists: ${dest} (pass --name)`)
  }
  copyFileSync(source, dest, fsConstants.COPYFILE_EXCL)
  console.log(`promoted: ${dest}`)

  const replay = runSync("cargo", ["test", "-q", "-p", "bmxt-fuzz", "--test", "regressions"])
  console.log(
    replay === 0
      ? "\nregression replay passes (already fixed). Commit the new file under regressions/."
      : "\nregression replay fails as expected until the bug is fixed. Fix it, re-run `pnpm run fuzz:smoke`, then commit the file."
  )
}

const options = parseArgs(process.argv.slice(2))

if (options.mode === "list") {
  console.log(listTargets().join("\n"))
  process.exit(0)
}
if (options.mode === "check") {
  console.log(`ok: ${checkPrerequisites(resolveToolchain())}`)
  process.exit(0)
}
if (options.mode === "promote") {
  promote(options)
  process.exit(0)
}
await runFuzz(options)
