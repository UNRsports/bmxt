import { useCallback, useEffect, useRef } from "react"
import { ensurePageContentScript } from "../../page-scripting/ensure-content-script"
import { buildSnapshotRuleSetCommandLine } from "../../picker/build-picker-command-line"
import { expandDispatchMsgs } from "../../bmxt-core/expand-msgs.ts"
import type { UiLocale } from "../../setting/locale"
import { resolveSnapshotTargetTab } from "../../snapshot/snapshot-resolve-tab"
import { snapshotRuleScopeChoices } from "../../snapshot/snapshot-rule-core.ts"
import { buildSnapshotRulePickerLabels } from "../../snapshot/snapshot-rule-picker-labels"
import {
  SNAPSHOT_RULE_PICKER_PORT,
  isSnapshotRulePickerResult,
  type SnapshotRulePickerStart
} from "../../snapshot/snapshot-rule-picker-message.ts"
import { normalizeSnapshotWatchUrl } from "../../snapshot/snapshot-watch-url.ts"

function logLine(key: string, locale: UiLocale, params?: Record<string, string>): string[] {
  return expandDispatchMsgs([{ key, params }], locale)
}

export type UseSnapshotRulePickShellOptions = {
  sessionId: string
  uiLocale: UiLocale
  appendLogLines: (lines: string[]) => void | Promise<void>
  submitConstructedLine: (line: string) => void
}

export function useSnapshotRulePickShell(options: UseSnapshotRulePickShellOptions) {
  const { sessionId, uiLocale, appendLogLines, submitConstructedLine } = options
  const portRef = useRef<chrome.runtime.Port | null>(null)

  const closePort = useCallback(() => {
    const port = portRef.current
    portRef.current = null
    port?.disconnect()
  }, [])

  useEffect(() => closePort, [closePort])

  const runSnapshotRulePick = useCallback(
    async (trimmed: string, tabId?: string) => {
      await appendLogLines([`> ${trimmed}`])
      closePort()
      const tab = await resolveSnapshotTargetTab(tabId, { sessionId })
      const url = normalizeSnapshotWatchUrl(tab?.url)
      if (!tab || tab.id === undefined || !url) {
        await appendLogLines(logLine("cmd.snapshot.rule.pickNoTab", uiLocale))
        return
      }
      const choices = await snapshotRuleScopeChoices(url)
      if (!choices || !(await ensurePageContentScript(tab.id))) {
        await appendLogLines(logLine("cmd.snapshot.rule.pickFailed", uiLocale, { url }))
        return
      }
      let port: chrome.runtime.Port
      let shellWindowId: number | undefined
      try {
        shellWindowId = (await chrome.windows.getCurrent()).id
        await chrome.tabs.update(tab.id, { active: true })
        await chrome.windows.update(tab.windowId, { focused: true })
        port = chrome.tabs.connect(tab.id, { name: SNAPSHOT_RULE_PICKER_PORT, frameId: 0 })
      } catch {
        await appendLogLines(logLine("cmd.snapshot.rule.pickFailed", uiLocale, { url }))
        return
      }
      portRef.current = port
      port.onMessage.addListener((raw: unknown) => {
        if (portRef.current !== port) {
          return
        }
        closePort()
        if (shellWindowId !== undefined) {
          void chrome.windows.update(shellWindowId, { focused: true }).catch(() => undefined)
        }
        if (!isSnapshotRulePickerResult(raw) || raw.op === "cancel") {
          void appendLogLines(logLine("cmd.snapshot.rule.pickCancelled", uiLocale))
          return
        }
        // The URL comes from Rust's scope choices, never from the page.
        const choice = choices.items.find((item) => item.scope === raw.scope)
        if (!choice) {
          void appendLogLines(logLine("cmd.snapshot.rule.pickCancelled", uiLocale))
          return
        }
        submitConstructedLine(
          buildSnapshotRuleSetCommandLine({
            scope: choice.scope,
            url: choice.url,
            include: raw.include,
            exclude: raw.exclude
          })
        )
      })
      port.onDisconnect.addListener(() => {
        void chrome.runtime.lastError
        if (portRef.current !== port) {
          return
        }
        portRef.current = null
        void appendLogLines(logLine("cmd.snapshot.rule.pickCancelled", uiLocale))
      })
      const start: SnapshotRulePickerStart = {
        op: "start",
        scopes: choices.items,
        defaultScope: choices.default,
        labels: buildSnapshotRulePickerLabels(uiLocale)
      }
      port.postMessage(start)
      await appendLogLines(logLine("cmd.snapshot.rule.pickOpened", uiLocale, { url }))
    },
    [appendLogLines, closePort, sessionId, submitConstructedLine, uiLocale]
  )

  return { runSnapshotRulePick }
}
