import { actionMenuItemsForKind, NEW_GROUP_COLORS } from "./tab-picker-overlay-constants.ts"
import type { NewGroupPaletteColor } from "./tab-picker-overlay-constants.ts"
import type { ActionMenuPanel, ActionMenuTabTarget, SelectKind } from "./tab-picker-overlay-types.ts"
import type { TabPickerRow } from "./picker-rows.ts"
import { computeSelectedTabIdsFromMarks } from "./picker-selected-tab-ids.ts"
import { normalizeSnapshotWatchUrl } from "../snapshot/snapshot-watch-url.ts"
import { resolveLiveTabUrl } from "./tab-picker-live-tab-fields.ts"

/** EN: Same format as `groupRowKey` in tab-picker-keyboard (kept local for node:test). */
function groupRowKey(windowId: number, groupId: number | null): string {
  return `${windowId}:${groupId === null ? "none" : String(groupId)}`
}

function groupTitleForTab(
  rows: TabPickerRow[],
  windowId: number,
  groupId: number | null
): string | null {
  if (groupId === null || groupId < 0) {
    return null
  }
  for (const row of rows) {
    if (row.kind === "group" && row.windowId === windowId && row.groupId === groupId) {
      const label = row.label.trim()
      if (label.length > 0) {
        return label
      }
      const title = row.title.trim()
      return title.length > 0 ? title : null
    }
  }
  return null
}

function tabTargetById(rows: TabPickerRow[], tabId: number): ActionMenuTabTarget {
  for (const row of rows) {
    if (row.kind === "tab" && row.tabId === tabId) {
      return {
        tabId: row.tabId,
        title: row.title,
        url: row.url,
        faviconSrc: row.faviconSrc,
        groupColor: row.groupColor,
        groupTitle: groupTitleForTab(rows, row.windowId, row.groupId),
        pinned: row.pinned
      }
    }
  }
  return {
    tabId,
    title: `#${tabId}`,
    url: "",
    faviconSrc: null,
    groupColor: null,
    groupTitle: null,
    pinned: false
  }
}

/**
 * EN: Pin action direction for the menu. Any unpinned target (mixed selection included) → pin ON;
 *     only when every target is already pinned → pin OFF.
 * JA: 未ピン留めが1つでもあれば（混在含む）ピン留め ON。全てピン留め済みのときだけ OFF。
 */
export function pinActionTurnsOn(pinnedStates: readonly boolean[]): boolean {
  if (pinnedStates.length === 0) {
    return true
  }
  for (const pinned of pinnedStates) {
    if (!pinned) {
      return true
    }
  }
  return false
}

/**
 * EN: Watch action direction for the menu. Any unwatched target (mixed included) → watch ON;
 *     only when every scriptable URL is already watched → watch OFF.
 * JA: 未監視が1つでもあれば（混在含む）監視 ON。監視可能な URL がすべて監視中のときだけ OFF。
 */
export function snapshotWatchActionTurnsOn(watchedStates: readonly boolean[]): boolean {
  return pinActionTurnsOn(watchedStates)
}

/** EN: URL for a picker tab id, preferring the live field when present. */
export function snapshotWatchUrlForTabId(
  rows: readonly TabPickerRow[],
  tabId: number
): string {
  for (const row of rows) {
    if (row.kind === "tab" && row.tabId === tabId) {
      return resolveLiveTabUrl(tabId, row.url)
    }
  }
  return resolveLiveTabUrl(tabId, "")
}

/**
 * EN: Watched flags for picker tab ids. Non-scriptable URLs count as unwatched.
 * JA: ピッカー tab id の監視フラグ。scriptable でない URL は未監視扱い。
 */
export function snapshotWatchStatesForTabIds(
  rows: readonly TabPickerRow[],
  tabIds: readonly number[],
  watchedUrls: ReadonlySet<string>
): boolean[] {
  return tabIds.map((id) => {
    const key = normalizeSnapshotWatchUrl(snapshotWatchUrlForTabId(rows, id))
    return key !== null && watchedUrls.has(key)
  })
}

/** EN: One tab id per exact watch URL so unwatch does not hit the same URL twice. */
export function snapshotWatchTabIdsUniqueByUrl(
  rows: readonly TabPickerRow[],
  tabIds: readonly number[]
): number[] {
  const seen = new Set<string>()
  const out: number[] = []
  for (const id of tabIds) {
    if (!Number.isInteger(id) || id <= 0) {
      continue
    }
    const key = normalizeSnapshotWatchUrl(snapshotWatchUrlForTabId(rows, id))
    const dedupeKey = key ?? `tab:${id}`
    if (seen.has(dedupeKey)) {
      continue
    }
    seen.add(dedupeKey)
    out.push(id)
  }
  return out
}

/** EN: Pinned flags for picker tab ids (unknown ids count as unpinned). */
export function pinnedStatesForTabIds(
  rows: readonly TabPickerRow[],
  tabIds: readonly number[]
): boolean[] {
  const pinnedById = new Map<number, boolean>()
  for (const row of rows) {
    if (row.kind === "tab") {
      pinnedById.set(row.tabId, row.pinned)
    }
  }
  return tabIds.map((id) => pinnedById.get(id) === true)
}

/** EN: Divider accent — tab group color when set, else palette cycle for ungrouped rows. */
export function actionMenuTargetDividerColor(
  groupColor: NewGroupPaletteColor | null,
  index: number
): NewGroupPaletteColor {
  if (groupColor !== null) {
    return groupColor
  }
  return NEW_GROUP_COLORS[index % NEW_GROUP_COLORS.length]
}

function tabIdsForRow(rows: TabPickerRow[], row: TabPickerRow): number[] {
  if (row.kind === "tab") {
    return [row.tabId]
  }
  if (row.kind === "window") {
    return computeSelectedTabIdsFromMarks(rows, "window", [], [row.windowId], [])
  }
  if (row.kind === "group" && row.groupId !== null) {
    return computeSelectedTabIdsFromMarks(
      rows,
      "group",
      [],
      [],
      [groupRowKey(row.windowId, row.groupId)]
    )
  }
  return []
}

export function resolveActionMenuTargetKind(
  markedKind: SelectKind | null,
  row: TabPickerRow | undefined
): SelectKind | null {
  if (markedKind) {
    return markedKind
  }
  if (!row) {
    return null
  }
  if (row.kind === "tab" || row.kind === "window" || row.kind === "group") {
    return row.kind
  }
  return null
}

export function resolveActionMenuTabTargets(
  rows: TabPickerRow[],
  markedKind: SelectKind | null,
  markedTabIds: number[],
  markedWindowIds: number[],
  markedGroupKeys: string[],
  row: TabPickerRow | undefined
): ActionMenuTabTarget[] {
  const tabIds =
    markedKind !== null
      ? computeSelectedTabIdsFromMarks(
          rows,
          markedKind,
          markedTabIds,
          markedWindowIds,
          markedGroupKeys
        )
      : row
        ? tabIdsForRow(rows, row)
        : []
  return tabIds.map((id) => tabTargetById(rows, id))
}

export function buildActionMenuPanel(
  targetKind: SelectKind,
  tabTargets: ActionMenuTabTarget[]
): ActionMenuPanel {
  return {
    pickIndex: 0,
    targetKind,
    tabTargets
  }
}

export function actionMenuItemCount(targetKind: SelectKind): number {
  return actionMenuItemsForKind(targetKind).length
}
