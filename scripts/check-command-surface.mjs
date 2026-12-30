#!/usr/bin/env node
/**
 * EN: Every manifest command, subcommand and effect must be named by a test, a property test,
 *     an e2e suite, a Rust test, or the dispatch fixture. Production sources do not count.
 * JA: マニフェストのコマンド、サブコマンド、効果は、unit · property · e2e · Rust のテストか
 *     dispatch の fixture のいずれかに書かれていなければならない。製品コードは数えない。
 */

import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

async function walk(dir, accept, out = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const entry of entries) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) {
      if (entry.name === "target" || entry.name === "node_modules") {
        continue
      }
      await walk(path, accept, out)
    } else if (entry.isFile() && accept(path)) {
      out.push(path)
    }
  }
  return out
}

function isTestSource(path) {
  const rel = relative(root, path).replace(/\\/g, "/")
  if (rel.startsWith("tests/") && /\.(ts|mjs|json)$/.test(rel)) {
    return true
  }
  if (rel === "scripts/fixtures/dispatch/effects.json") {
    return true
  }
  if (rel.endsWith(".rs") && (rel.includes("/tests/") || rel.startsWith("hosts/cli/tests/"))) {
    return true
  }
  return false
}

async function rustSourcesWithTests() {
  const files = []
  for (const dir of ["shared/crates", "hosts/cli/src"]) {
    await walk(join(root, dir), (path) => path.endsWith(".rs"), files)
  }
  const kept = []
  for (const path of files) {
    const text = await readFile(path, "utf8")
    if (text.includes("#[cfg(test)]") || text.includes("#[test]")) {
      kept.push(path)
    }
  }
  return kept
}

function mentions(blob, token) {
  const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`(?<![\\w-])${escaped}(?![\\w-])`).test(blob)
}

function mentionsPair(blob, command, head) {
  const left = command.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  const right = head.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
  return new RegExp(`${left}\\s+${right}`).test(blob)
}

async function main() {
  const manifest = JSON.parse(await readFile(join(root, "shared/manifest/bmxt-codegen.json"), "utf8"))
  const files = []
  await walk(join(root, "tests"), isTestSource, files)
  await walk(join(root, "scripts/fixtures"), isTestSource, files)
  files.push(...(await rustSourcesWithTests()))
  const cliTests = []
  await walk(join(root, "hosts/cli/tests"), (path) => path.endsWith(".rs"), cliTests)
  files.push(...cliTests)
  const blob = (await Promise.all(files.map((path) => readFile(path, "utf8")))).join("\n")

  const missing = []
  for (const command of manifest.commands) {
    const name = command.canonicalName
    if (!mentions(blob, name)) {
      missing.push(`command ${name}`)
    }
    for (const sub of command.subcommands ?? []) {
      if (!mentionsPair(blob, name, sub.head)) {
        missing.push(`subcommand ${name} ${sub.head}`)
      }
    }
  }
  for (const effect of manifest.effects) {
    if (!blob.includes(effect.kind)) {
      missing.push(`effect ${effect.kind}`)
    }
  }
  if (missing.length > 0) {
    console.error("check-command-surface: unreferenced:")
    for (const item of missing) {
      console.error(`  ${item}`)
    }
    process.exit(1)
  }
  console.log(
    `check-command-surface: ok (${String(manifest.commands.length)} commands, ${String(manifest.effects.length)} effects)`
  )
}

await main()
