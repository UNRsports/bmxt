/**
 * EN: In-memory Chrome APIs for dispatch effect unit tests. No browser.
 * JA: dispatch 効果の unit テスト用のメモリ上 Chrome API。ブラウザは使わない。
 */

export type FakeTab = {
  id: number
  windowId: number
  index: number
  url?: string
  title?: string
  active?: boolean
  pinned?: boolean
  groupId?: number
}

export type FakeChromeState = {
  tabs: Map<number, FakeTab>
  windows: Map<number, { id: number; type: string; focused: boolean }>
  bookmarks: Map<string, { id: string; title: string; url?: string; parentId?: string }>
  historyDeletes: string[]
  fail: Set<string>
  nextTabId: number
  storage: Map<string, unknown>
}

export function createFakeChromeState(): FakeChromeState {
  return {
    tabs: new Map(),
    windows: new Map([[1, { id: 1, type: "normal", focused: true }]]),
    bookmarks: new Map([["1", { id: "1", title: "root" }]]),
    historyDeletes: [],
    fail: new Set(),
    nextTabId: 10,
    storage: new Map()
  }
}

function boom(state: FakeChromeState, name: string): void {
  if (state.fail.has(name)) {
    throw new Error(`${name} failed`)
  }
}

function installFakeIndexedDb(): void {
  const stores = new Map<string, Map<string, unknown>>()
  const storeOf = (name: string): Map<string, unknown> => {
    const existing = stores.get(name)
    if (existing !== undefined) {
      return existing
    }
    const created = new Map<string, unknown>()
    stores.set(name, created)
    return created
  }
  const db = {
    objectStoreNames: { contains: (name: string) => stores.has(name) },
    createObjectStore: (name: string) => {
      storeOf(name)
      return {}
    },
    close: () => undefined,
    transaction: (names: string | string[]) => {
      const list = Array.isArray(names) ? names : [names]
      const tx = {
        oncomplete: null as null | (() => void),
        onerror: null as null | (() => void),
        onabort: null as null | (() => void),
        error: null,
        abort: () => undefined,
        objectStore: (name: string) => {
          const store = storeOf(name)
          const request = <T>(result: T) => {
            const req = {
              result,
              error: null,
              onsuccess: null as null | (() => void),
              onerror: null as null | (() => void)
            }
            queueMicrotask(() => req.onsuccess?.())
            return req
          }
          return {
            get: (key: string) => request(store.get(key)),
            getAll: () => request([...store.values()]),
            getAllKeys: () => request([...store.keys()]),
            put: (value: unknown, key: string) => {
              store.set(key, value)
              return request(key)
            },
            delete: (key: string) => {
              store.delete(key)
              return request(undefined)
            },
            clear: () => {
              store.clear()
              return request(undefined)
            }
          }
        }
      }
      queueMicrotask(() => tx.oncomplete?.())
      void list
      return tx
    }
  }
  ;(globalThis as { indexedDB: unknown }).indexedDB = {
    open: () => {
      const req = {
        result: db,
        error: null,
        onupgradeneeded: null as null | (() => void),
        onsuccess: null as null | (() => void),
        onerror: null as null | (() => void)
      }
      queueMicrotask(() => {
        req.onupgradeneeded?.()
        req.onsuccess?.()
      })
      return req
    }
  }
}

export function installFakeSync(remoteOk: boolean): void {
  const holder = {
    current: {
      listRemoteTabs: async () => ({
        ok: remoteOk,
        detail: remoteOk ? null : "offline",
        rows: remoteOk
          ? [{ kind: "tab", tabId: 1, windowId: 1, title: "Peer", url: "https://example.com/" }]
          : []
      }),
      tabCapture: async () => ({
        ok: remoteOk,
        detail: remoteOk ? null : "offline",
        mime: "image/jpeg",
        data: remoteOk ? "abc" : "",
        inventory: ""
      }),
      tabsOps: async () => ({ ok: remoteOk, detail: remoteOk ? null : "offline" })
    },
    stabilizers: null
  }
  ;(globalThis as { __bmxt_sync_service_holder__?: unknown }).__bmxt_sync_service_holder__ = holder
}

export function installFakeChrome(state: FakeChromeState): void {
  installFakeIndexedDb()
  const chromeStub = {
    runtime: {
      getManifest: () => ({ version: "0.0.0" }),
      lastError: undefined
    },
    storage: {
      local: {
        get: async (keys: string | string[] | Record<string, unknown> | null) => {
          boom(state, "storage.get")
          const list =
            keys === null
              ? [...state.storage.keys()]
              : Array.isArray(keys)
                ? keys
                : typeof keys === "string"
                  ? [keys]
                  : Object.keys(keys)
          const out: Record<string, unknown> = {}
          for (const key of list) {
            if (state.storage.has(key)) {
              out[key] = state.storage.get(key)
            }
          }
          return out
        },
        set: async (items: Record<string, unknown>) => {
          boom(state, "storage.set")
          for (const [key, value] of Object.entries(items)) {
            state.storage.set(key, value)
          }
        },
        remove: async () => undefined
      },
      onChanged: {
        addListener: () => undefined,
        removeListener: () => undefined
      }
    },
    tabs: {
      get: async (id: number) => {
        boom(state, "tabs.get")
        const tab = state.tabs.get(id)
        if (tab === undefined) {
          throw new Error(`missing tab ${String(id)}`)
        }
        return { ...tab }
      },
      query: async (query: { groupId?: number; active?: boolean; windowId?: number }) => {
        boom(state, "tabs.query")
        return [...state.tabs.values()].filter((tab) => {
          if (query.groupId !== undefined && tab.groupId !== query.groupId) {
            return false
          }
          if (query.active === true && tab.active !== true) {
            return false
          }
          if (query.windowId !== undefined && tab.windowId !== query.windowId) {
            return false
          }
          return true
        })
      },
      update: async (id: number, props: { active?: boolean; url?: string; pinned?: boolean }) => {
        boom(state, "tabs.update")
        const tab = state.tabs.get(id)
        if (tab === undefined) {
          throw new Error(`missing tab ${String(id)}`)
        }
        if (props.url !== undefined) {
          tab.url = props.url
        }
        if (props.pinned !== undefined) {
          tab.pinned = props.pinned
        }
        if (props.active === true) {
          tab.active = true
        }
        return { ...tab }
      },
      remove: async (ids: number | number[]) => {
        boom(state, "tabs.remove")
        const list = Array.isArray(ids) ? ids : [ids]
        for (const id of list) {
          if (!state.tabs.delete(id)) {
            throw new Error(`missing tab ${String(id)}`)
          }
        }
      },
      create: async (props: { url?: string; windowId?: number; active?: boolean }) => {
        boom(state, "tabs.create")
        const id = state.nextTabId
        state.nextTabId += 1
        const tab: FakeTab = {
          id,
          windowId: props.windowId ?? 1,
          index: state.tabs.size,
          url: props.url,
          title: props.url ?? "",
          active: props.active ?? true
        }
        state.tabs.set(id, tab)
        return { ...tab }
      },
      goBack: async (id: number) => {
        boom(state, "tabs.goBack")
        if (!state.tabs.has(id)) {
          throw new Error(`missing tab ${String(id)}`)
        }
      },
      goForward: async (id: number) => {
        boom(state, "tabs.goForward")
        if (!state.tabs.has(id)) {
          throw new Error(`missing tab ${String(id)}`)
        }
      },
      reload: async (id: number) => {
        boom(state, "tabs.reload")
        if (!state.tabs.has(id)) {
          throw new Error(`missing tab ${String(id)}`)
        }
      },
      ungroup: async (ids: number[]) => {
        boom(state, "tabs.ungroup")
        for (const id of ids) {
          const tab = state.tabs.get(id)
          if (tab !== undefined) {
            tab.groupId = -1
          }
        }
      },
      group: (
        props: { groupId?: number; tabIds: number[] },
        callback?: (groupId: number) => void
      ) => {
        boom(state, "tabs.group")
        const groupId = props.groupId ?? 7
        for (const id of props.tabIds) {
          const tab = state.tabs.get(id)
          if (tab !== undefined) {
            tab.groupId = groupId
          }
        }
        if (callback !== undefined) {
          callback(groupId)
          return undefined
        }
        return Promise.resolve(groupId)
      },
      move: async (ids: number | number[], props: { windowId?: number; index: number }) => {
        boom(state, "tabs.move")
        const list = Array.isArray(ids) ? ids : [ids]
        return list.map((id) => {
          const tab = state.tabs.get(id)
          if (tab === undefined) {
            throw new Error(`missing tab ${String(id)}`)
          }
          if (props.windowId !== undefined) {
            tab.windowId = props.windowId
          }
          tab.index = props.index
          return { ...tab }
        })
      }
    },
    windows: {
      get: async (id: number) => {
        boom(state, "windows.get")
        const win = state.windows.get(id)
        if (win === undefined) {
          throw new Error(`missing window ${String(id)}`)
        }
        return { ...win }
      },
      getLastFocused: async () => {
        boom(state, "windows.getLastFocused")
        const win = [...state.windows.values()].find((item) => item.focused) ?? [...state.windows.values()][0]
        if (win === undefined) {
          throw new Error("no window")
        }
        return { ...win }
      },
      update: async (id: number, props: { focused?: boolean }) => {
        boom(state, "windows.update")
        const win = state.windows.get(id)
        if (win === undefined) {
          throw new Error(`missing window ${String(id)}`)
        }
        if (props.focused === true) {
          win.focused = true
        }
        return { ...win }
      },
      remove: async (id: number) => {
        boom(state, "windows.remove")
        if (!state.windows.delete(id)) {
          throw new Error(`missing window ${String(id)}`)
        }
      },
      create: async (props: { url?: string }) => {
        boom(state, "windows.create")
        const id = 2
        state.windows.set(id, { id, type: "normal", focused: true })
        const tabId = state.nextTabId
        state.nextTabId += 1
        state.tabs.set(tabId, {
          id: tabId,
          windowId: id,
          index: 0,
          url: props.url,
          title: props.url ?? "",
          active: true
        })
        return { id, type: "normal", focused: true }
      },
      getAll: async () => [...state.windows.values()]
    },
    bookmarks: {
      create: async (props: { title: string; url?: string; parentId?: string }) => {
        boom(state, "bookmarks.create")
        const id = String(state.bookmarks.size + 10)
        const node = { id, title: props.title, url: props.url, parentId: props.parentId }
        state.bookmarks.set(id, node)
        return node
      },
      remove: async (id: string) => {
        boom(state, "bookmarks.remove")
        if (!state.bookmarks.delete(id)) {
          throw new Error(`missing bookmark ${id}`)
        }
      },
      move: async (id: string, props: { parentId: string; index?: number }) => {
        boom(state, "bookmarks.move")
        const node = state.bookmarks.get(id)
        if (node === undefined) {
          throw new Error(`missing bookmark ${id}`)
        }
        node.parentId = props.parentId
        return node
      },
      get: async (id: string) => {
        boom(state, "bookmarks.get")
        const node = state.bookmarks.get(id)
        if (node === undefined) {
          throw new Error(`missing bookmark ${id}`)
        }
        return [node]
      },
      getTree: async () => {
        boom(state, "bookmarks.getTree")
        return [
          {
            id: "0",
            title: "",
            children: [...state.bookmarks.values()].map((node) => ({ ...node, children: [] }))
          }
        ]
      },
      search: async (query: string | { url?: string }) => {
        boom(state, "bookmarks.search")
        const url = typeof query === "string" ? query : (query.url ?? "")
        return [...state.bookmarks.values()].filter((node) => node.url === url)
      },
      getChildren: async (id: string) => {
        boom(state, "bookmarks.getChildren")
        return [...state.bookmarks.values()].filter((node) => node.parentId === id)
      }
    },
    history: {
      deleteUrl: async (props: { url: string }) => {
        boom(state, "history.deleteUrl")
        state.historyDeletes.push(props.url)
      },
      deleteRange: async () => {
        boom(state, "history.deleteRange")
      },
      search: async () => {
        boom(state, "history.search")
        return []
      }
    },
    tabGroups: {
      update: (
        id: number,
        props: { title?: string },
        callback?: () => void
      ) => {
        boom(state, "tabGroups.update")
        if (callback !== undefined) {
          callback()
          return undefined
        }
        return Promise.resolve({ id, title: props.title ?? "" })
      },
      get: async (id: number) => {
        boom(state, "tabGroups.get")
        return { id, title: "group" }
      },
      query: async () => {
        boom(state, "tabGroups.query")
        return [{ id: 7, title: "group", windowId: 1 }]
      }
    },
    permissions: {
      contains: async () => true,
      request: async () => true
    },
    scripting: {
      executeScript: async () => [{ result: null }]
    }
  }
  ;(globalThis as { chrome: unknown }).chrome = chromeStub
}
