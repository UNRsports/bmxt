/**
 * EN: BMXt UI → SW command dispatch (session mutations returned as patches).
 * JA: UI → SW コマンド dispatch（セッション変更は patch で返る）。
 */

import type { TransferScope } from "../../file-transfer/transfer-scope.ts"
import type { UiLocale } from "../../setting/locale"
import type { BmxtHostKind } from "../bmxt-host-kind"
import type { RunCmdResult } from "./session-patches"

function sendRuntimeMessage<T>(message: Record<string, unknown>): Promise<T> {
  return new Promise((resolve, reject) => {
    chrome.runtime.sendMessage(message, (response: T) => {
      const err = chrome.runtime.lastError
      if (err) {
        reject(new Error(err.message))
        return
      }
      resolve(response)
    })
  })
}

export async function runCommandFromUiAsync(
  line: string,
  sessionId: string,
  sessionOrderLength: number,
  locale?: UiLocale,
  hostKind: BmxtHostKind = "popup",
  transferScope?: TransferScope
): Promise<RunCmdResult> {
  const message: Record<string, unknown> = {
    type: "RUN_CMD",
    line,
    sessionId,
    sessionOrderLength,
    hostKind
  }
  if (locale === "en" || locale === "ja") {
    message.locale = locale
  }
  if (transferScope !== undefined && transferScope.origin === "prompt") {
    message.transfer = { id: transferScope.id, batch: transferScope.batch }
  }
  const response = await sendRuntimeMessage<RunCmdResult>(message)
  if (!response || typeof response !== "object" || !("ok" in response)) {
    return { ok: false, error: "RUN_CMD failed" }
  }
  return response
}
