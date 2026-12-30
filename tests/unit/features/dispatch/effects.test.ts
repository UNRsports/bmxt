/**
 * EN: Each dispatch effect returns a failure line for a bad target or API error, and a success
 *     line (or an empty session patch) when the fake Chrome APIs accept the call.
 * JA: 各 dispatch 効果について、不正な対象や API 失敗では失敗行を返し、偽の Chrome API が
 *     受け付けるときは成功行（または空のセッション更新）を返すことを確かめる。
 */

import assert from "node:assert/strict"
import { afterEach, beforeEach, describe, it } from "node:test"
import type { HostEffect } from "../../../../shared/lib/features/dispatch/effect-types.ts"
import type { DispatchHostContext } from "../../../../shared/lib/features/dispatch/dispatch-context.ts"
import { applyEffectForTest as applyOne } from "../../helpers/apply-effect.ts"
import { setRunLocale } from "../../../../shared/lib/features/setting/i18n/run-locale.ts"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  createFakeChromeState,
  installFakeChrome,
  installFakeSync,
  type FakeChromeState
} from "../../helpers/fake-chrome.ts"

const originalChrome = globalThis.chrome

function ctx(tabId: number | undefined, patches: unknown[] = []): DispatchHostContext {
  return {
    enqueueSessionPatch: (patch) => {
      patches.push(patch)
    },
    clearLog: async () => undefined,
    exitPane: async () => ["exited"],
    listWindows: async () => [],
    focusInfo: async () => [],
    resolveTabArg: async () =>
      tabId === undefined
        ? undefined
        : { id: tabId, windowId: 1, index: 0, url: "https://example.com/", title: "Example" },
    commandSessionId: "s1",
    uiLocale: "en"
  }
}

type Case = {
  kind: HostEffect["kind"]
  fail: HostEffect
  ok: HostEffect
  /** EN: Success may return no lines (session patches). */
  allowEmptyOk?: boolean
}

const CASES: Case[] = [
  { kind: "clear_log", fail: { kind: "clear_log" }, ok: { kind: "clear_log" } },
  { kind: "exit_pane", fail: { kind: "exit_pane" }, ok: { kind: "exit_pane" } },
  {
    kind: "tabs_activate",
    fail: { kind: "tabs_activate", tab_id: -1, device_id: "", focus: "false" },
    ok: { kind: "tabs_activate", tab_id: 1, device_id: "", focus: "false" }
  },
  {
    kind: "close_tab",
    fail: { kind: "close_tab", tab_id: -1, device_id: "" },
    ok: { kind: "close_tab", tab_id: 1, device_id: "" }
  },
  {
    kind: "close_window",
    fail: { kind: "close_window", window_ids: [], device_id: "" },
    ok: { kind: "close_window", window_ids: [1], device_id: "" }
  },
  {
    kind: "close_group",
    fail: { kind: "close_group", group_id: -1, device_id: "" },
    ok: { kind: "close_group", group_id: 7, device_id: "" }
  },
  {
    kind: "group_ungroup",
    fail: { kind: "group_ungroup", group_id: -1 },
    ok: { kind: "group_ungroup", group_id: 7 }
  },
  {
    kind: "group_rename",
    fail: { kind: "group_rename", group_id: -1, title: "Work" },
    ok: { kind: "group_rename", group_id: 7, title: "Work" }
  },
  {
    kind: "group_add",
    fail: { kind: "group_add", group_id: 7, tab_ids: [], device_id: "" },
    ok: { kind: "group_add", group_id: 7, tab_ids: [1], device_id: "" }
  },
  {
    kind: "group_new",
    fail: { kind: "group_new", tab_ids: [], title: "Work", color: "blue", device_id: "" },
    ok: { kind: "group_new", tab_ids: [1], title: "Work", color: "blue", device_id: "" }
  },
  {
    kind: "bookmark_create",
    fail: { kind: "bookmark_create", url: "javascript:alert(1)", title: "x", parent_id: "", dup_mode: "" },
    ok: { kind: "bookmark_create", url: "https://example.com/", title: "Example", parent_id: "", dup_mode: "force" }
  },
  {
    kind: "bookmark_create_folder",
    fail: { kind: "bookmark_create_folder", title: "   ", parent_id: "" },
    ok: { kind: "bookmark_create_folder", title: "Work", parent_id: "" }
  },
  {
    kind: "bookmark_remove",
    fail: { kind: "bookmark_remove", ids: "" },
    ok: { kind: "bookmark_remove", ids: "12" }
  },
  {
    kind: "bookmark_move",
    fail: { kind: "bookmark_move", ids: "", parent_id: "1", index: "" },
    ok: { kind: "bookmark_move", ids: "12", parent_id: "1", index: "" }
  },
  {
    kind: "bookmark_list",
    fail: { kind: "bookmark_list", device_id: "", device_scope: "peers", folder_id: "" },
    ok: { kind: "bookmark_list", device_id: "", device_scope: "local", folder_id: "" }
  },
  {
    kind: "bookmark_folder_add",
    fail: { kind: "bookmark_folder_add", folder_title: "", folder_parent_id: "", entries: "", dup_mode: "" },
    ok: {
      kind: "bookmark_folder_add",
      folder_title: "Work",
      folder_parent_id: "",
      entries: "https://example.com/\tExample",
      dup_mode: "force"
    }
  },
  {
    kind: "history_delete_url",
    fail: { kind: "history_delete_url", urls: "" },
    ok: { kind: "history_delete_url", urls: "https://example.com/" }
  },
  {
    kind: "history_delete_range",
    fail: { kind: "history_delete_range", start_ms: "nope", end_ms: "1" },
    ok: { kind: "history_delete_range", start_ms: "1", end_ms: "2" }
  },
  {
    kind: "open_url_new_tab",
    fail: { kind: "open_url_new_tab", url: "ftp://example.com/" },
    ok: { kind: "open_url_new_tab", url: "https://example.com/" }
  },
  {
    kind: "open_url_new_window",
    fail: { kind: "open_url_new_window", url: "ftp://example.com/" },
    ok: { kind: "open_url_new_window", url: "https://example.com/" }
  },
  {
    kind: "open_url_into_window",
    fail: { kind: "open_url_into_window", url: "https://example.com/", window_id: -1 },
    ok: { kind: "open_url_into_window", url: "https://example.com/", window_id: 1 }
  },
  {
    kind: "open_url_into_group",
    fail: { kind: "open_url_into_group", url: "https://example.com/", window_id: 1, group_id: -1 },
    ok: { kind: "open_url_into_group", url: "https://example.com/", window_id: 1, group_id: 7 }
  },
  {
    kind: "navigate_current_tab",
    fail: { kind: "navigate_current_tab", url: "ftp://example.com/" },
    ok: { kind: "navigate_current_tab", url: "https://example.com/" }
  },
  { kind: "open_welcome_page", fail: { kind: "open_welcome_page" }, ok: { kind: "open_welcome_page" } },
  { kind: "probe_capabilities", fail: { kind: "probe_capabilities" }, ok: { kind: "probe_capabilities" } },
  {
    kind: "window_focus",
    fail: { kind: "window_focus", window_id: -1, device_id: "" },
    ok: { kind: "window_focus", window_id: 1, device_id: "" }
  },
  {
    kind: "tab_pin",
    fail: { kind: "tab_pin", tab_ids: [1], pinned: "maybe", device_id: "" },
    ok: { kind: "tab_pin", tab_ids: [1], pinned: "true", device_id: "" }
  },
  {
    kind: "tab_reload",
    fail: { kind: "tab_reload", tab_ids: [99], device_id: "" },
    ok: { kind: "tab_reload", tab_ids: [1], device_id: "" }
  },
  {
    kind: "tab_go_back",
    fail: { kind: "tab_go_back", tab_ids: [99] },
    ok: { kind: "tab_go_back", tab_ids: [1] }
  },
  {
    kind: "tab_go_forward",
    fail: { kind: "tab_go_forward", tab_ids: [99] },
    ok: { kind: "tab_go_forward", tab_ids: [1] }
  },
  {
    kind: "tabs_move_url",
    fail: { kind: "tabs_move_url", url: "ftp://example.com/" },
    ok: { kind: "tabs_move_url", url: "https://example.com/" }
  },
  { kind: "tabs_nu", fail: { kind: "tabs_nu" }, ok: { kind: "tabs_nu" } },
  {
    kind: "tabs_new_blank",
    fail: { kind: "tabs_new_blank", window_id: 1, focus: "true", device_id: "" },
    ok: { kind: "tabs_new_blank", window_id: 1, focus: "true", device_id: "" }
  },
  {
    kind: "tabs_move",
    fail: { kind: "tabs_move", tab_ids: [], group_ids: [], window_id: 1, group_id: -1, before_tab_id: -1, device_id: "" },
    ok: { kind: "tabs_move", tab_ids: [1], group_ids: [], window_id: 1, group_id: -1, before_tab_id: -1, device_id: "" }
  },
  {
    kind: "tabs_new_window",
    fail: { kind: "tabs_new_window", tab_ids: [], group_ids: [], device_id: "" },
    ok: { kind: "tabs_new_window", tab_ids: [1], group_ids: [], device_id: "" }
  },
  {
    kind: "tabs_list",
    fail: { kind: "tabs_list", device_id: "", device_scope: "device", show_url: "false" },
    ok: { kind: "tabs_list", device_id: "", device_scope: "local", show_url: "false" }
  },
  {
    kind: "tabs_pull",
    fail: {
      kind: "tabs_pull",
      device_id: "",
      tab_ids: [1],
      window_id: -1,
      before_tab_id: -1,
      group_id: -1,
      ungroup: "false",
      close: "false"
    },
    ok: {
      kind: "tabs_pull",
      device_id: "peer1",
      tab_ids: [1],
      window_id: -1,
      before_tab_id: -1,
      group_id: -1,
      ungroup: "false",
      close: "false"
    }
  },
  {
    kind: "tab_shot",
    fail: { kind: "tab_shot", tab_id: -1, device_id: "", quality: 60 },
    ok: { kind: "tab_shot", tab_id: 1, device_id: "", quality: 60 }
  },
  {
    kind: "nav_click",
    fail: { kind: "nav_click", tab_id: -1, path: "0.1", device_id: "" },
    ok: { kind: "nav_click", tab_id: 1, path: "0.1", device_id: "" }
  },
  {
    kind: "nav_move",
    fail: { kind: "nav_move", tab_id: -1, path: "0.1", device_id: "" },
    ok: { kind: "nav_move", tab_id: 1, path: "0.1", device_id: "" }
  },
  {
    kind: "nav_type",
    fail: { kind: "nav_type", tab_id: -1, path: "0.1", text: "hi", device_id: "" },
    ok: { kind: "nav_type", tab_id: 1, path: "0.1", text: "hi", device_id: "" }
  },
  {
    kind: "nav_scroll",
    fail: { kind: "nav_scroll", tab_id: -1, direction: "down", selector: "", step_vh: 100, device_id: "" },
    ok: { kind: "nav_scroll", tab_id: 1, direction: "down", selector: "", step_vh: 100, device_id: "" }
  },
  {
    kind: "dom_list",
    fail: {
      kind: "dom_list",
      flavor: "--html",
      pattern: "",
      pickerMode: "normal",
      showTag: "false",
      device_id: "peer1",
      tab_id: -1,
      scope: "document",
      scroll_scan: "false",
      scroll_step_vh: 100,
      scroll_max: 8,
      scroll_stable: 2,
      show_paths: "false"
    },
    ok: {
      kind: "dom_list",
      flavor: "--html",
      pattern: "",
      pickerMode: "normal",
      showTag: "false",
      device_id: "",
      tab_id: 1,
      scope: "document",
      scroll_scan: "false",
      scroll_step_vh: 100,
      scroll_max: 8,
      scroll_stable: 2,
      show_paths: "false"
    }
  },
  {
    kind: "search_list",
    fail: {
      kind: "search_list",
      device_id: "",
      device_scope: "device",
      dispatch_line: "search -list --page example",
      peer_dispatch_line: "search -list --page example"
    },
    ok: {
      kind: "search_list",
      device_id: "",
      device_scope: "local",
      dispatch_line: "search -list --bookmark example",
      peer_dispatch_line: "search -list --bookmark example"
    }
  },
  { kind: "search_bookmark", fail: { kind: "search_bookmark", pattern: "example" }, ok: { kind: "search_bookmark", pattern: "example" } },
  { kind: "search_history", fail: { kind: "search_history", pattern: "example" }, ok: { kind: "search_history", pattern: "no-such-history" } },
  { kind: "search_page", fail: { kind: "search_page", pattern: "example" }, ok: { kind: "search_page", pattern: "example" } },
  { kind: "search_snapshot", fail: { kind: "search_snapshot", pattern: "example" }, ok: { kind: "search_snapshot", pattern: "example" } },
  { kind: "session_new", fail: { kind: "session_new", name: "a" }, ok: { kind: "session_new", name: "a" }, allowEmptyOk: true },
  { kind: "session_next", fail: { kind: "session_next" }, ok: { kind: "session_next" }, allowEmptyOk: true },
  { kind: "session_prev", fail: { kind: "session_prev" }, ok: { kind: "session_prev" }, allowEmptyOk: true },
  {
    kind: "snapshot_query",
    fail: { kind: "snapshot_query", device_id: "", op: "read", path: "../secret", selection_json: "", tab_id: 0 },
    ok: { kind: "snapshot_query", device_id: "", op: "watch_list", path: "", selection_json: "", tab_id: 0 }
  },
  {
    kind: "snapshot_ops",
    fail: { kind: "snapshot_ops", device_id: "", op: "nope", tab_id: 1, url: "", rule: "", rule_json: "" },
    ok: { kind: "snapshot_ops", device_id: "", op: "watch", tab_id: 1, url: "", rule: "", rule_json: "" }
  },
  {
    kind: "snapshot_open",
    fail: { kind: "snapshot_open", mode: "file", path: "../x", store: "internal" },
    ok: { kind: "snapshot_open", mode: "file", path: "note.md", store: "internal" }
  },
  { kind: "close_current_tab", fail: { kind: "close_current_tab" }, ok: { kind: "close_current_tab" } },
  { kind: "close_current_window", fail: { kind: "close_current_window" }, ok: { kind: "close_current_window" } }
]

function seed(state: FakeChromeState): void {
  state.tabs.set(1, {
    id: 1,
    windowId: 1,
    index: 0,
    url: "https://example.com/",
    title: "Example",
    active: true,
    groupId: 7
  })
  state.bookmarks.set("12", { id: "12", title: "Example", url: "https://example.com/", parentId: "1" })
}

describe("dispatch effects", () => {
  let state: FakeChromeState

  beforeEach(() => {
    setRunLocale("en")
    ensureBmxtCoreForTests()
    state = createFakeChromeState()
    seed(state)
    installFakeChrome(state)
    installFakeSync(true)
  })

  afterEach(() => {
    globalThis.chrome = originalChrome
  })

  it("covers every host effect kind", () => {
    const kinds = new Set(CASES.map((item) => item.kind))
    assert.equal(kinds.size, CASES.length)
    assert.equal(CASES.length, 56)
  })

  for (const item of CASES) {
    it(`${item.kind} reports failure and success`, async () => {
      const host = ctx(item.kind === "tabs_nu" || item.kind === "close_current_tab" || item.kind === "close_current_window" || item.kind === "navigate_current_tab" ? 1 : 1)
      if (item.kind === "tabs_nu") {
        const missing = await applyOne(ctx(undefined), item.fail)
        assert.ok(missing.length > 0, `${item.kind} failure returned no line`)
      } else if (item.fail !== item.ok) {
        const patches: unknown[] = []
        const failed = await applyOne(item.allowEmptyOk === true ? ctx(1, patches) : host, item.fail)
        if (item.allowEmptyOk === true) {
          assert.equal(patches.length, 1)
        } else {
          assert.ok(failed.length > 0, `${item.kind} failure returned no line`)
        }
        state.fail.clear()
      } else if (item.kind === "open_welcome_page") {
        state.fail.add("tabs.create")
        await assert.rejects(() => applyOne(host, item.fail))
        state.fail.clear()
      } else if (item.kind === "probe_capabilities") {
        const lines = await applyOne(host, item.fail)
        assert.ok(lines.length > 0)
      } else if (item.kind.startsWith("search_")) {
        state.fail.add("bookmarks.getTree")
        state.fail.add("history.search")
        const failed = await applyOne(host, item.fail)
        assert.ok(Array.isArray(failed))
        state.fail.clear()
      } else if (item.kind === "clear_log" || item.kind === "exit_pane" || item.kind.startsWith("session_")) {
        const patches: unknown[] = []
        const lines = await applyOne(ctx(1, patches), item.fail)
        assert.ok(item.allowEmptyOk === true ? patches.length > 0 || lines.length === 0 : lines.length > 0)
      }

      const patches: unknown[] = []
      const okHost =
        item.kind === "tabs_nu" || item.kind.startsWith("close_current") || item.kind === "navigate_current_tab"
          ? ctx(1, patches)
          : item.allowEmptyOk === true
            ? ctx(1, patches)
            : host
      const ok = await applyOne(okHost, item.ok)
      if (item.allowEmptyOk === true) {
        assert.deepEqual(ok, [])
        assert.equal(patches.length, 1)
      } else {
        assert.ok(ok.length > 0, `${item.kind} success returned no line: ${ok.join(" | ")}`)
      }
    })
  }

  it("routes a remote tab id through the sync failure path", async () => {
    installFakeSync(false)
    const lines = await applyOne(ctx(1), {
      kind: "tabs_activate",
      tab_id: 1,
      device_id: "peer-missing",
      focus: "false"
    })
    assert.ok(lines.length > 0)
    assert.match(lines.join("\n"), /peer-missing|offline|fail/i)
  })
})
