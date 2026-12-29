import { errorMessageOf, transferFailureReason } from "../../../file-transfer/transfer-failure.ts"
import { isTransferCancelledError } from "../../../file-transfer/transfer-scope.ts"
import { tCommon } from "../../../setting/i18n/ns/common.ts"
import { getRunLocale } from "../../../setting/i18n/run-locale"
import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { loadSnapshotDocument } from "../../../snapshot/snapshot-load-document"
import {
  isSafeSnapshotPath,
  parseSnapshotOpenStore,
  snapshotMarkdownFileName
} from "../../../snapshot/snapshot-open-path"
import {
  resolveSnapshotFileOpenPeer,
  snapshotFileOpenOnCli,
  snapshotFileStageOnCli
} from "../../../setting/snapshot-file-open-client"
import { createTabInNormalBrowserWindow, parseHttpUrlForEffect } from "../shared"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "snapshot_open" }>

function encodeUtf8(text: string): Uint8Array {
  return new TextEncoder().encode(text)
}

function openFailed(ctx: DispatchHostContext, path: string, reason: string): string {
  return effectT(ctx, "effect.snapshotOpen.fileFailedReason", {
    path,
    reason: transferFailureReason(reason, ctx.uiLocale ?? getRunLocale())
  })
}

async function applySnapshotOpenFile(
  ctx: DispatchHostContext,
  store: "internal" | "bridge",
  path: string
): Promise<string[]> {
  try {
    const resolved = await resolveSnapshotFileOpenPeer()
    if (resolved.ok === false) {
      if (resolved.reason === "update_cli") {
        return [effectT(ctx, "effect.snapshotOpen.updateCli", {})]
      }
      if (resolved.reason === "unknown_browser") {
        return [effectT(ctx, "effect.snapshotOpen.fileFailed", { path })]
      }
      return [effectT(ctx, "effect.snapshotOpen.needsCli", {})]
    }

    if (store === "bridge") {
      const opened = await snapshotFileOpenOnCli(resolved.peer, "bridge", path)
      if (opened.ok === true) {
        return [effectT(ctx, "effect.snapshotOpen.fileOpened", { path: opened.openedPath })]
      }
      if (opened.detail !== "not_found") {
        return [effectT(ctx, "effect.snapshotOpen.fileFailed", { path })]
      }
    }

    const doc = await loadSnapshotDocument(store, path, {
      includeCliBridge: ctx.searchIncludeCliBridgeSnapshots === true || store === "bridge",
      scope: ctx.transferScope
    })
    if (doc === null) {
      if (store === "bridge" && /^bridge\/(chrome|brave|firefox)\//.test(path)) {
        return [effectT(ctx, "effect.snapshotOpen.otherBrowser", { path })]
      }
      return [effectT(ctx, "effect.snapshotOpen.notFound", { store, path })]
    }
    const fileName =
      snapshotMarkdownFileName(doc.path) ?? snapshotMarkdownFileName(path)
    if (fileName === null) {
      return [effectT(ctx, "effect.snapshotOpen.rejected", { path })]
    }
    const staged = await snapshotFileStageOnCli(
      resolved.peer,
      fileName,
      encodeUtf8(doc.markdown),
      {
        scope: ctx.transferScope,
        stored: doc.store === "internal" ? { kind: "snapshot", fileName: doc.fileName } : undefined
      }
    )
    if (staged.ok === false) {
      return [openFailed(ctx, doc.path, staged.detail)]
    }
    const opened = await snapshotFileOpenOnCli(resolved.peer, "internal", fileName)
    if (opened.ok === false) {
      return [effectT(ctx, "effect.snapshotOpen.fileFailed", { path: doc.path })]
    }
    return [effectT(ctx, "effect.snapshotOpen.fileOpened", { path: opened.openedPath })]
  } catch (error) {
    const locale = ctx.uiLocale ?? getRunLocale()
    if (isTransferCancelledError(error)) {
      return [tCommon("common.transfer.cancelled", locale)]
    }
    return [openFailed(ctx, path, errorMessageOf(error))]
  }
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
  if (mode === "file") {
    return await applySnapshotOpenFile(ctx, store, path)
  }
  const doc = await loadSnapshotDocument(store, path, {
    includeCliBridge: ctx.searchIncludeCliBridgeSnapshots === true || store === "bridge",
      scope: ctx.transferScope
  })
  if (doc === null) {
    if (store === "bridge" && /^bridge\/(chrome|brave|firefox)\//.test(path)) {
      return [effectT(ctx, "effect.snapshotOpen.otherBrowser", { path })]
    }
    return [effectT(ctx, "effect.snapshotOpen.notFound", { store, path })]
  }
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
