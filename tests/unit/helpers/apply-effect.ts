/**
 * EN: Call one effect handler. Node's type-stripping loader cannot follow the generated
 *     dispatcher's extensionless imports, so the test loads each handler file directly.
 * JA: 効果ハンドラを1つ呼ぶ。Node の型除去ローダは生成ディスパッチャの拡張子なし import を
 *     解決できないため、テストは各ハンドラファイルを直接読む。
 */

import type { DispatchHostContext } from "../../../shared/lib/features/dispatch/dispatch-context.ts"
import type { HostEffect } from "../../../shared/lib/features/dispatch/effect-types.ts"

const HANDLER_FILE: Record<HostEffect["kind"], string> = {
  bookmark_create: "bookmark-create",
  bookmark_create_folder: "bookmark-create-folder",
  bookmark_folder_add: "bookmark-folder-add",
  bookmark_list: "bookmark-list",
  bookmark_move: "bookmark-move",
  bookmark_remove: "bookmark-remove",
  clear_log: "clear-log",
  close_current_tab: "close-current-tab",
  close_current_window: "close-current-window",
  close_group: "close-group",
  close_tab: "close-tab",
  close_window: "close-window",
  dom_list: "dom-list",
  exit_pane: "exit-pane",
  group_add: "group-add",
  group_new: "group-new",
  group_rename: "group-rename",
  group_ungroup: "group-ungroup",
  history_delete_range: "history-delete-range",
  history_delete_url: "history-delete-url",
  nav_click: "nav-click",
  nav_move: "nav-move",
  nav_scroll: "nav-scroll",
  nav_type: "nav-type",
  navigate_current_tab: "navigate-current-tab",
  open_url_into_group: "open-url-into-group",
  open_url_into_window: "open-url-into-window",
  open_url_new_tab: "open-url-new-tab",
  open_url_new_window: "open-url-new-window",
  open_welcome_page: "open-welcome-page",
  probe_capabilities: "probe-capabilities",
  search_bookmark: "search-bookmark",
  search_history: "search-history",
  search_list: "search-list",
  search_page: "search-page",
  search_snapshot: "search-snapshot",
  session_new: "session-new",
  session_next: "session-next",
  session_prev: "session-prev",
  snapshot_open: "snapshot-open",
  snapshot_ops: "snapshot-ops",
  snapshot_query: "snapshot-query",
  tab_go_back: "tab-go-back",
  tab_go_forward: "tab-go-forward",
  tab_pin: "tab-pin",
  tab_reload: "tab-reload",
  tab_shot: "tab-shot",
  tabs_activate: "tabs-activate",
  tabs_list: "tabs-list",
  tabs_move: "tabs-move",
  tabs_move_url: "tabs-move-url",
  tabs_new_blank: "tabs-new-blank",
  tabs_new_window: "tabs-new-window",
  tabs_nu: "tabs-nu",
  tabs_pull: "tabs-pull",
  window_focus: "window-focus"
}

export async function applyEffectForTest(
  ctx: DispatchHostContext,
  effect: HostEffect
): Promise<string[]> {
  const file = HANDLER_FILE[effect.kind]
  const mod = (await import(
    `../../../shared/lib/features/dispatch/handlers/effects/${file}.ts`
  )) as Record<string, unknown>
  const handler = Object.values(mod).find((value) => typeof value === "function")
  if (typeof handler !== "function") {
    throw new Error(`no handler export for ${effect.kind}`)
  }
  const lines = await (handler as (ctx: DispatchHostContext, effect: HostEffect) => Promise<string[]>)(
    ctx,
    effect
  )
  return lines
}
