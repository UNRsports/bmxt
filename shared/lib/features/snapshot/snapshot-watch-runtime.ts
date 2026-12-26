import { MAX_PAGE_TEXT_BYTES } from "../search/limits"
import { canScriptHttpHostPages } from "../extension-permissions/http-host-access"
import { ensurePageContentScript } from "../page-scripting/ensure-content-script"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url"
import { classifySnapshotWatchCapture } from "./snapshot-watch-classify.ts"
import { buildSnapshotWatchFileName } from "./snapshot-watch-filename.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"
import { snapshotWatchMountedCaptureText } from "./snapshot-watch-capture.ts"
import {
  appendSnapshotWatchFragmentFile,
  listSnapshotWatchFragmentSlices
} from "./snapshot-watch-fragments.ts"
import {
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotWatchHelloRequest,
  isSnapshotWatchScanRequest,
  type SnapshotWatchArmMessage,
  type SnapshotWatchDisarmMessage
} from "./snapshot-watch-message.ts"
import {
  remirrorSnapshotWatchFile,
  saveSnapshotWatchDocument
} from "./snapshot-watch-save.ts"
import {
  collapseSnapshotWatchDuplicateBlocks,
  compactSnapshotWatchText,
  snapshotWatchLinesDisappeared,
  stitchSnapshotWatchText
} from "./snapshot-watch-stitch.ts"
import { snapshotWatchTextFingerprint } from "./snapshot-watch-scroll.ts"
import {
  findSnapshotWatchEntry,
  loadSnapshotWatchStore,
  removeSnapshotWatchEntry,
  saveSnapshotWatchStore,
  upsertSnapshotWatchEntry
} from "./snapshot-watch-store.ts"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"
import type { SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import { normalizeSnapshotWatchUrl, snapshotWatchUrlsEqual } from "./snapshot-watch-url.ts"
import type { SnapshotWatchEntry } from "./snapshot-watch-types.ts"
import { MAX_SNAPSHOT_WATCH_ENTRIES } from "../extension-storage/keys"

const SCAN_TEXT_MAX = 1_500_000

let runtimeRegistered = false
const writeChain = new Map<string, Promise<void>>()

function enqueueUrlWrite(url: string, task: () => Promise<void>): Promise<void> {
  const previous = writeChain.get(url) ?? Promise.resolve()
  const next = previous.then(task, task)
  writeChain.set(
    url,
    next.then(
      () => undefined,
      () => undefined
    )
  )
  return next
}

async function sendTabMessage(tabId: number, message: SnapshotWatchArmMessage | SnapshotWatchDisarmMessage): Promise<void> {
  try {
    await chrome.tabs.sendMessage(tabId, message)
  } catch {
    /* tab may have no CS yet */
  }
}

async function probeTab(tabId: number): Promise<SnapshotWatchPageFacts | null> {
  const ready = await ensurePageContentScript(tabId)
  if (ready) {
    try {
      const response = await chrome.tabs.sendMessage(tabId, {
        channel: SNAPSHOT_WATCH_CHANNEL,
        op: "probe",
        maxBytes: Math.min(MAX_PAGE_TEXT_BYTES, 1_500_000)
      })
      if (response && typeof response === "object" && (response as SnapshotWatchPageFacts).probeOk === true) {
        return response as SnapshotWatchPageFacts
      }
    } catch {
      return null
    }
  }
  return null
}

async function armMatchingTabs(url: string, mode: SnapshotWatchCaptureMode): Promise<void> {
  const tabs = await chrome.tabs.query({})
  for (const tab of tabs) {
    if (tab.id === undefined || !snapshotWatchUrlsEqual(tab.url, url)) {
      continue
    }
    await ensurePageContentScript(tab.id)
    await sendTabMessage(tab.id, {
      channel: SNAPSHOT_WATCH_CHANNEL,
      op: "arm",
      url,
      mode
    })
  }
}

async function disarmUrl(url: string): Promise<void> {
  const tabs = await chrome.tabs.query({})
  for (const tab of tabs) {
    if (tab.id === undefined) {
      continue
    }
    if (snapshotWatchUrlsEqual(tab.url, url) || tab.url === url) {
      await sendTabMessage(tab.id, { channel: SNAPSHOT_WATCH_CHANNEL, op: "disarm" })
    }
  }
}

async function mergeWatchArchive(url: string, archiveText: string, latestText: string): Promise<string> {
  let bodyText = collapseSnapshotWatchDuplicateBlocks(archiveText)
  const cached = await listSnapshotWatchFragmentSlices(url)
  for (const fragment of cached) {
    const fragmentCompact = compactSnapshotWatchText(fragment.text)
    if (fragmentCompact.length === 0) {
      continue
    }
    if (compactSnapshotWatchText(bodyText).includes(fragmentCompact)) {
      continue
    }
    bodyText = stitchSnapshotWatchText(bodyText, fragment.text)
  }
  if (latestText.trim().length > 0) {
    bodyText = stitchSnapshotWatchText(bodyText, latestText)
  }
  return collapseSnapshotWatchDuplicateBlocks(bodyText)
}

async function persistCapture(entry: SnapshotWatchEntry, text: string, facts: SnapshotWatchPageFacts): Promise<SnapshotWatchEntry> {
  if (entry.capped) {
    return entry
  }
  const fingerprint = snapshotWatchTextFingerprint(text)
  if (fingerprint.length === 0 || fingerprint === entry.lastFingerprint) {
    const healed = collapseSnapshotWatchDuplicateBlocks(entry.bodyText)
    const same: SnapshotWatchEntry = {
      ...entry,
      bodyText: healed,
      lastFullText: facts.fullText
    }
    if (healed !== entry.bodyText) {
      await saveSnapshotWatchDocument({
        fileName: same.fileName,
        title: same.title,
        url: same.url,
        capture: same.capture,
        bodyText: same.bodyText
      })
    }
    await saveSnapshotWatchStore(upsertSnapshotWatchEntry(await loadSnapshotWatchStore(), same))
    return same
  }
  const capturedAt = new Date().toISOString()
  await appendSnapshotWatchFragmentFile({
    url: entry.url,
    capturedAt,
    scrollTop: facts.scrollTop,
    text
  })
  const bodyText = await mergeWatchArchive(entry.url, entry.bodyText, text)
  const fragments = [
    ...entry.fragments,
    {
      capturedAt,
      text,
      scrollTop: facts.scrollTop
    }
  ]
  const title = stripSnapshotWatchTitleMark(facts.title || entry.title)
  const next: SnapshotWatchEntry = {
    ...entry,
    title,
    bodyText,
    lastFullText: facts.fullText,
    lastFingerprint: fingerprint,
    updatedAt: capturedAt,
    fragments
  }
  const saved = await saveSnapshotWatchDocument({
    fileName: next.fileName,
    title: next.title,
    url: next.url,
    capture: next.capture,
    bodyText: next.bodyText
  })
  if (saved.ok === false) {
    if (saved.reason === "capped") {
      const capped: SnapshotWatchEntry = { ...entry, capped: true, lastFullText: facts.fullText }
      await saveSnapshotWatchStore(upsertSnapshotWatchEntry(await loadSnapshotWatchStore(), capped))
      return capped
    }
    return entry
  }
  const store = await loadSnapshotWatchStore()
  await saveSnapshotWatchStore(upsertSnapshotWatchEntry(store, next))
  return next
}

async function applyScan(tabId: number, urlRaw: string, textRaw: string, facts: SnapshotWatchPageFacts): Promise<void> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return
  }
  const mounted = snapshotWatchMountedCaptureText(facts)
  const chosen = mounted.trim().length > 0 ? mounted : textRaw
  const text = chosen.length > SCAN_TEXT_MAX ? chosen.slice(0, SCAN_TEXT_MAX) : chosen
  await enqueueUrlWrite(url, async () => {
    const store = await loadSnapshotWatchStore()
    const entry = findSnapshotWatchEntry(store, url)
    if (!entry) {
      return
    }
    const disappeared = snapshotWatchLinesDisappeared(entry.lastFullText, facts.fullText)
    const freshMode = await classifySnapshotWatchCapture({ facts })
    const fullConfirmCount =
      entry.capture === "viewport-stitch" && freshMode === "full-document" && disappeared === false
        ? entry.fullConfirmCount + 1
        : 0
    const mode = await classifySnapshotWatchCapture({
      facts,
      previousMode: entry.capture,
      linesDisappeared: disappeared,
      restoreFullReady: fullConfirmCount >= 2
    })
    let next: SnapshotWatchEntry = { ...entry, fullConfirmCount }
    if (mode !== entry.capture) {
      next = { ...next, capture: mode, fullConfirmCount: 0 }
      await saveSnapshotWatchStore(upsertSnapshotWatchEntry(store, next))
      await armMatchingTabs(url, mode)
    }
    await persistCapture(next, text, facts)
    void tabId
  })
}

export async function startSnapshotWatchForTab(tabId: number): Promise<
  | {
      ok: true
      url: string
      capture: SnapshotWatchCaptureMode
      fileName: string
      mirrorWriteFailed: boolean
      mirrorError: string | null
    }
  | { ok: false; reason: string }
> {
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(tabId)
  } catch {
    return { ok: false, reason: "no_tab" }
  }
  const url = normalizeSnapshotWatchUrl(tab.url)
  if (!url || !isScriptablePageUrl(tab.url)) {
    return { ok: false, reason: "not_scriptable" }
  }
  const store = await loadSnapshotWatchStore()
  const existing = findSnapshotWatchEntry(store, url)
  if (!existing && store.entries.length >= MAX_SNAPSHOT_WATCH_ENTRIES) {
    return { ok: false, reason: "limit" }
  }
  // EN: Firefox Origin Controls can drop https access after reload/reinstall.
  //     Probe then fails for every tab; report the missing grant instead of probe_failed.
  // JA: Firefox の Origin Controls は再読み込み／入れ直し後に https 許可を外すことがある。
  //     その場合 probe は必ず失敗するので、probe_failed ではなく許可不足として返す。
  if (!(await canScriptHttpHostPages())) {
    return { ok: false, reason: "host_denied" }
  }
  const facts = await probeTab(tabId)
  if (!facts || !facts.probeOk) {
    return { ok: false, reason: "probe_failed" }
  }
  const capture = await classifySnapshotWatchCapture({ facts })
  const text = snapshotWatchMountedCaptureText(facts)
  if (text.trim().length === 0) {
    return { ok: false, reason: "empty_body" }
  }
  const fileName = existing?.fileName ?? buildSnapshotWatchFileName(url)
  const title = stripSnapshotWatchTitleMark(facts.title || tab.title || "")
  const capturedAt = new Date().toISOString()
  await appendSnapshotWatchFragmentFile({
    url,
    capturedAt,
    scrollTop: facts.scrollTop,
    text
  })
  const bodyText = existing
    ? await mergeWatchArchive(url, existing.bodyText, text)
    : text
  const entry: SnapshotWatchEntry = {
    url,
    fileName,
    title,
    capture,
    bodyText,
    lastFullText: facts.fullText,
    lastFingerprint: snapshotWatchTextFingerprint(text),
    updatedAt: capturedAt,
    fragments: [
      ...(existing?.fragments ?? []),
      { capturedAt, text, scrollTop: facts.scrollTop }
    ],
    fullConfirmCount: 0,
    capped: false
  }
  const saved = await saveSnapshotWatchDocument({
    fileName,
    title,
    url,
    capture,
    bodyText
  })
  if (saved.ok === false) {
    return { ok: false, reason: saved.reason }
  }
  await saveSnapshotWatchStore(upsertSnapshotWatchEntry(await loadSnapshotWatchStore(), entry))
  await armMatchingTabs(url, capture)
  return {
    ok: true,
    url,
    capture,
    fileName,
    mirrorWriteFailed: saved.mirrorWriteFailed,
    mirrorError: saved.mirrorError
  }
}

export async function stopSnapshotWatch(options: {
  tabId?: number
  url?: string
}): Promise<{ ok: true; url: string } | { ok: false; reason: string }> {
  let url = options.url ? normalizeSnapshotWatchUrl(options.url) : null
  if (!url && options.tabId !== undefined) {
    try {
      const tab = await chrome.tabs.get(options.tabId)
      url = normalizeSnapshotWatchUrl(tab.url)
    } catch {
      return { ok: false, reason: "no_tab" }
    }
  }
  if (!url) {
    return { ok: false, reason: "bad_url" }
  }
  const store = await loadSnapshotWatchStore()
  const entry = findSnapshotWatchEntry(store, url)
  if (!entry) {
    return { ok: false, reason: "not_watching" }
  }
  await remirrorSnapshotWatchFile(entry.fileName)
  await saveSnapshotWatchStore(removeSnapshotWatchEntry(store, url))
  await disarmUrl(url)
  return { ok: true, url }
}

export async function listSnapshotWatchEntries(): Promise<SnapshotWatchEntry[]> {
  const store = await loadSnapshotWatchStore()
  return store.entries
}

export async function rearmSnapshotWatchTabs(): Promise<void> {
  const store = await loadSnapshotWatchStore()
  if (store.entries.length === 0) {
    return
  }
  const tabs = await chrome.tabs.query({})
  for (const tab of tabs) {
    if (tab.id === undefined) {
      continue
    }
    const url = normalizeSnapshotWatchUrl(tab.url)
    if (!url) {
      continue
    }
    const entry = findSnapshotWatchEntry(store, url)
    if (!entry) {
      continue
    }
    await ensurePageContentScript(tab.id)
    await sendTabMessage(tab.id, {
      channel: SNAPSHOT_WATCH_CHANNEL,
      op: "arm",
      url,
      mode: entry.capture
    })
  }
}

async function onTabUpdated(tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab): Promise<void> {
  if (changeInfo.url === undefined && changeInfo.status !== "complete") {
    return
  }
  const store = await loadSnapshotWatchStore()
  const url = normalizeSnapshotWatchUrl(tab.url)
  const entry = url ? findSnapshotWatchEntry(store, url) : undefined
  if (entry) {
    await ensurePageContentScript(tabId)
    await sendTabMessage(tabId, {
      channel: SNAPSHOT_WATCH_CHANNEL,
      op: "arm",
      url: entry.url,
      mode: entry.capture
    })
    return
  }
  await sendTabMessage(tabId, { channel: SNAPSHOT_WATCH_CHANNEL, op: "disarm" })
}

export function registerSnapshotWatchRuntime(): void {
  if (runtimeRegistered) {
    return
  }
  runtimeRegistered = true

  chrome.runtime.onMessage.addListener((raw, sender, sendResponse) => {
    if (isSnapshotWatchHelloRequest(raw)) {
      const tabId = sender.tab?.id
      void (async () => {
        const url = normalizeSnapshotWatchUrl(raw.url)
        if (!url || tabId === undefined) {
          sendResponse({ armed: false })
          return
        }
        const store = await loadSnapshotWatchStore()
        const entry = findSnapshotWatchEntry(store, url)
        if (!entry) {
          sendResponse({ armed: false })
          return
        }
        sendResponse({ armed: true, url: entry.url, mode: entry.capture })
      })()
      return true
    }
    if (isSnapshotWatchScanRequest(raw)) {
      const tabId = sender.tab?.id
      if (tabId === undefined) {
        return false
      }
      const senderUrl = sender.tab?.url ?? raw.url
      if (!snapshotWatchUrlsEqual(senderUrl, raw.url)) {
        return false
      }
      void applyScan(tabId, raw.url, raw.text, raw.facts)
      return false
    }
    return false
  })

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    void onTabUpdated(tabId, changeInfo, tab)
  })

  void rearmSnapshotWatchTabs()
}
