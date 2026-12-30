import type { TransferScope } from "../../../file-transfer/transfer-scope.ts"
import type { SessionPatch } from "../../terminal-sessions/session-patches"
import type { ExternalSettingsRecoveryAnswerResult } from "../../../setting/external-settings-startup"
import type { JobRunner } from "../../../job"
import type { SessionListRow } from "../../../session"
import type { UiSettings } from "../../../setting/settings"
import type { UiLocale } from "../../../setting/locale"
import type { TranslationPairId } from "../../../translate/translation-pair"
import type { BmxtHostKind } from "../../bmxt-host-kind"
import type { CommandBusyProgress, CommandBusyToken } from "../command-busy"

export type CommandDispatchDeps = {
  sessionId: string
  sessionOrderLength: number
  /** EN: Which UI document is running the command (`exit` policy). */
  hostKind: BmxtHostKind
  applyRunCmdPatches: (patches: readonly SessionPatch[]) => void
  mode: "normal" | "isearch"
  iSearchMatches: string[]
  iSearchCycle: number
  iSearchSnapshot: string
  sessionListRows: SessionListRow[]
  uiSettings: UiSettings
  navArmedRef: React.MutableRefObject<boolean>
  navActiveRef: React.MutableRefObject<boolean>
  navPositionsRef: React.MutableRefObject<any>
  jobRunner: JobRunner
  /** EN: Prompt busy indicator for commands expected to take ≥1s before results. */
  beginCommandBusy: (message: string) => CommandBusyToken
  updateCommandBusyMessage: (token: CommandBusyToken, message: string) => void
  updateCommandBusyProgress: (token: CommandBusyToken, progress: CommandBusyProgress) => void
  endCommandBusy: (token?: CommandBusyToken) => void
  isCommandBusy: () => boolean
  isBusyTokenActive: (token: CommandBusyToken) => boolean
  cancelCommandBusy: () => void
  /** EN: Foreground transfer scope shared by the segments of one compound line. */
  transferScope?: TransferScope
  tabPickerRef: React.MutableRefObject<any>
  searchListPickerRef: React.MutableRefObject<any>
  domListPickerRef: React.MutableRefObject<any>
  settingListPickerRef: React.MutableRefObject<any>
  bookmarkPickerRef: React.MutableRefObject<any>
  historyPickerRef: React.MutableRefObject<any>
  tabsPageActiveModeRef: React.MutableRefObject<any>
  domPageActiveModeRef: React.MutableRefObject<any>
  translatePairIdRef: React.MutableRefObject<any>
  promptLine: () => string
  /** EN: Keep the textarea DOM in sync with lineRef (confirm / clear). */
  syncPromptDom: (line: string, cursor: number) => void
  allowEmptyFirstPickerSyncRef: React.MutableRefObject<boolean>
  imeTokenPickerDismissedRef: React.MutableRefObject<boolean>
  tabPressSeqRef: React.MutableRefObject<number>
  lineRef: React.MutableRefObject<string>
  sessionListPickerDismissedRef: React.MutableRefObject<boolean>
  sessionNameTypingRef: React.MutableRefObject<boolean>
  sessionListPickerHiRef: React.MutableRefObject<number | null>
  setTabsPageActiveMode: (mode: any) => void
  setDomPageActiveMode: (mode: any) => void
  switchSessionFromListPicker: (commandLine: string, pickHi: number) => void
  setMode: (mode: "normal" | "isearch") => void
  setLine: (line: string) => void
  setCursorPos: (pos: number) => void
  setISearchCycle: (cycle: number) => void
  setHistNavIndex: (index: number) => void
  focusPrompt: () => void
  appendCommandToHistory: (cmd: string) => void
  appendLogLines: (
    lines: string[],
    channel?: import("../../../command-line/command-output.ts").LogChannel
  ) => void | Promise<void>
  setModeToolbarOrder: React.Dispatch<React.SetStateAction<any>>
  setNavArmed: (armed: boolean) => void
  setNavActive: (active: boolean) => void
  /** EN: null = local tab nav; set = drive a Family peer's tab (`nav -enter --device --tab`). */
  setNavRemoteTarget: (target: import("../../../nav/nav-tab-driver").NavRemoteTarget | null) => void
  navRemoteTargetRef: React.MutableRefObject<
    import("../../../nav/nav-tab-driver").NavRemoteTarget | null
  >
  setTranslateEnabled: (enabled: boolean) => void
  setTranslatePairId: (id: TranslationPairId) => void
  resetNavTranslateSession: () => void
  activatePaneFocus: (pane: any) => void
  teardownNav: () => Promise<void>
  clearSearchLoadingProgress: () => void
  closeSettingPickerColumn: () => void
  closeBookmarkPickerColumn: () => void
  closeHistoryPickerColumn: () => void
  /** EN: Commit UI settings into React state after `setting -save` / CUI apply. */
  replaceUiSettingsState: (settings: import("../../../setting/settings").UiSettings) => void
  /** EN: Picker-built line → set prompt + re-enter dispatch (same as typed Enter). */
  submitConstructedLine: (line: string) => void
  setTabPicker: (sessionId: string, state: any) => void
  setSearchListPicker: (sessionId: string, state: any) => void
  setDomListPicker: (sessionId: string, state: any) => void
  setSettingListPicker: (sessionId: string, state: any) => void
  setBookmarkListPicker: (sessionId: string, state: any) => void
  setHistoryListPicker: (sessionId: string, state: any) => void
  /** EN: Open the floating session-list candidate panel (pipe `session -list | picker`). */
  openSessionListPicker: () => void
  setSubCmdPicker: (state: any) => void
  runDomListAndShow: (domListLine: string, trimmed: string, announce: boolean) => Promise<void>
  runSearchListSearch: (trimmed: string, searchListLine: any) => Promise<void>
  runSnapshotSave: (trimmed: string, tabId?: string, ruleId?: string) => Promise<void>
  runSnapshotRulePick: (trimmed: string, tabId?: string) => Promise<void>
  syncImeTokenPicker: (line: string, pos: number) => void
  openSessionNameTyping: (trimmed: string) => void
  saveSessionDisplayName: (name: string, lines: string[]) => void
  onSetSessionDisplayName: (sessionId: string, name: string) => void | Promise<void>
  onActivateSession: (sessionId: string) => void | Promise<void>
  externalSettingsRecoveryPendingRef: React.MutableRefObject<boolean>
  submitExternalSettingsRecoveryAnswer?: (
    trimmed: string
  ) => Promise<ExternalSettingsRecoveryAnswerResult>
  /** EN: Pending y/n for `close` / `nav -windowclose`. */
  navConfirmClosePendingRef: React.MutableRefObject<
    import("../../../nav/nav-confirm-close").NavConfirmClosePending | null
  >
  /** EN: Interactive tutorial (`set_mode` feature_id=tutorial). */
  startTutorial: (tutorialId?: string) => void
  skipTutorial: () => void
  /** EN: Prompt dialogue (todo §37): true while a flow waits for an answer. */
  dialogueActiveRef: React.MutableRefObject<boolean>
  startDialogue: (flow: import("../../../prompt-dialogue/dialogue-types").DialogueFlow) => void
  answerDialogueText: (raw: string) => void
}

export type CommandDispatchContext = {
  deps: CommandDispatchDeps
  trimmed: string
  rawLine: string
  locale: UiLocale
}

export type CommandDispatchResult = "handled" | "not_handled"

export function recordCommandHistory(deps: CommandDispatchDeps): void {
  deps.setHistNavIndex(-1)
  deps.tabPressSeqRef.current = 0
}

export function clearPrompt(deps: CommandDispatchDeps): void {
  deps.setLine("")
  deps.setCursorPos(0)
  deps.lineRef.current = ""
  deps.syncPromptDom("", 0)
}

export function setContinuationPrompt(deps: CommandDispatchDeps, continuation: string): void {
  deps.lineRef.current = continuation
  deps.setLine(continuation)
  deps.setCursorPos(continuation.length)
  deps.syncPromptDom(continuation, continuation.length)
  deps.focusPrompt()
}
