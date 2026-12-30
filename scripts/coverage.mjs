#!/usr/bin/env node
/**
 * EN: Measure code coverage of the TypeScript unit / property tests and the Rust tests. Local only
 *     — not part of `pnpm run verify`. Reports go to `coverage/` (git-ignored).
 *     TypeScript: Node's built-in coverage over `shared/lib/features` and `shared/entrypoints`.
 *     Rust: cargo-llvm-cov over the workspace. Install once:
 *       `rustup component add llvm-tools-preview && cargo install --locked cargo-llvm-cov`.
 *     `e2e`: rebuild Chrome with source maps, run Chrome e2e with precise coverage, map hits back
 *     to `.ts` lines and merge them with the unit TypeScript coverage. Firefox and `.tsx` stay out.
 *     Out of scope for the default run: browser e2e, `.tsx` files, generated code and the fuzz harness crate.
 * JA: TypeScript の unit / property テストと Rust のテストのコードカバレッジを測る。ローカル専用で
 *     `pnpm run verify` には含めない。結果は `coverage/`（git 管理外）に出す。
 *     TypeScript は Node 標準の機能で `shared/lib/features` と `shared/entrypoints` を測る。
 *     Rust は cargo-llvm-cov でワークスペース全体を測る。初回のみ:
 *       `rustup component add llvm-tools-preview && cargo install --locked cargo-llvm-cov`。
 *     対象外: ブラウザの e2e、`.tsx`、生成コード、fuzz ハーネスのクレート。
 *
 * Usage: pnpm run coverage [-- [ts|rust|e2e ...] [--min-lines <0-100>] [--top <n>]]
 *   ts | rust    measure only that language (default: both). 片方の言語だけ測る。
 *   e2e          Chrome e2e coverage merged with TypeScript unit coverage. Needs a Chrome build.
 *   --min-lines  fail when a language's line coverage is below this. 行カバレッジがこれ未満なら失敗。
 *   --top        how many files to list (default 20). 一覧に出すファイル数。
 */

import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { dirname, isAbsolute, join, relative, sep } from "node:path"
import { fileURLToPath } from "node:url"
import ts from "typescript"
import {
  meetsThreshold,
  parseCoverageArgs,
  parseLcov,
  renderReport,
  summarize,
  unloadedFile
} from "./coverage/report.mjs"
import { applyLineHits, coveredOriginalLines, resolveMapSource } from "./coverage/e2e-map.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const outDir = join(root, "coverage")

/** EN: Same globs as `pnpm test`. */
const TS_TEST_GLOBS = ["tests/unit/**/*.test.ts", "tests/unit/**/*.test.mjs", "tests/property/**/*.test.ts"]
const TS_SOURCE_DIRS = ["shared/lib/features", "shared/entrypoints"]
const TS_EXCLUDED_FILES = new Set(["shared/lib/features/bmxt-core/test-ensure-wasm.ts"])
const WASM_GLUE = "shared/lib/wasm/bmxt-core/bmxt_core.js"

/** EN: Generated code and the fuzz harness crate are left out of the report. */
const RUST_IGNORE_REGEX = "/generated/|/shared/crates/bmxt-fuzz/"

function run(command, args, env = process.env) {
  console.log(`\n==> ${[command, ...args].join(" ")}`)
  const result = spawnSync(command, args, { cwd: root, stdio: "inherit", env, shell: false })
  if (result.error) {
    console.error(`[coverage] could not start ${command}: ${result.error.message}`)
    process.exit(1)
  }
  if (result.status !== 0) {
    console.error(`[coverage] FAIL — ${command} exited with ${String(result.status ?? result.signal)}`)
    process.exit(result.status ?? 1)
  }
}

function toRepoPath(path) {
  const rel = isAbsolute(path) ? relative(root, path) : path
  return rel.split(sep).join("/")
}

function resetDir(name) {
  const dir = join(outDir, name)
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  return dir
}

function isTsSource(path) {
  if (!path.endsWith(".ts") || path.endsWith(".d.ts") || path.endsWith(".gen.ts")) {
    return false
  }
  if (TS_EXCLUDED_FILES.has(path)) {
    return false
  }
  return TS_SOURCE_DIRS.some((dir) => path.startsWith(`${dir}/`))
}

function listFiles(dir, out) {
  for (const entry of readdirSync(join(root, dir), { withFileTypes: true })) {
    const path = `${dir}/${entry.name}`
    if (entry.isDirectory()) {
      listFiles(path, out)
    } else if (entry.isFile()) {
      out.push(path)
    }
  }
  return out
}

/** EN: False for files that only hold types, imports or re-exports. */
function hasRuntimeCode(path, source) {
  const output = ts.transpileModule(source, {
    fileName: path,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ESNext, removeComments: true }
  }).outputText
  const file = ts.createSourceFile(path, output, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS)
  for (const statement of file.statements) {
    if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement) || ts.isEmptyStatement(statement)) {
      continue
    }
    return true
  }
  return false
}

function readLcov(path) {
  if (!existsSync(path)) {
    console.error(`[coverage] no coverage data was written to ${toRepoPath(path)}`)
    process.exit(1)
  }
  const files = parseLcov(readFileSync(path, "utf8"))
  return files.map((file) => ({ ...file, path: toRepoPath(file.path) }))
}

function measureTs(top) {
  if (!existsSync(join(root, WASM_GLUE))) {
    console.error("[coverage] the WASM core is missing. Run `pnpm run build:wasm` first.")
    process.exit(1)
  }
  const dir = resetDir("ts")
  const lcovPath = join(dir, "lcov.info")
  run(process.execPath, [
    "--experimental-strip-types",
    "--import",
    "./tests/unit/helpers/register-ts-hook.mjs",
    "--test",
    "--experimental-test-coverage",
    ...TS_SOURCE_DIRS.map((source) => `--test-coverage-include=${source}/**`),
    "--test-reporter=dot",
    "--test-reporter-destination=stdout",
    "--test-reporter=lcov",
    `--test-reporter-destination=${lcovPath}`,
    ...TS_TEST_GLOBS
  ])
  const files = readLcov(lcovPath).filter((file) => isTsSource(file.path))
  if (files.length === 0) {
    console.error("[coverage] the TypeScript tests loaded no source files")
    process.exit(1)
  }
  const loaded = new Set(files.map((file) => file.path))
  const all = []
  for (const source of TS_SOURCE_DIRS) {
    listFiles(source, all)
  }
  const loadedLines = summarize(files, 0).totals.lines
  const notLoaded = []
  const measured = [...files]
  for (const path of all.sort()) {
    if (!isTsSource(path) || loaded.has(path)) {
      continue
    }
    const source = readFileSync(join(root, path), "utf8")
    if (!hasRuntimeCode(path, source)) {
      continue
    }
    notLoaded.push(path)
    measured.push(unloadedFile(path, source))
  }
  const excludedTsx = all.filter((path) => path.endsWith(".tsx")).length
  return {
    language: "TypeScript",
    fileCount: measured.length,
    summary: summarize(measured, top),
    notLoaded,
    loadedLines,
    excludedTsx
  }
}

function requireLlvmCov() {
  const probe = spawnSync("cargo", ["llvm-cov", "--version"], { cwd: root, encoding: "utf8", shell: false })
  if (probe.error || probe.status !== 0) {
    console.error("[coverage] `cargo llvm-cov` was not found. Install it once, then retry:")
    console.error("         rustup component add llvm-tools-preview && cargo install --locked cargo-llvm-cov")
    console.error("[coverage] `cargo llvm-cov` が見つかりません。上のコマンドで一度だけ導入してから再実行してください。")
    process.exit(1)
  }
}

/**
 * EN: On Linux the host linker is pinned to the system `cc`, as for fuzzing, because custom linkers
 *     from a user cargo config (e.g. zig cc) cannot link the coverage runtime.
 *     An explicit `CARGO_TARGET_<HOST>_LINKER` in the environment always wins.
 * JA: fuzz と同じく Linux ではホストのリンカをシステムの `cc` に固定する。独自リンカ（zig cc 等）は
 *     カバレッジ用ランタイムをリンクできないため。環境変数で明示済みならそれを優先。
 */
function rustEnvironment() {
  const env = { ...process.env }
  if (process.platform !== "linux") {
    return env
  }
  const probe = spawnSync("rustc", ["-vV"], { cwd: root, encoding: "utf8", env, shell: false })
  const hostLine = (probe.stdout ?? "").split("\n").find((line) => line.startsWith("host: "))
  if (probe.status !== 0 || hostLine === undefined) {
    return env
  }
  const host = hostLine.slice("host: ".length).trim()
  if (!/^[a-z0-9_]+(-[a-z0-9_]+)+$/.test(host)) {
    return env
  }
  const linkerVar = `CARGO_TARGET_${host.toUpperCase().replaceAll("-", "_")}_LINKER`
  if ((env[linkerVar] ?? "").trim().length > 0) {
    return env
  }
  env[linkerVar] = "cc"
  console.log(`note: ${linkerVar}=cc for this coverage run (set it yourself to use another linker)`)
  return env
}

function listBuiltScripts(dir, out) {
  if (!existsSync(dir)) {
    return out
  }
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      listBuiltScripts(path, out)
    } else if (entry.isFile() && entry.name.endsWith(".js")) {
      out.push(path)
    }
  }
  return out
}

function extensionRelativeUrl(url, extensionPath) {
  const marker = "chrome-extension://"
  if (!url.startsWith(marker)) {
    return null
  }
  const slash = url.indexOf("/", marker.length)
  if (slash < 0) {
    return null
  }
  const rel = url.slice(slash + 1).split("?")[0]
  if (rel.length === 0 || rel.includes("..")) {
    return null
  }
  const file = join(extensionPath, rel)
  return existsSync(file) ? file : null
}

function collectE2eHits(rawDir, extensionPath) {
  const hits = new Map()
  if (!existsSync(rawDir)) {
    return hits
  }
  for (const name of readdirSync(rawDir)) {
    if (!name.endsWith(".json")) {
      continue
    }
    const scripts = JSON.parse(readFileSync(join(rawDir, name), "utf8"))
    if (!Array.isArray(scripts)) {
      continue
    }
    for (const script of scripts) {
      if (script === null || typeof script !== "object" || typeof script.url !== "string") {
        continue
      }
      const file = extensionRelativeUrl(script.url, extensionPath)
      if (file === null || !existsSync(`${file}.map`)) {
        continue
      }
      const generated = readFileSync(file, "utf8")
      const map = JSON.parse(readFileSync(`${file}.map`, "utf8"))
      const ranges = []
      for (const fn of script.functions ?? []) {
        for (const range of fn.ranges ?? []) {
          if (
            typeof range.startOffset === "number" &&
            typeof range.endOffset === "number" &&
            typeof range.count === "number"
          ) {
            ranges.push(range)
          }
        }
      }
      const mapped = coveredOriginalLines(generated, map, ranges)
      for (const [source, lines] of mapped) {
        const repoPath = resolveMapSource(
          `${file}.map`,
          source,
          root,
          typeof map.sourceRoot === "string" ? map.sourceRoot : ""
        )
        if (!isTsSource(repoPath) && !repoPath.endsWith(".ts")) {
          continue
        }
        if (!repoPath.startsWith("shared/lib/features/") && !repoPath.startsWith("shared/entrypoints/")) {
          continue
        }
        const set = hits.get(repoPath) ?? new Set()
        for (const line of lines) {
          set.add(line)
        }
        hits.set(repoPath, set)
      }
    }
  }
  return hits
}

function measureE2e(top) {
  const unit = measureTs(top)
  const rawDir = resetDir("e2e-raw")
  const extensionPath = join(root, ".output", "chrome-mv3")
  run(process.execPath, [join(root, "scripts/build-extension.mjs"), "chrome"], {
    ...process.env,
    BMXT_COVERAGE_SOURCEMAP: "1"
  })
  const maps = listBuiltScripts(extensionPath, []).filter((file) => existsSync(`${file}.map`))
  if (maps.length === 0) {
    console.error("[coverage] the Chrome build wrote no source maps")
    process.exit(1)
  }
  run(
    process.execPath,
    [
      "--experimental-strip-types",
      "--test-timeout=180000",
      "--test-concurrency=1",
      "--test",
      "tests/e2e/**/*.test.ts"
    ],
    {
      ...process.env,
      BMXT_E2E_BROWSER: "chrome",
      BMXT_E2E_COVERAGE_DIR: rawDir
    }
  )
  const hits = collectE2eHits(rawDir, extensionPath)
  const byPath = new Map()
  const lcovPath = join(outDir, "ts", "lcov.info")
  const loaded = readLcov(lcovPath).filter((file) => isTsSource(file.path))
  for (const file of loaded) {
    byPath.set(file.path, file)
  }
  const all = []
  for (const source of TS_SOURCE_DIRS) {
    listFiles(source, all)
  }
  for (const path of all) {
    if (!isTsSource(path) || byPath.has(path)) {
      continue
    }
    const source = readFileSync(join(root, path), "utf8")
    if (!hasRuntimeCode(path, source)) {
      continue
    }
    byPath.set(path, unloadedFile(path, source))
  }
  for (const [path, lines] of hits) {
    let file = byPath.get(path)
    if (file === undefined) {
      if (!existsSync(join(root, path)) || !isTsSource(path)) {
        continue
      }
      file = unloadedFile(path, readFileSync(join(root, path), "utf8"))
      byPath.set(path, file)
    }
    applyLineHits(file, lines)
  }
  const measured = [...byPath.values()]
  const notLoaded = measured
    .filter((file) => file.counts.lines.hit === 0)
    .map((file) => file.path)
    .sort()
  const dir = resetDir("e2e")
  writeFileSync(
    join(dir, "hits.json"),
    `${JSON.stringify(
      [...hits.entries()].map(([path, lines]) => ({ path, lines: [...lines].sort((a, b) => a - b) })),
      null,
      2
    )}\n`
  )
  return {
    language: "TypeScript+e2e",
    fileCount: measured.length,
    summary: summarize(measured, top),
    notLoaded,
    loadedLines: unit.loadedLines,
    excludedTsx: unit.excludedTsx
  }
}

function measureRust(top) {
  const dir = resetDir("rust")
  const lcovPath = join(dir, "lcov.info")
  const env = rustEnvironment()
  const scope = ["--workspace", "--ignore-filename-regex", RUST_IGNORE_REGEX]
  run("cargo", ["llvm-cov", "--workspace", "--no-report"], env)
  run("cargo", ["llvm-cov", "report", ...scope, "--lcov", "--output-path", lcovPath], env)
  run("cargo", ["llvm-cov", "report", ...scope, "--html", "--output-dir", dir], env)
  const files = readLcov(lcovPath)
  return { language: "Rust", fileCount: files.length, summary: summarize(files, top), notLoaded: null, excludedTsx: null }
}

function main() {
  let options
  try {
    options = parseCoverageArgs(process.argv.slice(2))
  } catch (err) {
    console.error(`[coverage] ${err instanceof Error ? err.message : String(err)}`)
    console.error("usage: pnpm run coverage [-- [ts|rust|e2e ...] [--min-lines <0-100>] [--top <n>]]")
    process.exit(2)
  }
  // EN: Check the Rust tool before the long TypeScript run.
  if (options.languages.includes("rust")) {
    requireLlvmCov()
  }
  mkdirSync(outDir, { recursive: true })
  rmSync(join(outDir, "summary.txt"), { force: true })
  rmSync(join(outDir, "summary.json"), { force: true })
  const reports = []
  for (const language of options.languages) {
    const report =
      language === "ts"
        ? measureTs(options.top)
        : language === "e2e"
          ? measureE2e(options.top)
          : measureRust(options.top)
    if (report.fileCount === 0) {
      console.error(`[coverage] no ${report.language} files were measured`)
      process.exit(1)
    }
    reports.push(report)
  }
  const text = reports.map((report) => renderReport(report)).join("\n\n")
  writeFileSync(join(outDir, "summary.txt"), `${text}\n`)
  writeFileSync(join(outDir, "summary.json"), `${JSON.stringify(reports, null, 2)}\n`)
  const brief = reports.map((report) => renderReport(report, { listNotLoaded: false })).join("\n\n")
  console.log(`\n${brief}`)
  console.log("\n[coverage] reports written to coverage/summary.txt and coverage/summary.json")

  let below = 0
  for (const report of reports) {
    if (!meetsThreshold(report.summary.totals, options.minLines)) {
      below += 1
      console.error(`[coverage] FAIL — ${report.language} line coverage is below ${String(options.minLines)}%`)
    }
  }
  if (below > 0) {
    process.exit(1)
  }
  console.log(`[coverage] ok — ${reports.map((report) => report.language).join(", ")}`)
}

main()
