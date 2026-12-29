/**
 * EN: Build typed command lines that picker Enter submits via `submitConstructedLine`.
 * JA: ピッカー Enter が `submitConstructedLine` に渡す型付きコマンド行を組み立てる。
 */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { normalizePickerOpenUrl } from "../side-picker/model/normalize-picker-open-url.ts"
import type { PickerEntry } from "../side-picker/model/picker-entry.ts"
import type { SearchOpenDestinationRow } from "../search/search-open-destination.ts"
import { NAV_TEXT_MAX_BYTES } from "../sync/wire/wire.gen.ts"
import {
  buildSessionSwitchCommandLine,
  type SessionListRow
} from "../session/session-summary.ts"
import {
  buildGoogleSheetsCellUrl,
  isGoogleSheetsUrl,
  parseGoogleSheetsUrl
} from "../url/parse-google-sheets-url.ts"

function shellQuote(value: string): string {
  if (/^[A-Za-z0-9_./:?&=%+#@~-]+$/.test(value)) {
    return value
  }
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/** EN: Device id token safe for typed command lines (matches bmxt-core sanitize_device_id). */
function isSafeDeviceIdToken(deviceId: string): boolean {
  return /^[A-Za-z0-9_-]+$/.test(deviceId) && !exceedsUtf8Bytes(deviceId, 64)
}

/** EN: `session -switch <name>` for list / switch picker Enter. */
export function buildSessionSwitchSubmitLine(
  row: SessionListRow,
  allRows: readonly SessionListRow[]
): string {
  return buildSessionSwitchCommandLine(row, allRows)
}

export type SnapshotOpenMode = "url" | "file"

/**
 * EN: `snapshot --open-url|--open-file --store <store> --path <path>` from a snapshot hit.
 * JA: snapshot ヒットから開く行。picker は store/path を載せるだけ。
 */
export function buildSnapshotOpenCommandLine(
  entry: PickerEntry,
  mode: SnapshotOpenMode
): string | null {
  if (entry.source !== "snapshot") {
    return null
  }
  const store = entry.meta?.store?.trim() ?? ""
  const path = entry.meta?.path?.trim() ?? ""
  if ((store !== "internal" && store !== "bridge") || path.length === 0) {
    return null
  }
  const flag = mode === "file" ? "--open-file" : "--open-url"
  return `snapshot ${flag} --store ${store} --path ${shellQuote(path)}`
}

/** EN: Always quote selectors so `#`, `>` and backslashes reach Rust unchanged. */
function quoteSelector(value: string): string {
  return `'${value.replace(/'/g, `'\\''`)}'`
}

/** EN: `snapshot -rule-set …` from the page element picker's selection. */
export function buildSnapshotRuleSetCommandLine(input: {
  scope: string
  url: string
  include: readonly string[]
  exclude: readonly string[]
}): string {
  const parts = ["snapshot -rule-set", `--scope ${shellQuote(input.scope)}`, `--url ${shellQuote(input.url)}`]
  for (const selector of input.include) {
    parts.push(`--include ${quoteSelector(selector)}`)
  }
  for (const selector of input.exclude) {
    parts.push(`--exclude ${quoteSelector(selector)}`)
  }
  return parts.join(" ")
}

/** EN: Open a search hit URL (window / group / new-window flags). */
export function buildSearchOpenCommandLine(
  entry: PickerEntry,
  destination?: SearchOpenDestinationRow
): string | null {
  const url = normalizePickerOpenUrl(entry.url)
  if (url === undefined) {
    return null
  }
  const quoted = shellQuote(url)
  if (destination === undefined) {
    return `open ${quoted}`
  }
  if (destination.kind === "new_window") {
    return `open --window ${quoted}`
  }
  if (destination.kind === "group" && destination.groupId !== undefined && destination.windowId !== undefined) {
    return `open --into-group ${destination.groupId} --window-id ${destination.windowId} ${quoted}`
  }
  if (
    (destination.kind === "window" || destination.kind === "ungrouped") &&
    destination.windowId !== undefined
  ) {
    return `open --into-window ${destination.windowId} ${quoted}`
  }
  return `open ${quoted}`
}

function formatAsGroupFlags(asGroupIds: readonly number[] | undefined): string {
  if (asGroupIds === undefined || asGroupIds.length === 0) {
    return ""
  }
  const parts: string[] = []
  for (const gid of asGroupIds) {
    if (Number.isFinite(gid) && gid >= 0) {
      parts.push(`--as-group ${gid}`)
    }
  }
  if (parts.length === 0) {
    return ""
  }
  return ` ${parts.join(" ")}`
}

/**
 * EN: `#t:… | move --window <id> [--before-tab <id>] [--as-group <gid>…]` / `--group` / `--ungroup`.
 *     Picker MOVE uses insert *slots*: `--before-tab` = gap above that tab;
 *     omit = end of window (window-row slot).
 * JA: ピッカー MOVE は挿入スロット。`--before-tab`＝そのタブ直前、省略＝ウィンドウ末尾。
 *     `--as-group` は移動元グループ単位（ウィンドウ宛のみ）。
 */
export function buildTabMoveCommandLine(
  tabIds: readonly number[],
  opts: {
    windowId: number
    groupId?: number
    ungroup?: boolean
    /** EN: Insert immediately before this tab; omit for end-of-window/group. */
    beforeTabId?: number
    /** EN: Source Chrome tab group ids to move as units (window destination only). */
    asGroupIds?: readonly number[]
    /** EN: Peer device id — uses peer real ids as bare args (no `#t:` pipe). */
    deviceId?: string
  }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  if ((ids.length === 0 && (opts.asGroupIds?.length ?? 0) === 0) || opts.windowId < 0) {
    return null
  }
  const deviceId = opts.deviceId?.trim() ?? ""
  if (deviceId.length > 0 && !isSafeDeviceIdToken(deviceId)) {
    return null
  }
  const before =
    opts.beforeTabId !== undefined &&
    Number.isFinite(opts.beforeTabId) &&
    opts.beforeTabId >= 0
      ? ` --before-tab ${opts.beforeTabId}`
      : ""
  const deviceFlag = deviceId.length > 0 ? ` --device ${deviceId}` : ""
  const idTail = ids.length > 0 ? ` ${ids.join(" ")}` : ""
  if (deviceId.length > 0) {
    // EN: Remote — no `#t:` chips; peer ids trail the flags.
    if (opts.ungroup) {
      return `move${deviceFlag} --ungroup --window ${opts.windowId}${before}${idTail}`
    }
    if (opts.groupId !== undefined && opts.groupId >= 0) {
      return `move${deviceFlag} --group ${opts.groupId} --window ${opts.windowId}${before}${idTail}`
    }
    return `move${deviceFlag} --window ${opts.windowId}${before}${idTail}`
  }
  const chips = ids.length > 0 ? ids.map((id) => `#t:${id}`).join(" ") : ""
  const pipePrefix = chips.length > 0 ? `${chips} | ` : ""
  if (opts.ungroup) {
    return `${pipePrefix}move --ungroup --window ${opts.windowId}${before}`
  }
  if (opts.groupId !== undefined && opts.groupId >= 0) {
    return `${pipePrefix}move --group ${opts.groupId} --window ${opts.windowId}${before}`
  }
  const asGroups = formatAsGroupFlags(opts.asGroupIds)
  return `${pipePrefix}move --window ${opts.windowId}${before}${asGroups}`
}

/**
 * EN: `tab -pull --device <id> --tab <peerTabId…> --window <id> [--before <tabId>]
 *     [--group <gid>|--ungroup] [--close]`. `--close` only when the user typed `move --close`.
 * JA: `--close` は利用者が `move --close` と入力したときだけ付ける。
 */
export function buildTabPullCommandLine(
  deviceId: string,
  peerTabIds: readonly number[],
  opts: {
    windowId: number
    beforeTabId: number | null
    groupId: number | null
    ungroup: boolean
    close: boolean
  }
): string | null {
  const device = deviceId.trim()
  const ids = peerTabIds.filter((id) => Number.isSafeInteger(id) && id >= 0)
  if (!isSafeDeviceIdToken(device) || ids.length === 0 || opts.windowId < 0) {
    return null
  }
  const parts = [`tab -pull --device ${device} --tab ${ids.join(" ")} --window ${opts.windowId}`]
  if (opts.beforeTabId !== null && opts.beforeTabId >= 0) {
    parts.push(`--before ${opts.beforeTabId}`)
  }
  if (opts.groupId !== null && opts.groupId >= 0) {
    parts.push(`--group ${opts.groupId}`)
  } else if (opts.ungroup) {
    parts.push("--ungroup")
  }
  if (opts.close) {
    parts.push("--close")
  }
  return parts.join(" ")
}

/**
 * EN: `#t:… | new-window [--as-group <gid>…]`.
 * JA: `--as-group` で複数タブグループを一括指定（実行側は逐次 tabGroups.move）。
 */
export function buildTabNewWindowCommandLine(
  tabIds: readonly number[],
  opts?: { asGroupIds?: readonly number[]; deviceId?: string }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  const asGroups = formatAsGroupFlags(opts?.asGroupIds)
  if (ids.length === 0 && asGroups.length === 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    const idTail = ids.length > 0 ? ` ${ids.join(" ")}` : ""
    return `new-window --device ${deviceId}${asGroups}${idTail}`
  }
  const chips = ids.length > 0 ? `${ids.map((id) => `#t:${id}`).join(" ")} | ` : ""
  return `${chips}new-window${asGroups}`
}

export function buildTabGroupAddCommandLine(
  tabIds: readonly number[],
  groupId: number,
  opts?: { deviceId?: string }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  if (ids.length === 0 || groupId < 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `group add ${groupId} ${ids.join(" ")} --device ${deviceId}`
  }
  return `group add ${groupId} ${ids.join(" ")}`
}

/** EN: `window -focus <windowId> [--device <id>]`. */
export function buildWindowFocusCommandLine(
  windowId: number,
  opts?: { deviceId?: string }
): string | null {
  if (windowId < 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `window -focus ${windowId} --device ${deviceId}`
  }
  return `window -focus ${windowId}`
}

/** EN: `tab -new [--window <id>] [--device <id>]` — blank tab. */
export function buildTabNewBlankCommandLine(opts?: {
  windowId?: number
  deviceId?: string
}): string | null {
  const parts = ["tab", "-new"]
  const windowId = opts?.windowId
  if (windowId !== undefined) {
    if (windowId < 0) {
      return null
    }
    parts.push("--window", String(windowId))
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    parts.push("--device", deviceId)
  }
  return parts.join(" ")
}

/** EN: `#t:… | reload` (local) or `reload --device <id> <peerTabId…>` (remote). */
export function buildTabReloadCommandLine(
  tabIds: readonly number[],
  opts?: { deviceId?: string }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  if (ids.length === 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `reload --device ${deviceId} ${ids.join(" ")}`
  }
  return `${ids.map((id) => `#t:${id}`).join(" ")} | reload`
}

/** EN: `#t:… | tab -pin-on|-pin-off` (local) or `tab -pin-on|-pin-off <peerTabId…> --device <id>` (remote). */
export function buildTabPinCommandLine(
  tabIds: readonly number[],
  pinned: boolean,
  opts?: { deviceId?: string }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  if (ids.length === 0) {
    return null
  }
  const head = pinned ? "tab -pin-on" : "tab -pin-off"
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `${head} ${ids.join(" ")} --device ${deviceId}`
  }
  return `${ids.map((id) => `#t:${id}`).join(" ")} | ${head}`
}

/**
 * EN: `snapshot -watch <tabId>` or `snapshot -unwatch <tabId>` lines for the tab picker.
 *     Multiple tabs become a `;` compound. The picker only submits these lines.
 * JA: タブピッカー用の `snapshot -watch <tabId>` / `snapshot -unwatch <tabId>`。
 *     複数タブは `;` の複合行にする。picker はこの行を送るだけ。
 */
export function buildSnapshotWatchToggleCommandLine(
  tabIds: readonly number[],
  enable: boolean
): string | null {
  const ids: number[] = []
  for (const id of tabIds) {
    if (!Number.isInteger(id) || id <= 0) {
      continue
    }
    if (!ids.includes(id)) {
      ids.push(id)
    }
  }
  if (ids.length === 0) {
    return null
  }
  const head = enable ? "snapshot -watch" : "snapshot -unwatch"
  return ids.map((id) => `${head} ${id}`).join(" ; ")
}

/**
 * EN: `snapshot -save <tabId>` lines for the tab picker. Multiple tabs become a `;` compound.
 * JA: タブピッカー用の `snapshot -save <tabId>`。複数タブは `;` の複合行にする。
 */
export function buildSnapshotSaveCommandLine(tabIds: readonly number[]): string | null {
  const ids: number[] = []
  for (const id of tabIds) {
    if (!Number.isInteger(id) || id <= 0) {
      continue
    }
    if (!ids.includes(id)) {
      ids.push(id)
    }
  }
  if (ids.length === 0) {
    return null
  }
  return ids.map((id) => `snapshot -save ${id}`).join(" ; ")
}

/**
 * EN: `open --into-window <id> <url>` for new-tab URL panel.
 * Returns null when URL is empty or not http(s) — caller keeps Chrome create fallback.
 */
export function buildOpenIntoWindowCommandLine(
  windowId: number,
  urlRaw: string
): string | null {
  if (windowId < 0) {
    return null
  }
  const url = normalizePickerOpenUrl(urlRaw)
  if (url === undefined) {
    return null
  }
  return `open --into-window ${windowId} ${shellQuote(url)}`
}

/**
 * EN: `tab -activate <tabId> [--device <id>] [--focus]`.
 * Use peer real tab ids for remote rows (never picker synthetic negative ids).
 */
export function buildTabActivateCommandLine(
  tabId: number,
  opts?: { deviceId?: string; focus?: boolean }
): string | null {
  if (tabId < 0) {
    return null
  }
  const focus = opts?.focus !== false
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return focus
      ? `tab -activate ${tabId} --device ${deviceId} --focus`
      : `tab -activate ${tabId} --device ${deviceId}`
  }
  return focus ? `tab -activate ${tabId} --focus` : `tab -activate ${tabId}`
}

/** EN: `close --window <id…>` or `close --device <id> --window <id…>`. */
export function buildCloseWindowsCommandLine(
  windowIds: readonly number[],
  opts?: { deviceId?: string }
): string | null {
  const ids = windowIds.filter((id) => id >= 0)
  if (ids.length === 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `close --device ${deviceId} --window ${ids.join(" ")}`
  }
  return `close --window ${ids.join(" ")}`
}

/** EN: `close --group <groupId>` or `close --device <id> --group <groupId>`. */
export function buildCloseGroupCommandLine(
  groupId: number,
  opts?: { deviceId?: string }
): string | null {
  if (groupId < 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `close --device ${deviceId} --group ${groupId}`
  }
  return `close --group ${groupId}`
}

/**
 * EN: `#t:… | close` (local) or `close --device <id> --tab <peerId…>` (remote).
 * Remote must pass peer real tab ids via `opts.tabIds` + `deviceId`.
 */
export function buildTabCloseCommandLine(
  tabIds: readonly number[],
  opts?: { deviceId?: string }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  if (ids.length === 0) {
    return null
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    return `close --device ${deviceId} --tab ${ids.join(" ")}`
  }
  return `${ids.map((id) => `#t:${id}`).join(" ")} | close`
}

/** EN: `group ungroup <groupId>`. */
export function buildGroupUngroupCommandLine(groupId: number): string | null {
  if (groupId < 0) {
    return null
  }
  return `group ungroup ${groupId}`
}

/** EN: `group rename <groupId> <title>`. */
export function buildGroupRenameCommandLine(groupId: number, title: string): string | null {
  if (groupId < 0) {
    return null
  }
  return `group rename ${groupId} ${shellQuote(title.trim())}`
}

/**
 * EN: `group new <tabId…> [--title …] [--color …]`.
 * Color must already be a Chrome tabGroups color enum string.
 */
export function buildGroupNewCommandLine(
  tabIds: readonly number[],
  opts?: { title?: string; color?: string; deviceId?: string }
): string | null {
  const ids = tabIds.filter((id) => id >= 0)
  if (ids.length === 0) {
    return null
  }
  const parts = ["group", "new", ...ids.map(String)]
  const title = opts?.title?.trim() ?? ""
  if (title.length > 0) {
    parts.push("--title", shellQuote(title))
  }
  const color = opts?.color?.trim() ?? ""
  if (color.length > 0) {
    parts.push("--color", color)
  }
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    parts.push("--device", deviceId)
  }
  return parts.join(" ")
}

/**
 * EN: `bookmark -folder-add <folderTitle> [--force|--skip-dup] --entry <url> [title]…`
 */
export function buildBookmarkFolderAddCommandLine(
  folderTitle: string,
  items: readonly { url: string; title: string }[],
  opts?: { parentId?: string; dupMode?: "force" | "skip" }
): string | null {
  const title = folderTitle.trim()
  if (title.length === 0 || items.length === 0 || items.length > MAX_PICKER_BULK_ARGS) {
    return null
  }
  const parts = ["bookmark", "-folder-add", shellQuote(title)]
  const parentId = opts?.parentId?.trim() ?? ""
  if (parentId.length > 0) {
    if (!BOOKMARK_ID_PATTERN.test(parentId)) {
      return null
    }
    parts.push("--parent", parentId)
  }
  if (opts?.dupMode === "force") {
    parts.push("--force")
  } else if (opts?.dupMode === "skip") {
    parts.push("--skip-dup")
  }
  for (const item of items) {
    const url = normalizePickerOpenUrl(item.url)
    if (url === undefined) {
      return null
    }
    parts.push("--entry", shellQuote(url))
    const itemTitle = item.title.trim()
    if (itemTitle.length > 0) {
      parts.push(shellQuote(itemTitle))
    }
  }
  return parts.join(" ")
}

/** EN: `window rename <windowId> <name>` — display name in extension storage. */
export function buildWindowRenameCommandLine(windowId: number, name: string): string | null {
  if (windowId < 0) {
    return null
  }
  return `window rename ${windowId} ${shellQuote(name.trim())}`
}

/**
 * EN: Jump to an existing tab / page match / DOM path.
 * Prefer jump when a tab id is known; otherwise fall back to open.
 */
export function buildSearchJumpCommandLine(
  entry: PickerEntry,
  matchIndex: number,
  searchPattern: string
): string | null {
  const needle = searchPattern.trim()
  if (entry.tabId != null && entry.tabId > 0 && needle.length > 0) {
    const parts = [
      "jump",
      "--tab",
      String(entry.tabId),
      "--needle",
      shellQuote(needle),
      "--match-index",
      String(Math.max(0, matchIndex))
    ]
    const match = entry.pageMatches?.[matchIndex]
    if (match && match.lineNo > 0) {
      parts.push("--line", String(match.lineNo))
    }
    // EN: Pass Sheets URL (with range when cellRef known) so jump uses Find/Name Box / tabs.update.
    // JA: Sheets URL（cellRef があれば range 付き）を渡し Find／Name Box／tabs.update へ。
    let url = normalizePickerOpenUrl(entry.url)
    if (url !== undefined && isGoogleSheetsUrl(url) && match?.cellRef) {
      const sheetParts = parseGoogleSheetsUrl(url)
      if (sheetParts) {
        const ranged = buildGoogleSheetsCellUrl(sheetParts, match.cellRef)
        if (ranged) {
          url = ranged
        }
      }
    }
    if (url !== undefined) {
      parts.push("--url", url)
    }
    return parts.join(" ")
  }
  return buildSearchOpenCommandLine(entry)
}

export function buildDomJumpCommandLine(
  tabId: number,
  path: readonly number[],
  activateLink: boolean
): string {
  const parts = ["jump", "--tab", String(tabId), "--path", path.join(".")]
  if (activateLink) {
    parts.push("--link")
  }
  return parts.join(" ")
}

function formatDomPath(path: readonly number[]): string | null {
  if (path.length === 0 || path.length > 128) {
    return null
  }
  for (const seg of path) {
    if (!Number.isInteger(seg)) {
      return null
    }
  }
  return path.join(".")
}

/** EN: `nav -click --tab <id> --path <dotted> [--device <id>]`. */
export function buildNavClickCommandLine(
  tabId: number,
  path: readonly number[],
  opts?: { deviceId?: string }
): string | null {
  if (tabId < 0) {
    return null
  }
  const dotted = formatDomPath(path)
  if (dotted === null) {
    return null
  }
  const parts = ["nav", "-click", "--tab", String(tabId), "--path", dotted]
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    parts.push("--device", deviceId)
  }
  return parts.join(" ")
}

/** EN: `nav -move --tab <id> --path <dotted> [--device <id>]`. */
export function buildNavMoveCommandLine(
  tabId: number,
  path: readonly number[],
  opts?: { deviceId?: string }
): string | null {
  if (tabId < 0) {
    return null
  }
  const dotted = formatDomPath(path)
  if (dotted === null) {
    return null
  }
  const parts = ["nav", "-move", "--tab", String(tabId), "--path", dotted]
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    parts.push("--device", deviceId)
  }
  return parts.join(" ")
}

/** EN: `nav -type --tab <id> --path <dotted> --text <…> [--device <id>]`. */
export function buildNavTypeCommandLine(
  tabId: number,
  path: readonly number[],
  text: string,
  opts?: { deviceId?: string }
): string | null {
  if (tabId < 0) {
    return null
  }
  const dotted = formatDomPath(path)
  const trimmed = text.trim()
  if (dotted === null || trimmed.length === 0 || exceedsUtf8Bytes(trimmed, NAV_TEXT_MAX_BYTES)) {
    return null
  }
  const parts = [
    "nav",
    "-type",
    "--tab",
    String(tabId),
    "--path",
    dotted,
    "--text",
    shellQuote(trimmed)
  ]
  const deviceId = opts?.deviceId?.trim() ?? ""
  if (deviceId.length > 0) {
    if (!isSafeDeviceIdToken(deviceId)) {
      return null
    }
    parts.push("--device", deviceId)
  }
  return parts.join(" ")
}

/** EN: Compat alias — settings commit on apply; this only closes the column. */
export function buildSettingSaveCommandLine(): string {
  return "setting -exit -list"
}

/** EN: Compat alias — no draft to discard; closes the column. */
export function buildSettingCancelCommandLine(): string {
  return "setting -exit -list"
}

/** EN: Max ids / urls per generated line (matches host effect caps). */
const MAX_PICKER_BULK_ARGS = 200

// EN: Leading "-" is rejected — the Rust parser treats it as a flag.
const BOOKMARK_ID_PATTERN = /^[A-Za-z0-9_][A-Za-z0-9_-]{0,63}$/
const ISO_BOUND_PATTERN = /^[0-9A-Za-z:.+-]{1,64}$/

/**
 * EN: `bookmark -remove <id…>` (ids are positional; no `#b:` chip exists).
 * Returns null when empty, too many, or any id fails validation.
 */
export function buildBookmarkRemoveCommandLine(ids: readonly string[]): string | null {
  if (ids.length === 0 || ids.length > MAX_PICKER_BULK_ARGS) {
    return null
  }
  const checked: string[] = []
  for (const id of ids) {
    if (!BOOKMARK_ID_PATTERN.test(id)) {
      return null
    }
    checked.push(id)
  }
  return `bookmark -remove ${checked.join(" ")}`
}

/**
 * EN: `bookmark -add <url> [--title …] [--parent <id>] [--force|--skip-dup]`.
 * JA: ピッカーからのブックマーク追加行。
 */
export function buildBookmarkAddCommandLine(
  urlRaw: string,
  opts?: { title?: string; parentId?: string; dupMode?: "force" | "skip" }
): string | null {
  const url = normalizePickerOpenUrl(urlRaw)
  if (url === undefined) {
    return null
  }
  const parts = ["bookmark", "-add", shellQuote(url)]
  const title = opts?.title?.trim() ?? ""
  if (title.length > 0) {
    parts.push("--title", shellQuote(title))
  }
  const parentId = opts?.parentId?.trim() ?? ""
  if (parentId.length > 0) {
    if (!BOOKMARK_ID_PATTERN.test(parentId)) {
      return null
    }
    parts.push("--parent", parentId)
  }
  if (opts?.dupMode === "force") {
    parts.push("--force")
  } else if (opts?.dupMode === "skip") {
    parts.push("--skip-dup")
  }
  return parts.join(" ")
}

/**
 * EN: `bookmark -folder <title> [--parent <id>]`.
 * JA: 新規フォルダ作成行。
 */
export function buildBookmarkFolderCommandLine(
  titleRaw: string,
  opts?: { parentId?: string }
): string | null {
  const title = titleRaw.trim()
  if (title.length === 0) {
    return null
  }
  const parts = ["bookmark", "-folder", shellQuote(title)]
  const parentId = opts?.parentId?.trim() ?? ""
  if (parentId.length > 0) {
    if (!BOOKMARK_ID_PATTERN.test(parentId)) {
      return null
    }
    parts.push("--parent", parentId)
  }
  return parts.join(" ")
}

/**
 * EN: Join bookmark -add lines with `&&` (one submit for multi-item create).
 * JA: 複数 `bookmark -add` を `&&` で連結（一回の submit）。
 */
export function buildBookmarkAddCompoundCommandLine(
  items: readonly { url: string; title: string }[],
  parentId: string,
  opts?: { dupMode?: "force" | "skip" }
): string | null {
  if (items.length === 0 || items.length > MAX_PICKER_BULK_ARGS) {
    return null
  }
  if (!BOOKMARK_ID_PATTERN.test(parentId)) {
    return null
  }
  const lines: string[] = []
  for (const item of items) {
    const line = buildBookmarkAddCommandLine(item.url, {
      title: item.title,
      parentId,
      dupMode: opts?.dupMode
    })
    if (line === null) {
      return null
    }
    lines.push(line)
  }
  return lines.join(" && ")
}

/** EN: `open <url>` for a bookmark leaf (http(s) only). */
export function buildBookmarkOpenCommandLine(urlRaw: string): string | null {
  const url = normalizePickerOpenUrl(urlRaw)
  if (url === undefined) {
    return null
  }
  return `open ${shellQuote(url)}`
}

/**
 * EN: `bookmark -move <id…> --parent <parentId>`.
 * Parent must not appear in the id list (no self-move).
 */
export function buildBookmarkMoveCommandLine(
  ids: readonly string[],
  parentId: string
): string | null {
  if (ids.length === 0 || ids.length > MAX_PICKER_BULK_ARGS) {
    return null
  }
  if (!BOOKMARK_ID_PATTERN.test(parentId)) {
    return null
  }
  const checked: string[] = []
  for (const id of ids) {
    if (!BOOKMARK_ID_PATTERN.test(id)) {
      return null
    }
    if (id === parentId) {
      return null
    }
    checked.push(id)
  }
  return `bookmark -move ${checked.join(" ")} --parent ${parentId}`
}

/**
 * EN: `bookmark -send <deviceId> --open|--save|--both <url…>` (item URLs only).
 */
export function buildBookmarkSendCommandLine(
  deviceId: string,
  urls: readonly string[],
  mode: "open" | "save" | "both" = "open"
): string | null {
  if (!BOOKMARK_ID_PATTERN.test(deviceId)) {
    return null
  }
  if (urls.length === 0 || urls.length > MAX_PICKER_BULK_ARGS) {
    return null
  }
  const quoted: string[] = []
  for (const raw of urls) {
    const url = normalizePickerOpenUrl(raw)
    if (url === undefined) {
      return null
    }
    quoted.push(shellQuote(url))
  }
  const modeFlag = mode === "save" ? "--save" : mode === "both" ? "--both" : "--open"
  return `bookmark -send ${deviceId} ${modeFlag} ${quoted.join(" ")}`
}

/** EN: `history -delete <url…>` for visit rows (http(s) only). */
export function buildHistoryDeleteCommandLine(urls: readonly string[]): string | null {
  if (urls.length === 0 || urls.length > MAX_PICKER_BULK_ARGS) {
    return null
  }
  const quoted: string[] = []
  for (const raw of urls) {
    const url = normalizePickerOpenUrl(raw)
    if (url === undefined) {
      return null
    }
    quoted.push(shellQuote(url))
  }
  return `history -delete ${quoted.join(" ")}`
}

/**
 * EN: `history -delete-range --from <iso> --to <iso>`.
 * Bounds must be whitespace-free ISO-8601 or epoch-millisecond strings.
 */
export function buildHistoryDeleteRangeCommandLine(
  fromIso: string,
  toIso: string
): string | null {
  const from = fromIso.trim()
  const to = toIso.trim()
  if (!ISO_BOUND_PATTERN.test(from) || !ISO_BOUND_PATTERN.test(to)) {
    return null
  }
  return `history -delete-range --from ${from} --to ${to}`
}

/** EN: `open <url>` for a history visit (http(s) only). */
export function buildHistoryOpenCommandLine(urlRaw: string): string | null {
  const url = normalizePickerOpenUrl(urlRaw)
  if (url === undefined) {
    return null
  }
  return `open ${shellQuote(url)}`
}
