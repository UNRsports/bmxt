import {
  WATCH_TRANSFER_SCOPE,
  throwIfTransferCancelled,
  type TransferScope
} from "../file-transfer/transfer-scope.ts"
import { clipUtf8, exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { ensurePageContentScript } from "../page-scripting/ensure-content-script"
import {
  isPromptOpen,
  recheckPromptPresence,
  subscribePromptPresence
} from "../prompt-link/prompt-link-background.ts"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url"
import { buildSnapshotWatchFileName } from "./snapshot-watch-filename.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"
import {
  appendSnapshotWatchCacheFile,
  clearSnapshotWatchCacheFiles,
  listSnapshotWatchCacheTexts,
  readSnapshotWatchCacheText
} from "./snapshot-watch-cache.ts"
import { isSnapshotsInternalStoreWritable } from "./snapshot-internal-store.ts"
import { findSnapshotRule, resolveSnapshotRuleForUrl } from "./snapshot-rule-store.ts"
import {
  snapshotRuleSelectionOf,
  type SnapshotRuleSelection,
  type SnapshotRuleStamp
} from "./snapshot-rule-types.ts"
import {
  SNAPSHOT_CAPTURE_DEFAULT,
  SNAPSHOT_CAPTURE_RULE,
  SNAPSHOT_WATCH_CAPTURE_MAX_BYTES,
  SNAPSHOT_WATCH_MERGE_CACHE_MAX_BYTES,
  SNAPSHOT_WATCH_URL_MAX_BYTES
} from "./snapshot-spec.gen.ts"
import { resumableSnapshotWatchBody } from "./snapshot-watch-markdown.ts"
import {
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotWatchHelloRequest,
  isSnapshotWatchScanRequest,
  type SnapshotWatchArmMessage,
  type SnapshotWatchDisarmMessage
} from "./snapshot-watch-message.ts"
import { probeSnapshotWatchTab, pullSnapshotCapture } from "./snapshot-watch-probe.ts"
import { mergeSnapshotWatchArchive } from "./snapshot-watch-merge.ts"
import {
  loadStoredSnapshotWatchMarkdown,
  saveSnapshotWatchDocument
} from "./snapshot-watch-save.ts"
import { snapshotWatchFingerprintDigest, snapshotWatchTextFingerprint } from "./snapshot-watch-scroll.ts"
import {
  findSnapshotWatchEntry,
  isSnapshotWatchEntryActive,
  isSnapshotWatchStoreWritable,
  loadSnapshotWatchStore,
  removeSnapshotWatchEntry,
  saveSnapshotWatchStore,
  upsertSnapshotWatchEntry
} from "./snapshot-watch-store.ts"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"
import { normalizeSnapshotWatchUrl, snapshotWatchUrlsEqual } from "./snapshot-watch-url.ts"
import type { SnapshotWatchEntry } from "./snapshot-watch-types.ts"
import { MAX_SNAPSHOT_WATCH_ENTRIES } from "../extension-storage/keys"

/*
 * EN: BMXt runs only while a prompt window is open. Closing it pauses every watch: pages stop
 *     observing, titles are restored and nothing is saved. Registrations stay in storage and
 *     resume when a prompt opens again (todo §48).
 * JA: BMXt はプロンプト窓が開いている間だけ動く。閉じると全監視を休止し、ページの監視停止 ·
 *     タイトル復元を行い、何も保存しない。登録は残し、窓を開き直すと再開する（todo §48）。
 */
let runtimeRegistered = false
let presenceChain: Promise<void> = Promise.resolve()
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

/** EN: Arm message for an entry. Null when the entry's rule is gone or changed. */
async function armMessageFor(entry: SnapshotWatchEntry): Promise<SnapshotWatchArmMessage | null> {
  const message: SnapshotWatchArmMessage = {
    channel: SNAPSHOT_WATCH_CHANNEL,
    op: "arm",
    url: entry.url
  }
  if (!entry.rule) {
    return message
  }
  const item = await findSnapshotRule(entry.rule.id)
  if (!item || item.hash !== entry.rule.hash) {
    return null
  }
  message.rule = snapshotRuleSelectionOf(item.rule)
  message.ruleHash = item.hash
  return message
}

async function armTab(tabId: number, entry: SnapshotWatchEntry): Promise<void> {
  if (!(await isPromptOpen())) {
    return
  }
  const message = await armMessageFor(entry)
  if (!message) {
    await stopSnapshotWatch({ url: entry.url })
    return
  }
  await ensurePageContentScript(tabId)
  if (!(await isPromptOpen())) {
    return
  }
  await sendTabMessage(tabId, message)
}

async function armMatchingTabs(entry: SnapshotWatchEntry): Promise<void> {
  const tabs = await chrome.tabs.query({})
  for (const tab of tabs) {
    if (tab.id === undefined || !snapshotWatchUrlsEqual(tab.url, entry.url)) {
      continue
    }
    await armTab(tab.id, entry)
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

async function mergeCapturesForUrl(
  url: string,
  capture: string,
  previous: string,
  current: string,
  rule?: SnapshotRuleStamp
): Promise<string[]> {
  const captures = await listSnapshotWatchCacheTexts(url, capture, rule, SNAPSHOT_WATCH_MERGE_CACHE_MAX_BYTES)
  if (captures.length === 0 && previous.length > 0 && previous !== current) {
    captures.push(previous)
  }
  if (current.length > 0 && captures[captures.length - 1] !== current) {
    captures.push(current)
  }
  return captures
}

type CacheAppend = { fileName: string; mirrorWriteFailed: boolean; mirrorFailureReason?: string }

async function appendCacheQuietly(input: {
  url: string
  capturedAt: string
  text: string
  capture: string
  rule?: SnapshotRuleStamp
  scope: TransferScope
}): Promise<CacheAppend> {
  try {
    return await appendSnapshotWatchCacheFile(input)
  } catch (error) {
    /* the merged file is already saved; the cache is disposable */
    return {
      fileName: "",
      mirrorWriteFailed: true,
      mirrorFailureReason: error instanceof Error ? error.message : String(error)
    }
  }
}

/** EN: Merged text of a watch, read from its snapshot file. Null when it must not be rewritten. */
async function archiveOf(entry: SnapshotWatchEntry): Promise<string | null> {
  const stored = await loadStoredSnapshotWatchMarkdown(entry.fileName)
  if (stored === null) {
    return ""
  }
  return resumableSnapshotWatchBody(stored, entry.url, entry.capture, entry.rule)
}

async function previousCaptureOf(entry: SnapshotWatchEntry): Promise<string> {
  try {
    return await readSnapshotWatchCacheText(entry.lastCacheFileName)
  } catch {
    return ""
  }
}

async function persistCapture(
  entry: SnapshotWatchEntry,
  text: string,
  facts: SnapshotWatchPageFacts,
  scope: TransferScope
): Promise<SnapshotWatchEntry> {
  if (entry.capped || !isSnapshotWatchEntryActive(entry)) {
    return entry
  }
  const fingerprint = await snapshotWatchFingerprintDigest(snapshotWatchTextFingerprint(text))
  if (fingerprint.length === 0 || fingerprint === entry.lastFingerprint) {
    return entry
  }
  const archive = await archiveOf(entry)
  if (archive === null) {
    return entry
  }
  const previous = await previousCaptureOf(entry)
  const capturedAt = new Date().toISOString()
  const captures = await mergeCapturesForUrl(entry.url, entry.capture, previous, text, entry.rule)
  const bodyText = await mergeSnapshotWatchArchive({
    archive,
    previous,
    current: text,
    captures
  })
  const title = stripSnapshotWatchTitleMark(facts.title || entry.title)
  const next: SnapshotWatchEntry = {
    ...entry,
    title,
    lastFingerprint: fingerprint,
    updatedAt: capturedAt
  }
  if (!(await isPromptOpen())) {
    return entry
  }
  throwIfTransferCancelled(scope)
  const saved = await saveSnapshotWatchDocument({
    fileName: next.fileName,
    title: next.title,
    url: next.url,
    bodyText,
    capture: next.capture,
    rule: next.rule,
    scope
  })
  if (saved.ok === false) {
    if (saved.reason === "capped") {
      const capped: SnapshotWatchEntry = { ...entry, capped: true }
      await saveSnapshotWatchStore(upsertSnapshotWatchEntry(await loadSnapshotWatchStore(), capped))
      return capped
    }
    return entry
  }
  const cache = await appendCacheQuietly({
    url: entry.url,
    capturedAt,
    text,
    capture: entry.capture,
    rule: entry.rule,
    scope
  })
  next.lastCacheFileName = cache.fileName
  const store = await loadSnapshotWatchStore()
  await saveSnapshotWatchStore(upsertSnapshotWatchEntry(store, next))
  return next
}

async function applyScan(
  urlRaw: string,
  facts: SnapshotWatchPageFacts,
  ruleHash: string | undefined,
  scope: TransferScope
): Promise<void> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return
  }
  const text = clipUtf8(facts.fullText, SNAPSHOT_WATCH_CAPTURE_MAX_BYTES)
  await enqueueUrlWrite(url, async () => {
    if (!(await isPromptOpen())) {
      return
    }
    const store = await loadSnapshotWatchStore()
    const entry = findSnapshotWatchEntry(store, url)
    if (!entry) {
      return
    }
    if (entry.rule?.hash !== ruleHash) {
      return
    }
    if (!entry.rule) {
      await persistCapture(entry, text, facts, scope)
      return
    }
    const missing = facts.ruleMissing === true
    const next: SnapshotWatchEntry = { ...entry, ruleMissing: missing }
    if (missing !== (entry.ruleMissing === true)) {
      await saveSnapshotWatchStore(upsertSnapshotWatchEntry(store, next))
    }
    if (missing) {
      return
    }
    await persistCapture(next, text, facts, scope)
  })
}

export async function startSnapshotWatchForTab(
  tabId: number,
  ruleId?: string,
  scope: TransferScope = WATCH_TRANSFER_SCOPE
): Promise<
  | { ok: true; url: string; fileName: string; mirrorWriteFailed: boolean; mirrorFailureReason?: string }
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
  if (exceedsUtf8Bytes(url, SNAPSHOT_WATCH_URL_MAX_BYTES)) {
    return { ok: false, reason: "not_scriptable" }
  }
  if (!(await isSnapshotWatchStoreWritable()) || !(await isSnapshotsInternalStoreWritable())) {
    return { ok: false, reason: "unknown_store_version" }
  }
  let capture: string = SNAPSHOT_CAPTURE_DEFAULT
  let rule: SnapshotRuleStamp | undefined
  let selection: SnapshotRuleSelection | undefined
  if (ruleId !== undefined) {
    const resolved = await resolveSnapshotRuleForUrl(ruleId, url)
    if (resolved.ok === false) {
      return { ok: false, reason: `rule_${resolved.reason}` }
    }
    capture = SNAPSHOT_CAPTURE_RULE
    rule = { id: resolved.item.rule.id, hash: resolved.item.hash }
    selection = snapshotRuleSelectionOf(resolved.item.rule)
  }
  const store = await loadSnapshotWatchStore()
  const existing = findSnapshotWatchEntry(store, url)
  if (!existing && store.entries.length >= MAX_SNAPSHOT_WATCH_ENTRIES) {
    return { ok: false, reason: "limit" }
  }
  const replacePaused = existing !== undefined && !isSnapshotWatchEntryActive(existing)
  if (existing && !replacePaused && existing.capture !== capture) {
    return { ok: false, reason: "other_capture" }
  }
  if (
    existing &&
    !replacePaused &&
    (existing.rule?.id !== rule?.id || existing.rule?.hash !== rule?.hash)
  ) {
    return { ok: false, reason: "other_capture" }
  }
  const fileName = replacePaused
    ? buildSnapshotWatchFileName(url, capture)
    : (existing?.fileName ?? buildSnapshotWatchFileName(url, capture))
  let archive = ""
  if (existing && !replacePaused) {
    const stored = await archiveOf(existing)
    if (stored === null) {
      return { ok: false, reason: "unreadable_archive" }
    }
    archive = stored
  } else {
    const stored = await loadStoredSnapshotWatchMarkdown(fileName)
    if (stored !== null) {
      const resumed = resumableSnapshotWatchBody(stored, url, capture, rule)
      if (resumed === null) {
        return { ok: false, reason: "unreadable_archive" }
      }
      archive = resumed
    }
  }
  const facts = await probeSnapshotWatchTab(tabId, selection, scope)
  if (!facts || !facts.probeOk) {
    return { ok: false, reason: "probe_failed" }
  }
  if (rule && facts.ruleMissing !== false) {
    return { ok: false, reason: "rule_missing" }
  }
  const text = clipUtf8(facts.fullText, SNAPSHOT_WATCH_CAPTURE_MAX_BYTES)
  if (text.trim().length === 0) {
    return { ok: false, reason: "empty_body" }
  }
  const title = stripSnapshotWatchTitleMark(facts.title || tab.title || "")
  let bodyText = text
  if (existing && !replacePaused) {
    const previous = await previousCaptureOf(existing)
    const captures = await mergeCapturesForUrl(url, capture, previous, text, rule)
    bodyText = await mergeSnapshotWatchArchive({
      archive,
      previous,
      current: text,
      captures
    })
  } else if (archive.length > 0) {
    bodyText = await mergeSnapshotWatchArchive({
      archive,
      previous: "",
      current: text,
      captures: [archive, text]
    })
  }
  const capturedAt = new Date().toISOString()
  const entry: SnapshotWatchEntry = {
    url,
    fileName,
    title,
    capture,
    lastCacheFileName: "",
    lastFingerprint: await snapshotWatchFingerprintDigest(snapshotWatchTextFingerprint(text)),
    updatedAt: capturedAt,
    capped: false
  }
  if (rule) {
    entry.rule = rule
    entry.ruleMissing = false
  }
  throwIfTransferCancelled(scope)
  const saved = await saveSnapshotWatchDocument({
    fileName,
    title,
    url,
    bodyText,
    capture,
    rule,
    scope
  })
  if (saved.ok === false) {
    return { ok: false, reason: saved.reason }
  }
  const cache = await appendCacheQuietly({
    url,
    capturedAt,
    text,
    capture,
    rule,
    scope
  })
  entry.lastCacheFileName = cache.fileName
  await saveSnapshotWatchStore(upsertSnapshotWatchEntry(await loadSnapshotWatchStore(), entry))
  await armMatchingTabs(entry)
  return {
    ok: true,
    url,
    fileName,
    mirrorWriteFailed: saved.mirrorWriteFailed || cache.mirrorWriteFailed,
    mirrorFailureReason: saved.mirrorFailureReason ?? cache.mirrorFailureReason
  }
}

export async function stopSnapshotWatch(options: {
  tabId?: number
  url?: string
  scope?: TransferScope
}): Promise<{ ok: true; url: string } | { ok: false; reason: string }> {
  if (!(await isSnapshotWatchStoreWritable())) {
    return { ok: false, reason: "unknown_store_version" }
  }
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
  if (!findSnapshotWatchEntry(store, url)) {
    return { ok: false, reason: "not_watching" }
  }
  await saveSnapshotWatchStore(removeSnapshotWatchEntry(store, url))
  try {
    await clearSnapshotWatchCacheFiles(url, options.scope)
  } catch {
    /* an unknown cache store version stays untouched */
  }
  await disarmUrl(url)
  return { ok: true, url }
}

/** EN: Stop every watch that uses this rule. Returns the stopped URLs. */
export async function stopSnapshotWatchesForRule(ruleId: string): Promise<string[]> {
  const store = await loadSnapshotWatchStore()
  const stopped: string[] = []
  for (const entry of store.entries) {
    if (entry.rule?.id !== ruleId) {
      continue
    }
    const result = await stopSnapshotWatch({ url: entry.url })
    if (result.ok) {
      stopped.push(result.url)
    }
  }
  return stopped
}

export async function listSnapshotWatchEntries(): Promise<SnapshotWatchEntry[]> {
  const store = await loadSnapshotWatchStore()
  return store.entries
}

export async function rearmSnapshotWatchTabs(): Promise<void> {
  if (!(await isPromptOpen())) {
    return
  }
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
    if (!entry || !isSnapshotWatchEntryActive(entry)) {
      continue
    }
    await armTab(tab.id, entry)
  }
}

/** EN: Stop observing in pages. Registrations and saved snapshots are kept. */
async function pauseSnapshotWatchTabs(): Promise<void> {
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
    if (!url || !findSnapshotWatchEntry(store, url)) {
      continue
    }
    await sendTabMessage(tab.id, { channel: SNAPSHOT_WATCH_CHANNEL, op: "disarm" })
  }
}

/** EN: Apply open/close in order so a quick reopen ends armed. */
function followPromptPresence(open: boolean): void {
  presenceChain = presenceChain
    .then(async () => {
      if (open) {
        await rearmSnapshotWatchTabs()
        return
      }
      await pauseSnapshotWatchTabs()
    })
    .catch((error: unknown) => {
      console.warn("[bmxt-snapshot-watch] could not follow the prompt window:", error)
    })
}

async function onTabUpdated(tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo, tab: chrome.tabs.Tab): Promise<void> {
  if (changeInfo.url === undefined && changeInfo.status !== "complete") {
    return
  }
  if (!(await isPromptOpen())) {
    return
  }
  const store = await loadSnapshotWatchStore()
  const url = normalizeSnapshotWatchUrl(tab.url)
  const entry = url ? findSnapshotWatchEntry(store, url) : undefined
  if (entry && isSnapshotWatchEntryActive(entry)) {
    await armTab(tabId, entry)
    return
  }
  await sendTabMessage(tabId, { channel: SNAPSHOT_WATCH_CHANNEL, op: "disarm" })
}

/** EN: Probe the watched tab now and merge the capture. Used by `snapshot -scan`. */
export async function captureSnapshotWatchNow(
  tabId: number,
  scope: TransferScope = WATCH_TRANSFER_SCOPE
): Promise<boolean> {
  if (!(await isPromptOpen())) {
    return false
  }
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(tabId)
  } catch {
    return false
  }
  const url = normalizeSnapshotWatchUrl(tab.url)
  if (!url) {
    return false
  }
  const store = await loadSnapshotWatchStore()
  const entry = findSnapshotWatchEntry(store, url)
  if (!entry || !isSnapshotWatchEntryActive(entry)) {
    return false
  }
  let selection: SnapshotRuleSelection | undefined
  if (entry.rule) {
    const item = await findSnapshotRule(entry.rule.id)
    if (item === null) {
      return false
    }
    selection = snapshotRuleSelectionOf(item.rule)
  }
  const facts = await probeSnapshotWatchTab(tabId, selection, scope)
  if (!facts || !facts.probeOk) {
    return false
  }
  await applyScan(url, facts, entry.rule?.hash, scope)
  return true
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
        if (!url || tabId === undefined || !(await isPromptOpen())) {
          sendResponse({ armed: false })
          return
        }
        const store = await loadSnapshotWatchStore()
        const entry = findSnapshotWatchEntry(store, url)
        if (!entry || !isSnapshotWatchEntryActive(entry)) {
          sendResponse({ armed: false })
          return
        }
        const message = await armMessageFor(entry)
        if (!message) {
          await stopSnapshotWatch({ url: entry.url })
          sendResponse({ armed: false })
          return
        }
        if (!(await isPromptOpen())) {
          sendResponse({ armed: false })
          return
        }
        sendResponse({ armed: true, url: entry.url, rule: message.rule, ruleHash: message.ruleHash })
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
      void (async () => {
        if (!(await isPromptOpen())) {
          await sendTabMessage(tabId, { channel: SNAPSHOT_WATCH_CHANNEL, op: "disarm" })
          return
        }
        const captured = await pullSnapshotCapture(tabId, raw)
        if (captured.ok === false) {
          console.warn("[bmxt-snapshot-watch] could not read the capture:", captured.reason)
          return
        }
        await applyScan(raw.url, captured.facts, raw.ruleHash, WATCH_TRANSFER_SCOPE)
      })().catch((error: unknown) => {
        console.warn("[bmxt-snapshot-watch] capture failed:", error)
      })
      return false
    }
    return false
  })

  chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    void onTabUpdated(tabId, changeInfo, tab)
  })

  subscribePromptPresence(followPromptPresence)
  recheckPromptPresence()
}
