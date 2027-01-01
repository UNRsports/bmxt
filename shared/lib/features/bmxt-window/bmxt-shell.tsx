import { TerminalLogLines } from "./terminal-log-lines"
import {
  isSessionSettingNameUiLine,
  isSessionSwitchUiLine,
  parseSessionSettingNameBareLine,
  parseSessionSettingNameWithLine,
  parseSessionSwitchPickerLine,
  parseSessionSwitchWithLine,
  parseSessionSwitchByNumberLine,
  resolveSessionDisplayName,
  sessionSwitchCommandName,
  SessionListCandidatePanel,
  type SessionListRow
} from "../session"
import {
  resolveInitialTabPickerHighlightIndex,
  type TabPickerRow
} from "../tabs/picker-rows"
import { parseGroupNewInteractiveLine, parseTabsExitListLine } from "../tabs/input"
import {
  loadTabsPickerSettings,
  saveTabsPageActiveMode,
  settingTokenForPageActiveMode,
  TABS_PAGE_ACTIVE_MODE_TOKENS,
  type TabsPageActiveMode
} from "../tabs/page-active-setting"
import {
  closeTabPickerEngineForSession,
  openTabPickerEngineForSession
} from "../tabs/engine"
import {
  loadSearchPickerSettings,
  saveSearchPageActiveMode,
  type SearchPageActiveMode
} from "../search/page-active-setting"
import {
  loadDomPickerSettings,
  saveDomPageActiveMode,
  type DomPageActiveMode
} from "../dom/page-active-setting"
import type { SearchOpenDestinationRow } from "../search/search-open-destination"
import {
  openPickerSlots,
  type PickerSlotId,
  type SessionPickerState,
  type SessionPickersByLeaf
} from "../side-picker/session/session-pickers"
import { PickerRail } from "../side-picker/wrappers/picker-rail"
import { usePickerRailPresence } from "../side-picker/wrappers/use-picker-rail-presence"
import type { PickerEntry } from "../side-picker/model/picker-entry"
import type { PaneFocusTarget } from "../side-picker/panel/pane-focus-nav"
import {
  type DetailBarId
} from "./detail-bar-focus"
import { PromptInput } from "./shell/PromptInput"
import { SecretPromptInput } from "./shell/SecretPromptInput"
import { useDialogueHost } from "./shell/useDialogueHost"
import {
  consumeCapabilityReportPending,
  runCapabilityReportLines
} from "../capability"
import { SyncHandshakeBar } from "../sync/handshake/clipboard/sync-handshake-bar.tsx"
import { getSyncService } from "../sync/facade/sync-service"
import {
  setSyncTunnelHoldIntervalMs,
  startSyncTunnelHold
} from "../sync/peer/hold-sync-tunnel"
import {
  setLocalhostDoorReconnectGates,
  setLocalhostDoorRetryMs,
  startLocalhostDoorReconnect
} from "../sync/handshake/localhost/start-localhost-door-reconnect.ts"
import { setSyncMasterEnabled } from "../sync/sync-master-gate.ts"
import { startCliRelayHost } from "../setting/cli-relay-host.ts"
import { SyncLinkStatusBar } from "../sync/link/sync-link-status-bar"
import { hasOnlyActivityLines } from "../security/activity/activity-log.ts"
import { VaultStatusBar, WindowGrantBar, useApprovalActive, useSessionGrants } from "../security/ui/index.ts"
import { useHoldPickerAutoOpen } from "../security/hold-picker/use-hold-picker-auto-open"
import type { HoldPickerState } from "../security/hold-picker/hold-picker-state"
import { setPromptEchoApproval } from "../command-line/prompt-echo.ts"
import { useSyncLinkStatus } from "../sync/link/use-sync-link-status"
import { useCliSetupSessionActive } from "../cli-setup/use-cli-setup-session-active"
import { useCommandDispatch } from "./shell/useCommandDispatch"
import {
  deleteNavReloadTabBlockAtCursor,
  deleteNavReloadTabBlockForwardAtCursor,
  findNavReloadTabTokenSpans,
  type NavReloadTabChipMeta
} from "../nav/nav-reload-tab-token"
import { lockedPrefixBlocksDelete } from "./shell/prompt-locked-prefix"
import { ensureNavReloadTabChipMetaForTexts } from "../nav/ensure-nav-reload-tab-chip-meta"
import { rewriteHashTTokensInLogLines } from "../nav/nav-tab-ref-log-rewrite"
import { resolveTabFaviconSrc } from "../tabs/tab-favicon-url"
import { useLogScroll } from "./shell/useLogScroll"
import { usePromptTypingFocus } from "./shell/usePromptTypingFocus"
import { useSessionPromptActions } from "./shell/useSessionPromptActions"
import { useDomListShell } from "./shell/useDomListShell"
import { useSearchListShell } from "./shell/useSearchListShell"
import { useSnapshotRulePickShell } from "./shell/useSnapshotRulePickShell"
import { useSnapshotSaveShell } from "./shell/useSnapshotSaveShell"
import { useSettingPickerShell } from "./shell/useSettingPickerShell"
import { usePromptPickers } from "./shell/usePromptPickers"
import { useNavPromptBridge } from "./shell/useNavPromptBridge"
import { usePaneFocusController } from "./shell/usePaneFocusController"
import { shouldFocusPromptIme } from "./shell/should-focus-prompt-ime"
import { useShellKeyboard } from "./shell/useShellKeyboard"
import { useShellPromptCore } from "./shell/useShellPromptCore"
import { usePickerManager } from "./shell/usePickerManager"
import {
  parseSearchExitListLine,
  shouldShowSearchListPatternPlaceholder,
  type SearchListPickerState
} from "../search/search-list-picker-input"
import { isJobHandleActive } from "../job"
import { useSessionJobRunner } from "../job/use-session-job-runner"
import { useCommandBusyIndicator } from "./shell/command-busy"
import { parseDomExitListLine, type DomListPickerState } from "../dom/dom-list-picker-input"
import { isDomListPickerFollowEnabled } from "../dom/dom-list-follow-enabled"
import {
  parseNavEnterLine,
  parseNavExitLine,
  useNavMode,
  type NavPositionsByTab
} from "../nav"
import type { NavRemoteTarget } from "../nav/nav-tab-driver"
import { ModeStatusBarStack } from "./mode-status-bar-stack"
import {
  activateModeToolbar,
  deactivateModeToolbar,
  type ModeToolbarId
} from "./mode-toolbar-order"
import {
  buildEnglishCommitText,
  DEFAULT_TRANSLATION_PAIR_ID,
  listTranslationPairSettingTokens,
  loadTranslateSettings,
  parseTranslateCommandLine,
  saveTranslateEnabled,
  saveTranslatePair,
  settingTokenForPairId,
  TranslationStrip,
  useSentenceTranslate,
  type TranslationBlock,
  type TranslationPairId
} from "../translate"
import { TRANSLATION_PAIR_IDS } from "../translate/translation-pair"
import { tCmd } from "../setting/i18n/ns/cmd"
import { tCommon } from "../setting/i18n/ns/common"
import { tShell } from "../setting/i18n/ns/shell"
import { tPrompt } from "../setting/i18n/ns/prompt"
import { ShellSupportLinks } from "../support"
import { tSearch } from "../setting/i18n/ns/search"
import { tNav } from "../setting/i18n/ns/nav"
import { tDomPrompt } from "../setting/i18n/ns/dom-prompt"
import { formatBulletedLines, versionUpgradeTitle } from "../setting/i18n/resolvers"
import { setRunLocale } from "../setting/i18n/run-locale"
import { settingTokenForUiLocale } from "../setting/locale"
import { type SettingListPickerState } from "../setting/setting-list-picker-state"
import type { BookmarkPickerState } from "../bookmark/bookmark-picker-state"
import type { HistoryPickerState } from "../history/history-picker-state"
import {
  parseSettingExitListLine,
  parseSettingIncompleteLine
} from "../setting/setting-list-picker-input"
import { useUiSettings } from "../setting/use-ui-settings"
import { externalSettingsRecoveryLogLines } from "../setting/external-settings-startup"
import { useExternalSettingsRecovery } from "../setting/use-external-settings-recovery"
import { TutorialCoachPanel, useTutorialRuntime } from "../tutorial"
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type SetStateAction
} from "react"
import type { PostUpgradeBanner } from "./use-version-upgrade-banner"

export type { TabPickerState } from "../side-picker/session/tab-picker-state"
import type { TabPickerState } from "../side-picker/session/tab-picker-state"

type Props = {
  /** コマンド実行・ログ追記のスコープ（複数ターミナルセッション）。 */
  sessionId: string
  /** アクティブセッションだけがキーボード入力を受け取る。 */
  isFocusedPane: boolean
  lines: string[]
  history: string[]
  completionCandidates: string[]
  sessionOrder: string[]
  activeSessionId: string
  sessionNamesById: Record<string, string | undefined>
  sessionLogsById: Record<string, string[] | undefined>
  /** EN: Pre-built session list rows (avoids passing full `pickersBySession` into every shell). */
  sessionListRows: SessionListRow[]
  navArmedByLeaf: Record<string, boolean>
  onActivateSession: (sessionId: string) => void
  onSetSessionDisplayName: (sessionId: string, name: string) => void
  appendLogLines: (
    newLines: string[],
    channel?: import("../command-line/command-output.ts").LogChannel
  ) => void | Promise<void>
  sessionOrderLength: number
  /** EN: Which UI document is running commands (`exit` host policy). */
  hostKind?: import("./bmxt-host-kind").BmxtHostKind
  processUiReady?: boolean
  applyRunCmdPatches: (patches: import("./terminal-sessions/session-patches").SessionPatch[]) => void
  appendCommandToHistory: (cmd: string) => void
  sessionPickers: SessionPickerState
  /** 第1引数でセッションを固定（非同期完了後も正しいターミナルに紐づく）。 */
  setSessionPickerSlot: <K extends PickerSlotId>(
    forSessionId: string,
    slot: K,
    value: SessionPickerState[K] | ((prev: SessionPickerState[K]) => SessionPickerState[K])
  ) => void
  refreshTabPickerRows: () => Promise<void>
  scheduleTabPickerRowsRefresh: () => void
  /** マニフェスト更新後の初回起動のみ（ウェルカムと併せて表示）。 */
  postUpgradeBanner: PostUpgradeBanner | null
  /** EN: Log-area welcome/banner wait; prompt is not blocked on this. */
  upgradeBannerReady: boolean
  paneFocus: PaneFocusTarget
  onPaneFocusChange: (target: PaneFocusTarget) => void
  detailBarId: DetailBarId | null
  onDetailBarIdChange: (update: SetStateAction<DetailBarId | null>) => void
  modeToolbarOrder: ModeToolbarId[]
  onModeToolbarOrderChange: (update: SetStateAction<ModeToolbarId[]>) => void
  navArmed: boolean
  onNavArmedChange: (armed: boolean) => void
}

export function BmxtShell({
  sessionId,
  isFocusedPane,
  lines,
  history,
  completionCandidates,
  sessionOrder,
  activeSessionId,
  sessionNamesById,
  sessionLogsById,
  sessionListRows,
  navArmedByLeaf,
  onActivateSession,
  onSetSessionDisplayName,
  appendLogLines: appendLogLinesProp,
  sessionOrderLength,
  hostKind = "popup",
  processUiReady = true,
  applyRunCmdPatches,
  appendCommandToHistory,
  sessionPickers,
  setSessionPickerSlot,
  refreshTabPickerRows,
  scheduleTabPickerRowsRefresh,
  postUpgradeBanner,
  upgradeBannerReady,
  paneFocus,
  onPaneFocusChange,
  detailBarId,
  onDetailBarIdChange,
  modeToolbarOrder,
  onModeToolbarOrderChange,
  navArmed,
  onNavArmedChange
}: Props) {
  const { settings: uiSettings, replaceSettings: replaceUiSettingsState } = useUiSettings()
  const approvalActive = useApprovalActive()
  const sessionGrants = useSessionGrants()
  useEffect(() => {
    setPromptEchoApproval(approvalActive)
    return () => {
      setPromptEchoApproval(false)
    }
  }, [approvalActive])
  const navReloadTabMetaRef = useRef<Map<number, NavReloadTabChipMeta>>(new Map())
  const [navReloadTabMetaRev, setNavReloadTabMetaRev] = useState(0)
  // EN: Must stay stable — `syncImeTokenPicker` depends on it and re-syncs on identity change.
  const onNavReloadTabMetaUpdated = useCallback(() => {
    setNavReloadTabMetaRev((n) => n + 1)
  }, [])
  const appendLogLines = useCallback(
    async (
      newLines: string[],
      channel?: import("../command-line/command-output.ts").LogChannel
    ) => {
      // EN: Resolve `#t:<id>` faces before rewrite so picker Family-send logs are not bare "Tab".
      // JA: 書き換え前に `#t:<id>` 表示を解決し、picker Family 送信ログが「タブ」だけにならないようにする。
      await ensureNavReloadTabChipMetaForTexts(newLines, navReloadTabMetaRef.current)
      const pendingTitle = tNav("nav.reload.chipPending", uiSettings.locale)
      const rewritten = rewriteHashTTokensInLogLines(
        newLines,
        navReloadTabMetaRef.current,
        pendingTitle
      )
      return appendLogLinesProp(rewritten, channel)
    },
    [appendLogLinesProp, uiSettings.locale]
  )
  const cliSetupSessionActive = useCliSetupSessionActive()
  const externalSettingsRecovery = useExternalSettingsRecovery()
  if (!externalSettingsRecovery) {
    throw new Error("ExternalSettingsRecoveryProvider is required")
  }
  const prevUiLocaleRef = useRef(uiSettings.locale)
  useEffect(() => {
    setRunLocale(uiSettings.locale)
    if (prevUiLocaleRef.current !== uiSettings.locale) {
      prevUiLocaleRef.current = uiSettings.locale
      scheduleTabPickerRowsRefresh()
    }
  }, [uiSettings.locale, scheduleTabPickerRowsRefresh])
  // EN: Prompt window owns the Family sync tunnel — wire SyncService + keep-alive hold.
  //     One page can hold several panes: these loops belong to the page and end when it closes.
  // JA: プロンプト窓が Family sync トンネルの宿主。SyncService 配線とキープアライブ。
  //     1 頁に複数ペインがあり得るため、ループは頁に属し、頁を閉じたときに終わる。
  useEffect(() => {
    getSyncService()
    startSyncTunnelHold(async () => {
      await getSyncService().status()
    }, uiSettings.syncHoldIntervalMs)
    const syncOn = uiSettings.sync !== false
    setSyncMasterEnabled(syncOn)
    setLocalhostDoorReconnectGates({
      sync: syncOn,
      syncAutoReconnect: uiSettings.syncAutoReconnect !== false
    })
    // EN: Family-authenticated auto-reconnect via CLI localhost listener (clipboard/file remain fallback).
    //     Loop continues after success until the prompt window closes (§11.3b).
    startLocalhostDoorReconnect(uiSettings.cliDoorRetryMs)
    startCliRelayHost()
  }, [])
  useEffect(() => {
    setSyncTunnelHoldIntervalMs(uiSettings.syncHoldIntervalMs)
    setLocalhostDoorRetryMs(uiSettings.cliDoorRetryMs)
  }, [uiSettings.syncHoldIntervalMs, uiSettings.cliDoorRetryMs])
  useEffect(() => {
    const syncOn = uiSettings.sync !== false || cliSetupSessionActive
    setSyncMasterEnabled(syncOn)
    setLocalhostDoorReconnectGates({
      sync: syncOn,
      syncAutoReconnect: uiSettings.syncAutoReconnect !== false || cliSetupSessionActive
    })
    // EN: `setting sync off` must tear down live peers immediately (§11.3c live apply).
    if (!syncOn) {
      void getSyncService().disconnectAllPeers()
    }
  }, [uiSettings.sync, uiSettings.syncAutoReconnect, cliSetupSessionActive])
  // EN: After install/update, print browser API capability report once when the prompt opens.
  // JA: install/update 後、プロンプト初回オープンでブラウザ API 能力レポートを一度表示する。
  useEffect(() => {
    let cancelled = false
    void (async () => {
      const pending = await consumeCapabilityReportPending()
      if (!pending || cancelled) {
        return
      }
      const lines = await runCapabilityReportLines(uiSettings.locale)
      if (cancelled) {
        return
      }
      await appendLogLines(lines, "stdout")
    })()
    return () => {
      cancelled = true
    }
    // EN: Mount-only — locale/appendLogLines identity must not re-trigger the pending consume.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- intentional mount-once
  }, [])
  const translateEnabledRef = useRef(false)

  const paneFocusRef = useRef<PaneFocusTarget>(paneFocus)
  const isFocusedPaneRef = useRef(isFocusedPane)
  const openPickersRef = useRef<readonly PickerSlotId[]>([])
  const tabPickerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const searchPickerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const domPickerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const settingPickerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const bookmarkPickerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const historyPickerInputRef = useRef<HTMLTextAreaElement | null>(null)
  const holdPickerInputRef = useRef<HTMLTextAreaElement | null>(null)

  // EN: Sync during render (not useEffect) so rAF focus guards see the latest pane
  // before paint — e.g. `| picker` activatePaneFocus then compound-end focusPrompt.
  paneFocusRef.current = paneFocus
  isFocusedPaneRef.current = isFocusedPane

  const onPaneFocusChangeEager = useCallback(
    (target: PaneFocusTarget) => {
      // EN: Update before React re-renders so same-tick focusPrompt rAF sees picker focus.
      paneFocusRef.current = target
      onPaneFocusChange(target)
    },
    [onPaneFocusChange]
  )

  const {
    tabPicker,
    searchListPicker,
    domListPicker,
    settingListPicker,
    bookmarkPicker,
    historyPicker,
    holdPicker,
    setTabPicker,
    setSearchListPicker,
    setDomListPicker,
    setSettingListPicker,
    setBookmarkListPicker,
    setHistoryListPicker,
    setHoldPicker,
    sidePickerOpen
  } = usePickerManager({
    sessionId,
    sessionPickers,
    setSessionPickerSlot,
    paneFocus,
    onPaneFocusChange: onPaneFocusChangeEager,
    detailBarId,
    onDetailBarIdChange,
    modeToolbarOrder,
    onModeToolbarOrderChange,
    navArmed,
    translateEnabled: translateEnabledRef.current
  })

  const openPickers = useMemo(
    () => openPickerSlots(sessionPickers),
    [sessionPickers]
  )
  openPickersRef.current = openPickers

  const { railPickers, railExpanded, displaySessionPickers } = usePickerRailPresence(
    openPickers,
    sessionPickers
  )
  const pickersForColumnOrder = railPickers
  const displayTabPicker = displaySessionPickers.tabs
  const displaySearchListPicker = displaySessionPickers.search
  const displayDomListPicker = displaySessionPickers.dom
  const displaySettingListPicker = displaySessionPickers.setting
  const displayBookmarkPicker = displaySessionPickers.bookmark
  const displayHistoryPicker = displaySessionPickers.history
  const displayHoldPicker = displaySessionPickers.hold

  const tabsPickerKeyboardActive = paneFocus === "tabs" && isFocusedPane
  const searchPickerKeyboardActive = paneFocus === "search" && isFocusedPane
  const domPickerKeyboardActive = paneFocus === "dom" && isFocusedPane
  const settingPickerKeyboardActive = paneFocus === "setting" && isFocusedPane
  const bookmarkPickerKeyboardActive = paneFocus === "bookmark" && isFocusedPane
  const historyPickerKeyboardActive = paneFocus === "history" && isFocusedPane
  const holdPickerKeyboardActive = paneFocus === "hold" && isFocusedPane

  const tabPickerRef = useRef<TabPickerState | null>(null)
  useEffect(() => {
    tabPickerRef.current = tabPicker
  }, [tabPicker])
  const searchListPickerRef = useRef<SearchListPickerState | null>(null)
  useEffect(() => {
    searchListPickerRef.current = searchListPicker
  }, [searchListPicker])
  const domListPickerRef = useRef<DomListPickerState | null>(null)
  useEffect(() => {
    domListPickerRef.current = domListPicker
  }, [domListPicker])
  const settingListPickerRef = useRef<SettingListPickerState | null>(null)
  useEffect(() => {
    settingListPickerRef.current = settingListPicker
  }, [settingListPicker])
  const bookmarkPickerRef = useRef<BookmarkPickerState | null>(null)
  useEffect(() => {
    bookmarkPickerRef.current = bookmarkPicker
  }, [bookmarkPicker])
  const historyPickerRef = useRef<HistoryPickerState | null>(null)
  useEffect(() => {
    historyPickerRef.current = historyPicker
  }, [historyPicker])
  const onBookmarkPickerStateChange = useCallback(
    (update: (prev: BookmarkPickerState) => BookmarkPickerState) => {
      setBookmarkListPicker(sessionId, (prev: BookmarkPickerState | null) =>
        prev === null ? prev : update(prev)
      )
    },
    [sessionId, setBookmarkListPicker]
  )
  const onHistoryPickerStateChange = useCallback(
    (update: (prev: HistoryPickerState) => HistoryPickerState) => {
      setHistoryListPicker(sessionId, (prev: HistoryPickerState | null) =>
        prev === null ? prev : update(prev)
      )
    },
    [sessionId, setHistoryListPicker]
  )
  const onHoldPickerStateChange = useCallback(
    (update: (prev: HoldPickerState) => HoldPickerState) => {
      setHoldPicker(sessionId, (prev: HoldPickerState | null) =>
        prev === null ? prev : update(prev)
      )
    },
    [sessionId, setHoldPicker]
  )
  useHoldPickerAutoOpen({
    sessionId,
    isFocusedPane,
    holdPicker,
    setHoldPicker,
    onModeToolbarOrderChange
  })
  const jobRunner = useSessionJobRunner(sessionId)
  const {
    isCommandBusy,
    showCommandBusy,
    commandBusyLabel,
    beginCommandBusy,
    updateCommandBusyMessage,
    updateCommandBusyProgress,
    endCommandBusy,
    isBusyTokenActive,
    cancelCommandBusyTransfer
  } = useCommandBusyIndicator(uiSettings.locale)
  const syncLinkStatus = useSyncLinkStatus()
  const syncConnecting = syncLinkStatus.connecting
  const isCommandBusyRef = useRef(false)
  const syncConnectingRef = useRef(false)
  useEffect(() => {
    isCommandBusyRef.current = isCommandBusy
  }, [isCommandBusy])
  useEffect(() => {
    syncConnectingRef.current = syncConnecting
  }, [syncConnecting])
  const promptInputLocked = isCommandBusy || syncConnecting
  const promptBusyLabel = syncConnecting
    ? tCmd("cmd.sync.link.connecting", uiSettings.locale)
    : commandBusyLabel
  const promptShowBusyAnim = syncConnecting ? true : showCommandBusy

  const clearSearchLoadingProgressRef = useRef<() => void>(() => {})

  const cancelCommandBusy = useCallback(() => {
    const hadSearch = isJobHandleActive(jobRunner.getActive("search-list"))
    const hadRunCmd = isJobHandleActive(jobRunner.getActive("run-cmd"))
    // EN: Tunnel establishing is not cancellable via Ctrl+C — wait for DataChannel.
    if (syncConnectingRef.current && !hadSearch && !hadRunCmd && !isCommandBusyRef.current) {
      return
    }
    if (!hadSearch && !hadRunCmd && !isCommandBusyRef.current) {
      return
    }
    if (hadSearch) {
      jobRunner.cancel("search-list")
      // EN: Stop loading progress paint immediately (scan loop exits on next cancel poll).
      // JA: 進捗表示を即止め（走査ループは次の cancel ポーリングで抜ける）。
      clearSearchLoadingProgressRef.current()
    }
    if (hadRunCmd) {
      jobRunner.cancel("run-cmd")
    }
    const hadTransfer = cancelCommandBusyTransfer()
    endCommandBusy()
    if (hadTransfer) {
      void appendLogLines([tCommon("common.transfer.cancelled", uiSettings.locale)])
    } else if (hadSearch) {
      void appendLogLines([tSearch("search.cancelledCtrlC", uiSettings.locale)])
    } else {
      void appendLogLines([tShell("shell.commandBusy.cancelled", uiSettings.locale)])
    }
  }, [appendLogLines, cancelCommandBusyTransfer, endCommandBusy, jobRunner, uiSettings.locale])

  const [navActive, setNavActive] = useState(false)

  const [translateEnabled, setTranslateEnabled] = useState(false)
  const [translatePairId, setTranslatePairId] = useState<TranslationPairId>(
    DEFAULT_TRANSLATION_PAIR_ID
  )
  const translatePairIdRef = useRef<TranslationPairId>(DEFAULT_TRANSLATION_PAIR_ID)
  const [tabsPageActiveMode, setTabsPageActiveMode] = useState<TabsPageActiveMode>("auto")
  const tabsPageActiveModeRef = useRef<TabsPageActiveMode>("auto")
  const [searchPageActiveMode, setSearchPageActiveMode] = useState<SearchPageActiveMode>("auto")
  const searchPageActiveModeRef = useRef<SearchPageActiveMode>("auto")
  const [domPageActiveMode, setDomPageActiveMode] = useState<DomPageActiveMode>("auto")
  const domPageActiveModeRef = useRef<DomPageActiveMode>("auto")
  const navTranslateBlocksRef = useRef<readonly TranslationBlock[]>([])
  const flushNavTranslateRef = useRef<() => Promise<void>>(async () => {})
  const setNavTranslateCommitErrorRef = useRef<(message: string | null) => void>(() => {})
  const navPositionsRef = useRef<NavPositionsByTab>({})
  const setDetailBarId = useCallback(
    (update: SetStateAction<DetailBarId | null>) => {
      onDetailBarIdChange(update)
    },
    [onDetailBarIdChange]
  )
  const setModeToolbarOrder = useCallback(
    (update: SetStateAction<ModeToolbarId[]>) => {
      onModeToolbarOrderChange(update)
    },
    [onModeToolbarOrderChange]
  )
  const setNavArmed = useCallback(
    (armed: boolean) => {
      onNavArmedChange(armed)
    },
    [onNavArmedChange]
  )

  const domListFollowEnabled = useMemo(
    () => isDomListPickerFollowEnabled(domListPicker, paneFocus, detailBarId),
    [detailBarId, domListPicker, paneFocus]
  )

  const {
    runDomListAndShow,
    onTabsPickerFocusTabId,
    syncTabPickerOpen,
    clearTabsPickerFocusTabId,
    refreshDomViewportForPicker
  } = useDomListShell({
    sessionId,
    uiLocale: uiSettings.locale,
    jobRunner,
    domListPicker,
    domListFollowEnabled,
    appendLogLines,
    setDomListPicker,
    setModeToolbarOrder
  })
  useEffect(() => {
    if (tabPicker === null) {
      clearTabsPickerFocusTabId()
    }
  }, [tabPicker, clearTabsPickerFocusTabId])
  useEffect(() => {
    syncTabPickerOpen(tabPicker !== null)
  }, [tabPicker, syncTabPickerOpen])

  const navArmedRef = useRef(false)
  const navActiveRef = useRef(false)
  const [navRemoteTarget, setNavRemoteTargetState] = useState<NavRemoteTarget | null>(null)
  const navRemoteTargetRef = useRef<NavRemoteTarget | null>(null)
  const setNavRemoteTarget = useCallback((target: NavRemoteTarget | null) => {
    navRemoteTargetRef.current = target
    setNavRemoteTargetState(target)
  }, [])
  useEffect(() => {
    if (!navArmed) {
      setNavRemoteTarget(null)
    }
  }, [navArmed, setNavRemoteTarget])
  const navConfirmClosePendingRef = useRef<
    import("../nav/nav-confirm-close").NavConfirmClosePending | null
  >(null)
  useEffect(() => {
    navArmedRef.current = navArmed
  }, [navArmed])
  useEffect(() => {
    navActiveRef.current = navActive
  }, [navActive])

  const [sessionNameTyping, setSessionNameTyping] = useState(false)
  const sessionNameTypingRef = useRef(sessionNameTyping)
  sessionNameTypingRef.current = sessionNameTyping
  const dialogueActiveRef = useRef(false)

  const currentSessionDisplayName = useMemo(() => {
    const index = sessionOrder.indexOf(sessionId)
    return resolveSessionDisplayName({
      sessionId,
      index: index >= 0 ? index + 1 : 1,
      namesById: sessionNamesById,
      pickers: sessionPickers,
      navArmed: navArmedByLeaf[sessionId] ?? false,
      logs: sessionLogsById[sessionId] ?? []
    })
  }, [sessionId, sessionOrder, sessionNamesById, sessionLogsById, sessionPickers, navArmedByLeaf])
  const currentSessionDisplayNameRef = useRef(currentSessionDisplayName)
  currentSessionDisplayNameRef.current = currentSessionDisplayName

  const {
    mode,
    setMode,
    line,
    setLine,
    cursorPos,
    selectionStart,
    setCursorPos,
    setPromptSelection,
    isComposing,
    setIsComposing,
    compositionAnchor,
    setCompositionAnchor,
    localCompletion,
    histNavIndex,
    setHistNavIndex,
    histDraft,
    setHistDraft,
    skipHistResetRef,
    iSearchCycle,
    setISearchCycle,
    iSearchSnapshot,
    setISearchSnapshot,
    iSearchMatches,
    iSearchPreview,
    tabPressSeqRef,
    lineRef,
    cursorRef,
    navPromptSnapRef,
    completionCandidatesRef,
    imeRef,
    isComposingRef,
    compositionStartSnapshotRef,
    cursorMirrorCellRef,
    subCmdPickerHostRef,
    mirror,
    promptLine
  } = useShellPromptCore({ history, completionCandidates })

  const navReloadTabMeta = useMemo(
    () => new Map(navReloadTabMetaRef.current),
    // EN: Refresh chip faces when picker fills meta, or when line tokens change.
    [navReloadTabMetaRev, line]
  )

  useEffect(() => {
    const spans = findNavReloadTabTokenSpans(line)
    const missing = spans.filter((s) => !navReloadTabMetaRef.current.has(s.tabId))
    if (missing.length === 0) {
      return
    }
    let cancelled = false
    void (async () => {
      let added = false
      for (const span of missing) {
        if (cancelled) {
          return
        }
        try {
          const tab = await chrome.tabs.get(span.tabId)
          if (cancelled || navReloadTabMetaRef.current.has(span.tabId)) {
            continue
          }
          const title = (tab.title ?? "").trim() || "(no title)"
          const rawUrl = typeof tab.url === "string" ? tab.url : ""
          navReloadTabMetaRef.current.set(span.tabId, {
            title,
            faviconSrc: resolveTabFaviconSrc(rawUrl, tab.favIconUrl),
            label: title,
            url: rawUrl
          })
          added = true
        } catch {
          /* EN: Tab may already be closed — keep token fallback face. */
        }
      }
      if (added && !cancelled) {
        setNavReloadTabMetaRev((n) => n + 1)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [line])

  const submitLineRef = useRef<() => void>(() => {})
  const submitConstructedLineRef = useRef<(line: string) => void>(() => {})
  const submitConstructedLineEarly = useCallback((nextLine: string) => {
    submitConstructedLineRef.current(nextLine)
  }, [])

  const promptFootSignature = useMemo(
    () =>
      [
        modeToolbarOrder.join(","),
        detailBarId ?? "",
        paneFocus,
        settingListPicker !== null ? "1" : "0",
        bookmarkPicker !== null ? "1" : "0",
        historyPicker !== null ? "1" : "0",
        holdPicker !== null ? "1" : "0",
        tabPicker !== null ? "1" : "0",
        searchListPicker !== null ? "1" : "0",
        domListPicker !== null ? "1" : "0",
        navArmed ? "1" : "0",
        navActive ? "1" : "0",
        mode,
        String(line.length)
      ].join("|"),
    [
      modeToolbarOrder,
      detailBarId,
      paneFocus,
      settingListPicker,
      bookmarkPicker,
      historyPicker,
      holdPicker,
      tabPicker,
      searchListPicker,
      domListPicker,
      navArmed,
      navActive,
      mode,
      line.length
    ]
  )

  const { scrollRef, scrollAnchorRef, logScrollable, scrollPromptFootIntoView } = useLogScroll({
    lines,
    mode,
    line,
    postUpgradeBanner,
    promptFootSignature
  })

  const {
    currentTabTitle: navCurrentTabTitle,
    overlayError: navOverlayError,
    activateError: navActivateError,
    typingMode: navPageTyping,
    typingMultiline: navTypingMultiline,
    menuOpen: navMenuOpen,
    textSelPhase: navTextSelPhase,
    jumpMode: navJumpMode,
    jumpQuery: navJumpQuery,
    jumpFilter: navJumpFilter,
    targetLabel: navTargetLabel,
    jumpMatchCount: navJumpMatchCount,
    jumpInputRef: navJumpInputRef,
    onJumpQueryChange: navOnJumpQueryChange,
    onJumpInputKeyDown: navOnJumpInputKeyDown,
    toggleActive: toggleNavActive,
    teardownAll: teardownNav,
    navKeyboardEnabled,
    navTypingMode,
    textSelPicking: navTextSelPicking
  } = useNavMode({
    armed: navArmed,
    active: navActive,
    setActive: setNavActive,
    isFocusedPane,
    paneFocus,
    positionsRef: navPositionsRef,
    translateAssistActive: translateEnabled,
    getTypingBuffer: () => imeRef.current?.value ?? lineRef.current,
    resolveTypingCommitText: async () => {
      const raw = imeRef.current?.value ?? lineRef.current
      if (!translateEnabledRef.current) {
        return raw
      }
      await flushNavTranslateRef.current()
      try {
        setNavTranslateCommitErrorRef.current(null)
        return await buildEnglishCommitText(
          raw,
          navTranslateBlocksRef.current,
          translatePairIdRef.current
        )
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e)
        setNavTranslateCommitErrorRef.current(`commit failed: ${msg}`)
        throw e
      }
    },
    uiLocale: uiSettings.locale,
    hostTabId: null,
    submitConstructedLine: submitConstructedLineEarly,
    remoteTarget: navRemoteTarget
  })

  const navTextSelDone = navTextSelPhase === "done"

  const {
    blocks: navTranslateBlocks,
    busy: navTranslateBusy,
    translatePending: navTranslatePending,
    statusNote: navTranslateStatus,
    resetSession: resetNavTranslateSession,
    flushPendingTranslations: flushNavTranslatePending,
    setCommitError: setNavTranslateCommitError
  } = useSentenceTranslate({
    active: navPageTyping && translateEnabled,
    buffer: line,
    isComposing,
    pairId: translatePairId
  })

  useEffect(() => {
    translateEnabledRef.current = translateEnabled
  }, [translateEnabled])

  useEffect(() => {
    translatePairIdRef.current = translatePairId
  }, [translatePairId])

  useEffect(() => {
    navTranslateBlocksRef.current = navTranslateBlocks
  }, [navTranslateBlocks])

  useEffect(() => {
    flushNavTranslateRef.current = flushNavTranslatePending
  }, [flushNavTranslatePending])

  useEffect(() => {
    setNavTranslateCommitErrorRef.current = setNavTranslateCommitError
  }, [setNavTranslateCommitError])

  useEffect(() => {
    void loadTranslateSettings().then((s) => {
      setTranslateEnabled(s.enabled)
      setTranslatePairId(s.pair)
      if (s.enabled) {
        setModeToolbarOrder((prev) => activateModeToolbar(prev, "translate"))
      }
    })
    void loadTabsPickerSettings().then((s) => {
      setTabsPageActiveMode(s.pageActive)
      tabsPageActiveModeRef.current = s.pageActive
    })
    void loadSearchPickerSettings().then((s) => {
      setSearchPageActiveMode(s.pageActive)
      searchPageActiveModeRef.current = s.pageActive
    })
    void loadDomPickerSettings().then((s) => {
      setDomPageActiveMode(s.pageActive)
      domPageActiveModeRef.current = s.pageActive
    })
  }, [])

  useEffect(() => {
    tabsPageActiveModeRef.current = tabsPageActiveMode
  }, [tabsPageActiveMode])

  useEffect(() => {
    searchPageActiveModeRef.current = searchPageActiveMode
  }, [searchPageActiveMode])

  useEffect(() => {
    domPageActiveModeRef.current = domPageActiveMode
  }, [domPageActiveMode])

  const {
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
  } = usePromptPickers({
    sessionId,
    mode,
    line,
    cursorPos,
    isComposing,
    localCompletion,
    sessionListRows,
    navPageTyping,
    paneFocusRef,
    sessionNameTypingRef,
    dialogueActiveRef,
    scrollRef,
    cursorMirrorCellRef,
    subCmdPickerHostRef,
    navReloadTabMetaRef,
    onNavReloadTabMetaUpdated
  })

  const tutorialTokenPicker =
    subCmdPicker === null
      ? null
      : { tier: subCmdPicker.tier, candidates: subCmdPicker.candidates }
  const {
    view: tutorialView,
    startTutorial,
    skipTutorial
  } = useTutorialRuntime({
    promptLine: line,
    tokenPicker: tutorialTokenPicker,
    tabsPickerOpen: tabPicker !== null,
    enableFirstRunAutoStart: hostKind === "popup"
  })

  const {
    searchLoadingProgressLines,
    showSearchListPatternPlaceholder,
    runSearchListSearch,
    cancelSearchPageScan,
    onOpenSearchPickerEntry,
    clearSearchLoadingProgress
  } = useSearchListShell({
    sessionId,
    uiLocale: uiSettings.locale,
    jobRunner,
    line,
    cursorPos,
    appendLogLines,
    setSearchListPicker,
    setModeToolbarOrder,
    setSubCmdPicker,
    searchListPickerRef,
    beginCommandBusy,
    endCommandBusy,
    submitConstructedLine: submitConstructedLineEarly
  })
  clearSearchLoadingProgressRef.current = clearSearchLoadingProgress

  const { runSnapshotSave } = useSnapshotSaveShell({
    sessionId,
    uiLocale: uiSettings.locale,
    appendLogLines,
    beginCommandBusy,
    endCommandBusy,
    isBusyTokenActive
  })
  const { runSnapshotRulePick } = useSnapshotRulePickShell({
    sessionId,
    uiLocale: uiSettings.locale,
    appendLogLines,
    submitConstructedLine: submitConstructedLineEarly
  })

  const focusPromptNow = useCallback(() => {
    // EN: `| picker` / activatePaneFocus leaves paneFocus on a picker; compound
    // completion still calls focusPrompt — do not yank the hidden picker IME
    // (needed for `/` search) back to the prompt while the column stays "focused".
    if (!shouldFocusPromptIme(paneFocusRef.current)) {
      return
    }
    imeRef.current?.focus({ preventScroll: true })
  }, [])

  const focusPrompt = useCallback(() => {
    requestAnimationFrame(() => focusPromptNow())
  }, [focusPromptNow])

  const navPageTypingRef = useRef(navPageTyping)
  navPageTypingRef.current = navPageTyping
  const {
    dialogueAsk,
    startDialogue,
    answerDialogueText,
    submitDialogueSecret,
    cancelDialogue
  } = useDialogueHost({
    locale: uiSettings.locale,
    appendLogLines,
    focusPrompt,
    beginCommandBusy,
    endCommandBusy,
    isNavTyping: () => navPageTypingRef.current,
    dialogueActiveRef
  })

  const {
    promptPaneFocused,
    pickerPulseSlot,
    pickerColumnOrder,
    activatePaneFocus,
    activateDetailBar,
    enterPickerFromDetailBar,
    exitPickerToDetailBar,
    exitDetailBarToTerminal,
    closeSettingPickerColumn,
    closeBookmarkPickerColumn,
    closeHistoryPickerColumn,
    focusPickerSlot,
    handleToggleNavActive
  } = usePaneFocusController({
    sessionId,
    isFocusedPane,
    paneFocus,
    onPaneFocusChange: onPaneFocusChangeEager,
    detailBarId,
    setDetailBarId,
    modeToolbarOrder,
    setModeToolbarOrder,
    sessionPickers,
    navArmed,
    navActive,
    navArmedRef,
    navActiveRef,
    navPageTyping,
    navTypingMode,
    navMenuOpen,
    navTextSelPicking,
    navTextSelDone,
    sessionNameTyping,
    mode,
    subCmdPicker,
    sessionListPickerOpen,
    tabPicker,
    searchListPicker,
    domListPicker,
    settingListPicker,
    bookmarkPicker,
    historyPicker,
    holdPicker,
    translateEnabled,
    translatePairIdRef,
    tabsPageActiveModeRef,
    searchPageActiveModeRef,
    domPageActiveModeRef,
    setTabsPageActiveMode,
    setSearchPageActiveMode,
    setDomPageActiveMode,
    setTranslatePairId,
    toggleNavActive,
    resetNavTranslateSession,
    lineRef,
    cursorRef,
    setCursorPos,
    imeRef,
    tabPickerInputRef,
    searchPickerInputRef,
    domPickerInputRef,
    settingPickerInputRef,
    bookmarkPickerInputRef,
    historyPickerInputRef,
    holdPickerInputRef,
    pickersForColumnOrder,
    openPickers,
    focusPrompt,
    closePromptPickerUi,
    setSettingListPicker,
    setBookmarkListPicker,
    setHistoryListPicker,
    uiLocale: uiSettings.locale,
    jobRunner,
    appendLogLines,
    setTabPicker,
    setSearchListPicker,
    setDomListPicker,
    clearSearchLoadingProgress,
    teardownNav,
    navPositionsRef,
    setNavArmed,
    setNavActive
  })



  const {
    onSettingPickerStateChange,
    onSettingPickerRowAction,
    onSettingPickerApplyEdit,
    onSettingPickerEditInvalid
  } = useSettingPickerShell({
    sessionId,
    uiLocale: uiSettings.locale,
    appendLogLines,
    setSettingListPicker,
    settingListPickerRef,
    submitConstructedLine: submitConstructedLineEarly
  })

  useEffect(() => {
    if (!isFocusedPane || !externalSettingsRecovery.pending) {
      return
    }
    if (externalSettingsRecovery.announcedRef.current) {
      return
    }
    externalSettingsRecovery.announcedRef.current = true
    void appendLogLines(
      externalSettingsRecoveryLogLines(
        uiSettings.locale,
        externalSettingsRecovery.directoryName,
        externalSettingsRecovery.missing
      )
    )
  }, [
    appendLogLines,
    externalSettingsRecovery,
    isFocusedPane,
    uiSettings.locale
  ])

  useEffect(() => {
    const lines = externalSettingsRecovery.loadErrorLogLines
    if (!isFocusedPane || !lines) {
      return
    }
    if (externalSettingsRecovery.loadErrorAnnouncedRef.current) {
      return
    }
    externalSettingsRecovery.loadErrorAnnouncedRef.current = true
    void appendLogLines([...lines])
  }, [appendLogLines, externalSettingsRecovery, isFocusedPane])

  const openSessionListPicker = useCallback(() => {
    openSessionPicker("list")
  }, [openSessionPicker])

  const syncPromptDom = useCallback((nextLine: string, cursor: number) => {
    const ta = imeRef.current
    if (!ta) {
      return
    }
    ta.value = nextLine
    const pos = Math.max(0, Math.min(cursor, nextLine.length))
    ta.setSelectionRange(pos, pos)
  }, [])

  const submitConstructedLine = useCallback(
    (nextLine: string) => {
      lineRef.current = nextLine
      setLine(nextLine)
      setCursorPos(nextLine.length)
      syncPromptDom(nextLine, nextLine.length)
      queueMicrotask(() => {
        submitLineRef.current()
      })
    },
    [setCursorPos, setLine, syncPromptDom]
  )
  submitConstructedLineRef.current = submitConstructedLine

  const {
    closeSessionNameTyping,
    openSessionNameTyping,
    saveSessionDisplayName,
    closeSessionListPicker,
    switchSessionFromListPicker,
    applySessionSwitchPick
  } = useSessionPromptActions({
    sessionId,
    sessionListRows,
    uiLocale: uiSettings.locale,
    appendCommandToHistory,
    appendLogLines,
    onActivateSession,
    onSetSessionDisplayName,
    focusPrompt,
    setSubCmdPicker,
    setLine,
    setCursorPos,
    setPromptSelection,
    setHistNavIndex,
    tabPressSeqRef,
    lineRef,
    imeRef,
    currentSessionDisplayNameRef,
    sessionListPickerDismissedRef,
    sessionListRowsRef,
    sessionListPickerRowsRef,
    sessionPickerVariantRef,
    setSessionListPickerHi,
    setSessionPickerVariant,
    setSessionNameTyping,
    sessionNameTypingRef,
    submitConstructedLine
  })

  const { submitLine } = useCommandDispatch({
    sessionId,
    sessionOrderLength,
    hostKind,
    applyRunCmdPatches,
    mode,
    iSearchMatches,
    iSearchCycle,
    iSearchSnapshot,
    sessionListRows,
    uiSettings,
    navArmedRef,
    navActiveRef,
    navPositionsRef,
    jobRunner,
    beginCommandBusy,
    updateCommandBusyMessage,
    updateCommandBusyProgress,
    endCommandBusy,
    isCommandBusy: () => isCommandBusyRef.current,
    isBusyTokenActive,
    cancelCommandBusy,
    tabPickerRef,
    searchListPickerRef,
    domListPickerRef,
    settingListPickerRef,
    bookmarkPickerRef,
    historyPickerRef,
    tabsPageActiveModeRef,
    domPageActiveModeRef,
    translatePairIdRef,
    promptLine,
    syncPromptDom,
    allowEmptyFirstPickerSyncRef,
    imeTokenPickerDismissedRef,
    tabPressSeqRef,
    lineRef,
    sessionListPickerDismissedRef,
    sessionNameTypingRef,
    sessionListPickerHiRef,
    setTabsPageActiveMode,
    setDomPageActiveMode,
    switchSessionFromListPicker,
    setMode,
    setLine,
    setCursorPos,
    setISearchCycle,
    setHistNavIndex,
    focusPrompt,
    appendCommandToHistory,
    appendLogLines,
    setModeToolbarOrder,
    setNavArmed,
    setNavActive,
    setNavRemoteTarget,
    navRemoteTargetRef,
    setTranslateEnabled,
    setTranslatePairId,
    resetNavTranslateSession,
    activatePaneFocus,
    teardownNav,
    clearSearchLoadingProgress,
    closeSettingPickerColumn,
    closeBookmarkPickerColumn,
    closeHistoryPickerColumn,
    replaceUiSettingsState,
    submitConstructedLine,
    setTabPicker,
    setSearchListPicker,
    setDomListPicker,
    setSettingListPicker,
    setBookmarkListPicker,
    setHistoryListPicker,
    openSessionListPicker,
    setSubCmdPicker,
    runDomListAndShow,
    runSearchListSearch,
    runSnapshotSave,
    runSnapshotRulePick,
    syncImeTokenPicker,
    openSessionNameTyping,
    saveSessionDisplayName,
    onSetSessionDisplayName,
    onActivateSession,
    externalSettingsRecoveryPendingRef: externalSettingsRecovery.pendingRef,
    submitExternalSettingsRecoveryAnswer: externalSettingsRecovery.submitRecoveryAnswer,
    navConfirmClosePendingRef,
    startTutorial,
    skipTutorial,
    dialogueActiveRef,
    startDialogue,
    answerDialogueText
  })
  submitLineRef.current = submitLine

  const getPromptLockedPrefix = useCallback((): string | null => {
    // EN: Close confirm uses log + free y/n (not a locked prompt prefix).
    return null
  }, [])

  const {
    applyPromptLine,
    onImeInput,
    onImeSelect,
    onBeforeInput,
    onPaste,
    onCompositionStart,
    onCompositionUpdate,
    onCompositionEnd
  } = useNavPromptBridge({
    navPageTyping,
    navTypingMultiline,
    mode,
    promptPaneFocused,
    isComposing,
    lineRef,
    cursorRef,
    imeRef,
    isComposingRef,
    compositionStartSnapshotRef,
    navPromptSnapRef,
    skipHistResetRef,
    tabPressSeqRef,
    allowEmptyFirstPickerSyncRef,
    imeTokenPickerDismissedRef,
    sessionListPickerDismissedRef,
    setSubCmdPicker,
    setHistNavIndex,
    setISearchCycle,
    setLine,
    setCursorPos,
    setPromptSelection,
    setIsComposing,
    setCompositionAnchor,
    syncImeTokenPicker,
    focusPrompt,
    resetNavTranslateSession,
    getPromptLockedPrefix
  })

  const insertPrintableWhenReclaiming = useCallback(
    (ch: string) => {
      const ta = imeRef.current
      const base = ta?.value ?? lineRef.current
      const locked = getPromptLockedPrefix()
      let start = ta?.selectionStart ?? cursorRef.current
      let end = ta?.selectionEnd ?? cursorRef.current
      if (locked && locked.length > 0) {
        start = Math.max(start, locked.length)
        end = Math.max(end, locked.length)
      }
      const nextLine = base.slice(0, start) + ch + base.slice(end)
      const nextCursor = start + ch.length
      if (ta) {
        ta.value = nextLine
      }
      applyPromptLine(nextLine, nextCursor, ta)
    },
    [applyPromptLine, cursorRef, getPromptLockedPrefix, imeRef, lineRef]
  )

  const deleteBackwardWhenReclaiming = useCallback(() => {
    const ta = imeRef.current
    const base = ta?.value ?? lineRef.current
    const start = ta?.selectionStart ?? cursorRef.current
    const end = ta?.selectionEnd ?? cursorRef.current
    const locked = getPromptLockedPrefix()
    if (
      locked &&
      locked.length > 0 &&
      lockedPrefixBlocksDelete(
        locked,
        start,
        end,
        start !== end ? "deleteByCut" : "deleteContentBackward"
      )
    ) {
      applyPromptLine(base, Math.max(locked.length, start), ta)
      return
    }
    if (start !== end) {
      const nextLine = base.slice(0, start) + base.slice(end)
      if (ta) {
        ta.value = nextLine
      }
      applyPromptLine(nextLine, start, ta)
      return
    }
    if (start <= 0) {
      return
    }
    const blocked = deleteNavReloadTabBlockAtCursor(base, start)
    if (blocked) {
      if (ta) {
        ta.value = blocked.line
      }
      applyPromptLine(blocked.line, blocked.cursor, ta)
      return
    }
    const nextLine = base.slice(0, start - 1) + base.slice(start)
    const nextCursor = start - 1
    if (ta) {
      ta.value = nextLine
    }
    applyPromptLine(nextLine, nextCursor, ta)
  }, [applyPromptLine, cursorRef, getPromptLockedPrefix, imeRef, lineRef])

  const deleteForwardWhenReclaiming = useCallback(() => {
    const ta = imeRef.current
    const base = ta?.value ?? lineRef.current
    const start = ta?.selectionStart ?? cursorRef.current
    const end = ta?.selectionEnd ?? cursorRef.current
    const locked = getPromptLockedPrefix()
    if (
      locked &&
      locked.length > 0 &&
      lockedPrefixBlocksDelete(
        locked,
        start,
        end,
        start !== end ? "deleteByCut" : "deleteContentForward"
      )
    ) {
      applyPromptLine(base, Math.max(locked.length, start), ta)
      return
    }
    if (start !== end) {
      const nextLine = base.slice(0, start) + base.slice(end)
      if (ta) {
        ta.value = nextLine
      }
      applyPromptLine(nextLine, start, ta)
      return
    }
    if (start >= base.length) {
      return
    }
    const blocked = deleteNavReloadTabBlockForwardAtCursor(base, start)
    if (blocked) {
      if (ta) {
        ta.value = blocked.line
      }
      applyPromptLine(blocked.line, blocked.cursor, ta)
      return
    }
    const nextLine = base.slice(0, start) + base.slice(start + 1)
    if (ta) {
      ta.value = nextLine
    }
    applyPromptLine(nextLine, start, ta)
  }, [applyPromptLine, cursorRef, getPromptLockedPrefix, imeRef, lineRef])

  usePromptTypingFocus({
    enabled: promptPaneFocused,
    imeRef,
    logScrollRef: scrollRef,
    focusPromptNow,
    scrollPromptFootIntoView,
    insertPrintableWhenReclaiming,
    deleteBackwardWhenReclaiming,
    deleteForwardWhenReclaiming
  })

  const { onKeyDown } = useShellKeyboard({
    navPageTyping,
    navTypingMultiline,
    promptPaneFocused,
    sessionNameTypingRef,
    dialogueActiveRef,
    cancelDialogue,
    mode,
    history,
    histNavIndex,
    histDraft,
    iSearchMatches,
    iSearchSnapshot,
    iSearchCycle,
    navArmed,
    isFocusedPane,
    paneFocus,
    navKeyboardEnabled,
    navTypingMode,
    navMenuOpen,
    navTextSelPicking,
    navTextSelDone,
    navTextSelPhase,
    tabPicker,
    sidePickerOpen,
    sessionId,
    lineRef,
    cursorRef,
    imeRef,
    paneFocusRef,
    tabPressSeqRef,
    allowEmptyFirstPickerSyncRef,
    tabPickerOpenRequestRef,
    imeTokenPickerDismissedRef,
    sessionListPickerDismissedRef,
    completionCandidatesRef,
    subCmdPickerRef,
    sessionListPickerHiRef,
    sessionListPickerRowsRef,
    sessionPickerVariantRef,
    tabPickerRef,
    searchListPickerRef,
    jobRunner,
    setLine,
    setCursorPos,
    setMode,
    setHistNavIndex,
    setHistDraft,
    setISearchCycle,
    setISearchSnapshot,
    setSubCmdPicker,
    setSessionListPickerHi,
    skipHistResetRef,
    focusPrompt,
    submitLine,
    syncImeTokenPicker,
    dismissImeTokenPicker,
    cancelSearchPageScan,
    cancelCommandBusy,
    isCommandBusy: () => isCommandBusyRef.current || syncConnectingRef.current,
    closeSessionNameTyping,
    closeSessionListPicker,
    applySessionSwitchPick,
    switchSessionFromListPicker,
    handleToggleNavActive,
    promptLine,
    getPromptLockedPrefix
  })

  /** EN: Controlled `value` fights browser/IME inserts during nav page-field typing. */
  const shellScrollClassName = `bmxt-scroll bmxt-shell ${logScrollable ? "bmxt-scroll--scrollable" : "bmxt-scroll--noscroll"}`

  const showWelcome = useMemo(() => hasOnlyActivityLines(lines), [lines])

  const shellContent = (
    <>
        {upgradeBannerReady && (showWelcome || postUpgradeBanner) ? (
          <div className="bmxt-hint">
            {tShell("shell.welcome", uiSettings.locale)}
            <br />
            {tShell("shell.helpHint", uiSettings.locale)}
            <br />
            <ShellSupportLinks locale={uiSettings.locale} />
            <br />
            <br />
            {tShell("shell.reloadHint", uiSettings.locale)}
          </div>
        ) : null}
        {upgradeBannerReady && postUpgradeBanner ? (
          <div className="bmxt-version-upgrade">
            <div className="bmxt-version-upgrade-title">
              {versionUpgradeTitle(uiSettings.locale, postUpgradeBanner.version)}
            </div>
            <div className="bmxt-version-upgrade-notes">
              {formatBulletedLines(postUpgradeBanner, uiSettings.locale).map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
          </div>
        ) : null}
        {tutorialView ? (
          <TutorialCoachPanel view={tutorialView} onSkip={skipTutorial} />
        ) : null}
        {lines.length > 0 ? <TerminalLogLines lines={lines} /> : null}
        {mode === "isearch" ? (
          <div className="bmxt-isearch">
            <span className="bmxt-isearch-label">(reverse-i-search)&apos;</span>
            <span className="bmxt-isearch-query">{line}</span>
            <span className="bmxt-isearch-label">&apos;: </span>
            <span className="bmxt-isearch-match">
              {iSearchMatches.length === 0
                ? "(no match)"
                : iSearchPreview ?? "(no match)"}
            </span>
            <span className="bmxt-isearch-hint">
              {" "}
              Ctrl+R older · ↑ newer · ↓ older · Enter · Esc
            </span>
          </div>
        ) : null}
        {dialogueAsk !== null && dialogueAsk.kind === "secret" && !promptInputLocked ? (
          <SecretPromptInput
            label={dialogueAsk.label}
            hint={tPrompt("prompt.dialogue.secretHint", uiSettings.locale)}
            promptPaneFocused={promptPaneFocused}
            approvalActive={approvalActive}
            onSubmit={submitDialogueSecret}
            onCancel={cancelDialogue}
          />
        ) : (
        <PromptInput
          mode={mode}
          line={line}
          cursorPos={cursorPos}
          selectionStart={selectionStart}
          isComposing={isComposing}
          promptPaneFocused={promptPaneFocused}
          navPageTyping={navPageTyping}
          navTypingMultiline={navTypingMultiline}
          sessionNameTyping={sessionNameTyping}
          dialoguePlaceholder={
            dialogueAsk !== null && dialogueAsk.kind === "text"
              ? tPrompt("prompt.dialogue.placeholder", uiSettings.locale, { label: dialogueAsk.label })
              : null
          }
          approvalActive={approvalActive}
          showSearchListPatternPlaceholder={showSearchListPatternPlaceholder}
          isCommandBusy={promptInputLocked}
          showCommandBusy={promptShowBusyAnim}
          commandBusyLabel={promptBusyLabel}
          mirror={mirror}
          uiLocale={uiSettings.locale}
          imeRef={imeRef}
          cursorMirrorCellRef={cursorMirrorCellRef}
          subCmdPickerHostRef={subCmdPickerHostRef}
          promptPickerOpen={promptPickerOpen}
          promptPickerScopeId={promptPickerScopeId}
          subCmdPickerScopeId={subCmdPickerScopeId}
          subCmdPicker={subCmdPicker}
          sessionListPickerHi={sessionListPickerHi}
          sessionListPickerRows={sessionListPickerRows}
          sessionPickerVariant={sessionPickerVariant}
          navReloadTabMeta={navReloadTabMeta}
          onImeInput={onImeInput}
          onBeforeInput={onBeforeInput}
          onImeSelect={onImeSelect}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onCompositionStart={onCompositionStart}
          onCompositionUpdate={onCompositionUpdate}
          onCompositionEnd={onCompositionEnd}
        />
        )}
        <SyncHandshakeBar
          locale={uiSettings.locale}
          appendLogLines={appendLogLines}
          focusPrompt={focusPrompt}
        />
        {navPageTyping && translateEnabled ? (
          <TranslationStrip
            pairId={translatePairId}
            buffer={line}
            blocks={navTranslateBlocks}
            busy={navTranslateBusy}
            translatePending={navTranslatePending}
            statusNote={navTranslateStatus}
          />
        ) : null}
        <ModeStatusBarStack
          order={modeToolbarOrder}
          focusedDetailBarId={detailBarId}
          detailBarFocusActive={paneFocus === "detailBar"}
          nav={{
            armed: navArmed,
            active: navActive,
            typingMode: navPageTyping,
            typingMultiline: navTypingMultiline,
            menuOpen: navMenuOpen,
            textSelPhase: navTextSelPhase,
            jumpMode: navJumpMode,
            jumpQuery: navJumpQuery,
            jumpFilter: navJumpFilter,
            jumpMatchCount: navJumpMatchCount,
            targetLabel: navTargetLabel,
            activateError: navActivateError,
            jumpInputRef: navJumpInputRef,
            onJumpQueryChange: navOnJumpQueryChange,
            onJumpInputKeyDown: navOnJumpInputKeyDown,
            tabTitle: navCurrentTabTitle,
            overlayError: navOverlayError
          }}
          translate={{
            pairId: translatePairId,
            enabled: translateEnabled,
            navTypingAssist: navPageTyping && translateEnabled,
            navTypingMultiline: navTypingMultiline,
            busy: navTranslateBusy,
            statusNote: navTranslateStatus
          }}
          tabs={{
            pickerOpen: tabPicker !== null,
            pageActiveMode: tabsPageActiveMode
          }}
          search={{
            pickerOpen: searchListPicker !== null,
            pattern: searchListPicker?.pattern,
            phase: searchListPicker?.phase,
            pageActiveMode: searchPageActiveMode
          }}
          dom={{
            pickerOpen: domListPicker !== null,
            kind: domListPicker?.kind === "prompt" ? "prompt" : "lines",
            pageActiveMode: domPageActiveMode
          }}
          setting={{
            pickerOpen: settingListPicker !== null
          }}
          bookmark={{
            pickerOpen: bookmarkPicker !== null
          }}
          history={{
            pickerOpen: historyPicker !== null
          }}
          hold={{
            pickerOpen: holdPicker !== null
          }}
        />
        <div ref={scrollAnchorRef} className="bmxt-scroll-anchor" aria-hidden />
    </>
  )

  return (
    <div className="bmxt-shell-root" data-bmxt-watch={sessionGrants.watch ? "" : undefined}>
      <div
        className="bmxt-terminal-split"
        data-bmxt-session-id={sessionId}
        data-bmxt-leaf-focused={isFocusedPane ? "" : undefined}>
        <div
          className={`bmxt-split-terminal-pane${promptPaneFocused ? " bmxt-split-pane--focused" : ""}`}
          onMouseDown={(e) => {
            if (e.button !== 0) {
              return
            }
            if (!(e.target instanceof Element)) {
              return
            }
            if (e.target.closest("a, button, input, textarea, select")) {
              return
            }
            // EN: Nav cursor ON keeps detail-bar focus — do not yank to the prompt (typing is the exception).
            if (navActive && !navPageTyping) {
              return
            }
            // EN: Log-line mousedown must not yank IME focus — drag-select needs it.
            // Typing / non-select mouseup reclaim focus via usePromptTypingFocus.
            if (e.target.closest(".bmxt-out-line, .bmxt-hint, .bmxt-version-upgrade")) {
              if (paneFocus !== "terminal") {
                activatePaneFocus("terminal")
              }
              return
            }
            if (paneFocus !== "terminal") {
              activatePaneFocus("terminal")
              return
            }
            focusPromptNow()
          }}>
          <SyncLinkStatusBar locale={uiSettings.locale} />
          <VaultStatusBar locale={uiSettings.locale} />
          <WindowGrantBar locale={uiSettings.locale} />
          <div ref={scrollRef} className={shellScrollClassName} tabIndex={-1}>
            {shellContent}
          </div>
        </div>
        <PickerRail
          railPickers={railPickers}
          railExpanded={railExpanded}
          columnOrder={pickerColumnOrder}
          pulseSlot={pickerPulseSlot}
          sessionId={sessionId}
          isFocusedPane={isFocusedPane}
          paneFocus={paneFocus}
          activatePaneFocus={activatePaneFocus}
          onExitToDetailBar={exitPickerToDetailBar}
          onCancelSearchInFlight={cancelSearchPageScan}
          tabPicker={displayTabPicker}
          searchListPicker={displaySearchListPicker}
          searchLoadingProgressLines={searchLoadingProgressLines}
          domListPicker={displayDomListPicker}
          settingListPicker={displaySettingListPicker}
          bookmarkPicker={displayBookmarkPicker}
          historyPicker={displayHistoryPicker}
          holdPicker={displayHoldPicker}
          tabsPickerKeyboardActive={tabsPickerKeyboardActive}
          searchPickerKeyboardActive={searchPickerKeyboardActive}
          domPickerKeyboardActive={domPickerKeyboardActive}
          settingPickerKeyboardActive={settingPickerKeyboardActive}
          bookmarkPickerKeyboardActive={bookmarkPickerKeyboardActive}
          historyPickerKeyboardActive={historyPickerKeyboardActive}
          holdPickerKeyboardActive={holdPickerKeyboardActive}
          tabPickerInputRef={tabPickerInputRef}
          searchPickerInputRef={searchPickerInputRef}
          domPickerInputRef={domPickerInputRef}
          settingPickerInputRef={settingPickerInputRef}
          bookmarkPickerInputRef={bookmarkPickerInputRef}
          historyPickerInputRef={historyPickerInputRef}
          holdPickerInputRef={holdPickerInputRef}
          onBookmarkPickerStateChange={onBookmarkPickerStateChange}
          onHistoryPickerStateChange={onHistoryPickerStateChange}
          onHoldPickerStateChange={onHoldPickerStateChange}
          onSettingPickerStateChange={onSettingPickerStateChange}
          onSettingPickerRowAction={onSettingPickerRowAction}
          onSettingPickerApplyEdit={onSettingPickerApplyEdit}
          onSettingPickerEditInvalid={onSettingPickerEditInvalid}
          onAppendLog={appendLogLines}
          onRefreshTabPickerRows={refreshTabPickerRows}
          scheduleRefreshTabPickerRows={scheduleTabPickerRowsRefresh}
          onOpenSearchEntry={(entry, matchIndex, destination) =>
            void onOpenSearchPickerEntry(entry, matchIndex, destination)
          }
          onDomRetry={() => {
            if (domListPicker?.kind !== "prompt") {
              return
            }
            const cl = domListPicker.commandLine
            setDomListPicker(sessionId, {
              kind: "lines",
              lines: [tDomPrompt("domPrompt.retrying", uiSettings.locale)],
              commandLine: cl
            })
            void runDomListAndShow(cl, cl, false)
          }}
          onSubmitDomJumpCommand={submitConstructedLineEarly}
          submitConstructedLine={submitConstructedLineEarly}
          onTabsPickerFocusTabId={onTabsPickerFocusTabId}
          onRefreshDomViewport={(state) => refreshDomViewportForPicker(state)}
          onApplyDomViewportCapture={(capture) => {
            setDomListPicker(sessionId, (prev) => {
              if (!prev || prev.kind !== "lines") {
                return prev
              }
              return {
                ...prev,
                lines: capture.lines,
                jumpPaths: capture.jumpPaths,
                headerLineCount: capture.headerLineCount
              }
            })
          }}
          tabsPageActiveMode={tabsPageActiveMode}
          searchPageActiveMode={searchPageActiveMode}
          domPageActiveMode={domPageActiveMode}
        />
      </div>
    </div>
  )
}
