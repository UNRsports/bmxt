import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { buildSnapshotFileName, uniquifySnapshotFileName } from "../../../../shared/lib/features/snapshot/snapshot-filename.ts"
import {
  buildSnapshotMarkdown,
  parseSnapshotMarkdownMeta,
  snapshotMarkdownBodyLines
} from "../../../../shared/lib/features/snapshot/snapshot-markdown.ts"
import { parseSnapshotSaveLine } from "../../../../shared/lib/features/snapshot/snapshot-save-input.ts"
import {
  formatSnapshotVaultDisplayName,
  snapshotVaultRelativePath
} from "../../../../shared/lib/features/snapshot/snapshot-vault-layout.ts"
import { normalizeSnapshotStorageConfig } from "../../../../shared/lib/features/snapshot/snapshot-storage-mode.ts"
import { resolveSnapshotDestination } from "../../../../shared/lib/features/snapshot/snapshot-destination.ts"

describe("normalizeSnapshotStorageConfig", () => {
  it("defaults to bundled destination", () => {
    assert.deepEqual(normalizeSnapshotStorageConfig(null), {
      destination: "bundled",
      vaultDirectoryName: null
    })
  })

  it("accepts vault destination with directory name", () => {
    assert.deepEqual(
      normalizeSnapshotStorageConfig({ destination: "vault", vaultDirectoryName: "MyVault" }),
      { destination: "vault", vaultDirectoryName: "MyVault" }
    )
  })

  it("accepts independent destinations and maps unknown to bundled", () => {
    assert.equal(normalizeSnapshotStorageConfig({ destination: "bridge" }).destination, "bridge")
    assert.equal(normalizeSnapshotStorageConfig({ destination: "internal" }).destination, "internal")
    assert.equal(normalizeSnapshotStorageConfig({ destination: "external" }).destination, "external")
    assert.equal(
      normalizeSnapshotStorageConfig({ destination: "bogus" as "bundled" }).destination,
      "bundled"
    )
  })
})

describe("resolveSnapshotDestination", () => {
  it("bundled follows settings storage mode", () => {
    const bundled = { destination: "bundled" as const, vaultDirectoryName: null }
    assert.equal(
      resolveSnapshotDestination(bundled, { mode: "internal", directoryName: null }),
      "internal"
    )
    assert.equal(
      resolveSnapshotDestination(bundled, { mode: "external", directoryName: "cfg" }),
      "external"
    )
    assert.equal(
      resolveSnapshotDestination(bundled, { mode: "bridge", directoryName: null }),
      "bridge"
    )
  })

  it("independent destinations ignore settings mode", () => {
    assert.equal(
      resolveSnapshotDestination(
        { destination: "vault", vaultDirectoryName: "Vault" },
        { mode: "bridge", directoryName: null }
      ),
      "vault"
    )
    assert.equal(
      resolveSnapshotDestination(
        { destination: "internal", vaultDirectoryName: null },
        { mode: "external", directoryName: "cfg" }
      ),
      "internal"
    )
  })
})

describe("snapshotVaultRelativePath", () => {
  it("builds BMXt/snapshots path", () => {
    assert.equal(snapshotVaultRelativePath("2025-06-25-page.md"), "BMXt/snapshots/2025-06-25-page.md")
    assert.equal(
      formatSnapshotVaultDisplayName("MyVault"),
      "MyVault/BMXt/snapshots"
    )
  })
})

describe("buildSnapshotMarkdown", () => {
  it("includes frontmatter and heading", () => {
    const md = buildSnapshotMarkdown(
      { title: "Hello", url: "https://example.com/a", bodyText: "Body line" },
      "2025-06-25T00:00:00.000Z"
    )
    assert.match(md, /^---\n/)
    assert.match(md, /title: "Hello"/)
    assert.match(md, /url: "https:\/\/example.com\/a"/)
    assert.match(md, /# Hello/)
    assert.match(md, /Body line/)
  })
})

describe("parseSnapshotMarkdownMeta", () => {
  it("reads yaml frontmatter fields", () => {
    const md = buildSnapshotMarkdown(
      { title: "T", url: "https://x.test", bodyText: "x" },
      "2025-01-02T03:04:05.000Z"
    )
    const meta = parseSnapshotMarkdownMeta(md)
    assert.equal(meta.title, "T")
    assert.equal(meta.url, "https://x.test")
    assert.equal(meta.savedAt, "2025-01-02T03:04:05.000Z")
  })
})

describe("snapshotMarkdownBodyLines", () => {
  it("strips frontmatter before splitting lines", () => {
    const md = buildSnapshotMarkdown(
      { title: "T", url: "https://x.test", bodyText: "alpha\nbeta" },
      "2025-01-02T03:04:05.000Z"
    )
    const lines = snapshotMarkdownBodyLines(md)
    const joined = lines.join("\n")
    assert.match(joined, /alpha/)
    assert.match(joined, /beta/)
    assert.doesNotMatch(joined, /^---/)
  })
})

describe("buildSnapshotFileName", () => {
  it("builds dated slug file name", () => {
    const name = buildSnapshotFileName(
      "Example Page",
      "https://example.com/x",
      "2025-06-25T12:00:00.000Z"
    )
    assert.equal(name, "2025-06-25-example-page.md")
  })
})

describe("uniquifySnapshotFileName", () => {
  it("appends numeric suffix on collision", () => {
    const taken = new Set(["2025-06-25-page.md"])
    assert.equal(
      uniquifySnapshotFileName("2025-06-25-page.md", taken),
      "2025-06-25-page-2.md"
    )
  })
})

describe("parseSnapshotSaveLine", () => {
  it("accepts snapshot -save and optional tab id", () => {
    assert.deepEqual(parseSnapshotSaveLine("snapshot -save"), {})
    assert.deepEqual(parseSnapshotSaveLine("snapshot -save 42"), { tabId: "42" })
    assert.equal(parseSnapshotSaveLine("snapshot -list"), null)
  })
})
