import "../../helpers/chrome-tab-groups-stub.ts"
import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"
import {
  SNAPSHOTS_STORAGE_KEY,
  SNAPSHOT_WATCH_CACHE_KEY,
  SNAPSHOT_WATCH_STORAGE_KEY
} from "../../../../shared/lib/features/extension-storage/keys.ts"
import {
  setSnapshotDbBackendForTests,
  type SnapshotDbBackend,
  type SnapshotDbStore
} from "../../../../shared/lib/features/snapshot/snapshot-db.ts"
import {
  isSnapshotsInternalStoreWritable,
  listInternalSnapshotRecords,
  readInternalSnapshotBody,
  writeSnapshotToInternalStore
} from "../../../../shared/lib/features/snapshot/snapshot-internal-store.ts"
import {
  dropLegacySnapshotWatchCache,
  resetLegacySnapshotCheckForTests
} from "../../../../shared/lib/features/snapshot/snapshot-legacy-migration.ts"
import { loadSnapshotDocument } from "../../../../shared/lib/features/snapshot/snapshot-load-document.ts"
import { buildSnapshotMarkdown } from "../../../../shared/lib/features/snapshot/snapshot-markdown.ts"
import { buildSnapshotWatchFileName } from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import { loadSnapshotWatchStore } from "../../../../shared/lib/features/snapshot/snapshot-watch-store.ts"

let local: Record<string, unknown>
let stores: Map<SnapshotDbStore, Map<string, unknown>>
let reads: string[]

function memoryBackend(): SnapshotDbBackend {
  const of = (store: SnapshotDbStore) => {
    let map = stores.get(store)
    if (map === undefined) {
      map = new Map()
      stores.set(store, map)
    }
    return map
  }
  return {
    async get(store, key) {
      reads.push(`${store}/${key}`)
      return of(store).get(key)
    },
    async all(store) {
      reads.push(`${store}/*`)
      return [...of(store).values()]
    },
    async keys(store) {
      return [...of(store).keys()]
    },
    async write(writes) {
      for (const write of writes) {
        if (write.kind === "put") {
          of(write.store).set(write.key, structuredClone(write.value))
        } else if (write.kind === "delete") {
          of(write.store).delete(write.key)
        } else {
          of(write.store).clear()
        }
      }
    }
  }
}

beforeEach(() => {
  local = {}
  stores = new Map()
  reads = []
  ;(globalThis as { chrome?: unknown }).chrome = {
    storage: {
      local: {
        get: async (key: string) => (key in local ? { [key]: local[key] } : {}),
        set: async (values: Record<string, unknown>) => Object.assign(local, values),
        remove: async (key: string) => {
          delete local[key]
        }
      }
    }
  }
  setSnapshotDbBackendForTests(memoryBackend())
  resetLegacySnapshotCheckForTests()
})

function meta(fileName: string) {
  return { id: fileName, fileName, title: "T", url: "https://example.com/", savedAt: "2026-12-29T00:00:00.000Z" }
}

function markdown(body: string): string {
  return buildSnapshotMarkdown({ title: "T", url: "https://example.com/", bodyText: body }, "2026-12-29T00:00:00.000Z")
}

describe("snapshot IndexedDB store", () => {
  it("moves the legacy store once and removes the old key", async () => {
    local[SNAPSHOTS_STORAGE_KEY] = { version: 1, entries: [meta("a.md")], files: { "a.md": markdown("old") } }
    const records = await listInternalSnapshotRecords()
    assert.deepEqual(records.map((record) => record.fileName), ["a.md"])
    assert.equal(await readInternalSnapshotBody("a.md"), markdown("old"))
    assert.equal(SNAPSHOTS_STORAGE_KEY in local, false)
  })

  it("leaves an unknown legacy version alone", async () => {
    local[SNAPSHOTS_STORAGE_KEY] = { version: 99 }
    assert.equal(await isSnapshotsInternalStoreWritable(), false)
    await assert.rejects(writeSnapshotToInternalStore("a.md", markdown("x"), meta("a.md")))
    assert.deepEqual(local[SNAPSHOTS_STORAGE_KEY], { version: 99 })
  })

  it("lists without bodies and reads only the requested body", async () => {
    await writeSnapshotToInternalStore("a.md", markdown("one"), meta("a.md"))
    await writeSnapshotToInternalStore("b.md", markdown("two"), meta("b.md"))
    reads = []
    assert.equal((await listInternalSnapshotRecords()).length, 2)
    assert.equal(reads.some((read) => read.startsWith("snapshot_body")), false)
    const doc = await loadSnapshotDocument("internal", "b.md")
    assert.equal(doc?.markdown, markdown("two"))
    assert.deepEqual(reads.filter((read) => read.startsWith("snapshot_body")), ["snapshot_body/b.md"])
  })

  it("moves legacy watches and keeps a body whose file is missing", async () => {
    const url = "https://example.com/chat"
    const fileName = buildSnapshotWatchFileName(url, "body")
    local[SNAPSHOT_WATCH_STORAGE_KEY] = {
      version: 1,
      entries: [
        {
          url,
          fileName,
          title: "chat",
          capture: "body",
          bodyText: "kept text",
          lastFullText: "kept text",
          lastFingerprint: "kept text",
          updatedAt: "2026-12-29T00:00:00.000Z",
          capped: false
        }
      ]
    }
    const store = await loadSnapshotWatchStore()
    const entry = store.entries[0]!
    assert.equal(entry.lastCacheFileName, "")
    assert.match(entry.lastFingerprint, /^[0-9a-f]{64}$/)
    assert.equal("bodyText" in entry, false)
    assert.match((await readInternalSnapshotBody(fileName)) ?? "", /kept text/)
    assert.equal(SNAPSHOT_WATCH_STORAGE_KEY in local, false)
  })

  it("drops the legacy watch cache", async () => {
    local[SNAPSHOT_WATCH_CACHE_KEY] = { version: 1, files: [] }
    assert.equal(await dropLegacySnapshotWatchCache(), true)
    assert.equal(SNAPSHOT_WATCH_CACHE_KEY in local, false)
  })
})
