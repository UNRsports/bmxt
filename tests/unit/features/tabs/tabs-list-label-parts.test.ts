import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { plainLabelPartsForTabPickerRow } from "../../../../shared/lib/features/tabs/tabs-list-label-parts.ts"
import type { TabPickerRow } from "../../../../shared/lib/features/tabs/picker-rows.ts"

describe("plainLabelPartsForTabPickerRow", () => {
  it("uses full-word i18n keys instead of W/G/T abbreviations", () => {
    const rows: TabPickerRow[] = [
      {
        kind: "window",
        windowId: 1,
        label: "ignored picker label",
        windowTitle: "Win",
        usesActiveTabTitle: true,
        focused: true,
        deviceId: null,
        remote: false,
        peerWindowId: null
      },
      {
        kind: "group",
        windowId: 1,
        groupId: 2,
        label: "【Work】",
        title: "Work",
        color: "blue",
        deviceId: null,
        remote: false,
        peerWindowId: null,
        peerGroupId: null
      },
      {
        kind: "tab",
        tabId: 9,
        windowId: 1,
        groupId: null,
        groupColor: null,
        title: "Tab",
        url: "https://example.com",
        faviconSrc: null,
        active: true,
        deviceId: null,
        remote: false,
        peerTabId: null,
        peerWindowId: null,
        peerGroupId: null
      }
    ]

    assert.deepEqual(plainLabelPartsForTabPickerRow(rows[0]!), {
      key: "tabs.list.plain.windowFocused",
      vars: { windowId: "1", title: "Win" }
    })
    assert.deepEqual(plainLabelPartsForTabPickerRow(rows[1]!), {
      key: "tabs.list.plain.group",
      vars: { groupId: "2", label: "【Work】" }
    })
    assert.deepEqual(plainLabelPartsForTabPickerRow(rows[2]!), {
      key: "tabs.list.plain.tabActive",
      vars: { tabId: "9", groupId: "none", title: "Tab" },
      url: "https://example.com"
    })
  })

  it("includes numeric groupId on tab rows", () => {
    const row: TabPickerRow = {
      kind: "tab",
      tabId: 42,
      windowId: 1,
      groupId: 7,
      groupColor: "blue",
      title: "Grouped",
      url: "https://example.com/g",
      faviconSrc: null,
      active: false,
      deviceId: null,
      remote: false,
      peerTabId: null,
      peerWindowId: null,
      peerGroupId: null
    }
    assert.deepEqual(plainLabelPartsForTabPickerRow(row), {
      key: "tabs.list.plain.tab",
      vars: { tabId: "42", groupId: "7", title: "Grouped" },
      url: "https://example.com/g"
    })
  })
})
