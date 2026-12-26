import { useCallback } from "react"
import { lineHasCompoundOperator, runCompoundLine } from "../../command-line/compound"
import { parseTabChipProducerSegment } from "../../command-line/pipe/producers/tab-chip-producer"
import { ensureBmxtCore } from "../../bmxt-core/wasm-host"
import { runDispatch } from "../../bmxt-core/dispatch"
import {
  beginFirefoxHttpsHostGrantFromGesture,
  ensureFirefoxHttpsHostGrant
} from "../../extension-permissions/ensure-firefox-https-host-grant"
import { effectiveCommandLocale } from "../../setting/effective-command-locale"
import { tError } from "../../setting/i18n/ns/error"
import { applyUiAction } from "./apply-ui-action"
import { tryHandleExternalSettingsRecovery } from "./command-dispatch/handle-external-settings-recovery"
import { tryHandleNavConfirmClose } from "./command-dispatch/handle-nav-confirm-close"
import { tryHandleSyncConnectInbound } from "./command-dispatch/handle-sync-connect-inbound"
import { dispatchFallbackCommand } from "./command-dispatch/handle-fallback"
import {
  clearPrompt,
  recordCommandHistory,
  setContinuationPrompt,
  type CommandDispatchContext,
  type CommandDispatchDeps
} from "./command-dispatch/types"
import { enrichHostMsgParams } from "./enrich-host-msg-params"

export type { CommandDispatchDeps } from "./command-dispatch/types"

function handleISearchExit(deps: CommandDispatchDeps): void {
  const pick = deps.iSearchMatches[deps.iSearchCycle]
  const next = pick !== undefined ? pick : deps.iSearchSnapshot
  deps.setMode("normal")
  deps.setLine(next)
  deps.setCursorPos(next.length)
  deps.setISearchCycle(0)
  deps.setHistNavIndex(-1)
  deps.tabPressSeqRef.current = 0
  deps.focusPrompt()
}

function tryHandleSessionNameTyping(ctx: CommandDispatchContext): boolean {
  if (!ctx.deps.sessionNameTypingRef.current) {
    return false
  }
  ctx.deps.appendCommandToHistory(ctx.trimmed)
  ctx.deps.saveSessionDisplayName(ctx.trimmed, [])
  return true
}

function handleLinesBundle(
  ctx: CommandDispatchContext,
  lines: string[],
  promptPrefix?: string
): void {
  const { deps, trimmed } = ctx
  deps.appendCommandToHistory(trimmed)
  clearPrompt(deps)
  recordCommandHistory(deps)
  void deps.appendLogLines([`> ${trimmed}`, ...lines])
  if (promptPrefix !== undefined && promptPrefix.length > 0) {
    setContinuationPrompt(deps, promptPrefix)
  }
  deps.focusPrompt()
}

export function useCommandDispatch(deps: CommandDispatchDeps) {
  const submitLine = useCallback(() => {
    deps.allowEmptyFirstPickerSyncRef.current = false
    deps.imeTokenPickerDismissedRef.current = false

    if (deps.mode === "isearch") {
      handleISearchExit(deps)
      return
    }

    const rawLine = deps.promptLine()

    // EN: Dialogue answers go to the flow only — no history, MRU, echo of the raw line or dispatch.
    if (deps.dialogueActiveRef.current) {
      clearPrompt(deps)
      deps.setHistNavIndex(-1)
      deps.tabPressSeqRef.current = 0
      deps.answerDialogueText(rawLine)
      return
    }

    const trimmed = rawLine.trim()
    if (!trimmed) {
      return
    }

    // EN: Prompt Enter is still on the call stack here. Start the Firefox host request
    //     before the async command path awaits wasm or the capability probe.
    // JA: ここはまだプロンプト Enter の呼び出し中。wasm や能力検査の await より前に
    //     Firefox の host 要求を始める。
    beginFirefoxHttpsHostGrantFromGesture()

    const commandLocale = effectiveCommandLocale(
      deps.uiSettings,
      deps.settingListPickerRef.current
    )

    const ctx: CommandDispatchContext = {
      deps,
      trimmed,
      rawLine,
      locale: commandLocale
    }

    if (tryHandleExternalSettingsRecovery(ctx) === "handled") {
      return
    }

    if (tryHandleNavConfirmClose(ctx) === "handled") {
      return
    }

    if (tryHandleSyncConnectInbound(ctx) === "handled") {
      return
    }

    if (tryHandleSessionNameTyping(ctx)) {
      return
    }

    void (async () => {
      // EN: Wait for the request started above. `snapshot -watch` runs in the background,
      //     which cannot ask for host access itself.
      // JA: 上で始めた要求の完了を待つ。`snapshot -watch` は背景で動くため、背景自身は host を要求できない。
      await ensureFirefoxHttpsHostGrant()
      try {
        await ensureBmxtCore()
      } catch (e) {
        deps.appendCommandToHistory(trimmed)
        clearPrompt(deps)
        recordCommandHistory(deps)
        const message = e instanceof Error ? e.message : String(e)
        void deps.appendLogLines([
          `> ${trimmed}`,
          tError("error.coreFailedToLoad", commandLocale, { message }),
          tError("error.reloadHint", commandLocale)
        ])
        deps.focusPrompt()
        return
      }

      // EN: `#t:<id>…` (chip-only) must use host activate / pipe path — not WASM unknown-command.
      if (lineHasCompoundOperator(trimmed) || parseTabChipProducerSegment(trimmed) !== null) {
        void runCompoundLine(trimmed, deps, commandLocale).catch((e) => {
          const message = e instanceof Error ? e.message : String(e)
          void deps.appendLogLines([
            tError("error.dispatchFailed", commandLocale, { message }),
            tError("error.reloadHint", commandLocale)
          ])
          deps.focusPrompt()
        })
        return
      }

      const bundle = runDispatch(trimmed, commandLocale, {
        enrichMsgs: (msgs) => enrichHostMsgParams(msgs, deps)
      })

      if (bundle.ty === "ui" && bundle.action) {
        if (applyUiAction(bundle.action, ctx)) {
          return
        }
        // EN: Unhandled UI must not fall through to effect fallback (clears prompt; SW ignores UI).
        deps.appendCommandToHistory(trimmed)
        recordCommandHistory(deps)
        void deps.appendLogLines([
          `> ${trimmed}`,
          tError("error.dispatchFailed", commandLocale, {
            message: `unhandled ui action: ${bundle.action.kind}`
          })
        ])
        deps.focusPrompt()
        return
      }

      if (bundle.ty === "lines") {
        handleLinesBundle(ctx, bundle.lines ?? [], bundle.promptPrefix)
        return
      }

      if (bundle.ty === "effects") {
        dispatchFallbackCommand(ctx, { effects: bundle.effects ?? [] })
        return
      }

      dispatchFallbackCommand(ctx)
    })()
  }, [deps])

  return { submitLine }
}
