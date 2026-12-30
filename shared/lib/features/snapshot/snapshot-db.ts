/**
 * EN: IndexedDB for snapshot files (todo §51). Metadata and bodies live in separate stores so
 *     listing never reads a body.
 * JA: snapshot ファイル用の IndexedDB（todo §51）。一覧で本体を読まないよう、メタデータと本体を
 *     別のストアに置く。
 */

import { UnknownSnapshotStoreVersionError } from "./snapshot-bundle-layout.ts"
import { SNAPSHOT_STORE_VERSION } from "./snapshot-spec.gen.ts"

export const SNAPSHOT_DB_NAME = "bmxt_snapshots"
const SNAPSHOT_DB_VERSION = 1

export const SNAPSHOT_DB_STORES = [
  "meta",
  "snapshot_meta",
  "snapshot_body",
  "watch",
  "cache_meta",
  "cache_body"
] as const

export type SnapshotDbStore = (typeof SNAPSHOT_DB_STORES)[number]

export type SnapshotDbWrite =
  | { kind: "put"; store: SnapshotDbStore; key: string; value: unknown }
  | { kind: "delete"; store: SnapshotDbStore; key: string }
  | { kind: "clear"; store: SnapshotDbStore }

export type SnapshotDbBackend = {
  get(store: SnapshotDbStore, key: string): Promise<unknown>
  all(store: SnapshotDbStore): Promise<unknown[]>
  keys(store: SnapshotDbStore): Promise<string[]>
  /** EN: Applies every write in one transaction. */
  write(writes: readonly SnapshotDbWrite[]): Promise<void>
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error("indexedDB request failed"))
  })
}

function transactionDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error ?? new Error("indexedDB transaction failed"))
    tx.onabort = () => reject(tx.error ?? new Error("indexedDB transaction aborted"))
  })
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(SNAPSHOT_DB_NAME, SNAPSHOT_DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      for (const name of SNAPSHOT_DB_STORES) {
        if (!db.objectStoreNames.contains(name)) {
          db.createObjectStore(name)
        }
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => {
      if (request.error?.name === "VersionError") {
        reject(new UnknownSnapshotStoreVersionError(SNAPSHOT_DB_NAME))
        return
      }
      reject(request.error ?? new Error("indexedDB open failed"))
    }
  })
}

function createIndexedDbBackend(): SnapshotDbBackend {
  let opened: Promise<IDBDatabase> | null = null
  const db = (): Promise<IDBDatabase> => {
    if (opened === null) {
      opened = openDb().then(
        (database) => {
          database.onversionchange = () => {
            database.close()
            opened = null
          }
          return database
        },
        (error: unknown) => {
          opened = null
          throw error
        }
      )
    }
    return opened
  }
  return {
    async get(store, key) {
      const database = await db()
      return await requestResult<unknown>(database.transaction(store, "readonly").objectStore(store).get(key))
    },
    async all(store) {
      const database = await db()
      return await requestResult<unknown[]>(database.transaction(store, "readonly").objectStore(store).getAll())
    },
    async keys(store) {
      const database = await db()
      const keys = await requestResult(database.transaction(store, "readonly").objectStore(store).getAllKeys())
      return keys.filter((key): key is string => typeof key === "string")
    },
    async write(writes) {
      if (writes.length === 0) {
        return
      }
      const database = await db()
      const stores = Array.from(new Set(writes.map((write) => write.store)))
      const tx = database.transaction(stores, "readwrite")
      const done = transactionDone(tx)
      try {
        for (const write of writes) {
          const store = tx.objectStore(write.store)
          if (write.kind === "put") {
            store.put(write.value, write.key)
          } else if (write.kind === "delete") {
            store.delete(write.key)
          } else {
            store.clear()
          }
        }
      } catch (error) {
        tx.abort()
        await done.catch(() => undefined)
        throw error
      }
      await done
    }
  }
}

const HOLDER_KEY = "__bmxt_snapshot_db__" as const

type DbHolder = {
  backend: SnapshotDbBackend
  ready: Promise<void> | null
  chain: Promise<unknown>
}

function holder(): DbHolder {
  const globalRef = globalThis as typeof globalThis & { [HOLDER_KEY]?: DbHolder }
  const existing = globalRef[HOLDER_KEY]
  if (existing !== undefined) {
    return existing
  }
  const created: DbHolder = { backend: createIndexedDbBackend(), ready: null, chain: Promise.resolve() }
  globalRef[HOLDER_KEY] = created
  return created
}

const VERSION_KEY = "version"

async function checkVersion(backend: SnapshotDbBackend): Promise<void> {
  const version = await backend.get("meta", VERSION_KEY)
  if (version === undefined) {
    await backend.write([{ kind: "put", store: "meta", key: VERSION_KEY, value: SNAPSHOT_STORE_VERSION }])
    return
  }
  if (version !== SNAPSHOT_STORE_VERSION) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOT_DB_NAME)
  }
}

/** EN: The snapshot database, refused when it was written by an unknown version. */
export async function snapshotDb(): Promise<SnapshotDbBackend> {
  const state = holder()
  if (state.ready === null) {
    state.ready = checkVersion(state.backend).catch((error: unknown) => {
      state.ready = null
      throw error
    })
  }
  await state.ready
  return state.backend
}

export async function isSnapshotDbWritable(): Promise<boolean> {
  try {
    await snapshotDb()
    return true
  } catch (error) {
    if (error instanceof UnknownSnapshotStoreVersionError) {
      return false
    }
    throw error
  }
}

/**
 * EN: Run `task` alone across the prompt document and the background.
 * JA: プロンプト頁と background をまたいで `task` を 1 つずつ実行する。
 */
export async function withSnapshotDbLock<T>(task: () => Promise<T>): Promise<T> {
  const locks = (globalThis.navigator as Navigator | undefined)?.locks
  if (locks !== undefined) {
    return (await locks.request("bmxt-snapshot-db", task)) as T
  }
  const state = holder()
  const next = state.chain.then(task, task)
  state.chain = next.catch(() => undefined)
  return await next
}

export function setSnapshotDbBackendForTests(backend: SnapshotDbBackend): void {
  const globalRef = globalThis as typeof globalThis & { [HOLDER_KEY]?: DbHolder }
  globalRef[HOLDER_KEY] = { backend, ready: null, chain: Promise.resolve() }
}
