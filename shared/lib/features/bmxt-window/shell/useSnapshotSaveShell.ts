import { useCallback } from "react"
import { parseSnapshotSaveLine } from "../../snapshot/snapshot-save-input"
import { snapshotSaveLogLinesForResult } from "../../snapshot/snapshot-save-log-lines"
import { runSnapshotSaveForTabIds } from "../../snapshot/snapshot-save-runner"
import { saveSnapshotFromTab } from "../../snapshot/snapshot-save-tab"
import type { UiLocale } from "../../setting/locale"

export type UseSnapshotSaveShellOptions = {
  sessionId: string
  uiLocale: UiLocale
  appendLogLines: (lines: string[]) => void | Promise<void>
}

export function useSnapshotSaveShell(options: UseSnapshotSaveShellOptions) {
  const runSnapshotSave = useCallback(
    async (trimmed: string, tabId?: string, ruleId?: string) => {
      let resolvedTabId = tabId
      if (ruleId === undefined) {
        const parsed = parseSnapshotSaveLine(trimmed)
        if (!parsed) {
          return
        }
        resolvedTabId = tabId ?? parsed.tabId
      }
      await options.appendLogLines([`> ${trimmed}`])
      const result = await saveSnapshotFromTab(resolvedTabId, { sessionId: options.sessionId, ruleId })
      await options.appendLogLines(snapshotSaveLogLinesForResult(options.uiLocale, result))
    },
    [options]
  )

  const runSnapshotSaveForTabIdsFromShell = useCallback(
    async (tabIds: readonly number[]) => {
      await runSnapshotSaveForTabIds({
        sessionId: options.sessionId,
        locale: options.uiLocale,
        tabIds,
        appendLogLines: options.appendLogLines
      })
    },
    [options]
  )

  return { runSnapshotSave, runSnapshotSaveForTabIds: runSnapshotSaveForTabIdsFromShell }
}
