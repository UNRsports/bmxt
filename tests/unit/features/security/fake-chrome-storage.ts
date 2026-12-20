/**
 * EN: In-memory `chrome.storage.local` / `.session` with `onChanged`, for security unit tests.
 * JA: セキュリティ系ユニットテスト用のメモリ上の `chrome.storage.local` / `.session`（`onChanged` 付き）。
 */

type Change = { oldValue?: unknown; newValue?: unknown }
type Listener = (changes: Record<string, Change>, area: string) => void

function createArea(name: string, store: Map<string, unknown>, listeners: Set<Listener>) {
  const emit = (changes: Record<string, Change>) => {
    for (const listener of listeners) {
      listener(changes, name)
    }
  }
  return {
    async get(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys]
      const out: Record<string, unknown> = {}
      for (const key of list) {
        if (store.has(key)) {
          out[key] = structuredClone(store.get(key))
        }
      }
      return out
    },
    async set(items: Record<string, unknown>) {
      const changes: Record<string, Change> = {}
      for (const [key, value] of Object.entries(items)) {
        changes[key] = { oldValue: store.get(key), newValue: structuredClone(value) }
        store.set(key, structuredClone(value))
      }
      emit(changes)
    },
    async remove(keys: string | string[]) {
      const list = Array.isArray(keys) ? keys : [keys]
      const changes: Record<string, Change> = {}
      for (const key of list) {
        if (store.has(key)) {
          changes[key] = { oldValue: store.get(key) }
          store.delete(key)
        }
      }
      emit(changes)
    }
  }
}

export type FakeChromeStorage = {
  local: Map<string, unknown>
  session: Map<string, unknown>
  install(): void
  restore(): void
  clear(): void
}

export function createFakeChromeStorage(): FakeChromeStorage {
  const local = new Map<string, unknown>()
  const session = new Map<string, unknown>()
  const listeners = new Set<Listener>()
  const original = (globalThis as { chrome?: unknown }).chrome
  return {
    local,
    session,
    install() {
      ;(globalThis as { chrome?: unknown }).chrome = {
        storage: {
          local: createArea("local", local, listeners),
          session: createArea("session", session, listeners),
          onChanged: {
            addListener(listener: Listener) {
              listeners.add(listener)
            },
            removeListener(listener: Listener) {
              listeners.delete(listener)
            }
          }
        }
      }
    },
    restore() {
      ;(globalThis as { chrome?: unknown }).chrome = original
    },
    clear() {
      local.clear()
      session.clear()
    }
  }
}
