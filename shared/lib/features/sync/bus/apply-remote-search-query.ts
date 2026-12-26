import type { DispatchHostContext } from "../../dispatch/dispatch-context.ts"
import { clipUtf8, exceedsUtf8Bytes, toWellFormedText } from "../../format/utf8-text.ts"
import { SEARCH_REMOTE_MAX_HITS_PER_PEER } from "../../search/peer/remote-search-wire-limits.ts"
import { clipRemoteSearchHitFields } from "../../search/peer/remote-search-hit-pack.ts"
import { fetchSearchListResult } from "../../search/search-list-plain.ts"
import type { UiLocale } from "../../setting/locale.ts"
import type { SyncRemoteSearchHit } from "../types.ts"

/** EN: Manifest limit of `search_query.dispatchLine` (UTF-8 bytes). */
const SEARCH_DISPATCH_LINE_MAX_BYTES = 6000

function stubPeerSearchDispatchCtx(locale: UiLocale): DispatchHostContext {
  return {
    enqueueSessionPatch: () => {},
    clearLog: async () => {},
    exitPane: async () => [],
    listWindows: async () => [],
    focusInfo: async () => [],
    resolveTabArg: async () => undefined,
    commandSessionId: "sync-peer-search",
    uiLocale: locale
  }
}

/**
 * EN: Run a portable search_query RPC on this browser (wire-oriented; no enrich).
 * JA: 受信した search_query をこのブラウザで実行する（ワイヤ向け・enrich なし）。
 */
export async function applyRemoteSearchQuery(options: {
  dispatchLine: string
  locale: UiLocale
}): Promise<{ ok: boolean; detail: string; hits: SyncRemoteSearchHit[] }> {
  const line = options.dispatchLine.trim()
  if (line.length === 0 || exceedsUtf8Bytes(line, SEARCH_DISPATCH_LINE_MAX_BYTES)) {
    return { ok: false, detail: "bad_dispatch_line", hits: [] }
  }
  if (!/^search\s+-list\b/i.test(line)) {
    return { ok: false, detail: "not_search_list", hits: [] }
  }
  try {
    const result = await fetchSearchListResult({
      dispatchLine: line,
      ctx: stubPeerSearchDispatchCtx(options.locale),
      locale: options.locale,
      forRemoteWire: true
    })
    const hits: SyncRemoteSearchHit[] = []
    let truncated = false
    const localNotices: string[] = []
    for (const record of result.records) {
      if (record.kind !== "search.hit") {
        continue
      }
      if (String(record.fields.source ?? "") === "notice") {
        const label = String(record.display?.label ?? record.fields.title ?? "").trim()
        if (label.length > 0) {
          localNotices.push(label)
        }
        continue
      }
      if (hits.length >= SEARCH_REMOTE_MAX_HITS_PER_PEER) {
        truncated = true
        break
      }
      const windowIdRaw = record.fields.windowId
      const windowId =
        typeof windowIdRaw === "number" && Number.isFinite(windowIdRaw) ? windowIdRaw : null
      const tabIdRaw = record.fields.tabId
      const tabId =
        typeof tabIdRaw === "number" && Number.isFinite(tabIdRaw) && tabIdRaw > 0
          ? tabIdRaw
          : null
      const bookmarkIdRaw = record.fields.bookmarkId
      const bookmarkId =
        typeof bookmarkIdRaw === "string" && bookmarkIdRaw.trim().length > 0
          ? bookmarkIdRaw.trim()
          : null
      const pathRaw = record.fields.path
      const path =
        typeof pathRaw === "string" && pathRaw.trim().length > 0 ? pathRaw.trim() : null
      const storeRaw = record.fields.store
      const store = storeRaw === "internal" || storeRaw === "bridge" ? storeRaw : null
      const parentIdRaw = record.fields.parentId
      const parentId =
        typeof parentIdRaw === "string" && parentIdRaw.trim().length > 0
          ? parentIdRaw.trim()
          : null
      const absolutePathRaw = record.fields.absolutePath
      const absolutePath =
        typeof absolutePathRaw === "string" && absolutePathRaw.trim().length > 0
          ? absolutePathRaw.trim()
          : null
      const dateAdded =
        typeof record.fields.dateAdded === "number" && Number.isFinite(record.fields.dateAdded)
          ? Math.trunc(record.fields.dateAdded)
          : null
      const lastVisitTime =
        typeof record.fields.lastVisitTime === "number" &&
        Number.isFinite(record.fields.lastVisitTime)
          ? Math.trunc(record.fields.lastVisitTime)
          : null
      const visitCount =
        typeof record.fields.visitCount === "number" && Number.isFinite(record.fields.visitCount)
          ? Math.trunc(record.fields.visitCount)
          : null
      hits.push(
        clipRemoteSearchHitFields({
          index: hits.length + 1,
          source: String(record.fields.source ?? "search"),
          title: String(record.fields.title ?? ""),
          url: String(record.fields.url ?? ""),
          tabId,
          hitCount:
            typeof record.fields.hitCount === "number" ? record.fields.hitCount : 0,
          pattern: String(record.fields.pattern ?? ""),
          windowId,
          bookmarkId,
          parentId,
          path,
          store,
          absolutePath,
          dateAdded,
          lastVisitTime,
          visitCount
        })
      )
    }
    const detailParts: string[] = [
      truncated
        ? `truncated=${SEARCH_REMOTE_MAX_HITS_PER_PEER}`
        : `hits=${hits.length}`
    ]
    if (localNotices.length > 0) {
      detailParts.push(`notices=${localNotices.join("|")}`)
    }
    return { ok: true, detail: detailParts.join(";"), hits }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: clipUtf8(toWellFormedText(message), 600), hits: [] }
  }
}
