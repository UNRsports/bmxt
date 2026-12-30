import { useCallback } from "react"
import { errorMessageOf } from "../../file-transfer/transfer-failure.ts"
import { isTransferCancelledError } from "../../file-transfer/transfer-scope.ts"
import { tShell } from "../../setting/i18n/ns/shell.ts"
import { parseSnapshotSaveLine } from "../../snapshot/snapshot-save-input"
import { snapshotSaveLogLinesForResult } from "../../snapshot/snapshot-save-log-lines"
import { saveSnapshotFromTab } from "../../snapshot/snapshot-save-tab"
import type { UiLocale } from "../../setting/locale"
import { transferScopeForBusy, yieldToUiPaint, type CommandBusyToken } from "./command-busy"

export type UseSnapshotSaveShellOptions = {
  sessionId: string
  uiLocale: UiLocale
  appendLogLines: (lines: string[]) => void | Promise<void>
  beginCommandBusy: (message: string) => CommandBusyToken
  endCommandBusy: (token?: CommandBusyToken) => void
  isBusyTokenActive: (token: CommandBusyToken) => boolean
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
      const busyToken = options.beginCommandBusy(tShell("shell.commandBusy.snapshotSaving", options.uiLocale))
      const scope = transferScopeForBusy(busyToken)
      await yieldToUiPaint()
      try {
        const result = await saveSnapshotFromTab(resolvedTabId, {
          sessionId: options.sessionId,
          ruleId,
          scope
        })
        if (options.isBusyTokenActive(busyToken)) {
          await options.appendLogLines(snapshotSaveLogLinesForResult(options.uiLocale, result))
        }
      } catch (error) {
        if (!isTransferCancelledError(error) && options.isBusyTokenActive(busyToken)) {
          const failed = { ok: false as const, code: "save_failed" as const, message: errorMessageOf(error) }
          await options.appendLogLines(snapshotSaveLogLinesForResult(options.uiLocale, failed))
        }
      } finally {
        options.endCommandBusy(busyToken)
      }
    },
    [options]
  )

  return { runSnapshotSave }
}
