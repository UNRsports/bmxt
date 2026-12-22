import { clipUtf8, toWellFormedText } from "../../../format/utf8-text.ts"
import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { findBookmarksByUrl, sanitizeBookmarkParentId } from "../../../bookmark/folders"
import { effectT } from "../effect-i18n"
import { parseHttpUrlForEffect } from "../shared"

type E = Extract<HostEffect, { kind: "bookmark_folder_add" }>

const MAX_TITLE_BYTES = 1536
const MAX_ENTRIES = 200

type Entry = { url: string; title: string }

/**
 * EN: Decode `url\\ttitle` lines (empty title allowed). Rejects empty / oversized payloads.
 * JA: `url\\ttitle` 行を復号（title 空可）。空／過大 payload は拒否。
 */
function parseEntries(raw: string): Entry[] | null {
  const lines = raw.split("\n").map((l) => l.trimEnd())
  const out: Entry[] = []
  for (const line of lines) {
    if (line.trim().length === 0) {
      continue
    }
    const tab = line.indexOf("\t")
    const urlPart = tab >= 0 ? line.slice(0, tab) : line
    const titlePart = tab >= 0 ? line.slice(tab + 1) : ""
    const url = parseHttpUrlForEffect(urlPart)
    if (!url) {
      return null
    }
    out.push({ url, title: clipUtf8(toWellFormedText(titlePart.trim()), MAX_TITLE_BYTES) })
    if (out.length > MAX_ENTRIES) {
      return null
    }
  }
  return out.length > 0 ? out : null
}

export async function applyBookmarkFolderAddEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  const folderTitle = clipUtf8(toWellFormedText(e.folder_title.trim()), MAX_TITLE_BYTES)
  if (folderTitle.length === 0) {
    return [effectT(ctx, "effect.bookmarkFolderAdd.rejectedTitle")]
  }
  const entries = parseEntries(e.entries)
  if (entries === null) {
    return [effectT(ctx, "effect.bookmarkFolderAdd.rejectedEntries")]
  }
  const dupMode = e.dup_mode.trim().toLowerCase()
  if (dupMode !== "" && dupMode !== "force" && dupMode !== "skip") {
    return [effectT(ctx, "effect.bookmarkFolderAdd.rejectedDupMode", { mode: e.dup_mode })]
  }
  const parentRaw = e.folder_parent_id.trim()
  const folderParent =
    parentRaw.length === 0 ? undefined : sanitizeBookmarkParentId(parentRaw)
  if (parentRaw.length > 0 && folderParent === null) {
    return [
      effectT(ctx, "effect.bookmarkFolderAdd.rejectedParent", { parentId: parentRaw })
    ]
  }

  let parentId: string
  try {
    const createdFolder = await chrome.bookmarks.create({
      title: folderTitle,
      ...(folderParent !== undefined ? { parentId: folderParent } : {})
    })
    parentId = createdFolder.id
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return [effectT(ctx, "effect.bookmarkFolderAdd.folderFailed", { message })]
  }

  const lines: string[] = [
    effectT(ctx, "effect.bookmarkFolderAdd.folderOk", {
      id: parentId,
      title: folderTitle
    })
  ]
  let createdCount = 0
  let skippedCount = 0
  for (const entry of entries) {
    if (dupMode !== "force") {
      const existing = await findBookmarksByUrl(entry.url)
      if (existing.length > 0) {
        if (dupMode === "skip") {
          skippedCount += 1
          continue
        }
        lines.push(
          effectT(ctx, "effect.bookmarkCreate.dupExists", {
            id: existing[0]!.bookmarkId,
            url: entry.url,
            title: existing[0]!.title.length > 0 ? existing[0]!.title : entry.url
          })
        )
        return lines
      }
    }
    try {
      await chrome.bookmarks.create({
        parentId,
        url: entry.url,
        title: entry.title.length > 0 ? entry.title : entry.url
      })
      createdCount += 1
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      lines.push(effectT(ctx, "effect.bookmarkFolderAdd.itemFailed", { message }))
      return lines
    }
  }
  lines.push(
    effectT(ctx, "effect.bookmarkFolderAdd.done", {
      created: String(createdCount),
      skipped: String(skippedCount),
      folder: folderTitle
    })
  )
  return lines
}
