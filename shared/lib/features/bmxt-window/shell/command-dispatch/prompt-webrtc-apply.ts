/**
 * EN: Apply WebRTC/FSA HostEffects on the prompt UI thread (history, busy, log).
 * JA: WebRTC/FSA HostEffect をプロンプト UI スレッドで適用（履歴・busy・ログ）。
 */

import { applyHostEffects } from "../../../dispatch/apply-effects.ts"
import type { TransferScope } from "../../../file-transfer/transfer-scope.ts"
import { transferScopeForBusy } from "../command-busy/busy-transfer.ts"
import type { DispatchHostContext } from "../../../dispatch/dispatch-context.ts"
import type { HostEffect } from "../../../dispatch/effect-types.ts"
import { tError } from "../../../setting/i18n/ns/error.ts"
import { tShell } from "../../../setting/i18n/ns/shell.ts"
import type { UiLocale } from "../../../setting/locale.ts"
import {
  clearPrompt,
  recordCommandHistory,
  type CommandDispatchDeps
} from "./types.ts"

/** EN: Minimal host ctx for page-local effects (FSA / WebRTC live on the prompt window). */
export function stubUiEffectDispatchCtx(
  deps: CommandDispatchDeps,
  locale: UiLocale,
  transferScope: TransferScope | undefined = deps.transferScope
): DispatchHostContext {
  return {
    transferScope,
    enqueueSessionPatch: () => {},
    clearLog: async () => {},
    exitPane: async () => [],
    listWindows: async () => [],
    focusInfo: async () => [],
    resolveTabArg: async () => undefined,
    commandSessionId: deps.sessionId,
    uiLocale: locale
  }
}

/**
 * EN: Apply HostEffects on the prompt UI — same UX shape as SW RUN_CMD fallback.
 * JA: HostEffect をプロンプト UI で適用。SW RUN_CMD fallback と同形の UX。
 */
export function runHostEffectsOnPromptUi(
  deps: CommandDispatchDeps,
  trimmed: string,
  locale: UiLocale,
  effects: readonly HostEffect[]
): void {
  deps.appendCommandToHistory(trimmed)
  clearPrompt(deps)
  recordCommandHistory(deps)
  void deps.appendLogLines([`> ${trimmed}`], "stdout")
  const busyToken = deps.beginCommandBusy(tShell("shell.commandBusy.working", locale))
  void (async () => {
    try {
      const lines = await applyHostEffects(
        stubUiEffectDispatchCtx(deps, locale, transferScopeForBusy(busyToken)),
        [...effects]
      )
      if (!deps.isBusyTokenActive(busyToken)) {
        return
      }
      await deps.appendLogLines(lines, "stdout")
    } catch (e) {
      if (!deps.isBusyTokenActive(busyToken)) {
        return
      }
      await deps.appendLogLines(
        [
          tError("error.dispatchFailed", locale, {
            message: e instanceof Error ? e.message : String(e)
          })
        ],
        "stderr"
      )
    } finally {
      deps.endCommandBusy(busyToken)
    }
  })()
  deps.focusPrompt()
}
