import { holdCapture, readHeldCaptureChunk, releaseHeldCapture } from "./snapshot-capture-hold.ts"
import type { SnapshotRuleSelection } from "./snapshot-rule-types.ts"
import { bmxtSnapshotSelectorCandidatesInPage } from "./snapshot-selector-candidates-in-page.ts"
import { SNAPSHOT_WATCH_CAPTURE_MAX_BYTES } from "./snapshot-spec.gen.ts"
import {
  bmxtSnapshotWatchProbeInPage
} from "./snapshot-watch-in-page.ts"
import {
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotCaptureChunkMessage,
  isSnapshotCaptureReleaseMessage,
  isSnapshotWatchArmMessage,
  isSnapshotWatchArmRule,
  isSnapshotWatchCandidatesMessage,
  isSnapshotWatchDisarmMessage,
  isSnapshotWatchProbeMessage
} from "./snapshot-watch-message.ts"
import {
  SNAPSHOT_WATCH_MUTATION_DEBOUNCE_MS,
  SNAPSHOT_WATCH_SCROLL_SETTLE_MS,
  snapshotWatchTextFingerprint
} from "./snapshot-watch-scroll.ts"
import {
  applySnapshotWatchTitleMark,
  stripSnapshotWatchTitleMark
} from "./snapshot-watch-title-mark.ts"
import { snapshotWatchUrlsEqual } from "./snapshot-watch-url.ts"

const WATCH_GUARD = "__BMXT_SNAPSHOT_WATCH__"

type WatchState = {
  url: string
  rule?: SnapshotRuleSelection
  ruleHash?: string
  ruleMissing: boolean
  originalTitle: string
  lastFingerprint: string
  settleTimer: number | null
  mutationTimer: number | null
  titleObserver: MutationObserver | null
  mutationObserver: MutationObserver | null
  onScroll: () => void
}

type GuardRoot = typeof globalThis & {
  [WATCH_GUARD]?: WatchState | null
}

function currentState(): WatchState | null {
  return (globalThis as GuardRoot)[WATCH_GUARD] ?? null
}

function setState(state: WatchState | null): void {
  ;(globalThis as GuardRoot)[WATCH_GUARD] = state
}

function applyTitle(): void {
  const stripped = stripSnapshotWatchTitleMark(document.title ?? "")
  const next = applySnapshotWatchTitleMark(stripped, currentState()?.ruleMissing === true)
  if (document.title !== next) {
    document.title = next
  }
}

function restoreTitle(originalTitle: string): void {
  const restored = stripSnapshotWatchTitleMark(originalTitle)
  if (document.title !== restored) {
    document.title = restored
  }
}

function clearTimers(state: WatchState): void {
  if (state.settleTimer !== null) {
    window.clearTimeout(state.settleTimer)
    state.settleTimer = null
  }
  if (state.mutationTimer !== null) {
    window.clearTimeout(state.mutationTimer)
    state.mutationTimer = null
  }
}

function sendScan(state: WatchState): void {
  if (!snapshotWatchUrlsEqual(location.href, state.url)) {
    disarmSnapshotWatchContent()
    return
  }
  const facts = bmxtSnapshotWatchProbeInPage(SNAPSHOT_WATCH_CAPTURE_MAX_BYTES, state.rule)
  if (!facts.probeOk) {
    return
  }
  const missing = facts.ruleMissing === true
  const missingChanged = missing !== state.ruleMissing
  if (missingChanged) {
    state.ruleMissing = missing
    state.lastFingerprint = ""
    applyTitle()
  }
  const fingerprint = snapshotWatchTextFingerprint(facts.fullText)
  if (!missingChanged && (fingerprint.length === 0 || fingerprint === state.lastFingerprint)) {
    return
  }
  state.lastFingerprint = fingerprint
  void chrome.runtime.sendMessage({
    channel: SNAPSHOT_WATCH_CHANNEL,
    op: "scan",
    url: state.url,
    ...holdCapture(facts),
    ruleHash: state.ruleHash
  })
}

function scheduleScan(state: WatchState, delayMs: number): void {
  if (state.settleTimer !== null) {
    window.clearTimeout(state.settleTimer)
  }
  state.settleTimer = window.setTimeout(() => {
    state.settleTimer = null
    const live = currentState()
    if (!live) {
      return
    }
    sendScan(live)
  }, delayMs)
}

export function disarmSnapshotWatchContent(): void {
  const state = currentState()
  if (!state) {
    return
  }
  clearTimers(state)
  window.removeEventListener("scroll", state.onScroll, true)
  state.titleObserver?.disconnect()
  state.mutationObserver?.disconnect()
  restoreTitle(state.originalTitle)
  setState(null)
}

export function armSnapshotWatchContent(url: string, rule?: SnapshotRuleSelection, ruleHash?: string): void {
  const previous = currentState()
  const originalTitle = previous
    ? previous.originalTitle
    : stripSnapshotWatchTitleMark(document.title ?? "")
  if (previous) {
    clearTimers(previous)
    window.removeEventListener("scroll", previous.onScroll, true)
    previous.titleObserver?.disconnect()
    previous.mutationObserver?.disconnect()
  }
  const state: WatchState = {
    url,
    rule,
    ruleHash,
    ruleMissing: false,
    originalTitle,
    lastFingerprint: "",
    settleTimer: null,
    mutationTimer: null,
    titleObserver: null,
    mutationObserver: null,
    onScroll: () => undefined
  }
  state.onScroll = () => {
    const live = currentState()
    if (!live) {
      return
    }
    scheduleScan(live, SNAPSHOT_WATCH_SCROLL_SETTLE_MS)
  }
  state.titleObserver = new MutationObserver(() => {
    const live = currentState()
    if (live) {
      applyTitle()
    }
  })
  const titleNode = document.querySelector("title") ?? document.head ?? document.documentElement
  state.titleObserver.observe(titleNode, {
    subtree: true,
    childList: true,
    characterData: true
  })
  state.mutationObserver = new MutationObserver(() => {
    const live = currentState()
    if (!live) {
      return
    }
    if (live.mutationTimer !== null) {
      window.clearTimeout(live.mutationTimer)
    }
    live.mutationTimer = window.setTimeout(() => {
      live.mutationTimer = null
      sendScan(live)
    }, SNAPSHOT_WATCH_MUTATION_DEBOUNCE_MS)
  })
  if (document.body) {
    state.mutationObserver.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true
    })
  }
  window.addEventListener("scroll", state.onScroll, true)
  setState(state)
  applyTitle()
  sendScan(state)
}

export function handleSnapshotWatchContentMessage(
  raw: unknown,
  sendResponse: (response?: unknown) => void
): boolean {
  if (isSnapshotWatchCandidatesMessage(raw)) {
    try {
      sendResponse(bmxtSnapshotSelectorCandidatesInPage())
    } catch {
      sendResponse(null)
    }
    return true
  }
  if (isSnapshotWatchProbeMessage(raw)) {
    const maxBytes = Math.min(Math.max(1, Math.floor(raw.maxBytes)), SNAPSHOT_WATCH_CAPTURE_MAX_BYTES)
    sendResponse(holdCapture(bmxtSnapshotWatchProbeInPage(maxBytes, raw.rule)))
    return true
  }
  if (isSnapshotCaptureChunkMessage(raw)) {
    sendResponse(readHeldCaptureChunk(raw.id, raw.offset))
    return true
  }
  if (isSnapshotCaptureReleaseMessage(raw)) {
    releaseHeldCapture(raw.id)
    sendResponse({ ok: true })
    return true
  }
  if (isSnapshotWatchArmMessage(raw)) {
    if (snapshotWatchUrlsEqual(location.href, raw.url)) {
      armSnapshotWatchContent(raw.url, raw.rule, raw.ruleHash)
    }
    sendResponse({ ok: true })
    return true
  }
  if (isSnapshotWatchDisarmMessage(raw)) {
    disarmSnapshotWatchContent()
    sendResponse({ ok: true })
    return true
  }
  return false
}

export function helloSnapshotWatchContent(attempt = 0): void {
  void chrome.runtime.sendMessage(
    {
      channel: SNAPSHOT_WATCH_CHANNEL,
      op: "hello",
      url: location.href
    },
    (response: unknown) => {
      if (chrome.runtime.lastError) {
        if (attempt < 4) {
          window.setTimeout(() => {
            helloSnapshotWatchContent(attempt + 1)
          }, 250)
        }
        return
      }
      if (!response || typeof response !== "object") {
        return
      }
      const armed = response as { armed?: unknown; url?: unknown; rule?: unknown; ruleHash?: unknown }
      if (
        armed.armed === true &&
        typeof armed.url === "string" &&
        isSnapshotWatchArmRule(armed.rule, armed.ruleHash)
      ) {
        armSnapshotWatchContent(
          armed.url,
          armed.rule as SnapshotRuleSelection | undefined,
          armed.ruleHash as string | undefined
        )
      }
    }
  )
}
