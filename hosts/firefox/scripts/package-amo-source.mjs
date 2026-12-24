#!/usr/bin/env node
/**
 * EN: Pack a source archive for AMO reviewers (reproducible Firefox build inputs).
 *     Invoked from `pnpm run package:firefox` / `package` (not a separate npm script).
 *     Members come from git (tracked + untracked-but-not-ignored), so local outputs
 *     (fuzz corpus / logs, caches, build products) never enter the archive. AMO rejects
 *     archives with symlinks / hard links / device files, so only regular files are packed.
 * JA: AMO レビュア向けソースアーカイブ。`package:firefox` から呼ばれる（独立スクリプト廃止）。
 *     収録対象は git の一覧（追跡中 + 無視されていない未追跡）。fuzz の corpus / logs や
 *     キャッシュ等のローカル出力は入らない。AMO はシンボリックリンク等を拒否するため通常ファイルのみ。
 *
 * Artifact: `.output/bmxt-<version>-firefox-sources.tar.gz`
 */

import { spawnSync } from "node:child_process"
import { existsSync, lstatSync, mkdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const scriptDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(scriptDir, "../../..")
const outDir = join(repoRoot, ".output")

/**
 * EN: Path prefixes kept out of the archive even when git lists them.
 * JA: git が列挙しても収録しないパス接頭辞。
 */
const EXCLUDED_PREFIXES = [".cursor/", "tests/test-results/", "playwright-report/"]

/**
 * EN: Generated outputs kept out even if a .gitignore rule is missing.
 * JA: .gitignore の指定漏れがあっても収録しない生成物。
 */
const EXCLUDED_PATHS = [
  "shared/public/background-services.js",
  "shared/public/background-services.mjs",
  "shared/public/bmxt_core_bg.wasm"
]
const EXCLUDED_DIR_PREFIXES = ["shared/lib/wasm/bmxt-core/"]

/**
 * @param {string} relPath
 * @returns {boolean}
 */
function isExcluded(relPath) {
  for (const prefix of EXCLUDED_PREFIXES) {
    if (relPath.startsWith(prefix)) {
      return true
    }
  }
  for (const prefix of EXCLUDED_DIR_PREFIXES) {
    if (relPath.startsWith(prefix)) {
      return true
    }
  }
  if (EXCLUDED_PATHS.includes(relPath)) {
    return true
  }
  if (relPath.endsWith(".lcov")) {
    return true
  }
  return false
}

/**
 * @returns {string[]} Repository-relative regular files to pack
 */
function listSourceFiles() {
  const result = spawnSync(
    "git",
    ["ls-files", "-z", "--cached", "--others", "--exclude-standard"],
    { cwd: repoRoot, encoding: "buffer", maxBuffer: 64 * 1024 * 1024 }
  )
  if (result.error !== undefined) {
    throw new Error(`package-amo-source: git is required (${result.error.message})`)
  }
  if (result.status !== 0) {
    throw new Error("package-amo-source: git ls-files failed (run inside the git checkout)")
  }

  const entries = result.stdout.toString("utf8").split("\0")
  const files = []
  const specialFiles = []
  for (const relPath of entries) {
    if (relPath.length === 0) {
      continue
    }
    if (isExcluded(relPath)) {
      continue
    }
    const absPath = join(repoRoot, relPath)
    if (!existsSync(absPath)) {
      // EN: Tracked but deleted in the working tree. JA: 追跡中だが作業ツリーで削除済み。
      continue
    }
    const stat = lstatSync(absPath)
    if (stat.isFile() && stat.nlink === 1) {
      files.push(relPath)
    } else {
      specialFiles.push(relPath)
    }
  }

  if (specialFiles.length > 0) {
    throw new Error(
      "package-amo-source: AMO rejects symbolic / hard links and device files; remove or exclude:\n  " +
        specialFiles.join("\n  ")
    )
  }
  return files
}

/**
 * @returns {string} Absolute path of the created archive
 */
export function packageFirefoxAmoSources() {
  const pkg = JSON.parse(readFileSync(join(repoRoot, "package.json"), "utf8"))
  const version = typeof pkg.version === "string" ? pkg.version : "0.0.0"
  const archiveName = `bmxt-${version}-firefox-sources.tar.gz`
  const archivePath = join(outDir, archiveName)

  mkdirSync(outDir, { recursive: true })

  // EN: Remove WXT's incomplete default sources zip if a prior build left one behind.
  // JA: 以前の WXT 不完全 sources.zip が残っていれば削除する。
  const legacyWxtSourcesZip = join(outDir, `bmxt-${version}-sources.zip`)
  if (existsSync(legacyWxtSourcesZip)) {
    unlinkSync(legacyWxtSourcesZip)
  }

  const files = listSourceFiles()
  const listPath = join(outDir, "amo-source-files.lst")
  writeFileSync(listPath, files.join("\0") + "\0")

  try {
    const result = spawnSync(
      "tar",
      ["-czf", archivePath, "-C", repoRoot, "--no-recursion", "--null", "-T", listPath],
      { cwd: repoRoot, stdio: "inherit" }
    )
    if (result.status !== 0) {
      throw new Error("package-amo-source: tar failed")
    }
  } finally {
    unlinkSync(listPath)
  }

  if (!existsSync(archivePath)) {
    throw new Error(`package-amo-source: archive missing ${archivePath}`)
  }

  return archivePath
}

const isDirectRun =
  process.argv[1] !== undefined &&
  fileURLToPath(import.meta.url) === process.argv[1]

if (isDirectRun) {
  try {
    const archivePath = packageFirefoxAmoSources()
    console.log("AMO source archive:", archivePath)
    console.log("Point reviewers at hosts/firefox/AMO_SOURCE.md inside the archive.")
  } catch (e) {
    console.error(e instanceof Error ? e.message : String(e))
    process.exit(1)
  }
}
