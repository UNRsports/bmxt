import type { MutableRefObject, RefObject } from "react"
import { useCallback } from "react"
import { liveFieldValue } from "../side-picker/interaction/live-field-value.ts"
import { logBmxtKey } from "../debug/key-log"
import { tTabs } from "../setting/i18n/ns/tabs"
import { useUiSettings } from "../setting/use-ui-settings"
import type { TabPickerRow } from "./picker-rows"
import { mapVisibleIndicesToPlanRows } from "./tab-picker-plan-rows"
import type { PickerReducerState } from "./state-machine"
import {
  validatePickerExecute,
  resolvePickerGroupTarget,
  resolvePickerConfirmPlan
} from "./state-machine"
import {
  type ExecutionContext,
  type ExecutionIntent,
  executeGroupAction
} from "./controller/execute-actions"
import { NEW_GROUP_COLORS, NEW_GROUP_LIST_SENTINEL } from "./tab-picker-overlay-constants"
import type { BulkSubMode, GroupChoice, SelectKind } from "./tab-picker-overlay-types"
import { implicitWindowIdFromPickerHi } from "./tab-picker-bulk-window"
import { resolvePickerExecutionTabIds } from "./picker-selected-tab-ids"
import { pickerEntryAtVisibleHi } from "../side-picker/model/from-tab-row"
import { normalizePickerOpenUrl } from "../side-picker/model/normalize-picker-open-url"
import {
  buildRemoteMoveOpFromSlot,
  classifyPickerSelection
} from "./remote-picker-ops.ts"
import {
  resolveBeforeTabIdOutsideMovers,
  resolveMoveInsertSlot
} from "./resolve-move-insert-slot.ts"
import {
  resolveFamilyPullDestination,
  resolveFamilySendDestination
} from "./resolve-family-send-dest.ts"
import {
  buildCloseWindowsCommandLine,
  buildGroupNewCommandLine,
  buildOpenIntoWindowCommandLine,
  buildTabActivateCommandLine,
  buildTabCloseCommandLine,
  buildTabGroupAddCommandLine,
  buildTabMoveCommandLine,
  buildTabNewBlankCommandLine,
  buildTabNewWindowCommandLine,
  buildTabPinCommandLine,
  buildTabPullCommandLine,
  buildTabReloadCommandLine,
  buildWindowFocusCommandLine,
  buildSnapshotWatchToggleCommandLine
} from "../picker/build-picker-command-line.ts"
import { chromeTabGroupIdsFromMarkedGroupKeys } from "./tab-picker-keyboard"
import { isMoveHeaderDestMode } from "./move-dest-navigable"
import {
  pinActionTurnsOn,
  pinnedStatesForTabIds,
  snapshotWatchActionTurnsOn,
  snapshotWatchStatesForTabIds,
  snapshotWatchTabIdsUniqueByUrl
} from "./tab-picker-action-menu"
import { loadSnapshotWatchStore } from "../snapshot/snapshot-watch-store.ts"

export type TabPickerExecutionParams = {
  rows: TabPickerRow[]
  visibleRowIndices: number[]
  hi: number
  moveDestHi: number
  markedKind: SelectKind | null
  markedTabIds: number[]
  markedWindowIds: number[]
  markedGroupKeys: string[]
  bulkSubMode: BulkSubMode | null
  moveCloseAfter: boolean
  variant: "default" | "groupNew"
  selectedTabIds: number[]
  groupChoices: GroupChoice[]
  groupPickIndex: number
  newGroupColorIndex: number
  newGroupTitle: string
  /** EN: New-group name field. Confirm reads its current value. */
  newGroupTitleRef: RefObject<HTMLInputElement | null>
  newGroupTabIdsRef: MutableRefObject<number[]>
  groupCreateInFlightRef: MutableRefObject<boolean>
  setActiveTabId: (id: number | null) => void
  setNewGroupTitle: (v: string) => void
  setNewGroupColorIndex: (v: number | ((n: number) => number)) => void
  setGroupNewPhase: (v: "tabs" | "meta") => void
  clearMarkedViaReducer: () => void
  onAppendLog?: (lines: string[]) => void | Promise<void>
  onRefreshRows?: () => Promise<void>
  setSearchMode: (v: boolean) => void
  setFilterQuery: (v: string) => void
  setBulkSubMode: (v: BulkSubMode | null) => void
  onNewTabUrlPanelDone?: () => void
  /** URL からタブ作成後、ピッカーでそのタブ行をハイライトする（refresh 前に呼ぶ） */
  onPickerHighlightCreatedTab?: (tabId: number) => void
  /** EN: Typed command re-entry for local move / group / new-window / Family send / close / reload. */
  submitConstructedLine: (line: string) => void
}

export function useTabPickerExecution(p: TabPickerExecutionParams) {
  const submitLine = p.submitConstructedLine
  const { settings: uiSettings } = useUiSettings()
  const locale = uiSettings.locale
  const {
    rows,
    visibleRowIndices,
    hi,
    moveDestHi,
    markedKind,
    markedTabIds,
    markedWindowIds,
    markedGroupKeys,
    bulkSubMode,
    moveCloseAfter,
    variant,
    selectedTabIds,
    groupChoices,
    groupPickIndex,
    newGroupColorIndex,
    newGroupTitle,
    newGroupTitleRef,
    newGroupTabIdsRef,
    groupCreateInFlightRef,
    setActiveTabId,
    setNewGroupTitle,
    setNewGroupColorIndex,
    setGroupNewPhase,
    clearMarkedViaReducer,
    onAppendLog,
    onRefreshRows,
    setSearchMode,
    setFilterQuery,
    setBulkSubMode,
    onNewTabUrlPanelDone,
    onPickerHighlightCreatedTab
  } = p

  const closeSearch = useCallback(() => {
    setSearchMode(false)
    setFilterQuery("")
  }, [setFilterQuery, setSearchMode])

  const confirmSelection = useCallback(async () => {
    if (visibleRowIndices.length === 0) {
      return
    }
    const confirmRows = mapVisibleIndicesToPlanRows(rows, visibleRowIndices)
    const plan = resolvePickerConfirmPlan(hi, confirmRows)
    if (!plan) {
      logBmxtKey("picker", "confirmSelection → no plan", { hi })
      return
    }
    const entry = pickerEntryAtVisibleHi(rows, visibleRowIndices, hi)
    logBmxtKey("picker", "confirmSelection → execute", {
      planKind: plan.kind,
      entrySource: entry?.source ?? null,
      entryUrl: entry?.url ?? null,
      ...(plan.kind === "activateTab"
        ? { tabId: plan.tabId, windowId: plan.windowId }
        : plan.kind === "focusWindow"
          ? { windowId: plan.windowId }
          : { windowId: plan.windowId, groupId: plan.groupId })
    })

    if (!submitLine) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }

    if (plan.kind === "activateTab") {
      const row = rows.find((r) => r.kind === "tab" && r.tabId === plan.tabId)
      if (
        row &&
        row.kind === "tab" &&
        row.remote &&
        row.deviceId &&
        row.peerTabId !== null
      ) {
        const line = buildTabActivateCommandLine(row.peerTabId, {
          deviceId: row.deviceId,
          focus: true
        })
        if (line !== null) {
          setActiveTabId(row.tabId)
          submitLine(line)
          return
        }
      }
      const line = buildTabActivateCommandLine(plan.tabId, { focus: true })
      if (line !== null) {
        setActiveTabId(plan.tabId)
        submitLine(line)
      }
      return
    }

    if (plan.kind === "focusWindow") {
      const row = rows.find((r) => r.kind === "window" && r.windowId === plan.windowId)
      if (row && row.kind === "window" && row.remote && row.deviceId && row.peerWindowId !== null) {
        const line = buildWindowFocusCommandLine(row.peerWindowId, {
          deviceId: row.deviceId
        })
        if (line !== null) {
          submitLine(line)
        }
        return
      }
      const line = buildWindowFocusCommandLine(plan.windowId)
      if (line !== null) {
        submitLine(line)
      }
      return
    }

    if (plan.kind === "activateFromGroup") {
      const member = rows.find(
        (r) =>
          r.kind === "tab" &&
          r.windowId === plan.windowId &&
          (plan.groupId === null
            ? r.groupId === null || r.groupId < 0
            : r.groupId === plan.groupId)
      )
      if (member && member.kind === "tab") {
        if (member.remote && member.deviceId && member.peerTabId !== null) {
          const line = buildTabActivateCommandLine(member.peerTabId, {
            deviceId: member.deviceId,
            focus: true
          })
          if (line !== null) {
            setActiveTabId(member.tabId)
            submitLine(line)
          }
          return
        }
        const line = buildTabActivateCommandLine(member.tabId, { focus: true })
        if (line !== null) {
          setActiveTabId(member.tabId)
          submitLine(line)
        }
      }
    }
  }, [hi, locale, onAppendLog, rows, setActiveTabId, submitLine, visibleRowIndices])

  const executeBulkClose = useCallback(async () => {
    const classified = classifyPickerSelection(rows, selectedTabIds, markedWindowIds)
    try {
      if (classified.kind === "remote") {
        if (!submitLine) {
          await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
        } else if (markedKind === "window" && classified.peerWindowIds.length > 0) {
          const line = buildCloseWindowsCommandLine(classified.peerWindowIds, {
            deviceId: classified.deviceId
          })
          if (line !== null) {
            clearMarkedViaReducer()
            submitLine(line)
            return
          }
        } else if (classified.peerTabIds.length > 0) {
          const line = buildTabCloseCommandLine(classified.peerTabIds, {
            deviceId: classified.deviceId
          })
          if (line !== null) {
            clearMarkedViaReducer()
            submitLine(line)
            return
          }
        }
      } else if (classified.kind === "local") {
        if (!submitLine) {
          await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
        } else if (markedKind === "window" && classified.windowIds.length > 0) {
          const line = buildCloseWindowsCommandLine(classified.windowIds)
          if (line !== null) {
            clearMarkedViaReducer()
            submitLine(line)
            return
          }
        } else if (classified.tabIds.length > 0) {
          const line = buildTabCloseCommandLine(classified.tabIds)
          if (line !== null) {
            clearMarkedViaReducer()
            submitLine(line)
            return
          }
        }
      } else if (classified.kind === "mixed") {
        await onAppendLog?.([tTabs("tabs.picker.remote.mixedDevices", locale)])
      }
    } catch {
      /* ignore */
    }
    clearMarkedViaReducer()
    await onRefreshRows?.()
  }, [
    clearMarkedViaReducer,
    locale,
    markedKind,
    markedWindowIds,
    onAppendLog,
    onRefreshRows,
    rows,
    selectedTabIds,
    submitLine
  ])

  const executeFamilySendAtDest = useCallback(
    async (
      destHi: number,
      tabIds: number[],
      closeAfter: boolean,
      headerDest: boolean
    ): Promise<boolean> => {
      const pull = resolveFamilyPullDestination(
        rows,
        visibleRowIndices,
        destHi,
        headerDest,
        tabIds,
        []
      )
      if (pull !== null) {
        const line = buildTabPullCommandLine(pull.deviceId, pull.peerTabIds, {
          windowId: pull.windowId,
          beforeTabId: pull.beforeTabId,
          groupId: pull.groupId,
          ungroup: pull.ungroup,
          close: closeAfter
        })
        if (line === null) {
          await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
          return true
        }
        submitLine(line)
        return true
      }
      const dest = resolveFamilySendDestination(rows, visibleRowIndices, destHi)
      if (dest === null) {
        return false
      }
      const classified = classifyPickerSelection(rows, tabIds)
      if (classified.kind === "mixed") {
        await onAppendLog?.([tTabs("tabs.picker.remote.mixedDevices", locale)])
        return true
      }
      if (classified.kind === "remote") {
        // EN: Same-device remote reorder stays on tabs_ops (caller continues).
        // JA: 同一リモート内の並べ替えは tabs_ops 本線（呼び出し側が続行）。
        if (classified.deviceId === dest.deviceId) {
          return false
        }
        await onAppendLog?.([tTabs("tabs.picker.remote.familyLocalOnly", locale)])
        return true
      }
      if (classified.kind !== "local") {
        return false
      }
      const chips = classified.tabIds.map((id) => `#t:${id}`).join(" ")
      const closeFlag = closeAfter ? " --close" : ""
      submitLine(`${chips} | tab -send ${dest.deviceId}${closeFlag}`)
      return true
    },
    [locale, onAppendLog, rows, submitLine, visibleRowIndices]
  )

  const executeBulkMove = useCallback(async () => {
    if (selectedTabIds.length === 0) {
      return
    }
    const headerDestMode = isMoveHeaderDestMode(markedKind)
    const handled = await executeFamilySendAtDest(
      moveDestHi,
      selectedTabIds,
      moveCloseAfter,
      headerDestMode
    )
    if (handled) {
      clearMarkedViaReducer()
      await onRefreshRows?.()
      return
    }
    if (visibleRowIndices.length === 0) {
      return
    }
    const slot = resolveMoveInsertSlot(rows, visibleRowIndices, moveDestHi, {
      headerDestMode
    })
    if (slot === null) {
      return
    }
    const toMove = [...selectedTabIds]
    if (toMove.length === 0) {
      return
    }
    const classified = classifyPickerSelection(rows, toMove)
    const movingPickerIds =
      classified.kind === "local" || classified.kind === "remote"
        ? classified.tabIds
        : toMove
    const beforeTabId = resolveBeforeTabIdOutsideMovers(
      rows,
      slot.beforeTabId,
      movingPickerIds
    )
    const slotForMove = { ...slot, beforeTabId }
    try {
      if (classified.kind === "remote") {
        if (!submitLine) {
          await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
        } else {
          const op = buildRemoteMoveOpFromSlot(rows, classified.peerTabIds, slotForMove)
          if (op === null || op.kind !== "move") {
            await onAppendLog?.([tTabs("tabs.picker.remote.moveTargetMismatch", locale)])
          } else {
            const line = buildTabMoveCommandLine(op.tabIds, {
              windowId: op.windowId,
              groupId: op.groupId !== null ? op.groupId : undefined,
              ungroup: op.ungroup,
              beforeTabId: op.beforeTabId !== null ? op.beforeTabId : undefined,
              deviceId: classified.deviceId
            })
            if (line !== null) {
              clearMarkedViaReducer()
              submitLine(line)
              return
            }
            await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
          }
        }
      } else if (classified.kind === "local") {
        if (!submitLine) {
          await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
        } else {
          const asGroupIds =
            headerDestMode &&
            slotForMove.groupId === null &&
            !slotForMove.ungroup
              ? chromeTabGroupIdsFromMarkedGroupKeys(markedGroupKeys)
              : []
          const line = buildTabMoveCommandLine(classified.tabIds, {
            windowId: slotForMove.windowId,
            groupId: slotForMove.groupId !== null ? slotForMove.groupId : undefined,
            ungroup: slotForMove.ungroup,
            beforeTabId: slotForMove.beforeTabId !== null ? slotForMove.beforeTabId : undefined,
            asGroupIds: asGroupIds.length > 0 ? asGroupIds : undefined
          })
          if (line !== null) {
            clearMarkedViaReducer()
            submitLine(line)
            return
          }
          await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
        }
      } else if (classified.kind === "mixed") {
        await onAppendLog?.([tTabs("tabs.picker.remote.mixedDevices", locale)])
      }
    } catch {
      /* ignore */
    }
    clearMarkedViaReducer()
    await onRefreshRows?.()
  }, [
    clearMarkedViaReducer,
    executeFamilySendAtDest,
    locale,
    markedGroupKeys,
    markedKind,
    moveCloseAfter,
    moveDestHi,
    onAppendLog,
    onRefreshRows,
    rows,
    selectedTabIds,
    submitLine,
    visibleRowIndices
  ])

  const executeBulkGroup = useCallback(async () => {
    if (selectedTabIds.length === 0) {
      return
    }
    const resolved = resolvePickerGroupTarget(
      groupPickIndex,
      groupChoices.map((g) => ({ id: g.id })),
      NEW_GROUP_LIST_SENTINEL
    )
    if (!resolved) {
      return
    }
    if (resolved.createNew) {
      try {
        await executeGroupAction({
          target: resolved,
          selectedTabIds,
          onOpenCreateNewMeta: () => {
            newGroupTabIdsRef.current = [...selectedTabIds]
            setNewGroupTitle("")
            setNewGroupColorIndex(0)
            setGroupNewPhase("meta")
          }
        })
      } catch {
        /* ignore */
      }
      return
    }
    if (!submitLine || resolved.groupId === null) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }
    const classified = classifyPickerSelection(rows, selectedTabIds)
    let line: string | null = null
    if (classified.kind === "remote") {
      let peerGroupId = resolved.groupId
      for (const row of rows) {
        if (
          row.kind === "group" &&
          row.groupId === resolved.groupId &&
          row.remote &&
          row.peerGroupId !== null
        ) {
          peerGroupId = row.peerGroupId
          break
        }
      }
      line = buildTabGroupAddCommandLine(classified.peerTabIds, peerGroupId, {
        deviceId: classified.deviceId
      })
    } else if (classified.kind === "local") {
      line = buildTabGroupAddCommandLine(classified.tabIds, resolved.groupId)
    }
    if (line === null) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }
    clearMarkedViaReducer()
    setGroupNewPhase("tabs")
    submitLine(line)
  }, [
    clearMarkedViaReducer,
    groupChoices,
    groupPickIndex,
    locale,
    newGroupTabIdsRef,
    onAppendLog,
    rows,
    selectedTabIds,
    setGroupNewPhase,
    setNewGroupColorIndex,
    setNewGroupTitle,
    submitLine
  ])

  const executeBulkNewWindow = useCallback(async () => {
    if (selectedTabIds.length === 0) {
      return
    }
    if (!submitLine) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }
    const classified = classifyPickerSelection(rows, selectedTabIds)
    let line: string | null = null
    if (classified.kind === "remote") {
      line = buildTabNewWindowCommandLine(classified.peerTabIds, {
        deviceId: classified.deviceId
      })
    } else if (classified.kind === "local") {
      const asGroupIds =
        markedKind === "group"
          ? chromeTabGroupIdsFromMarkedGroupKeys(markedGroupKeys)
          : []
      line = buildTabNewWindowCommandLine(classified.tabIds, {
        asGroupIds: asGroupIds.length > 0 ? asGroupIds : undefined
      })
    }
    if (line === null) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }
    clearMarkedViaReducer()
    submitLine(line)
  }, [
    clearMarkedViaReducer,
    locale,
    markedGroupKeys,
    markedKind,
    onAppendLog,
    rows,
    selectedTabIds,
    submitLine
  ])

  const executeCreateNewGroup = useCallback(async () => {
    if (groupCreateInFlightRef.current) {
      return
    }
    const tabIds = newGroupTabIdsRef.current
    const color = NEW_GROUP_COLORS[newGroupColorIndex]
    if (color === undefined) {
      return
    }
    if (!submitLine) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }
    const classified = classifyPickerSelection(rows, tabIds)
    const title = liveFieldValue(newGroupTitleRef.current, newGroupTitle)
    let line: string | null = null
    if (classified.kind === "remote") {
      line = buildGroupNewCommandLine(classified.peerTabIds, {
        title,
        color,
        deviceId: classified.deviceId
      })
    } else if (classified.kind === "local") {
      line = buildGroupNewCommandLine(classified.tabIds, {
        title,
        color
      })
    } else if (classified.kind === "empty") {
      line = buildGroupNewCommandLine(tabIds, {
        title,
        color
      })
    }
    if (line === null) {
      await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      return
    }
    groupCreateInFlightRef.current = true
    try {
      newGroupTabIdsRef.current = []
      clearMarkedViaReducer()
      setGroupNewPhase("tabs")
      submitLine(line)
    } finally {
      groupCreateInFlightRef.current = false
    }
  }, [
    clearMarkedViaReducer,
    groupCreateInFlightRef,
    locale,
    newGroupColorIndex,
    newGroupTabIdsRef,
    newGroupTitle,
    newGroupTitleRef,
    onAppendLog,
    rows,
    setGroupNewPhase,
    submitLine
  ])

  const executeOpenNewTabFromUrl = useCallback(
    (windowId: number, urlRaw: string) => {
      if (!submitLine) {
        void onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
        onNewTabUrlPanelDone?.()
        return
      }
      const url = normalizePickerOpenUrl(urlRaw)
      if (url !== undefined) {
        const line = buildOpenIntoWindowCommandLine(windowId, urlRaw)
        if (line !== null) {
          onNewTabUrlPanelDone?.()
          submitLine(line)
          return
        }
      }
      const blankLine = buildTabNewBlankCommandLine({ windowId })
      if (blankLine !== null) {
        onNewTabUrlPanelDone?.()
        submitLine(blankLine)
        return
      }
      void onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
      onNewTabUrlPanelDone?.()
    },
    [locale, onAppendLog, onNewTabUrlPanelDone, submitLine]
  )

  const runExecutionIntentForSnapshot = useCallback(
    async (intent: ExecutionIntent, snapshot: PickerReducerState, tabIds: number[]) => {
      const implicitWid = implicitWindowIdFromPickerHi(
        snapshot.markedKind,
        rows,
        visibleRowIndices,
        snapshot.hi
      )
      const execTabIds =
        intent === "executeReload" || intent === "executeNewWindow"
          ? resolvePickerExecutionTabIds(rows, visibleRowIndices, snapshot, implicitWid)
          : tabIds
      const v = validatePickerExecute(
        {
          hi: snapshot.hi,
          moveDestHi: snapshot.moveDestHi,
          markedKind: snapshot.markedKind,
          markedTabIds: snapshot.markedTabIds,
          markedWindowIds: snapshot.markedWindowIds,
          markedGroupKeys: snapshot.markedGroupKeys,
          bulkSubMode: snapshot.bulkSubMode
        },
        execTabIds.length,
        implicitWid
      )
      if (!v.ok) {
        setBulkSubMode(null)
        void onAppendLog?.([
          `error: ${v.reason ?? tTabs("tabs.picker.error.executeFailed", locale)}`
        ])
        return
      }
      let execMarkedKind = snapshot.markedKind
      let execMarkedWindowIds = snapshot.markedWindowIds
      if (intent === "executeClose" && snapshot.markedKind === null && implicitWid !== undefined) {
        execMarkedKind = "window"
        execMarkedWindowIds = [implicitWid]
      }
      const ctx: ExecutionContext = {
        markedKind: execMarkedKind,
        markedWindowIds: execMarkedWindowIds,
        selectedTabIds: execTabIds
      }
      let moveSlot: ReturnType<typeof resolveMoveInsertSlot> = null
      if (intent === "executeMove") {
        const familyHandled = await executeFamilySendAtDest(
          snapshot.moveDestHi,
          execTabIds,
          moveCloseAfter,
          isMoveHeaderDestMode(snapshot.markedKind)
        )
        if (familyHandled) {
          clearMarkedViaReducer()
          setBulkSubMode(null)
          await onRefreshRows?.()
          return
        }
        moveSlot = resolveMoveInsertSlot(rows, visibleRowIndices, snapshot.moveDestHi, {
          headerDestMode: isMoveHeaderDestMode(snapshot.markedKind)
        })
        if (moveSlot === null) {
          setBulkSubMode(null)
          return
        }
      } else if (intent === "executeGroup") {
        const groupTarget = resolvePickerGroupTarget(
          groupPickIndex,
          groupChoices.map((g) => ({ id: g.id })),
          NEW_GROUP_LIST_SENTINEL
        )
        if (!groupTarget) {
          setBulkSubMode(null)
          return
        }
        ctx.groupTarget = groupTarget
        ctx.onOpenCreateNewMeta = () => {
          newGroupTabIdsRef.current = [...execTabIds]
          setNewGroupTitle("")
          setNewGroupColorIndex(0)
          setGroupNewPhase("meta")
        }
      }
      try {
        const classified = classifyPickerSelection(
          rows,
          execTabIds,
          intent === "executeClose" ? execMarkedWindowIds : []
        )
        if (classified.kind === "mixed") {
          await onAppendLog?.([tTabs("tabs.picker.remote.mixedDevices", locale)])
          setBulkSubMode(null)
          return
        }
        if (classified.kind === "remote") {
          if (!submitLine) {
            await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
            setBulkSubMode(null)
            return
          }
          if (intent === "executeMove" && moveSlot !== null) {
            const remoteBefore = resolveBeforeTabIdOutsideMovers(
              rows,
              moveSlot.beforeTabId,
              classified.tabIds
            )
            const op = buildRemoteMoveOpFromSlot(rows, classified.peerTabIds, {
              ...moveSlot,
              beforeTabId: remoteBefore
            })
            if (op === null || op.kind !== "move") {
              await onAppendLog?.([tTabs("tabs.picker.remote.moveTargetMismatch", locale)])
              setBulkSubMode(null)
              return
            }
            const line = buildTabMoveCommandLine(op.tabIds, {
              windowId: op.windowId,
              groupId: op.groupId !== null ? op.groupId : undefined,
              ungroup: op.ungroup,
              beforeTabId: op.beforeTabId !== null ? op.beforeTabId : undefined,
              deviceId: classified.deviceId
            })
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
            await onAppendLog?.([tTabs("tabs.picker.error.executeFailed", locale)])
          } else if (intent === "executeClose") {
            if (execMarkedKind === "window" && classified.peerWindowIds.length > 0) {
              const line = buildCloseWindowsCommandLine(classified.peerWindowIds, {
                deviceId: classified.deviceId
              })
              if (line !== null) {
                clearMarkedViaReducer()
                setBulkSubMode(null)
                submitLine(line)
                return
              }
            } else if (classified.peerTabIds.length > 0) {
              const line = buildTabCloseCommandLine(classified.peerTabIds, {
                deviceId: classified.deviceId
              })
              if (line !== null) {
                clearMarkedViaReducer()
                setBulkSubMode(null)
                submitLine(line)
                return
              }
            }
          } else if (intent === "executeReload" && classified.peerTabIds.length > 0) {
            const line = buildTabReloadCommandLine(classified.peerTabIds, {
              deviceId: classified.deviceId
            })
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          } else if (intent === "executeNewWindow" && classified.peerTabIds.length > 0) {
            const line = buildTabNewWindowCommandLine(classified.peerTabIds, {
              deviceId: classified.deviceId
            })
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          } else if (intent === "executeGroup") {
            if (ctx.groupTarget?.createNew) {
              ctx.onOpenCreateNewMeta?.()
              return
            }
            if (
              ctx.groupTarget &&
              !ctx.groupTarget.createNew &&
              ctx.groupTarget.groupId !== null
            ) {
              let peerGroupId = ctx.groupTarget.groupId
              for (const row of rows) {
                if (
                  row.kind === "group" &&
                  row.groupId === ctx.groupTarget.groupId &&
                  row.remote &&
                  row.peerGroupId !== null
                ) {
                  peerGroupId = row.peerGroupId
                  break
                }
              }
              const line = buildTabGroupAddCommandLine(classified.peerTabIds, peerGroupId, {
                deviceId: classified.deviceId
              })
              if (line !== null) {
                clearMarkedViaReducer()
                setBulkSubMode(null)
                setGroupNewPhase("tabs")
                submitLine(line)
                return
              }
            }
          }
        } else if (classified.kind === "local" && submitLine) {
          if (
            intent === "executeClose" &&
            execMarkedKind === "window" &&
            classified.windowIds.length > 0
          ) {
            const line = buildCloseWindowsCommandLine(classified.windowIds)
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          }
          if (
            intent === "executeClose" &&
            execMarkedKind !== "window" &&
            classified.tabIds.length > 0
          ) {
            const line = buildTabCloseCommandLine(classified.tabIds)
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          }
          if (intent === "executeReload" && classified.tabIds.length > 0) {
            const line = buildTabReloadCommandLine(classified.tabIds)
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          }
          if (intent === "executeMove" && moveSlot !== null) {
            const beforeTabId = resolveBeforeTabIdOutsideMovers(
              rows,
              moveSlot.beforeTabId,
              classified.tabIds
            )
            const asGroupIds =
              isMoveHeaderDestMode(snapshot.markedKind) &&
              moveSlot.groupId === null &&
              !moveSlot.ungroup
                ? chromeTabGroupIdsFromMarkedGroupKeys(snapshot.markedGroupKeys)
                : []
            const line = buildTabMoveCommandLine(classified.tabIds, {
              windowId: moveSlot.windowId,
              groupId: moveSlot.groupId !== null ? moveSlot.groupId : undefined,
              ungroup: moveSlot.ungroup,
              beforeTabId: beforeTabId !== null ? beforeTabId : undefined,
              asGroupIds: asGroupIds.length > 0 ? asGroupIds : undefined
            })
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          }
          if (
            intent === "executeGroup" &&
            ctx.groupTarget &&
            !ctx.groupTarget.createNew &&
            ctx.groupTarget.groupId !== null
          ) {
            const line = buildTabGroupAddCommandLine(classified.tabIds, ctx.groupTarget.groupId)
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              setGroupNewPhase("tabs")
              submitLine(line)
              return
            }
          }
          if (intent === "executeNewWindow" && classified.tabIds.length > 0) {
            const asGroupIds =
              snapshot.markedKind === "group"
                ? chromeTabGroupIdsFromMarkedGroupKeys(snapshot.markedGroupKeys)
                : []
            const line = buildTabNewWindowCommandLine(classified.tabIds, {
              asGroupIds: asGroupIds.length > 0 ? asGroupIds : undefined
            })
            if (line !== null) {
              clearMarkedViaReducer()
              setBulkSubMode(null)
              submitLine(line)
              return
            }
          }
          if (intent === "executeGroup" && ctx.groupTarget?.createNew) {
            ctx.onOpenCreateNewMeta?.()
            return
          }
          await onAppendLog?.([
            `error: ${tTabs("tabs.picker.error.executeFailed", locale)}`
          ])
          setBulkSubMode(null)
          return
        } else if (
          classified.kind === "local" &&
          intent === "executeGroup" &&
          ctx.groupTarget?.createNew
        ) {
          ctx.onOpenCreateNewMeta?.()
          return
        } else {
          await onAppendLog?.([
            `error: ${tTabs("tabs.picker.error.executeFailed", locale)}`
          ])
          setBulkSubMode(null)
          return
        }
      } catch {
        setBulkSubMode(null)
        return
      }
      clearMarkedViaReducer()
      setBulkSubMode(null)
      await onRefreshRows?.()
    },
    [
      clearMarkedViaReducer,
      executeFamilySendAtDest,
      groupChoices,
      groupPickIndex,
      locale,
      moveCloseAfter,
      newGroupTabIdsRef,
      onAppendLog,
      onRefreshRows,
      rows,
      setBulkSubMode,
      setGroupNewPhase,
      setNewGroupColorIndex,
      setNewGroupTitle,
      submitLine,
      visibleRowIndices
    ]
  )

  /**
   * EN: Action-menu pin/unpin → typed `tab -pin-on|-pin-off` line (local chips or `--device`).
   *     Direction: any unpinned target → pin ON; all pinned → pin OFF.
   * JA: 操作メニューのピン留め。未ピン留めが1つでもあれば ON、全てピン留め済みなら OFF。
   */
  const executePinForTabIds = useCallback(
    async (tabIds: readonly number[]) => {
      const pinned = pinActionTurnsOn(pinnedStatesForTabIds(rows, tabIds))
      const classified = classifyPickerSelection(rows, tabIds, [])
      let line: string | null = null
      if (classified.kind === "mixed") {
        await onAppendLog?.([tTabs("tabs.picker.remote.mixedDevices", locale)])
        return
      }
      if (classified.kind === "remote") {
        line = buildTabPinCommandLine(classified.peerTabIds, pinned, {
          deviceId: classified.deviceId
        })
      } else if (classified.kind === "local") {
        line = buildTabPinCommandLine(classified.tabIds, pinned)
      }
      if (line === null || !submitLine) {
        await onAppendLog?.([`error: ${tTabs("tabs.picker.error.executeFailed", locale)}`])
        return
      }
      clearMarkedViaReducer()
      submitLine(line)
    },
    [clearMarkedViaReducer, locale, onAppendLog, rows, submitLine]
  )

  const executeSnapshotWatchForTabIds = useCallback(
    async (tabIds: readonly number[]) => {
      // EN: GUI constraint — the menu must choose watch ON vs OFF from the current
      //     registry. The picker only builds `snapshot -watch|-unwatch <tabId>` lines.
      // JA: GUI 制約 — メニューは現在の登録から開始/停止を選ぶ。picker は行を組み立てて送るだけ。
      const classified = classifyPickerSelection(rows, tabIds, [])
      if (classified.kind === "mixed") {
        await onAppendLog?.([tTabs("tabs.picker.remote.mixedDevices", locale)])
        return
      }
      if (classified.kind === "remote") {
        await onAppendLog?.([tTabs("tabs.picker.remote.opUnsupported", locale)])
        return
      }
      if (classified.kind !== "local") {
        await onAppendLog?.([`error: ${tTabs("tabs.picker.error.executeFailed", locale)}`])
        return
      }
      const store = await loadSnapshotWatchStore()
      const watchedUrls = new Set(store.entries.map((entry) => entry.url))
      const enable = snapshotWatchActionTurnsOn(
        snapshotWatchStatesForTabIds(rows, classified.tabIds, watchedUrls)
      )
      const uniqueTabIds = snapshotWatchTabIdsUniqueByUrl(rows, classified.tabIds)
      const line = buildSnapshotWatchToggleCommandLine(uniqueTabIds, enable)
      if (line === null || !submitLine) {
        await onAppendLog?.([`error: ${tTabs("tabs.picker.error.executeFailed", locale)}`])
        return
      }
      clearMarkedViaReducer()
      submitLine(line)
    },
    [clearMarkedViaReducer, locale, onAppendLog, rows, submitLine]
  )

  const runExecutionIntent = useCallback(
    async (intent: ExecutionIntent) => {
      await runExecutionIntentForSnapshot(
        intent,
        {
          hi,
          moveDestHi,
          markedKind,
          markedTabIds,
          markedWindowIds,
          markedGroupKeys,
          bulkSubMode
        },
        selectedTabIds
      )
    },
    [
      bulkSubMode,
      hi,
      markedGroupKeys,
      markedKind,
      markedTabIds,
      markedWindowIds,
      moveDestHi,
      runExecutionIntentForSnapshot,
      selectedTabIds
    ]
  )

  return {
    closeSearch,
    confirmSelection,
    executeBulkClose,
    executeBulkMove,
    executeBulkGroup,
    executeBulkNewWindow,
    executeCreateNewGroup,
    executeOpenNewTabFromUrl,
    runExecutionIntent,
    runExecutionIntentForSnapshot,
    executePinForTabIds,
    executeSnapshotWatchForTabIds
  }
}
