import {
  isRunCmdResult,
  type SessionPatch
} from "../../terminal-sessions/session-patches"
import { runCommandFromUiAsync } from "../../terminal-sessions/session-runtime-client"
import { parseSearchListLine } from "../../../command-line/list-commands/list-line-match"
import { runSearchListPlainOnUi } from "../../../search/run-search-list-plain-ui"
import type { HostEffect } from "../../../dispatch/effect-types"
import { effectsRequirePromptWebRtc } from "../../../dispatch/prompt-webrtc-effects"
import { runHostEffectsOnPromptUi } from "./prompt-webrtc-apply"
import { shouldCancelJob } from "../../../job"
import { transferScopeForBusy } from "../command-busy/busy-transfer.ts"
import { tError } from "../../../setting/i18n/ns/error"
import { tShell } from "../../../setting/i18n/ns/shell"
import {
  clearPrompt,
  recordCommandHistory,
  type CommandDispatchContext
} from "./types"

/** EN: Drop prompt-echo lines already written by the UI before RUN_CMD returns. */
function patchesWithoutPromptEcho(patches: readonly SessionPatch[]): SessionPatch[] {
  const out: SessionPatch[] = []
  for (const patch of patches) {
    if (patch.type !== "appendLog" && patch.type !== "setLog") {
      out.push(patch)
      continue
    }
    const lines = patch.lines.filter((line) => !line.startsWith("> "))
    if (lines.length === 0) {
      continue
    }
    out.push({ ...patch, lines })
  }
  return out
}

export type DispatchFallbackOptions = {
  /**
   * EN: Effects from `runDispatch` when `bundle.ty === "effects"`.
   * JA: `runDispatch` が `effects` を返したときの HostEffect 列。
   */
  effects?: readonly HostEffect[]
}

export function dispatchFallbackCommand(
  ctx: CommandDispatchContext,
  options?: DispatchFallbackOptions
): void {
  const { deps, trimmed, locale } = ctx

  // EN: Plain search runs on the UI thread so the prompt busy indicator and Ctrl+C work.
  if (parseSearchListLine(trimmed) !== null) {
    void runSearchListPlainOnUi(deps, trimmed, trimmed, locale)
    return
  }

  // EN: Peer ops / capability probe need page APIs (WebRTC / FSA) — skip SW RUN_CMD.
  // JA: ピア操作・能力検査はページ API（WebRTC / FSA）が必要 — SW の RUN_CMD を避ける。
  const effects = options?.effects
  if (effects !== undefined && effectsRequirePromptWebRtc(effects)) {
    runHostEffectsOnPromptUi(deps, trimmed, locale, effects)
    return
  }

  deps.appendCommandToHistory(trimmed)
  clearPrompt(deps)
  recordCommandHistory(deps)
  // EN: Echo immediately — SW paths can take seconds before patches arrive.
  void deps.appendLogLines([`> ${trimmed}`], "stdout")

  const busyToken = deps.beginCommandBusy(tShell("shell.commandBusy.working", locale))
  deps.jobRunner.cancel("run-cmd")

  void deps.jobRunner.start(
    "run-cmd",
    async (job) => {
      try {
        const response = await runCommandFromUiAsync(
          trimmed,
          deps.sessionId,
          deps.sessionOrderLength,
          locale,
          deps.hostKind,
          transferScopeForBusy(busyToken)
        )
        if (shouldCancelJob(job)) {
          return
        }
        if (!isRunCmdResult(response)) {
          void deps.appendLogLines([tError("error.unknown", locale)], "stderr")
          return
        }
        if (response.ok === false) {
          void deps.appendLogLines(
            [tError("error.generic", locale, { message: response.error })],
            "stderr"
          )
          return
        }
        if (!deps.isBusyTokenActive(busyToken)) {
          return
        }
        deps.applyRunCmdPatches(patchesWithoutPromptEcho(response.patches))
      } catch (e) {
        if (shouldCancelJob(job) || !deps.isBusyTokenActive(busyToken)) {
          return
        }
        void deps.appendLogLines(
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
    },
    { meta: { line: trimmed }, persist: false }
  )
  deps.focusPrompt()
}
