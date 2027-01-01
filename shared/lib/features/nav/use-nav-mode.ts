import { clipUtf8 } from "../format/utf8-text.ts"
import { liveFieldValue } from "../side-picker/interaction/live-field-value.ts"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type RefObject
} from "react"
import type { PaneFocusTarget } from "../side-picker/panel/pane-focus-nav"
import { useWindowKeydownCapture } from "../side-picker/hooks/use-window-keydown-capture"
import { tNav } from "../setting/i18n/ns/nav"
import { securityGuidanceText } from "../security/index.ts"
import type { UiLocale } from "../setting/locale"
import { setNavOverlayLabelsForRun } from "./nav-overlay-labels"
import { NAV_ARROW_STEP_PX } from "./nav-config"
import { attachNavKeyHold } from "./nav-key-hold"
import type { NavInjectTextSelPhase } from "./nav-overlay-inject-fn"
import type { NavControlResult } from "./nav-tab-bridge"
import {
  forgetNavLearnedTarget,
  listNavLearnedKeysForOrigin,
  recordNavLearnedTarget
} from "./nav-learned-targets"
import { resolveActiveTargetTabId, type NavMenuInput, type NavPoint } from "./nav-tab-bridge"
import { localNavTabDriver } from "./nav-tab-driver-local"
import {
  createRemoteNavTabDriver,
  NAV_COMMIT_OUTCOME_UNKNOWN_REASON,
  NAV_REMOTE_UNSUPPORTED_REASON,
  type NavRemoteTarget,
  type NavTabDriver
} from "./nav-tab-driver"
import { createDefaultRemoteNavTransport } from "./nav-remote-transport"
import { IDEMPOTENCY_BUSY_DETAIL } from "../sync/bus/idempotency-cache.ts"

export type NavPositionsByTab = Record<number, NavPoint>

export type NavEnterTypingDetail = {
  multiline: boolean
  initialValue: string
}

export const NAV_ENTER_TYPING_EVENT = "bmxt-nav-enter-typing"
export const NAV_EXIT_TYPING_EVENT = "bmxt-nav-exit-typing"

export type UseNavModeOptions = {
  armed: boolean
  active: boolean
  setActive: (v: boolean) => void
  isFocusedPane: boolean
  paneFocus: PaneFocusTarget
  positionsRef: React.MutableRefObject<NavPositionsByTab>
  getTypingBuffer: () => string
  /** EN: When set, Alt-hold commit uses this instead of `getTypingBuffer` (e.g. English from Translator). */
  resolveTypingCommitText?: () => Promise<string>
  /** EN: `translate -on` assist — suspend nav Ctrl menu while BMXt focus is outside nav. */
  translateAssistActive?: boolean
  uiLocale: UiLocale
  /**
   * EN: Optional preferred tab for overlay inject; falls back to active-window target.
   * JA: オーバーレイ注入の優先タブ（省略時は通常の対象タブ解決）。
   */
  hostTabId?: number | null
  /**
   * EN: When set, Enter assembles `nav -click --path …` instead of overlay click direct.
   * JA: 設定時、Enter は overlay 直クリックではなく `nav -click --path …` を組み立てる。
   */
  submitConstructedLine?: (line: string) => void
  /**
   * EN: When set, drive a Family peer's tab over BMXT-WIRE/2 instead of a local tab.
   * JA: 設定時、ローカルタブではなく Family ピアのタブを BMXT-WIRE/2 で操作する。
   */
  remoteTarget?: NavRemoteTarget | null
}

function isRemoteDisconnectReason(reason: string): boolean {
  return (
    reason === "disconnected" ||
    reason === "timeout" ||
    reason === "not_connected" ||
    reason.startsWith("not_connected:")
  )
}

function overlayErrorLabel(
  reason: string | undefined,
  locale: UiLocale,
  remoteDeviceId: string | null = null
): string {
  if (!reason) {
    return tNav("nav.overlay.error.generic", locale)
  }
  const securityLine = securityGuidanceText(reason, remoteDeviceId ?? "?", locale)
  if (securityLine !== null) {
    return securityLine
  }
  if (reason === "remote_nav_disabled") {
    return tNav("nav.overlay.error.remoteDisabled", locale)
  }
  if (reason === NAV_REMOTE_UNSUPPORTED_REASON) {
    return tNav("nav.overlay.error.remoteUnsupported", locale)
  }
  if (reason === NAV_COMMIT_OUTCOME_UNKNOWN_REASON) {
    return tNav("nav.overlay.error.commitOutcomeUnknown", locale)
  }
  if (reason === IDEMPOTENCY_BUSY_DETAIL) {
    return tNav("nav.overlay.error.remoteBusy", locale)
  }
  if (isRemoteDisconnectReason(reason)) {
    return tNav("nav.overlay.error.remoteDisconnected", locale)
  }
  if (reason === "permission-denied") {
    return tNav("nav.overlay.error.permissionDenied", locale)
  }
  if (reason === "not-scriptable") {
    return tNav("nav.overlay.error.notScriptable", locale)
  }
  if (reason === "no-result" || reason === "no-sw-response") {
    return tNav("nav.overlay.error.injectNoResult", locale)
  }
  if (reason.startsWith("inject-failed:") || reason.startsWith("sw-message-failed:")) {
    return reason
  }
  return reason
}

function arrowDelta(key: string): { dx: number; dy: number } | null {
  switch (key) {
    case "ArrowLeft":
      return { dx: -1, dy: 0 }
    case "ArrowRight":
      return { dx: 1, dy: 0 }
    case "ArrowUp":
      return { dx: 0, dy: -1 }
    case "ArrowDown":
      return { dx: 0, dy: 1 }
    default:
      return null
  }
}

function arrowMoveDelta(key: string, freeMove: boolean): { dx: number; dy: number } | null {
  const step = freeMove ? NAV_ARROW_STEP_PX : 1
  switch (key) {
    case "ArrowLeft":
      return { dx: -step, dy: 0 }
    case "ArrowRight":
      return { dx: step, dy: 0 }
    case "ArrowUp":
      return { dx: 0, dy: -step }
    case "ArrowDown":
      return { dx: 0, dy: step }
    default:
      return null
  }
}

function dispatchEnterTyping(detail: NavEnterTypingDetail): void {
  window.dispatchEvent(new CustomEvent<NavEnterTypingDetail>(NAV_ENTER_TYPING_EVENT, { detail }))
}

function dispatchExitTyping(): void {
  window.dispatchEvent(new Event(NAV_EXIT_TYPING_EVENT))
}

type NavInjectStateRefs = {
  menuOpenRef: React.MutableRefObject<boolean>
  textSelPhaseRef: React.MutableRefObject<NavInjectTextSelPhase | null>
  menuSuspendedRef: React.MutableRefObject<boolean>
}

type NavUiSetters = {
  setMenuOpen: (v: boolean) => void
  setTextSelPhase: (v: NavInjectTextSelPhase | null) => void
}

function injectTextSelPhase(
  phase: NavInjectTextSelPhase | undefined
): NavInjectTextSelPhase | null {
  if (phase === undefined || phase === "idle") {
    return null
  }
  return phase
}

function isTextSelPickingPhase(phase: NavInjectTextSelPhase | null): boolean {
  return phase === "start" || phase === "end"
}

function isTextSelPickingRef(refs: NavInjectStateRefs): boolean {
  return isTextSelPickingPhase(refs.textSelPhaseRef.current)
}

function isTextSelDoneRef(refs: NavInjectStateRefs): boolean {
  return refs.textSelPhaseRef.current === "done"
}

function setNavUiState(
  refs: NavInjectStateRefs,
  setters: NavUiSetters,
  patch: { menuOpen?: boolean; textSelPhase?: NavInjectTextSelPhase | null }
): void {
  if (patch.menuOpen !== undefined) {
    if (!patch.menuOpen) {
      refs.menuSuspendedRef.current = false
    }
    refs.menuOpenRef.current = patch.menuOpen
    setters.setMenuOpen(patch.menuOpen)
  }
  if (patch.textSelPhase !== undefined) {
    refs.textSelPhaseRef.current = patch.textSelPhase
    setters.setTextSelPhase(patch.textSelPhase)
  }
}

function resetNavUiState(refs: NavInjectStateRefs, setters: NavUiSetters): void {
  refs.menuSuspendedRef.current = false
  setNavUiState(refs, setters, { menuOpen: false, textSelPhase: null })
}

function writeTextToSystemClipboard(text: string): void {
  void navigator.clipboard.writeText(text).catch(() => {
    try {
      const ta = document.createElement("textarea")
      ta.value = text
      ta.style.position = "fixed"
      ta.style.left = "-9999px"
      document.body.appendChild(ta)
      ta.focus()
      ta.select()
      document.execCommand("copy")
      ta.remove()
    } catch {
      /* clipboard unavailable */
    }
  })
}

function applyNavInjectState(
  res: NavControlResult,
  setters: NavUiSetters,
  refs: NavInjectStateRefs
): void {
  if (!res.ok) {
    return
  }
  const patch: { menuOpen?: boolean; textSelPhase?: NavInjectTextSelPhase | null } = {}
  if (res.menuOpen !== undefined) {
    patch.menuOpen = res.menuOpen
  }
  if (res.textSelPhase !== undefined) {
    patch.textSelPhase = injectTextSelPhase(res.textSelPhase)
  }
  if (patch.menuOpen !== undefined || patch.textSelPhase !== undefined) {
    setNavUiState(refs, setters, patch)
  }
  if (res.navCopiedText) {
    writeTextToSystemClipboard(res.navCopiedText)
  }
}

function keyToMenuInput(key: string): NavMenuInput | null {
  switch (key) {
    case "ArrowUp":
      return "up"
    case "ArrowDown":
      return "down"
    case "ArrowLeft":
      return "left"
    case "ArrowRight":
      return "right"
    default:
      return null
  }
}

export function useNavMode({
  armed,
  active,
  setActive,
  isFocusedPane,
  paneFocus,
  positionsRef,
  getTypingBuffer,
  resolveTypingCommitText,
  translateAssistActive = false,
  uiLocale,
  hostTabId = null,
  submitConstructedLine,
  remoteTarget = null
}: UseNavModeOptions): {
  currentTabTitle: string | null
  overlayError: string | null
  activateError: string | null
  typingMode: boolean
  typingMultiline: boolean
  menuOpen: boolean
  textSelPhase: NavInjectTextSelPhase | null
  jumpMode: boolean
  jumpQuery: string
  /** EN: Committed `/` pattern (browse-like); empty when no active filter. */
  jumpFilter: string
  targetLabel: string | null
  jumpMatchCount: number
  jumpInputRef: RefObject<HTMLInputElement | null>
  onJumpQueryChange: (value: string) => void
  onJumpInputKeyDown: (e: ReactKeyboardEvent<HTMLInputElement>) => void
  toggleActive: () => void
  teardownAll: () => Promise<void>
  navKeyboardEnabled: boolean
  navTypingMode: boolean
  textSelPicking: boolean
} {
  const [currentTabTitle, setCurrentTabTitle] = useState<string | null>(null)
  const [overlayError, setOverlayError] = useState<string | null>(null)
  const [jumpMode, setJumpMode] = useState(false)
  const [jumpQuery, setJumpQuery] = useState("")
  const [jumpFilter, setJumpFilter] = useState("")
  const [targetLabel, setTargetLabel] = useState<string | null>(null)
  const [jumpMatchCount, setJumpMatchCount] = useState(0)
  const [activateError, setActivateError] = useState<string | null>(null)
  const jumpInputRef = useRef<HTMLInputElement | null>(null)

  useEffect(() => {
    setNavOverlayLabelsForRun(uiLocale)
  }, [uiLocale])

  const uiLocaleRef = useRef(uiLocale)
  uiLocaleRef.current = uiLocale
  const remoteDeviceId = remoteTarget?.deviceId ?? null
  const remoteDeviceIdRef = useRef(remoteDeviceId)
  remoteDeviceIdRef.current = remoteDeviceId
  const remoteTabId = remoteTarget?.tabId ?? null
  const driver = useMemo<NavTabDriver>(() => {
    if (remoteDeviceId === null) {
      return localNavTabDriver
    }
    return createRemoteNavTabDriver(
      remoteDeviceId,
      createDefaultRemoteNavTransport(() => uiLocaleRef.current)
    )
  }, [remoteDeviceId])
  useEffect(() => {
    return () => driver.dispose()
  }, [driver])
  const driverRef = useRef<NavTabDriver>(driver)
  driverRef.current = driver
  const remoteTabIdRef = useRef<number | null>(remoteTabId)
  remoteTabIdRef.current = remoteTabId
  const [typingMode, setTypingMode] = useState(false)
  const [typingMultiline, setTypingMultiline] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)
  const [textSelPhase, setTextSelPhase] = useState<NavInjectTextSelPhase | null>(null)
  const activeRef = useRef(active)
  const armedRef = useRef(armed)
  const typingModeRef = useRef(typingMode)
  const typingMultilineRef = useRef(typingMultiline)
  const jumpModeRef = useRef(false)
  const jumpQueryRef = useRef("")
  const jumpFilterRef = useRef("")
  const pageOriginRef = useRef("")
  const menuOpenRef = useRef(false)
  const menuSuspendedRef = useRef(false)
  const textSelPhaseRef = useRef<NavInjectTextSelPhase | null>(null)
  const getTypingBufferRef = useRef(getTypingBuffer)
  const resolveTypingCommitTextRef = useRef(resolveTypingCommitText)
  const lastOverlayTabRef = useRef<number | null>(null)
  const useCenterOnNextShowRef = useRef(true)

  const navUiRefs: NavInjectStateRefs = { menuOpenRef, textSelPhaseRef, menuSuspendedRef }
  const navUiSetters: NavUiSetters = { setMenuOpen, setTextSelPhase }

  activeRef.current = active
  armedRef.current = armed
  typingModeRef.current = typingMode
  typingMultilineRef.current = typingMultiline
  jumpModeRef.current = jumpMode
  jumpQueryRef.current = jumpQuery
  jumpFilterRef.current = jumpFilter
  getTypingBufferRef.current = getTypingBuffer
  resolveTypingCommitTextRef.current = resolveTypingCommitText

  const textSelPicking = isTextSelPickingPhase(textSelPhase)

  /** EN: Cursor ON — control focus is the nav detail bar (prompt only while typing). */
  const navDetailBarFocused = isFocusedPane && paneFocus === "detailBar"

  const navKeyboardEnabled =
    armed &&
    active &&
    navDetailBarFocused &&
    !typingMode &&
    !menuOpen &&
    !textSelPicking

  const navTypingMode =
    armed && active && isFocusedPane && paneFocus === "terminal" && typingMode

  const clearJumpCompose = useCallback(() => {
    jumpModeRef.current = false
    jumpQueryRef.current = ""
    setJumpMode(false)
    setJumpQuery("")
    const jumpEl = jumpInputRef.current
    if (jumpEl && document.activeElement === jumpEl) {
      jumpEl.blur()
    }
  }, [])

  const clearJumpFilter = useCallback(() => {
    jumpFilterRef.current = ""
    setJumpFilter("")
    setJumpMatchCount(0)
  }, [])

  const clearJumpMode = useCallback(() => {
    clearJumpCompose()
    clearJumpFilter()
  }, [clearJumpCompose, clearJumpFilter])

  const exitTypingMode = useCallback((tabId: number | null) => {
    const wasTyping = typingModeRef.current
    setTypingMode(false)
    setTypingMultiline(false)
    if (tabId !== null) {
      void driverRef.current.clearTyping(tabId)
    }
    if (wasTyping) {
      dispatchExitTyping()
    }
  }, [])

  const applyTargetFromResult = useCallback((res: NavControlResult) => {
    if (!res.ok) {
      return
    }
    if (typeof res.targetLabel === "string") {
      setTargetLabel(res.targetLabel.length > 0 ? res.targetLabel : null)
    }
    if (typeof res.pageOrigin === "string" && res.pageOrigin.length > 0) {
      pageOriginRef.current = res.pageOrigin
    }
    if (typeof res.jumpMatchCount === "number") {
      setJumpMatchCount(res.jumpMatchCount)
    }
  }, [])

  const rememberActivation = useCallback(async (res: NavControlResult) => {
    if (!res.ok) {
      return
    }
    if (res.activateError) {
      setActivateError(res.activateError)
      if (res.activatedKey && pageOriginRef.current) {
        await forgetNavLearnedTarget(pageOriginRef.current, res.activatedKey)
      }
      return
    }
    setActivateError(null)
    const kind = res.activatedKind
    const key = res.activatedKey
    const origin = typeof res.pageOrigin === "string" ? res.pageOrigin : pageOriginRef.current
    if (!kind || !key || !origin || kind === "inert" || kind === "editable") {
      return
    }
    await recordNavLearnedTarget(origin, kind, key)
  }, [])

  const runJumpQuery = useCallback(
    async (query: string, cycleDelta = 0, preview = false) => {
      const tabId = lastOverlayTabRef.current
      if (tabId === null) {
        return
      }
      const origin = pageOriginRef.current
      const learned = origin.length > 0 ? await listNavLearnedKeysForOrigin(origin) : []
      const res = await driverRef.current.jumpQuery(tabId, query, learned, cycleDelta, preview)
      applyNavInjectState(res, navUiSetters, navUiRefs)
      applyTargetFromResult(res)
      if (res.ok && res.jumpMatchCount === 0 && query.trim().length > 0 && !preview) {
        for (const key of learned) {
          if (key.toLowerCase().includes(query.trim().toLowerCase())) {
            await forgetNavLearnedTarget(origin, key)
          }
        }
      }
    },
    [applyTargetFromResult]
  )

  const cycleJumpMatches = useCallback(
    (delta: number) => {
      const filter = jumpFilterRef.current
      if (filter.trim().length === 0) {
        return
      }
      void runJumpQuery(filter, delta, false)
    },
    [runJumpQuery]
  )

  const savePosition = useCallback(
    (tabId: number, point: NavPoint) => {
      if (driverRef.current.kind === "remote") {
        return
      }
      positionsRef.current = { ...positionsRef.current, [tabId]: point }
    },
    [positionsRef]
  )

  /** EN: Coalesce Shift+arrow free-moves while a prior inject is in flight (key-repeat). */
  const freeMoveInFlightRef = useRef(false)
  const freeMovePendingRef = useRef<{ tabId: number; dx: number; dy: number } | null>(null)
  /** EN: Free-move happened — resync spatial at pointer when Shift is released. */
  const freeMoveDirtyRef = useRef(false)
  const freeMoveNeedsResyncRef = useRef(false)

  const syncOverlayForTab = useCallback(
    async (
      tabId: number | undefined,
      show: boolean,
      useCenter: boolean
    ): Promise<string | undefined> => {
      const prev = lastOverlayTabRef.current
      if (prev !== null && prev !== tabId) {
        exitTypingMode(prev)
        resetNavUiState(navUiRefs, navUiSetters)
        await driverRef.current.stop(prev)
      }
      if (!show || tabId === undefined) {
        if (prev !== null) {
          exitTypingMode(prev)
          await driverRef.current.stop(prev)
        }
        lastOverlayTabRef.current = null
        setCurrentTabTitle(null)
        setOverlayError(null)
        setTypingMode(false)
        setTypingMultiline(false)
        resetNavUiState(navUiRefs, navUiSetters)
        return undefined
      }
      const pos = useCenter ? null : (positionsRef.current[tabId] ?? null)
      const res = await driverRef.current.start(tabId, pos, useCenter)
      if (res.ok) {
        savePosition(tabId, { x: res.x, y: res.y })
        setOverlayError(null)
        applyNavInjectState(res, navUiSetters, navUiRefs)
        applyTargetFromResult(res)
      } else {
        const reason = "reason" in res ? res.reason : undefined
        setOverlayError(overlayErrorLabel(reason, uiLocale, remoteDeviceIdRef.current))
        setTargetLabel(null)
      }
      lastOverlayTabRef.current = tabId
      setCurrentTabTitle(await driverRef.current.tabTitle(tabId))
      return res.ok ? undefined : "reason" in res ? res.reason : undefined
    },
    [applyTargetFromResult, exitTypingMode, positionsRef, savePosition, uiLocale]
  )

  const teardownAll = useCallback(async () => {
    freeMoveInFlightRef.current = false
    freeMovePendingRef.current = null
    freeMoveDirtyRef.current = false
    freeMoveNeedsResyncRef.current = false
    const activeDriver = driverRef.current
    const overlayTab = lastOverlayTabRef.current
    const localTabs = new Set<number>()
    if (overlayTab !== null && activeDriver.kind === "local") {
      localTabs.add(overlayTab)
    }
    for (const id of Object.keys(positionsRef.current)) {
      localTabs.add(Number(id))
    }
    exitTypingMode(overlayTab)
    clearJumpMode()
    setTargetLabel(null)
    setActivateError(null)
    pageOriginRef.current = ""
    resetNavUiState(navUiRefs, navUiSetters)
    const stops = [...localTabs].map((id) => localNavTabDriver.stop(id))
    if (overlayTab !== null && activeDriver.kind === "remote") {
      stops.push(activeDriver.stop(overlayTab))
    }
    await Promise.all(stops)
    lastOverlayTabRef.current = null
    setCurrentTabTitle(null)
    setOverlayError(null)
    useCenterOnNextShowRef.current = true
  }, [clearJumpMode, exitTypingMode, positionsRef])

  const hostTabIdRef = useRef(hostTabId)
  hostTabIdRef.current = hostTabId

  const showOverlayOnActiveTab = useCallback(async () => {
    const preferred =
      driverRef.current.kind === "remote" ? remoteTabIdRef.current : hostTabIdRef.current
    const tabId =
      typeof preferred === "number" && Number.isInteger(preferred) && preferred >= 0
        ? preferred
        : await resolveActiveTargetTabId()
    if (tabId === undefined) {
      setOverlayError("no target tab")
      return
    }
    const useCenter = useCenterOnNextShowRef.current
    useCenterOnNextShowRef.current = false
    let reason = await syncOverlayForTab(tabId, true, useCenter)
    // EN: After navigation CS may still be booting — retry briefly so nav stays usable.
    //     Site access Off under chrome://extensions cannot be re-granted via permissions.request
    //     (required host_permissions); the status strip shows site access denied.
    if (reason !== undefined) {
      await new Promise<void>((resolve) => {
        setTimeout(() => resolve(), 200)
      })
      reason = await syncOverlayForTab(tabId, true, false)
      if (reason !== undefined) {
        await new Promise<void>((resolve) => {
          setTimeout(() => resolve(), 450)
        })
        await syncOverlayForTab(tabId, true, false)
      }
    }
  }, [syncOverlayForTab])

  const toggleActive = useCallback(() => {
    if (!armedRef.current || !isFocusedPane) {
      return
    }
    if (paneFocus !== "terminal" && paneFocus !== "detailBar") {
      return
    }
    const next = !activeRef.current
    if (next) {
      useCenterOnNextShowRef.current = true
    } else {
      exitTypingMode(lastOverlayTabRef.current)
      clearJumpMode()
      setTargetLabel(null)
      setActivateError(null)
      resetNavUiState(navUiRefs, navUiSetters)
    }
    setActive(next)
    if (next) {
      void showOverlayOnActiveTab()
    } else {
      void syncOverlayForTab(lastOverlayTabRef.current ?? undefined, false, false)
    }
  }, [
    clearJumpMode,
    exitTypingMode,
    isFocusedPane,
    paneFocus,
    setActive,
    showOverlayOnActiveTab,
    syncOverlayForTab
  ])

  const commitTyping = useCallback(async () => {
    const tabId = lastOverlayTabRef.current
    if (tabId === null || !typingModeRef.current) {
      return
    }
    try {
      const resolve = resolveTypingCommitTextRef.current
      const text = resolve ? await resolve() : getTypingBufferRef.current()
      const res = await driverRef.current.applyTyping(tabId, text)
      if (driverRef.current.kind === "remote" && res.ok !== true) {
        // EN: Keep the buffer so the user can commit again once the peer is back (same key).
        const reason = "reason" in res ? res.reason : undefined
        setOverlayError(
          overlayErrorLabel(reason, uiLocaleRef.current, remoteDeviceIdRef.current)
        )
        return
      }
      setOverlayError(null)
      exitTypingMode(tabId)
    } catch {
      /* EN: e.g. Translator commit failed — stay in typing mode. */
    }
  }, [exitTypingMode])

  const cancelTyping = useCallback(async () => {
    const tabId = lastOverlayTabRef.current
    if (tabId === null || !typingModeRef.current) {
      return
    }
    await driverRef.current.revertTyping(tabId)
    exitTypingMode(tabId)
  }, [exitTypingMode])

  const enterTypingFromClick = useCallback((res: {
    typingMultiline?: boolean
    initialValue?: string
  }) => {
    resetNavUiState(navUiRefs, navUiSetters)
    const multiline = res.typingMultiline === true
    const initialValue = res.initialValue ?? ""
    setTypingMultiline(multiline)
    setTypingMode(true)
    dispatchEnterTyping({ multiline, initialValue })
  }, [])

  const activateJumpSelection = useCallback(() => {
    const tabId = lastOverlayTabRef.current
    if (tabId === null) {
      return
    }
    void (async () => {
      if (submitConstructedLine) {
        const peek = await driverRef.current.peekSelection(tabId)
        if (peek.ok && peek.selectedPath && peek.selectedPath.length > 0) {
          const { buildNavClickCommandLine } = await import(
            "../picker/build-picker-command-line.ts"
          )
          const line = buildNavClickCommandLine(tabId, peek.selectedPath)
          if (line !== null) {
            clearJumpMode()
            submitConstructedLine(line)
            return
          }
        }
      }
      const res = await driverRef.current.click(tabId)
      applyNavInjectState(res, navUiSetters, navUiRefs)
      applyTargetFromResult(res)
      void rememberActivation(res)
      if (res.ok && res.editableFocused) {
        clearJumpMode()
        enterTypingFromClick(res)
      } else if (res.ok && !res.activateError) {
        clearJumpMode()
      }
    })()
  }, [
    applyTargetFromResult,
    clearJumpMode,
    enterTypingFromClick,
    rememberActivation,
    submitConstructedLine
  ])

  const commitJumpFilter = useCallback(() => {
    // EN: Enter can arrive before React commits the last typed character. Read the jump input.
    // JA: Enter は、最後に打った文字の React 反映より先に来ることがある。ジャンプ入力欄を読む。
    const live = clipUtf8(liveFieldValue(jumpInputRef.current, jumpQueryRef.current), 600)
    jumpQueryRef.current = live
    const query = live.trim()
    if (query.length === 0) {
      clearJumpMode()
      void runJumpQuery("", 0, true)
      return
    }
    jumpFilterRef.current = query
    setJumpFilter(query)
    clearJumpCompose()
    void runJumpQuery(query, 0, false)
  }, [clearJumpCompose, clearJumpMode, runJumpQuery])

  const onJumpQueryChange = useCallback(
    (value: string) => {
      const next = clipUtf8(value, 600)
      jumpQueryRef.current = next
      setJumpQuery(next)
      void runJumpQuery(next, 0, true)
    },
    [runJumpQuery]
  )

  const onJumpInputKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLInputElement>) => {
      const native = e.nativeEvent as KeyboardEvent & { isComposing?: boolean }
      if (native.isComposing || e.key === "Process") {
        return
      }
      if (e.key === "Escape") {
        e.preventDefault()
        e.stopPropagation()
        clearJumpMode()
        void runJumpQuery("", 0, true)
        return
      }
      if (e.key === "Enter") {
        e.preventDefault()
        e.stopPropagation()
        commitJumpFilter()
        return
      }
    },
    [clearJumpMode, commitJumpFilter, runJumpQuery]
  )

  useEffect(() => {
    if (!armed || !active) {
      return
    }
    // EN: Keep overlay alive after remount / navigation (restores armed+active state).
    void showOverlayOnActiveTab().then(() => {
      try {
        window.focus()
      } catch {
        /* ignore */
      }
    })
  }, [armed, active, showOverlayOnActiveTab])

  const wasArmedRef = useRef(armed)
  useEffect(() => {
    const wasArmed = wasArmedRef.current
    wasArmedRef.current = armed
    if (!armed) {
      void teardownAll()
      // EN: Clear active only when disarming after armed — not on initial false before first activation.
      if (wasArmed) {
        setActive(false)
      }
      setTypingMode(false)
      setTypingMultiline(false)
      resetNavUiState(navUiRefs, navUiSetters)
    }
  }, [armed, setActive, teardownAll])

  useEffect(() => {
    if (!armed || !active) {
      exitTypingMode(lastOverlayTabRef.current)
      resetNavUiState(navUiRefs, navUiSetters)
      return
    }
    const onActivated = (info: chrome.tabs.OnActivatedInfo) => {
      if (driverRef.current.kind === "remote") {
        return
      }
      useCenterOnNextShowRef.current = false
      exitTypingMode(lastOverlayTabRef.current)
      clearJumpMode()
      setActivateError(null)
      resetNavUiState(navUiRefs, navUiSetters)
      void syncOverlayForTab(info.tabId, true, false)
    }
    chrome.tabs.onActivated.addListener(onActivated)
    return () => chrome.tabs.onActivated.removeListener(onActivated)
  }, [armed, active, clearJumpMode, exitTypingMode, syncOverlayForTab])

  useEffect(() => {
    if (!armed || !active) {
      return
    }
    const onUpdated = (tabId: number, changeInfo: chrome.tabs.OnUpdatedInfo) => {
      if (driverRef.current.kind === "remote") {
        return
      }
      if (changeInfo.status === "complete") {
        const hostId = hostTabIdRef.current
        const overlayTab = lastOverlayTabRef.current
        const matchesHost =
          typeof hostId === "number" && hostId === tabId
        const matchesOverlay = overlayTab === tabId
        if (matchesHost || matchesOverlay) {
          // EN: Same-tab navigation — re-inject so the cursor is immediately usable.
          useCenterOnNextShowRef.current = false
          void syncOverlayForTab(tabId, true, false).then(() => {
            try {
              window.focus()
            } catch {
              /* ignore */
            }
          })
        }
      }
      if (tabId !== lastOverlayTabRef.current) {
        return
      }
      if (changeInfo.title !== undefined || changeInfo.status === "complete") {
        void driverRef.current.tabTitle(tabId).then(setCurrentTabTitle)
      }
    }
    chrome.tabs.onUpdated.addListener(onUpdated)
    return () => chrome.tabs.onUpdated.removeListener(onUpdated)
  }, [armed, active, syncOverlayForTab])

  useEffect(() => {
    return attachNavKeyHold(navTypingMode, {
      onEscapeHold: () => {
        void cancelTyping()
      },
      onAltHold: () => {
        void commitTyping()
      }
    })
  }, [navTypingMode, cancelTyping, commitTyping])

  const applyNavResult = useCallback(
    (res: NavControlResult) => {
      applyNavInjectState(res, navUiSetters, navUiRefs)
      applyTargetFromResult(res)
      if (res.ok && !res.activateError) {
        setActivateError(null)
      }
    },
    [applyTargetFromResult]
  )

  const runResyncSpatialAtCursor = useCallback(
    (tabId: number) => {
      freeMoveDirtyRef.current = false
      freeMoveNeedsResyncRef.current = false
      void driverRef.current.resyncSpatial(tabId).then((res) => {
        if (res.ok) {
          savePosition(tabId, { x: res.x, y: res.y })
        }
        applyNavResult(res)
      })
    },
    [applyNavResult, savePosition]
  )

  const dispatchOverlayMove = useCallback(
    (tabId: number, dx: number, dy: number, freeMove: boolean) => {
      if (!freeMove) {
        freeMoveDirtyRef.current = false
        freeMoveNeedsResyncRef.current = false
        void driverRef.current.move(tabId, dx, dy, false).then((res) => {
          if (res.ok) {
            savePosition(tabId, { x: res.x, y: res.y })
          }
          applyNavResult(res)
        })
        return
      }

      freeMoveDirtyRef.current = true

      if (freeMoveInFlightRef.current) {
        const pending = freeMovePendingRef.current
        if (pending && pending.tabId === tabId) {
          pending.dx += dx
          pending.dy += dy
        } else {
          freeMovePendingRef.current = { tabId, dx, dy }
        }
        return
      }

      freeMoveInFlightRef.current = true
      void driverRef.current.move(tabId, dx, dy, true).then((res) => {
        freeMoveInFlightRef.current = false
        if (res.ok) {
          savePosition(tabId, { x: res.x, y: res.y })
        }
        applyNavResult(res)
        const pending = freeMovePendingRef.current
        if (pending) {
          freeMovePendingRef.current = null
          if (pending.dx !== 0 || pending.dy !== 0) {
            dispatchOverlayMove(pending.tabId, pending.dx, pending.dy, true)
            return
          }
        }
        if (freeMoveNeedsResyncRef.current) {
          runResyncSpatialAtCursor(tabId)
        }
      })
    },
    [applyNavResult, runResyncSpatialAtCursor, savePosition]
  )

  const requestResyncAfterFreeMove = useCallback(
    (tabId: number) => {
      if (!freeMoveDirtyRef.current) {
        return
      }
      if (freeMoveInFlightRef.current || freeMovePendingRef.current !== null) {
        freeMoveNeedsResyncRef.current = true
        return
      }
      runResyncSpatialAtCursor(tabId)
    },
    [runResyncSpatialAtCursor]
  )

  const navProcessFocused =
    isFocusedPane &&
    (paneFocus === "detailBar" || (paneFocus === "terminal" && typingMode))

  useEffect(() => {
    if (!armed || !active) {
      menuSuspendedRef.current = false
      return
    }
    const tabId = lastOverlayTabRef.current
    if (tabId === null) {
      return
    }

    if (
      translateAssistActive &&
      menuOpen &&
      !navProcessFocused &&
      !menuSuspendedRef.current
    ) {
      menuSuspendedRef.current = true
      void driverRef.current.menuInput(tabId, "close").then((res) => {
        applyNavInjectState(res, navUiSetters, navUiRefs)
        if (menuSuspendedRef.current && menuOpenRef.current) {
          setNavUiState(navUiRefs, navUiSetters, { menuOpen: true })
        }
      })
      return
    }

    if (menuSuspendedRef.current && navProcessFocused && menuOpen) {
      menuSuspendedRef.current = false
      void driverRef.current.toggleMenu(tabId).then(applyNavResult)
    }
  }, [
    armed,
    active,
    translateAssistActive,
    navProcessFocused,
    menuOpen,
    applyNavResult
  ])

  const onWindowKeydownCapture = useCallback(
    (e: KeyboardEvent) => {
      if (!armed || !active || !isFocusedPane) {
        return
      }
      const tabId = lastOverlayTabRef.current
      if (tabId === null) {
        return
      }

      if (typingModeRef.current) {
        if (paneFocus !== "terminal") {
          return
        }
        if (e.key === "Escape" || e.key === "Alt") {
          return
        }
        if (e.key === "Enter") {
          const ev = e as KeyboardEvent & { isComposing?: boolean }
          if (ev.isComposing) {
            return
          }
          if (e.shiftKey && typingMultilineRef.current) {
            return
          }
          e.preventDefault()
          e.stopPropagation()
          return
        }
        return
      }

      if (paneFocus !== "detailBar") {
        return
      }

      if (jumpModeRef.current) {
        const jumpEl = jumpInputRef.current
        const jumpFocused = jumpEl != null && document.activeElement === jumpEl
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          clearJumpMode()
          void runJumpQuery("", 0, true)
          return
        }
        if (!jumpFocused) {
          if (e.key !== "Alt" && e.key !== "Control") {
            e.preventDefault()
            e.stopPropagation()
            jumpEl?.focus()
          }
          return
        }
        /* EN: Jump IME input is focused — let composition / printable reach the field. */
        return
      }

      if (jumpFilterRef.current.trim().length > 0) {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          clearJumpMode()
          void runJumpQuery("", 0, true)
          return
        }
        if (e.key === "/") {
          e.preventDefault()
          e.stopPropagation()
          clearJumpMode()
          void runJumpQuery("", 0, true)
          jumpModeRef.current = true
          jumpQueryRef.current = ""
          setJumpMode(true)
          setJumpQuery("")
          setActivateError(null)
          queueMicrotask(() => {
            jumpInputRef.current?.focus()
          })
          return
        }
        if (e.key === "Enter") {
          e.preventDefault()
          e.stopPropagation()
          activateJumpSelection()
          return
        }
        const evFilter = e as KeyboardEvent & { isComposing?: boolean }
        if (!evFilter.isComposing && !e.ctrlKey && !e.metaKey && !e.altKey) {
          if (e.key === "n" && !e.shiftKey) {
            e.preventDefault()
            e.stopPropagation()
            cycleJumpMatches(1)
            return
          }
          if (e.key === "N" && e.shiftKey) {
            e.preventDefault()
            e.stopPropagation()
            cycleJumpMatches(-1)
            return
          }
          const arrow = arrowDelta(e.key)
          if (arrow) {
            e.preventDefault()
            e.stopPropagation()
            const delta =
              arrow.dx > 0 || arrow.dy > 0 ? 1 : arrow.dx < 0 || arrow.dy < 0 ? -1 : 0
            if (delta !== 0) {
              cycleJumpMatches(delta)
            }
            return
          }
        }
      }

      if (isTextSelPickingRef(navUiRefs)) {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          void driverRef.current.textSelCancel(tabId).then(applyNavResult)
          return
        }
        if (e.key === "Control") {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) {
            void driverRef.current.textSelCancel(tabId).then(applyNavResult)
          }
          return
        }
        if (e.key === "Enter") {
          e.preventDefault()
          e.stopPropagation()
          void driverRef.current.textSelMark(tabId).then(applyNavResult)
          return
        }
        const delta = arrowMoveDelta(e.key, e.shiftKey)
        if (delta) {
          e.preventDefault()
          e.stopPropagation()
          dispatchOverlayMove(tabId, delta.dx, delta.dy, e.shiftKey)
        }
        return
      }

      if (isTextSelDoneRef(navUiRefs) && !menuOpenRef.current) {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          void driverRef.current.textSelCancel(tabId).then(applyNavResult)
          return
        }
      }

      if (menuOpenRef.current) {
        if (e.key === "Escape") {
          e.preventDefault()
          e.stopPropagation()
          setNavUiState(navUiRefs, navUiSetters, { menuOpen: false })
          void driverRef.current.menuInput(tabId, "close").then(applyNavResult)
          return
        }
        if (e.key === "Control") {
          e.preventDefault()
          e.stopPropagation()
          if (!e.repeat) {
            setNavUiState(navUiRefs, navUiSetters, { menuOpen: false })
            void driverRef.current.toggleMenu(tabId).then(applyNavResult)
          }
          return
        }
        if (e.key === "Enter") {
          e.preventDefault()
          e.stopPropagation()
          setNavUiState(navUiRefs, navUiSetters, { menuOpen: false })
          void driverRef.current.menuInput(tabId, "activate").then((res) => {
            if (res.ok) {
              applyNavResult(res)
            } else {
              setNavUiState(navUiRefs, navUiSetters, { menuOpen: true })
            }
          })
          return
        }
        const menuInput = keyToMenuInput(e.key)
        if (menuInput) {
          e.preventDefault()
          e.stopPropagation()
          void driverRef.current.menuInput(tabId, menuInput).then(applyNavResult)
          return
        }
        return
      }

      if (e.key === "Control") {
        e.preventDefault()
        e.stopPropagation()
        if (!e.repeat) {
          setNavUiState(navUiRefs, navUiSetters, { menuOpen: true })
          void driverRef.current.toggleMenu(tabId).then((res) => {
            if (res.ok) {
              applyNavResult(res)
            } else {
              setNavUiState(navUiRefs, navUiSetters, { menuOpen: false })
            }
          })
        }
        return
      }

      if (e.key === "Alt") {
        return
      }

      const ev = e as KeyboardEvent & { isComposing?: boolean }
      if (ev.isComposing && e.key !== "Escape") {
        return
      }

      if (e.ctrlKey || e.metaKey) {
        return
      }

      if (e.key === "/") {
        e.preventDefault()
        e.stopPropagation()
        clearJumpFilter()
        jumpModeRef.current = true
        jumpQueryRef.current = ""
        setJumpMode(true)
        setJumpQuery("")
        setActivateError(null)
        void runJumpQuery("", 0, true)
        queueMicrotask(() => {
          jumpInputRef.current?.focus()
        })
        return
      }

      if (e.key === "Enter") {
        e.preventDefault()
        e.stopPropagation()
        void driverRef.current.click(tabId).then((res) => {
          applyNavResult(res)
          void rememberActivation(res)
          if (res.ok && res.editableFocused) {
            enterTypingFromClick(res)
          }
        })
        return
      }

      const delta = arrowMoveDelta(e.key, e.shiftKey)
      if (!delta) {
        return
      }
      e.preventDefault()
      e.stopPropagation()
      dispatchOverlayMove(tabId, delta.dx, delta.dy, e.shiftKey)
    },
    [
      activateJumpSelection,
      armed,
      active,
      applyNavResult,
      clearJumpFilter,
      clearJumpMode,
      cycleJumpMatches,
      dispatchOverlayMove,
      enterTypingFromClick,
      isFocusedPane,
      paneFocus,
      rememberActivation,
      runJumpQuery,
      savePosition
    ]
  )

  useWindowKeydownCapture(onWindowKeydownCapture)

  useEffect(() => {
    if (!armed || !active || !isFocusedPane) {
      return
    }
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key !== "Shift") {
        return
      }
      if (paneFocus !== "detailBar") {
        return
      }
      if (typingModeRef.current || menuOpenRef.current || jumpModeRef.current) {
        return
      }
      const tabId = lastOverlayTabRef.current
      if (tabId === null) {
        return
      }
      requestResyncAfterFreeMove(tabId)
    }
    window.addEventListener("keyup", onKeyUp, true)
    return () => window.removeEventListener("keyup", onKeyUp, true)
  }, [armed, active, isFocusedPane, paneFocus, requestResyncAfterFreeMove])

  return {
    currentTabTitle,
    overlayError,
    activateError,
    typingMode,
    typingMultiline,
    menuOpen,
    textSelPhase,
    jumpMode,
    jumpQuery,
    jumpFilter,
    targetLabel,
    jumpMatchCount,
    jumpInputRef,
    onJumpQueryChange,
    onJumpInputKeyDown,
    toggleActive,
    teardownAll,
    navKeyboardEnabled,
    navTypingMode,
    textSelPicking
  }
}
