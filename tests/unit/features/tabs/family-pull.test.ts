import { after, before, describe, it } from "node:test"
import assert from "node:assert/strict"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import type { TabPickerRow } from "../../../../shared/lib/features/tabs/picker-rows.ts"
import { resolveFamilyPullDestination } from "../../../../shared/lib/features/tabs/resolve-family-send-dest.ts"
import { pullPeerTabsHere } from "../../../../shared/lib/features/tabs/family-pull.ts"

before(() => {
  ensureBmxtCoreForTests()
})

function tabRow(
  tabId: number,
  windowId: number,
  url: string,
  peer: { deviceId: string; peerTabId: number; peerWindowId: number } | null
): TabPickerRow {
  return {
    kind: "tab",
    tabId,
    windowId,
    groupId: null,
    groupColor: null,
    title: url,
    url,
    faviconSrc: null,
    active: false,
    pinned: false,
    deviceId: peer?.deviceId ?? null,
    remote: peer !== null,
    peerTabId: peer?.peerTabId ?? null,
    peerWindowId: peer?.peerWindowId ?? null,
    peerGroupId: null
  }
}

const rows: TabPickerRow[] = [
  {
    kind: "window",
    windowId: 10,
    label: "local",
    windowTitle: "local",
    usesActiveTabTitle: false,
    focused: true,
    deviceId: null,
    remote: false,
    peerWindowId: null
  },
  tabRow(1, 10, "https://local.example/", null),
  {
    kind: "window",
    windowId: -3,
    label: "peer",
    windowTitle: "peer",
    usesActiveTabTitle: false,
    focused: false,
    deviceId: "peerDev",
    remote: true,
    peerWindowId: 7
  },
  tabRow(-2, -3, "https://remote.example/", { deviceId: "peerDev", peerTabId: 42, peerWindowId: 7 }),
  tabRow(-4, -3, "about:debugging", { deviceId: "peerDev", peerTabId: 43, peerWindowId: 7 })
]
const visible = [0, 1, 2, 3, 4]

describe("resolveFamilyPullDestination", () => {
  it("pulls peer tabs to a local window (end of window)", () => {
    const pull = resolveFamilyPullDestination(rows, visible, 0, false, [-2, -4], [])
    assert.deepEqual(pull, {
      deviceId: "peerDev",
      tabIds: [-2, -4],
      peerTabIds: [42, 43],
      windowId: 10,
      beforeTabId: null,
      groupId: null,
      ungroup: false
    })
  })

  it("is not a pull for a remote destination or a local selection", () => {
    assert.equal(resolveFamilyPullDestination(rows, visible, 2, false, [-2], []), null)
    assert.equal(resolveFamilyPullDestination(rows, visible, 0, false, [1], []), null)
    assert.equal(resolveFamilyPullDestination(rows, visible, 0, false, [1, -2], []), null)
  })
})

describe("pullPeerTabsHere", () => {
  type Created = { windowId?: number; url?: string; index?: number; active?: boolean }
  const created: Created[] = []
  let removeCalls = 0
  const g = globalThis as typeof globalThis & { chrome?: unknown }
  const previousChrome = g.chrome

  before(() => {
    let nextId = 100
    g.chrome = {
      tabs: {
        create: async (props: Created) => {
          created.push(props)
          nextId += 1
          return { id: nextId, index: 0, windowId: props.windowId }
        },
        get: async () => ({ id: 1, index: 3 }),
        group: async () => 0,
        ungroup: async () => undefined,
        remove: async () => {
          removeCalls += 1
        }
      }
    }
  })

  after(() => {
    g.chrome = previousChrome
  })

  it("opens only http(s) URLs here, in the background, and never closes anything", async () => {
    const pull = resolveFamilyPullDestination(rows, visible, 0, false, [-2, -4], [])
    assert.ok(pull)
    const result = await pullPeerTabsHere(rows, pull)
    assert.deepEqual(created, [{ windowId: 10, url: "https://remote.example/", active: false }])
    assert.deepEqual(result, { openedPeerTabIds: [42], openedCount: 1, skippedCount: 1 })
    assert.equal(removeCalls, 0)
  })
})
