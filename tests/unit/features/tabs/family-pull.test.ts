import { before, describe, it } from "node:test"
import assert from "node:assert/strict"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import type { TabPickerRow } from "../../../../shared/lib/features/tabs/picker-rows.ts"
import { resolveFamilyPullDestination } from "../../../../shared/lib/features/tabs/resolve-family-send-dest.ts"
import { buildTabPullCommandLine } from "../../../../shared/lib/features/picker/build-picker-command-line.ts"
import { pullSourcesFromPeerRows } from "../../../../shared/lib/features/tabs/pull-sources.ts"
import type { SyncRemoteTabRow } from "../../../../shared/lib/features/sync/types.ts"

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
  it("answers the tab -pull arguments for a local destination", () => {
    const pull = resolveFamilyPullDestination(rows, visible, 1, false, [-2, -4], [])
    assert.deepEqual(pull, {
      deviceId: "peerDev",
      tabIds: [-2, -4],
      peerTabIds: [42, 43],
      windowId: 10,
      beforeTabId: 1,
      groupId: null,
      ungroup: true
    })
  })

  it("is not a pull for a remote destination or a local selection", () => {
    assert.equal(resolveFamilyPullDestination(rows, visible, 2, false, [-2], []), null)
    assert.equal(resolveFamilyPullDestination(rows, visible, 0, false, [1], []), null)
    assert.equal(resolveFamilyPullDestination(rows, visible, 0, false, [1, -2], []), null)
  })
})

describe("buildTabPullCommandLine", () => {
  const slot = { windowId: 10, beforeTabId: 1, groupId: null, ungroup: true }

  it("adds --close only when asked", () => {
    assert.equal(
      buildTabPullCommandLine("peerDev", [42, 43], { ...slot, close: false }),
      "tab -pull --device peerDev --tab 42 43 --window 10 --before 1 --ungroup"
    )
    assert.equal(
      buildTabPullCommandLine("peerDev", [42], {
        windowId: 10,
        beforeTabId: null,
        groupId: 5,
        ungroup: false,
        close: true
      }),
      "tab -pull --device peerDev --tab 42 --window 10 --group 5 --close"
    )
  })

  it("refuses unsafe or empty arguments", () => {
    assert.equal(buildTabPullCommandLine("bad id", [42], { ...slot, close: false }), null)
    assert.equal(buildTabPullCommandLine("peerDev", [], { ...slot, close: false }), null)
    assert.equal(
      buildTabPullCommandLine("peerDev", [42], { ...slot, windowId: -1, close: false }),
      null
    )
  })
})

describe("pullSourcesFromPeerRows", () => {
  it("keeps http(s) URLs the peer lists, in request order", () => {
    const peerRows: SyncRemoteTabRow[] = [
      { kind: "window", windowId: 7, title: "w", focused: true },
      {
        kind: "tab",
        tabId: 42,
        windowId: 7,
        groupId: -1,
        title: "a",
        url: "https://remote.example/",
        active: true,
        favIconUrl: null,
        pinned: false
      },
      {
        kind: "tab",
        tabId: 43,
        windowId: 7,
        groupId: -1,
        title: "b",
        url: "about:debugging",
        active: false,
        favIconUrl: null,
        pinned: false
      }
    ]
    assert.deepEqual(pullSourcesFromPeerRows(peerRows, [99, 43, 42]), {
      sources: [{ peerTabId: 42, url: "https://remote.example/" }],
      skipped: 2
    })
  })
})
