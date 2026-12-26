import type { MutableRefObject, ReactNode } from "react"
import type { DomListCapture } from "../../dom/dom-list-capture"
import type { DomListPickerState } from "../../dom/dom-list-picker-input"
import { SearchListPickerOverlay } from "../../search/search-list-picker-overlay"
import type { PickerEntry } from "../model/picker-entry"
import type { PaneFocusTarget } from "../panel/pane-focus-nav"
import { PickerPanelHost } from "../panel/picker-panel-host"
import type { PickerSlotId } from "../session/session-pickers"
import type { TabPickerState } from "../session/tab-picker-state"
import { DomPickerWrapper } from "./dom-picker-wrapper"
import { TabsPickerWrapper } from "./tabs-picker-wrapper"
import type { SearchListPickerState } from "../../search/search-list-picker-input"
import type { SearchOpenDestinationRow } from "../../search/search-open-destination"
import type { SearchPageActiveMode } from "../../search/page-active-setting"
import type { TabsPageActiveMode } from "../../tabs/page-active-setting"
import type { DomPageActiveMode } from "../../dom/page-active-setting"
import type { SettingListPickerState } from "../../setting/setting-list-picker-state"
import type { SettingPickerRow } from "../../setting/setting-picker-rows"
import { SettingPickerWrapper } from "../../setting/setting-picker-wrapper"
import type { BookmarkPickerState } from "../../bookmark/bookmark-picker-state"
import { BookmarkPickerWrapper } from "../../bookmark/bookmark-picker-wrapper"
import type { HistoryPickerState } from "../../history/history-picker-state"
import { HistoryPickerWrapper } from "../../history/history-picker-wrapper"
import type { HoldPickerState } from "../../security/hold-picker/hold-picker-state"
import { HoldPickerWrapper } from "../../security/hold-picker/hold-picker-wrapper"

export type SessionPickerColumnsProps = PickerColumnHostContext

export type PickerColumnHostContext = {
  sessionId: string
  /** EN: This split leaf receives keyboard input (only one leaf at a time). */
  isFocusedPane: boolean
  paneFocus: PaneFocusTarget
  activatePaneFocus: (target: PaneFocusTarget) => void
  tabPicker: TabPickerState | null
  searchListPicker: SearchListPickerState | null
  domListPicker: DomListPickerState | null
  settingListPicker: SettingListPickerState | null
  bookmarkPicker: BookmarkPickerState | null
  historyPicker: HistoryPickerState | null
  holdPicker: HoldPickerState | null
  tabsPickerKeyboardActive: boolean
  searchPickerKeyboardActive: boolean
  domPickerKeyboardActive: boolean
  settingPickerKeyboardActive: boolean
  bookmarkPickerKeyboardActive: boolean
  historyPickerKeyboardActive: boolean
  holdPickerKeyboardActive: boolean
  tabPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  searchPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  domPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  settingPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  bookmarkPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  historyPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  holdPickerInputRef: MutableRefObject<HTMLTextAreaElement | null>
  onBookmarkPickerStateChange: (
    update: (prev: BookmarkPickerState) => BookmarkPickerState
  ) => void
  onHistoryPickerStateChange: (update: (prev: HistoryPickerState) => HistoryPickerState) => void
  onHoldPickerStateChange: (update: (prev: HoldPickerState) => HoldPickerState) => void
  onSettingPickerStateChange: (next: SettingListPickerState) => void
  onSettingPickerRowAction: (row: SettingPickerRow, index: number) => void | Promise<void>
  onSettingPickerApplyEdit: (
    field: "fg" | "bg-color" | "font" | "picker-fg" | "picker-bg-color" | "picker-font",
    value: string
  ) => void | Promise<void>
  onSettingPickerEditInvalid: () => void | Promise<void>
  onAppendLog: (lines: string[]) => void | Promise<void>
  onRefreshTabPickerRows: () => Promise<void>
  scheduleRefreshTabPickerRows: () => void
  onOpenSearchEntry: (
    entry: PickerEntry,
    matchIndex: number,
    destination?: SearchOpenDestinationRow
  ) => void
  onDomRetry: () => void
  /** EN: Dom picker Enter → `jump --tab … --path …` via submitLine. */
  onSubmitDomJumpCommand?: (line: string) => void
  /** EN: Tab bulk move/group/new-window → typed line via submitLine. */
  submitConstructedLine: (line: string) => void
  onTabsPickerFocusTabId?: (tabId: number | null) => void
  onRefreshDomViewport?: (
    state: Extract<DomListPickerState, { kind: "lines" }>
  ) => Promise<DomListCapture | null>
  onApplyDomViewportCapture?: (capture: DomListCapture) => void
  tabsPageActiveMode?: TabsPageActiveMode
  searchPageActiveMode?: SearchPageActiveMode
  domPageActiveMode?: DomPageActiveMode
  onExitToDetailBar: (slot: PickerSlotId) => void
  /** EN: Live loading log for search picker (not stored in `searchListPicker.progressLines`). */
  searchLoadingProgressLines?: readonly string[]
  /** EN: Cancel an in-flight `search -list` page scan (Ctrl+C while search picker focused). */
  onCancelSearchInFlight?: () => void
}

type SlotRenderer = (ctx: PickerColumnHostContext) => ReactNode

const PICKER_SLOT_RENDERERS: Record<PickerSlotId, SlotRenderer> = {
  tabs: (ctx) =>
    ctx.tabPicker ? (
      <PickerPanelHost>
        <TabsPickerWrapper
          pageActiveMode={ctx.tabsPageActiveMode}
          onAppendLog={ctx.onAppendLog}
          onRefreshRows={ctx.onRefreshTabPickerRows}
          scheduleRefreshRows={ctx.scheduleRefreshTabPickerRows}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("tabs")}
          isHostPaneFocused={ctx.tabsPickerKeyboardActive}
          pickerInputRef={ctx.tabPickerInputRef}
          sessionId={ctx.sessionId}
          onFocusTabIdChange={ctx.onTabsPickerFocusTabId}
          submitConstructedLine={ctx.submitConstructedLine}
        />
      </PickerPanelHost>
    ) : null,
  search: (ctx) =>
    ctx.searchListPicker ? (
      <PickerPanelHost>
        <SearchListPickerOverlay
          state={ctx.searchListPicker}
          loadingProgressLines={ctx.searchLoadingProgressLines}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("search")}
          onCancelInFlightScan={ctx.onCancelSearchInFlight}
          onOpenEntry={(entry, matchIndex, destination) =>
            ctx.onOpenSearchEntry(entry, matchIndex, destination)
          }
          submitConstructedLine={ctx.submitConstructedLine}
          keyboardActive={ctx.searchPickerKeyboardActive}
          pickerInputRef={ctx.searchPickerInputRef}
          sessionId={ctx.sessionId}
          pageActiveMode={ctx.searchPageActiveMode}
        />
      </PickerPanelHost>
    ) : null,
  dom: (ctx) =>
    ctx.domListPicker ? (
      <PickerPanelHost>
        <DomPickerWrapper
          state={ctx.domListPicker}
          jumpActiveMode={ctx.domPageActiveMode}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("dom")}
          keyboardActive={ctx.domPickerKeyboardActive}
          pickerInputRef={ctx.domPickerInputRef}
          sessionId={ctx.sessionId}
          onRetry={ctx.onDomRetry}
          onRefreshDomViewport={ctx.onRefreshDomViewport}
          onApplyDomViewportCapture={ctx.onApplyDomViewportCapture}
          onSubmitJumpCommand={ctx.onSubmitDomJumpCommand}
        />
      </PickerPanelHost>
    ) : null,
  setting: (ctx) =>
    ctx.settingListPicker ? (
      <PickerPanelHost>
        <SettingPickerWrapper
          state={ctx.settingListPicker}
          onStateChange={ctx.onSettingPickerStateChange}
          onRowAction={ctx.onSettingPickerRowAction}
          onApplyEdit={ctx.onSettingPickerApplyEdit}
          onEditInvalid={ctx.onSettingPickerEditInvalid}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("setting")}
          keyboardActive={ctx.settingPickerKeyboardActive}
          pickerInputRef={ctx.settingPickerInputRef}
          sessionId={ctx.sessionId}
        />
      </PickerPanelHost>
    ) : null,
  bookmark: (ctx) =>
    ctx.bookmarkPicker ? (
      <PickerPanelHost>
        <BookmarkPickerWrapper
          state={ctx.bookmarkPicker}
          onStateChange={ctx.onBookmarkPickerStateChange}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("bookmark")}
          keyboardActive={ctx.bookmarkPickerKeyboardActive}
          pickerInputRef={ctx.bookmarkPickerInputRef}
          submitConstructedLine={ctx.submitConstructedLine}
          onAppendLog={ctx.onAppendLog}
        />
      </PickerPanelHost>
    ) : null,
  history: (ctx) =>
    ctx.historyPicker ? (
      <PickerPanelHost>
        <HistoryPickerWrapper
          state={ctx.historyPicker}
          onStateChange={ctx.onHistoryPickerStateChange}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("history")}
          keyboardActive={ctx.historyPickerKeyboardActive}
          pickerInputRef={ctx.historyPickerInputRef}
          submitConstructedLine={ctx.submitConstructedLine}
          onAppendLog={ctx.onAppendLog}
        />
      </PickerPanelHost>
    ) : null,
  hold: (ctx) =>
    ctx.holdPicker ? (
      <PickerPanelHost>
        <HoldPickerWrapper
          state={ctx.holdPicker}
          onStateChange={ctx.onHoldPickerStateChange}
          onReturnToPrompt={() => ctx.activatePaneFocus("terminal")}
          onExitToDetailBar={() => ctx.onExitToDetailBar("hold")}
          keyboardActive={ctx.holdPickerKeyboardActive}
          pickerInputRef={ctx.holdPickerInputRef}
          onAppendLog={ctx.onAppendLog}
        />
      </PickerPanelHost>
    ) : null
}

/** EN: Render one picker column by slot id (②+③). */
export function renderPickerSlot(slot: PickerSlotId, ctx: PickerColumnHostContext): ReactNode {
  return PICKER_SLOT_RENDERERS[slot](ctx)
}

export const PICKER_SLOT_ORDER: readonly PickerSlotId[] = [
  "tabs",
  "search",
  "dom",
  "setting",
  "bookmark",
  "history",
  "hold"
]
