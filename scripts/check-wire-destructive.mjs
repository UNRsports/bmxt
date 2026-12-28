#!/usr/bin/env node
/**
 * EN: BMXT-WIRE §9.1 — destructive ops (manifest `destructive: true`: close tabs / windows / groups,
 *     remove bookmarks) are sent only on an explicit user declaration. CI fails when:
 *       1. a destructive op is built outside the explicit-command senders listed below,
 *       2. a close-after flag is switched on outside the parsers that read an explicit `--close`.
 * JA: BMXT-WIRE §9.1 — 破壊的な op（manifest の `destructive: true`: タブ · ウィンドウ · グループを
 *     閉じる、ブックマークを消す）は利用者の明示宣言でのみ送る。次の場合に CI を落とす:
 *       1. 下記の明示コマンド送信元以外で破壊的 op を組み立てた、
 *       2. 明示の `--close` を読むパーサ以外で close-after を true にした。
 */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

/** EN: Senders that run only from explicit commands (`close …`, `bookmark -remove`, `tab -pull --close`). */
const DESTRUCTIVE_SENDERS = new Set([
  "shared/lib/features/dispatch/handlers/effects/close-tab.ts",
  "shared/lib/features/dispatch/handlers/effects/tabs-pull.ts",
  "shared/lib/features/dispatch/handlers/effects/close-window.ts",
  "shared/lib/features/dispatch/handlers/effects/close-group.ts",
  "shared/lib/features/snapshot/snapshot-remote-client.ts",
  "hosts/cli/src/adapter.rs",
  "hosts/cli/src/snapshot_remote.rs",
  "hosts/cli/src/security/send_policy.rs"
])

/** EN: Parsers that set close-after only after reading an explicit `--close` token. */
const CLOSE_FLAG_PARSERS = new Set([
  "shared/crates/bmxt-core/src/send_payload.rs",
  "shared/crates/bmxt-core/src/pipe_consumer.rs",
  "shared/lib/features/tabs/parse-picker-command.ts"
])

const SCAN_ROOTS = ["shared/lib", "shared/crates", "hosts/cli/src", "hosts/chrome", "hosts/firefox"]

const CLOSE_FLAG_ON = /\bclose_?[aA]fter\s*[:=]\s*true\b/

function isGenerated(rel) {
  return rel.includes("/generated/") || rel.endsWith(".gen.ts")
}

function isSource(rel) {
  return /\.(ts|tsx|rs)$/.test(rel) && !rel.endsWith(".d.ts")
}

async function walk(dir, out = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) {
      if (["node_modules", "wasm", "target", ".output", ".wxt", "dist"].includes(ent.name)) {
        continue
      }
      await walk(p, out)
    } else {
      out.push(p)
    }
  }
  return out
}

async function destructivePatterns() {
  const manifest = JSON.parse(
    await readFile(join(root, "shared", "manifest", "bmxt-sync-wire.json"), "utf8")
  )
  const patterns = []
  for (const u of manifest.unions) {
    for (const v of u.variants) {
      if (!v.destructive) continue
      const firstField = v.fields[0]?.name
      if (typeof firstField !== "string") {
        throw new Error(`${u.name}.${v.tag}: destructive variant needs a field`)
      }
      patterns.push({
        id: `${u.name}.${v.tag}`,
        ts: new RegExp(`kind:\\s*"${v.tag}"\\s*,\\s*${firstField}\\b`),
        rs: new RegExp(`\\b${u.name}::${v.rust}\\s*\\{`)
      })
    }
  }
  if (patterns.length === 0) {
    throw new Error("no destructive variants in bmxt-sync-wire.json")
  }
  return patterns
}

function lineOf(text, index) {
  return text.slice(0, index).split("\n").length
}

const patterns = await destructivePatterns()
const problems = []
let scanned = 0
for (const scanRoot of SCAN_ROOTS) {
  for (const file of await walk(join(root, scanRoot))) {
    const rel = relative(root, file).split("\\").join("/")
    if (!isSource(rel) || isGenerated(rel)) continue
    scanned += 1
    const text = await readFile(file, "utf8")
    const isRust = rel.endsWith(".rs")
    if (!DESTRUCTIVE_SENDERS.has(rel)) {
      for (const p of patterns) {
        const m = (isRust ? p.rs : p.ts).exec(text)
        if (m) {
          problems.push(
            `${rel}:${lineOf(text, m.index)}: ${p.id} is destructive — build it only in an explicit-command sender (wire §9.1)`
          )
        }
      }
    }
    if (!CLOSE_FLAG_PARSERS.has(rel)) {
      const m = CLOSE_FLAG_ON.exec(text)
      if (m) {
        problems.push(
          `${rel}:${lineOf(text, m.index)}: close-after may only turn on from an explicit --close (wire §9.1)`
        )
      }
    }
  }
}

if (problems.length > 0) {
  console.error("check-wire-destructive: failed")
  for (const line of problems) console.error(`  ${line}`)
  process.exit(1)
}
console.log(`check-wire-destructive: ok (${scanned} files, ${patterns.length} destructive ops)`)
