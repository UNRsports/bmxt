import { snapshotWatchMountedCaptureText } from "./snapshot-watch-capture.ts"
import {
  bmxtSnapshotWatchExtractInPage,
  bmxtSnapshotWatchProbeInPage
} from "./snapshot-watch-in-page.ts"
import {
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotWatchArmMessage,
  isSnapshotWatchDisarmMessage,
  isSnapshotWatchProbeMessage
} from "./snapshot-watch-message.ts"
import {
  SNAPSHOT_WATCH_MUTATION_DEBOUNCE_MS,
  SNAPSHOT_WATCH_SCROLL_SETTLE_MS,
  snapshotWatchScrollMovedEnough,
  snapshotWatchTextFingerprint
} from "./snapshot-watch-scroll.ts"
import {
  applySnapshotWatchTitleMark,
  stripSnapshotWatchTitleMark,
  type SnapshotWatchCaptureMode
} from "./snapshot-watch-title-mark.ts"
import { snapshotWatchUrlsEqual } from "./snapshot-watch-url.ts"

const WATCH_GUARD = "__BMXT_SNAPSHOT_WATCH__"

type WatchState = {
  url: string
  mode: SnapshotWatchCaptureMode
  originalTitle: string
  lastScrollTop: number
  lastClientHeight: number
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

function applyTitle(mode: SnapshotWatchCaptureMode): void {
  const stripped = stripSnapshotWatchTitleMark(document.title ?? "")
  const next = applySnapshotWatchTitleMark(stripped, mode)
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
  const extracted = bmxtSnapshotWatchExtractInPage(state.mode, 1_500_000)
  const fingerprint = snapshotWatchTextFingerprint(extracted.text)
  if (fingerprint.length === 0 || fingerprint === state.lastFingerprint) {
    return
  }
  state.lastFingerprint = fingerprint
  state.lastScrollTop = extracted.facts.scrollTop
  state.lastClientHeight = extracted.facts.clientHeight
  const text = extracted.text.length > 1_500_000 ? extracted.text.slice(0, 1_500_000) : extracted.text
  void chrome.runtime.sendMessage({
    channel: SNAPSHOT_WATCH_CHANNEL,
    op: "scan",
    url: state.url,
    mode: state.mode,
    text,
    facts: extracted.facts
  })
}

function scheduleScan(state: WatchState, delayMs: number, requireScroll: boolean): void {
  if (state.settleTimer !== null) {
    window.clearTimeout(state.settleTimer)
  }
  state.settleTimer = window.setTimeout(() => {
    state.settleTimer = null
    const live = currentState()
    if (!live) {
      return
    }
    if (requireScroll && live.mode === "viewport-stitch") {
      const probe = bmxtSnapshotWatchProbeInPage(1_500_000)
      if (!snapshotWatchScrollMovedEnough(live.lastScrollTop, probe.scrollTop, live.lastClientHeight)) {
        const fingerprint = snapshotWatchTextFingerprint(snapshotWatchMountedCaptureText(probe))
        if (fingerprint === live.lastFingerprint) {
          return
        }
      }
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

export function armSnapshotWatchContent(url: string, mode: SnapshotWatchCaptureMode): void {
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
    mode,
    originalTitle,
    lastScrollTop: window.scrollY,
    lastClientHeight: window.innerHeight,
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
    scheduleScan(live, SNAPSHOT_WATCH_SCROLL_SETTLE_MS, true)
  }
  state.titleObserver = new MutationObserver(() => {
    const live = currentState()
    if (live) {
      applyTitle(live.mode)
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
  const probe = bmxtSnapshotWatchProbeInPage(1_500_000)
  if (probe.probeOk) {
    state.lastScrollTop = probe.scrollTop
    state.lastClientHeight = probe.clientHeight
  }
  setState(state)
  applyTitle(mode)
  sendScan(state)
}

export function handleSnapshotWatchContentMessage(
  raw: unknown,
  sendResponse: (response?: unknown) => void
): boolean {
  if (isSnapshotWatchProbeMessage(raw)) {
    const maxBytes = Math.min(Math.max(1, Math.floor(raw.maxBytes)), 1_500_000)
    sendResponse(bmxtSnapshotWatchProbeInPage(maxBytes))
    return true
  }
  if (isSnapshotWatchArmMessage(raw)) {
    if (snapshotWatchUrlsEqual(location.href, raw.url)) {
      armSnapshotWatchContent(raw.url, raw.mode)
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
      const armed = response as { armed?: unknown; url?: unknown; mode?: unknown }
      if (armed.armed === true && typeof armed.url === "string" && (armed.mode === "full-document" || armed.mode === "viewport-stitch")) {
        armSnapshotWatchContent(armed.url, armed.mode)
      }
    }
  )
}
