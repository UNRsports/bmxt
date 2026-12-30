import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { listSnapshotRuleCandidates } from "../../snapshot/snapshot-rule-candidates.ts"
import { snapshotRuleCompletionZone } from "../../snapshot/snapshot-rule-completion.ts"
import {
  incrementalPickerMatchMode,
  listImeCandidateHelpsFromUsage,
  resolveImeTokenPicker
} from "../../command-line"
import {
  clearCandidateMenuSuppressedUntilTab,
  isCandidateMenuSuppressedUntilTab,
  markCandidateMenuSuppressedUntilTab
} from "../../command-line/candidate-menu-open-policy.ts"
import { resolveActiveCommandSegment } from "../../command-line/compound/active-segment.ts"
import { isCompleteSecondTokenWithoutFurtherFixedTokens } from "../../command-line/second-token-picker.ts"
import { isCompletePipeConsumerWithoutFurtherTokens } from "../../command-line/pipe/pipe-consumer-first-picker.ts"
import { candidatesIncludePipeContinuation } from "../../command-line/pipe/pipe-continuation-candidates.ts"
import {
  filterSessionSwitchPickerRows,
  resolveSessionSwitchPickerState,
  type SessionCandidatePanelVariant,
  type SessionListRow
} from "../../session"
import type { PaneFocusTarget } from "../../side-picker/panel/pane-focus-nav"
import { useUiSettings } from "../../setting/use-ui-settings"
import type { TokenPickerCandidateRow, TokenPickerModel } from "../token-picker-panel"
import { useCspDynamicStyle } from "../csp-dynamic-stylesheet"
import { shouldKeepSessionSwitchPickerOpen, measureFloatingPickerHostPosition } from "./bmxt-shell-prompt-helpers"
import { isHollowTokenPickerModel } from "./token-picker-hollow"
import { isSameImeTokenPickerSlot } from "./token-picker-same-slot"
import {
  navReloadTabChipMetaFromCandidate,
  type NavReloadTabChipMeta
} from "../../nav/nav-reload-tab-token"
import {
  listTabChipCandidates,
  tabChipCompletionZone
} from "../../nav/tab-chip-token"
import {
  filterReachableSyncPeers,
  labelReachableSyncPeer,
  scanReachableSyncPeers
} from "../../sync/connect/scan-reachable-peers.ts"
import { syncPeerDeviceCompletionZone } from "../../sync/connect/sync-peer-completion-zone.ts"
import { getPeerCompat } from "../../sync/compat/peer-compat-store.ts"
import {
  buildNavEnterRemoteTabCandidates,
  navEnterRemoteCompletionZone,
  peerOffersRemoteNav
} from "../../nav/nav-enter-remote-completion.ts"
import { listNavEnterRemoteTabRows } from "../../nav/nav-enter-remote-tabs.ts"

export type UsePromptPickersOptions = {
  sessionId: string
  mode: "normal" | "isearch"
  line: string
  cursorPos: number
  isComposing: boolean
  localCompletion: readonly string[]
  sessionListRows: readonly SessionListRow[]
  navPageTyping: boolean
  paneFocusRef: React.MutableRefObject<PaneFocusTarget>
  sessionNameTypingRef: React.MutableRefObject<boolean>
  /** EN: Prompt dialogue text question open (todo §37) — answers never open candidate menus. */
  dialogueActiveRef: React.MutableRefObject<boolean>
  scrollRef: React.RefObject<HTMLDivElement | null>
  cursorMirrorCellRef: React.RefObject<HTMLSpanElement | null>
  subCmdPickerHostRef: React.RefObject<HTMLDivElement | null>
  navReloadTabMetaRef: React.MutableRefObject<Map<number, NavReloadTabChipMeta>>
  onNavReloadTabMetaUpdated: () => void
}

function sameOptionalStrings(
  a: readonly string[] | undefined,
  b: readonly string[] | undefined
): boolean {
  if (a === undefined || b === undefined) {
    return a === b
  }
  return a.length === b.length && a.every((v, i) => v === b[i])
}

function sameCandidateRows(
  a: readonly TokenPickerCandidateRow[] | undefined,
  b: readonly TokenPickerCandidateRow[] | undefined
): boolean {
  if (a === undefined || b === undefined) {
    return a === b
  }
  if (a.length !== b.length) {
    return false
  }
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i]!
    const y = b[i]!
    if (x.title !== y.title || x.detail !== y.detail || x.faviconSrc !== y.faviconSrc) {
      return false
    }
  }
  return true
}

/** EN: IME / subcmd / session-list floating pickers on the prompt. */
export function usePromptPickers(options: UsePromptPickersOptions) {
  const { settings: uiSettings } = useUiSettings()
  const locale = uiSettings.locale
  const showCandidateHelp = uiSettings.imeCandidateHelp !== false
  const completionCandidatesRef = useRef<string[]>([])
  useEffect(() => {
    completionCandidatesRef.current = [...options.localCompletion]
  }, [options.localCompletion])

  const allowEmptyFirstPickerSyncRef = useRef(false)
  const tabPickerOpenRequestRef = useRef(false)
  const imeTokenPickerDismissedRef = useRef(false)
  const sessionListPickerDismissedRef = useRef(false)

  const [subCmdPicker, setSubCmdPicker] = useState<TokenPickerModel | null>(null)
  const subCmdPickerRef = useRef<TokenPickerModel | null>(null)
  useEffect(() => {
    subCmdPickerRef.current = subCmdPicker
  }, [subCmdPicker])

  const [sessionListPickerHi, setSessionListPickerHi] = useState<number | null>(null)
  const sessionListPickerOpen = sessionListPickerHi !== null
  const sessionListPickerHiRef = useRef(sessionListPickerHi)
  sessionListPickerHiRef.current = sessionListPickerHi

  const [sessionPickerVariant, setSessionPickerVariant] = useState<SessionCandidatePanelVariant | null>(
    null
  )
  const sessionPickerVariantRef = useRef(sessionPickerVariant)
  sessionPickerVariantRef.current = sessionPickerVariant

  const sessionListRowsRef = useRef(options.sessionListRows)
  sessionListRowsRef.current = options.sessionListRows

  const sessionListPickerRows = useMemo((): SessionListRow[] => {
    if (sessionPickerVariant !== "switch" || sessionListPickerHi === null) {
      return [...options.sessionListRows]
    }
    const state = resolveSessionSwitchPickerState(options.line, options.cursorPos)
    const namePrefix = state?.namePrefix ?? ""
    return filterSessionSwitchPickerRows(
      options.sessionListRows,
      namePrefix,
      incrementalPickerMatchMode()
    )
  }, [
    options.sessionListRows,
    sessionPickerVariant,
    sessionListPickerHi,
    options.line,
    options.cursorPos
  ])
  const sessionListPickerRowsRef = useRef(sessionListPickerRows)
  sessionListPickerRowsRef.current = sessionListPickerRows

  const subCmdPickerScopeId = `subcmd-picker-${options.sessionId}`
  const sessionListPickerScopeId = `session-list-picker-${options.sessionId}`
  const promptPickerOpen = subCmdPicker !== null || sessionListPickerOpen
  const promptPickerScopeId = subCmdPicker
    ? subCmdPickerScopeId
    : sessionListPickerOpen
      ? sessionListPickerScopeId
      : null
  const [subCmdPickerPos, setSubCmdPickerPos] = useState<{
    left: number
    top: number
    width?: number
    height?: number
  } | null>(null)
  // EN: Require at least one candidate — [] === [] must not enable near-fullscreen help host.
  const fillViewportForHelp =
    subCmdPicker !== null &&
    subCmdPicker.candidates.length > 0 &&
    subCmdPicker.showCandidateHelp !== false &&
    Array.isArray(subCmdPicker.candidateHelps) &&
    subCmdPicker.candidateHelps.length === subCmdPicker.candidates.length
  useCspDynamicStyle(
    promptPickerOpen && subCmdPickerPos && promptPickerScopeId ? promptPickerScopeId : null,
    subCmdPickerPos
      ? {
          left: `${subCmdPickerPos.left}px`,
          top: `${subCmdPickerPos.top}px`,
          ...(typeof subCmdPickerPos.width === "number"
            ? { width: `${subCmdPickerPos.width}px` }
            : {}),
          ...(typeof subCmdPickerPos.height === "number"
            ? { height: `${subCmdPickerPos.height}px` }
            : {})
        }
      : null
  )

  /**
   * EN: Layout-only episode for picker host measure — slot + list length, not every
   *     candidate string (avoids force-remasure on each filter keystroke).
   * JA: ホスト測位用。スロット＋件数のみ（候補文字列ごとの強制 remasure を避ける）。
   */
  const subCmdPickerLayoutEpisode = useMemo(
    () =>
      subCmdPicker === null
        ? null
        : `${subCmdPicker.tier}\0${subCmdPicker.tokenStart}\0${subCmdPicker.candidates.length}`,
    [subCmdPicker]
  )

  const sessionListLayoutEpisode = useMemo(
    () =>
      sessionListPickerHi === null ? null : String(sessionListPickerRows.length),
    [sessionListPickerHi, sessionListPickerRows]
  )

  const dismissImeTokenPicker = useCallback(() => {
    allowEmptyFirstPickerSyncRef.current = false
    tabPickerOpenRequestRef.current = false
    imeTokenPickerDismissedRef.current = true
    sessionListPickerDismissedRef.current = true
    markCandidateMenuSuppressedUntilTab()
    setSubCmdPicker(null)
    setSessionListPickerHi(null)
    setSessionPickerVariant(null)
  }, [])

  const navReloadPickGenRef = useRef(0)
  const syncPeerPickGenRef = useRef(0)

  const closePromptPickerUi = useCallback(() => {
    allowEmptyFirstPickerSyncRef.current = false
    tabPickerOpenRequestRef.current = false
    setSubCmdPicker(null)
    setSessionListPickerHi(null)
    setSessionPickerVariant(null)
  }, [])

  const openSessionPicker = useCallback((variant: SessionCandidatePanelVariant) => {
    setSubCmdPicker(null)
    allowEmptyFirstPickerSyncRef.current = false
    sessionListPickerDismissedRef.current = false
    imeTokenPickerDismissedRef.current = false
    clearCandidateMenuSuppressedUntilTab()
    const rows = sessionListRowsRef.current
    setSessionPickerVariant(variant)
    setSessionListPickerHi((prev) => {
      if (prev !== null && prev < rows.length) {
        return prev
      }
      const activeIdx = rows.findIndex((r) => r.isActive)
      return activeIdx >= 0 ? activeIdx : 0
    })
  }, [])

  const syncImeTokenPicker = useCallback(
    (ln: string, pos: number) => {
      if (options.paneFocusRef.current !== "terminal") {
        return
      }
      if (options.sessionNameTypingRef.current || options.dialogueActiveRef.current) {
        setSubCmdPicker(null)
        allowEmptyFirstPickerSyncRef.current = false
        setSessionListPickerHi(null)
        return
      }
      if (options.navPageTyping) {
        setSubCmdPicker(null)
        allowEmptyFirstPickerSyncRef.current = false
        return
      }
      if (options.mode === "isearch") {
        setSubCmdPicker(null)
        allowEmptyFirstPickerSyncRef.current = false
        setSessionListPickerHi(null)
        return
      }
      const tabOpenRequested = tabPickerOpenRequestRef.current
      // EN: After Esc, stay closed across sessions until Tab (or an intentional open) clears the gate.
      if (isCandidateMenuSuppressedUntilTab() && !tabOpenRequested) {
        imeTokenPickerDismissedRef.current = true
        sessionListPickerDismissedRef.current = true
        allowEmptyFirstPickerSyncRef.current = false
        tabPickerOpenRequestRef.current = false
        setSubCmdPicker(null)
        setSessionListPickerHi(null)
        setSessionPickerVariant(null)
        return
      }
      if (tabOpenRequested) {
        imeTokenPickerDismissedRef.current = false
        sessionListPickerDismissedRef.current = false
        clearCandidateMenuSuppressedUntilTab()
      }
      const active = resolveActiveCommandSegment(ln, pos)
      const segmentLine = ln.slice(active.segmentStart, active.segmentEnd)
      const segmentCursor = active.localCursor
      const switchState = resolveSessionSwitchPickerState(segmentLine, segmentCursor)
      if (switchState !== null) {
        const allRows = sessionListRowsRef.current
        const keepOpen = shouldKeepSessionSwitchPickerOpen(segmentLine, segmentCursor, allRows)
        if (!keepOpen) {
          setSubCmdPicker(null)
          setSessionListPickerHi(null)
          setSessionPickerVariant(null)
          return
        }
        setSubCmdPicker(null)
        const namePrefix = switchState.namePrefix
        const matchMode = incrementalPickerMatchMode()
        const filtered = filterSessionSwitchPickerRows(allRows, namePrefix, matchMode)
        setSessionPickerVariant("switch")
        setSessionListPickerHi((prev) => {
          if (filtered.length === 0) {
            return 0
          }
          const prevRows = sessionListPickerRowsRef.current
          if (prev !== null && prevRows[prev]) {
            const idx = filtered.findIndex((r) => r.sessionId === prevRows[prev]!.sessionId)
            if (idx >= 0) {
              return idx
            }
          }
          const activeIdx = filtered.findIndex((r) => r.isActive)
          return activeIdx >= 0 ? activeIdx : 0
        })
        tabPickerOpenRequestRef.current = false
        allowEmptyFirstPickerSyncRef.current = false
        return
      }
      setSessionListPickerHi(null)
      setSessionPickerVariant(null)

      const tabChipZone = tabChipCompletionZone(ln, pos)
      if (tabChipZone !== null) {
        if (imeTokenPickerDismissedRef.current && !tabOpenRequested) {
          setSubCmdPicker(null)
          return
        }
        const gen = ++navReloadPickGenRef.current
        void listTabChipCandidates(tabChipZone, ln).then((cands) => {
          if (gen !== navReloadPickGenRef.current) {
            return
          }
          if (cands.length === 0) {
            setSubCmdPicker(null)
            return
          }
          for (const c of cands) {
            options.navReloadTabMetaRef.current.set(
              c.tabId,
              navReloadTabChipMetaFromCandidate(c)
            )
          }
          options.onNavReloadTabMetaUpdated()
          setSubCmdPicker((prev) => {
            const candidates = cands.map((c) => c.insertToken)
            const candidateLabels = cands.map((c) => c.label)
            const candidateRows = cands.map((c) => ({
              title: c.title,
              detail: tabChipZone.mode === "url" ? c.url || undefined : undefined,
              faviconSrc: c.faviconSrc
            }))
            const sameSlot =
              prev !== null &&
              prev.tokenStart === tabChipZone.tokenStart &&
              prev.tokenEnd === tabChipZone.tokenEnd &&
              prev.tier === "third" &&
              prev.candidates.length === candidates.length &&
              prev.candidates.every((c, i) => c === candidates[i])
            if (sameSlot && prev) {
              const labelsSame =
                Array.isArray(prev.candidateLabels) &&
                prev.candidateLabels.length === candidateLabels.length &&
                prev.candidateLabels.every((l, i) => l === candidateLabels[i])
              const rowsSame =
                Array.isArray(prev.candidateRows) &&
                prev.candidateRows.length === candidateRows.length &&
                prev.candidateRows.every((r, i) => {
                  const next = candidateRows[i]
                  return (
                    next !== undefined &&
                    r.title === next.title &&
                    r.detail === next.detail &&
                    r.faviconSrc === next.faviconSrc
                  )
                })
              if (labelsSame && rowsSame) {
                return prev
              }
              return {
                ...prev,
                candidateLabels,
                candidateRows,
                hi: Math.min(prev.hi, candidates.length - 1)
              }
            }
            return {
              tokenStart: tabChipZone.tokenStart,
              tokenEnd: tabChipZone.tokenEnd,
              candidates,
              candidateLabels,
              candidateRows,
              hi: 0,
              tier: "third"
            }
          })
        })
        return
      }

      const syncPeerZone = syncPeerDeviceCompletionZone(ln, pos)
      if (syncPeerZone !== null) {
        if (imeTokenPickerDismissedRef.current) {
          setSubCmdPicker(null)
          return
        }
        const matchMode = incrementalPickerMatchMode()
        const gen = ++syncPeerPickGenRef.current
        void scanReachableSyncPeers().then((peers) => {
          if (gen !== syncPeerPickGenRef.current) {
            return
          }
          const filtered = filterReachableSyncPeers(peers, syncPeerZone.prefix, matchMode)
          if (filtered.length === 0) {
            setSubCmdPicker(null)
            return
          }
          setSubCmdPicker((prev) => {
            const candidates = filtered.map((p) => p.deviceId)
            const candidateLabels = filtered.map((p) => labelReachableSyncPeer(p))
            const sameSlot =
              prev !== null &&
              prev.tokenStart === syncPeerZone.tokenStart &&
              prev.tokenEnd === syncPeerZone.tokenEnd &&
              prev.tier === "third" &&
              prev.candidates.length === candidates.length &&
              prev.candidates.every((c, i) => c === candidates[i])
            if (sameSlot && prev) {
              const labelsSame =
                Array.isArray(prev.candidateLabels) &&
                prev.candidateLabels.length === candidateLabels.length &&
                prev.candidateLabels.every((l, i) => l === candidateLabels[i])
              if (labelsSame) {
                return prev
              }
              return {
                ...prev,
                candidateLabels,
                hi: Math.min(prev.hi, candidates.length - 1)
              }
            }
            return {
              tokenStart: syncPeerZone.tokenStart,
              tokenEnd: syncPeerZone.tokenEnd,
              candidates,
              candidateLabels,
              hi: 0,
              tier: "third"
            }
          })
        })
        return
      }

      const snapshotRuleZone = snapshotRuleCompletionZone(ln, pos)
      if (snapshotRuleZone !== null) {
        if (imeTokenPickerDismissedRef.current && !tabOpenRequested) {
          setSubCmdPicker(null)
          return
        }
        tabPickerOpenRequestRef.current = false
        const gen = ++syncPeerPickGenRef.current
        const showRules = (candidates: string[], candidateRows: TokenPickerCandidateRow[] | undefined) => {
          if (gen !== syncPeerPickGenRef.current) {
            return
          }
          if (candidates.length === 0) {
            setSubCmdPicker(null)
            return
          }
          setSubCmdPicker((prev) => {
            const sameSlot =
              prev !== null &&
              prev.tokenStart === snapshotRuleZone.tokenStart &&
              prev.tokenEnd === snapshotRuleZone.tokenEnd &&
              prev.tier === "third" &&
              prev.candidates.length === candidates.length &&
              prev.candidates.every((c, i) => c === candidates[i])
            if (sameSlot && prev !== null && sameCandidateRows(prev.candidateRows, candidateRows)) {
              return prev
            }
            return {
              tokenStart: snapshotRuleZone.tokenStart,
              tokenEnd: snapshotRuleZone.tokenEnd,
              candidates,
              candidateRows,
              hi: sameSlot && prev ? Math.min(prev.hi, candidates.length - 1) : 0,
              tier: "third"
            }
          })
        }
        if (snapshotRuleZone.kind === "flag") {
          // EN: `snapshot -save 12 ` is already runnable, so offer `--rule` only on request.
          const wanted =
            tabOpenRequested || subCmdPickerRef.current !== null || snapshotRuleZone.prefix.length > 0
          showRules(wanted ? ["--rule"] : [], undefined)
          return
        }
        void listSnapshotRuleCandidates(snapshotRuleZone, options.sessionId).then((items) => {
          showRules(
            items.map((item) => item.rule.id),
            items.map((item) => ({
              title: item.rule.id,
              detail: `${item.rule.scope} ${item.rule.url}`,
              faviconSrc: null
            }))
          )
        })
        return
      }

      const navRemoteZone = navEnterRemoteCompletionZone(ln, pos)
      if (navRemoteZone !== null) {
        if (imeTokenPickerDismissedRef.current && !tabOpenRequested) {
          setSubCmdPicker(null)
          return
        }
        tabPickerOpenRequestRef.current = false
        const gen = ++syncPeerPickGenRef.current
        const showLive = (
          candidates: string[],
          candidateLabels: string[] | undefined,
          candidateRows: TokenPickerCandidateRow[] | undefined
        ) => {
          if (gen !== syncPeerPickGenRef.current) {
            return
          }
          if (candidates.length === 0) {
            setSubCmdPicker(null)
            return
          }
          setSubCmdPicker((prev) => {
            const sameSlot =
              prev !== null &&
              prev.tokenStart === navRemoteZone.tokenStart &&
              prev.tokenEnd === navRemoteZone.tokenEnd &&
              prev.tier === "third" &&
              prev.candidates.length === candidates.length &&
              prev.candidates.every((c, i) => c === candidates[i])
            if (
              sameSlot &&
              prev !== null &&
              sameOptionalStrings(prev.candidateLabels, candidateLabels) &&
              sameCandidateRows(prev.candidateRows, candidateRows)
            ) {
              // EN: Keep identity — a fresh object re-renders and re-enters this sync.
              return prev
            }
            const hi = sameSlot && prev ? Math.min(prev.hi, candidates.length - 1) : 0
            return {
              tokenStart: navRemoteZone.tokenStart,
              tokenEnd: navRemoteZone.tokenEnd,
              candidates,
              candidateLabels,
              candidateRows,
              hi,
              tier: "third"
            }
          })
        }
        if (navRemoteZone.kind === "flag") {
          showLive([...navRemoteZone.flags], undefined, undefined)
          return
        }
        if (navRemoteZone.kind === "device") {
          const matchMode = incrementalPickerMatchMode()
          void scanReachableSyncPeers().then((peers) => {
            const filtered = filterReachableSyncPeers(peers, navRemoteZone.prefix, matchMode).filter(
              (p) => peerOffersRemoteNav(getPeerCompat(p.deviceId))
            )
            showLive(
              filtered.map((p) => p.deviceId),
              filtered.map((p) => labelReachableSyncPeer(p)),
              undefined
            )
          })
          return
        }
        void listNavEnterRemoteTabRows(navRemoteZone.deviceId).then((rows) => {
          const cands = buildNavEnterRemoteTabCandidates(rows, navRemoteZone.prefix)
          showLive(
            cands.map((c) => c.insertToken),
            undefined,
            cands.map((c) => ({ title: c.title, detail: c.detail, faviconSrc: null }))
          )
        })
        return
      }

      if (imeTokenPickerDismissedRef.current && !tabOpenRequested) {
        setSubCmdPicker(null)
        allowEmptyFirstPickerSyncRef.current = false
        tabPickerOpenRequestRef.current = false
        return
      }
      const pickerAlreadyOpen = subCmdPickerRef.current !== null
      const emptyFirstTab = allowEmptyFirstPickerSyncRef.current
      const resolved = resolveImeTokenPicker(ln, pos, completionCandidatesRef.current, {
        emptyFirstPrefixShowsAll: pickerAlreadyOpen || tabOpenRequested || emptyFirstTab,
        candidateMatch: incrementalPickerMatchMode()
      })
      // EN: Auto-open when `-list` is complete and `| picker`… are available (no Tab required).
      //     Still blocked after Esc until Tab via `isCandidateMenuSuppressedUntilTab` above.
      const autoOpenPipeContinuation =
        resolved !== null &&
        resolved.prefix.length === 0 &&
        candidatesIncludePipeContinuation(resolved.candidates)
      const mayOpenPicker =
        pickerAlreadyOpen || tabOpenRequested || emptyFirstTab || autoOpenPipeContinuation
      allowEmptyFirstPickerSyncRef.current = false
      tabPickerOpenRequestRef.current = false
      if (!resolved) {
        // EN: Complete second with no further fixed tokens (e.g. `tab -nowurl`) — close.
        // Do not leave a hollow “第二コマンド” popup that steals Enter.
        if (isCompleteSecondTokenWithoutFurtherFixedTokens(ln, pos)) {
          setSubCmdPicker(null)
          allowEmptyFirstPickerSyncRef.current = false
          tabPickerOpenRequestRef.current = false
          return
        }
        // EN: Complete pipe consumer (`… | picker`) — close; do not keep-alive hollow 第一コマンド.
        if (isCompletePipeConsumerWithoutFurtherTokens(ln, pos)) {
          setSubCmdPicker(null)
          allowEmptyFirstPickerSyncRef.current = false
          tabPickerOpenRequestRef.current = false
          return
        }
        // EN: Keep an already-open menu alive through empty filter steps so further
        // keystrokes can re-narrow without requiring Tab again.
        if (mayOpenPicker && pickerAlreadyOpen) {
          setSubCmdPicker((prev) => {
            if (!prev) {
              return null
            }
            // EN: Already hollow — keep identity so Firefox FX + empty hint bar do not re-render.
            if (isHollowTokenPickerModel(prev)) {
              return prev
            }
            return {
              ...prev,
              candidates: [],
              candidateLabels: undefined,
              candidateRows: undefined,
              candidateHelps: undefined,
              hi: 0
            }
          })
          return
        }
        setSubCmdPicker(null)
        return
      }
      if (!mayOpenPicker) {
        setSubCmdPicker(null)
        return
      }
      setSubCmdPicker((prev) => {
        const sameSlot = isSameImeTokenPickerSlot(prev, resolved)
        if (
          sameSlot &&
          prev &&
          prev.showCandidateHelp === showCandidateHelp &&
          prev.pipeAvailable === resolved.pipeAvailable
        ) {
          // EN: Keep identity — avoids TokenPickerPanel re-render on every keystroke.
          return prev
        }
        const candidateHelps = listImeCandidateHelpsFromUsage(
          resolved.candidates,
          ln,
          resolved.tokenStart,
          locale
        )
        const hi = sameSlot && prev
          ? Math.min(prev.hi, resolved.candidates.length - 1)
          : 0
        return {
          tokenStart: resolved.tokenStart,
          tokenEnd: resolved.tokenEnd,
          candidates: resolved.candidates,
          candidateHelps,
          showCandidateHelp,
          hi,
          tier: resolved.tier,
          pipeAvailable: resolved.pipeAvailable
        }
      })
    },
    [
      locale,
      openSessionPicker,
      options.mode,
      options.navPageTyping,
      options.navReloadTabMetaRef,
      options.onNavReloadTabMetaUpdated,
      options.paneFocusRef,
      options.sessionNameTypingRef,
      options.dialogueActiveRef,
      showCandidateHelp
    ]
  )

  useEffect(() => {
    if (options.isComposing || options.navPageTyping) {
      return
    }
    syncImeTokenPicker(options.line, options.cursorPos)
  }, [
    options.line,
    options.cursorPos,
    options.isComposing,
    options.navPageTyping,
    syncImeTokenPicker,
    options.localCompletion
  ])

  const lastPickerCaretGeomKeyRef = useRef("")

  const applyMeasuredPickerPos = useCallback((): void => {
    if (!promptPickerOpen) {
      return
    }
    const cell = options.cursorMirrorCellRef.current
    if (!cell) {
      return
    }
    const cr = cell.getBoundingClientRect()
    const geomKey = [
      Math.round(cr.left),
      Math.round(cr.top),
      Math.round(cr.width),
      Math.round(cr.height),
      fillViewportForHelp ? 1 : 0,
      window.innerWidth,
      window.innerHeight
    ].join("|")
    // EN: Skip layout + stylesheet work when caret/stage geometry is unchanged.
    //     List-length / fill-mode changes still force a measure via dedicated effect.
    if (geomKey === lastPickerCaretGeomKeyRef.current) {
      return
    }
    lastPickerCaretGeomKeyRef.current = geomKey
    const next = measureFloatingPickerHostPosition(cell, options.subCmdPickerHostRef.current, {
      fillRemainingViewport: fillViewportForHelp
    })
    if (!next) {
      return
    }
    setSubCmdPickerPos((prev) => {
      if (
        prev &&
        prev.left === next.left &&
        prev.top === next.top &&
        prev.width === next.width &&
        prev.height === next.height
      ) {
        return prev
      }
      return next
    })
  }, [
    fillViewportForHelp,
    options.cursorMirrorCellRef,
    options.subCmdPickerHostRef,
    promptPickerOpen
  ])

  const forceMeasurePickerPos = useCallback((): void => {
    lastPickerCaretGeomKeyRef.current = ""
    applyMeasuredPickerPos()
  }, [applyMeasuredPickerPos])

  // EN: Scroll/resize listeners stay mounted for the whole open episode (no per-key churn).
  useLayoutEffect(() => {
    if (!promptPickerOpen) {
      setSubCmdPickerPos(null)
      lastPickerCaretGeomKeyRef.current = ""
      return
    }
    forceMeasurePickerPos()
    const onScrollOrResize = (): void => {
      forceMeasurePickerPos()
    }
    const sc = options.scrollRef.current
    sc?.addEventListener("scroll", onScrollOrResize, { passive: true })
    window.addEventListener("resize", onScrollOrResize)
    return () => {
      sc?.removeEventListener("scroll", onScrollOrResize)
      window.removeEventListener("resize", onScrollOrResize)
    }
  }, [forceMeasurePickerPos, options.scrollRef, promptPickerOpen])

  // EN: Caret may have moved — geom-gated (no stylesheet rewrite if rect unchanged).
  //     Do not depend on `line`; cursorPos covers typing caret motion.
  useLayoutEffect(() => {
    if (!promptPickerOpen) {
      return
    }
    applyMeasuredPickerPos()
  }, [applyMeasuredPickerPos, options.cursorPos, options.mode, promptPickerOpen])

  // EN: Host content size / fill mode changed — force measure (+ rAF for non-help offsetWidth).
  useLayoutEffect(() => {
    if (!promptPickerOpen) {
      return
    }
    forceMeasurePickerPos()
    if (fillViewportForHelp) {
      return
    }
    const raf = requestAnimationFrame(() => {
      forceMeasurePickerPos()
    })
    return () => {
      cancelAnimationFrame(raf)
    }
  }, [
    fillViewportForHelp,
    forceMeasurePickerPos,
    promptPickerOpen,
    sessionListLayoutEpisode,
    subCmdPickerLayoutEpisode
  ])

  const closeSessionListPicker = useCallback(() => {
    sessionListPickerDismissedRef.current = true
    imeTokenPickerDismissedRef.current = true
    markCandidateMenuSuppressedUntilTab()
    allowEmptyFirstPickerSyncRef.current = false
    tabPickerOpenRequestRef.current = false
    setSubCmdPicker(null)
    setSessionListPickerHi(null)
    setSessionPickerVariant(null)
  }, [])

  return {
    subCmdPicker,
    setSubCmdPicker,
    subCmdPickerRef,
    sessionListPickerHi,
    setSessionListPickerHi,
    sessionListPickerHiRef,
    sessionListPickerOpen,
    sessionListPickerRows,
    sessionListPickerRowsRef,
    sessionListRowsRef,
    sessionPickerVariant,
    setSessionPickerVariant,
    sessionPickerVariantRef,
    sessionListPickerDismissedRef,
    allowEmptyFirstPickerSyncRef,
    tabPickerOpenRequestRef,
    imeTokenPickerDismissedRef,
    dismissImeTokenPicker,
    closePromptPickerUi,
    openSessionPicker,
    syncImeTokenPicker,
    promptPickerOpen,
    promptPickerScopeId,
    subCmdPickerScopeId,
    sessionListPickerScopeId
  }
}
