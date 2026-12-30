/**
 * EN: BMXT-SNAPSHOT/1 conformance — the same fixtures as
 *     `shared/crates/bmxt-core/tests/snapshot_conformance.rs`.
 * JA: BMXT-SNAPSHOT/1 適合テスト。Rust と同じ fixture を同じ結果にする。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  isListedSnapshotRelPath,
  snapshotIdForFileName
} from "../../../../shared/lib/features/snapshot/snapshot-bundle-layout.ts"
import {
  buildSnapshotMarkdown,
  isWritableSnapshot,
  snapshotFrontmatterValue,
  snapshotSpecVersion
} from "../../../../shared/lib/features/snapshot/snapshot-markdown.ts"
import {
  listValidSnapshotRules,
  resolveSnapshotRule,
  snapshotRuleCandidates,
  snapshotRuleScopeChoices
} from "../../../../shared/lib/features/snapshot/snapshot-rule-core.ts"
import type { SnapshotRule, SnapshotRuleStamp } from "../../../../shared/lib/features/snapshot/snapshot-rule-types.ts"
import {
  SNAPSHOT_FRONTMATTER_RULE,
  SNAPSHOT_FRONTMATTER_CACHE,
  SNAPSHOT_FRONTMATTER_COMMON,
  SNAPSHOT_FRONTMATTER_WATCH
} from "../../../../shared/lib/features/snapshot/snapshot-spec.gen.ts"
import {
  buildSnapshotWatchFileName,
  isActiveSnapshotWatchEntry,
  parseSnapshotWatchFileName,
  snapshotWatchUrlHash,
  type ParsedSnapshotWatchFileName
} from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import {
  buildSnapshotWatchCacheMarkdown,
  buildSnapshotWatchMarkdown
} from "../../../../shared/lib/features/snapshot/snapshot-watch-markdown.ts"
import { mergeSnapshotWatchArchive } from "../../../../shared/lib/features/snapshot/snapshot-watch-merge.ts"

type DocumentCase = {
  name: string
  kind: "save" | "watch" | "cache"
  input: Record<string, string>
  markdown: string
}

type Fixture = {
  documents: DocumentCase[]
  readers: Array<{
    name: string
    markdown: string
    fields: Record<string, string | null>
    specVersion: number | null
    writable: boolean
  }>
  watchFileNames: Array<{
    url: string
    capture: string
    hostSlug: string
    urlHash: string
    fileName: string
    id: string
  }>
  parsedWatchFileNames: Array<{ fileName: string; parsed: ParsedSnapshotWatchFileName | null }>
  watchEntries: Array<{ capture: string; fileName: string; url: string; active: boolean }>
  listedPaths: Array<{ path: string; listed: boolean }>
  merges: Array<{ name: string; archive: string; captures: string[]; merged: string }>
  rules: {
    valid: Array<{ rule: SnapshotRule; hash: string; fileName: string }>
    invalid: unknown[]
    scopes: { url: string; default: string; items: Array<{ scope: string; url: string }> }
    matches: Array<{ scope: string; ruleUrl: string; target: string; matches: boolean }>
    candidates: { target: string; rules: SnapshotRule[]; order: string[] }
  }
}

const fixturePath = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../shared/manifest/snapshot-fixtures/conformance.json"
)
const fixture = JSON.parse(readFileSync(fixturePath, "utf8")) as Fixture

function field(input: Record<string, string>, key: string): string {
  const value = input[key]
  assert.equal(typeof value, "string", key)
  return value!
}

function ruleStamp(input: Record<string, string>): SnapshotRuleStamp | undefined {
  if (input.rule === undefined) {
    return undefined
  }
  return { id: input.rule, hash: field(input, "ruleHash") }
}

function buildDocument(doc: DocumentCase): { markdown: string; keys: readonly string[] } {
  const built = buildBaseDocument(doc)
  if (doc.input.rule === undefined) {
    return built
  }
  return { markdown: built.markdown, keys: [...built.keys, ...SNAPSHOT_FRONTMATTER_RULE] }
}

function buildBaseDocument(doc: DocumentCase): { markdown: string; keys: readonly string[] } {
  const input = doc.input
  const rule = ruleStamp(input)
  if (doc.kind === "save") {
    const markdown = buildSnapshotMarkdown(
      { title: field(input, "title"), url: field(input, "url"), bodyText: field(input, "bodyText"), rule },
      field(input, "savedAt")
    )
    return { markdown, keys: SNAPSHOT_FRONTMATTER_COMMON }
  }
  if (doc.kind === "watch") {
    const markdown = buildSnapshotWatchMarkdown({
      title: field(input, "title"),
      url: field(input, "url"),
      savedAt: field(input, "savedAt"),
      bodyText: field(input, "bodyText"),
      capture: field(input, "capture"),
      rule
    })
    return { markdown, keys: [...SNAPSHOT_FRONTMATTER_COMMON, ...SNAPSHOT_FRONTMATTER_WATCH] }
  }
  const markdown = buildSnapshotWatchCacheMarkdown({
    url: field(input, "url"),
    capturedAt: field(input, "capturedAt"),
    text: field(input, "text"),
    capture: field(input, "capture"),
    rule
  })
  return { markdown, keys: SNAPSHOT_FRONTMATTER_CACHE }
}

function frontmatterKeys(markdown: string): string[] {
  const lines = markdown.split("\n").slice(1)
  const end = lines.indexOf("---")
  return lines.slice(0, end).map((line) => line.slice(0, line.indexOf(":")))
}

describe("BMXT-SNAPSHOT/1 conformance", () => {
  it("writes the declared documents", () => {
    for (const doc of fixture.documents) {
      const built = buildDocument(doc)
      assert.equal(built.markdown, doc.markdown, doc.name)
      assert.deepEqual(frontmatterKeys(built.markdown), [...built.keys], doc.name)
    }
  })

  it("reads frontmatter and spec versions", () => {
    for (const reader of fixture.readers) {
      for (const [key, expected] of Object.entries(reader.fields)) {
        assert.equal(snapshotFrontmatterValue(reader.markdown, key), expected, `${reader.name} ${key}`)
      }
      assert.equal(snapshotSpecVersion(reader.markdown), reader.specVersion, reader.name)
      assert.equal(isWritableSnapshot(reader.markdown), reader.writable, reader.name)
    }
  })

  it("builds and parses watch file names", () => {
    for (const entry of fixture.watchFileNames) {
      assert.equal(snapshotWatchUrlHash(entry.url), entry.urlHash)
      assert.equal(buildSnapshotWatchFileName(entry.url, entry.capture), entry.fileName)
      assert.equal(snapshotIdForFileName(entry.fileName), entry.id)
    }
    for (const entry of fixture.parsedWatchFileNames) {
      assert.deepEqual(parseSnapshotWatchFileName(entry.fileName), entry.parsed, entry.fileName)
    }
  })

  it("classifies watch entries and listed paths", () => {
    for (const entry of fixture.watchEntries) {
      assert.equal(
        isActiveSnapshotWatchEntry(entry.capture, entry.fileName, entry.url),
        entry.active,
        `${entry.capture} ${entry.fileName}`
      )
    }
    for (const entry of fixture.listedPaths) {
      assert.equal(isListedSnapshotRelPath(entry.path), entry.listed, entry.path)
    }
  })

  it("merges watch captures", async () => {
    ensureBmxtCoreForTests()
    for (const merge of fixture.merges) {
      const merged = await mergeSnapshotWatchArchive({
        archive: merge.archive,
        previous: "",
        current: "",
        captures: merge.captures
      })
      assert.equal(merged, merge.merged, merge.name)
    }
  })

  it("validates and matches capture rules", async () => {
    ensureBmxtCoreForTests()
    const cases = fixture.rules
    for (const entry of cases.valid) {
      const [item] = await listValidSnapshotRules([entry.rule])
      assert.equal(item?.hash, entry.hash)
      assert.equal(item?.fileName, entry.fileName)
    }
    assert.deepEqual(await listValidSnapshotRules(cases.invalid), [])
    assert.deepEqual(await snapshotRuleScopeChoices(cases.scopes.url), {
      items: cases.scopes.items,
      default: cases.scopes.default
    })
    const base = cases.valid[0]!.rule
    for (const entry of cases.matches) {
      const rule = { ...base, scope: entry.scope, url: entry.ruleUrl }
      const resolved = await resolveSnapshotRule([rule], rule.id, entry.target)
      assert.equal(resolved.ok, entry.matches, `${entry.scope} ${entry.ruleUrl} ${entry.target}`)
      if (!resolved.ok) {
        assert.equal(resolved.reason, "out_of_scope")
      }
    }
    const candidates = await snapshotRuleCandidates(cases.candidates.rules, cases.candidates.target)
    assert.deepEqual(
      candidates.map((item) => item.rule.id),
      cases.candidates.order
    )
  })
})
