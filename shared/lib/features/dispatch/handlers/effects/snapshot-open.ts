import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { loadSnapshotDocument } from "../../../snapshot/snapshot-load-document"
import { isSafeSnapshotPath, parseSnapshotOpenStore } from "../../../snapshot/snapshot-open-path"
import { createTabInNormalBrowserWindow, parseHttpUrlForEffect } from "../shared"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "snapshot_open" }>

function markdownDataUrl(markdown: string): string {
  return `data:text/plain;charset=utf-8,${encodeURIComponent(markdown)}`
}

export async function applySnapshotOpenEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const store = parseSnapshotOpenStore(e.store)
  const path = e.path.trim()
  const mode = e.mode.trim()
  if (
    store === null ||
    path.length === 0 ||
    (mode !== "url" && mode !== "file") ||
    !isSafeSnapshotPath(path)
  ) {
    return [effectT(ctx, "effect.snapshotOpen.rejected", { path: e.path })]
  }
  const doc = await loadSnapshotDocument(store, path, {
    includeCliBridge: ctx.searchIncludeCliBridgeSnapshots === true || store === "bridge"
  })
  if (doc === null) {
    if (store === "bridge" && /^bridge\/(chrome|brave|firefox)\//.test(path)) {
      return [effectT(ctx, "effect.snapshotOpen.otherBrowser", { path })]
    }
    return [effectT(ctx, "effect.snapshotOpen.notFound", { store, path })]
  }
  if (mode === "url") {
    const url = parseHttpUrlForEffect(doc.url)
    if (!url) {
      return [effectT(ctx, "effect.snapshotOpen.noUrl", { path: doc.path })]
    }
    const tab = await createTabInNormalBrowserWindow(url)
    if (!tab) {
      return [effectT(ctx, "effect.openUrlNewTab.failed", { url })]
    }
    return [
      effectT(ctx, "effect.snapshotOpen.urlOpened", {
        tabId: String(tab.id),
        url
      })
    ]
  }
  const tab = await createTabInNormalBrowserWindow(markdownDataUrl(doc.markdown))
  if (!tab) {
    return [effectT(ctx, "effect.snapshotOpen.fileFailed", { path: doc.path })]
  }
  return [
    effectT(ctx, "effect.snapshotOpen.fileOpened", {
      tabId: String(tab.id),
      path: doc.path
    })
  ]
}
