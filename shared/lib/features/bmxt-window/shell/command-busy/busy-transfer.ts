/**
 * EN: Each busy session owns one foreground transfer scope. Transfers of that scope show their
 *     progress on the busy line, and Ctrl+C cancels them (todo §51).
 * JA: ビジー表示 1 回ごとに前面の転送スコープを 1 つ持つ。そのスコープの転送は進捗をビジー行に
 *     出し、Ctrl+C で中止する（todo §51）。
 */

import { watchTransferProgress, type TransferProgress } from "../../../file-transfer/transfer-progress.ts"
import {
  cancelTransferScope,
  createTransferScope,
  registerTransferScope,
  unregisterTransferScope,
  type TransferScope
} from "../../../file-transfer/transfer-scope.ts"
import { sendPromptLinkCancel } from "../../../prompt-link/prompt-link-host.ts"
import { tShell } from "../../../setting/i18n/ns/shell.ts"
import type { UiLocale } from "../../../setting/locale.ts"
import { COMMAND_BUSY_FRAME_MS, type CommandBusyProgress, type CommandBusyToken } from "./command-busy.ts"

type BusyTransfer = {
  scope: TransferScope
  stop: () => void
  transferred: boolean
}

const byToken = new Map<number, BusyTransfer>()

export function formatTransferBytes(bytes: number): string {
  if (bytes < 1_000) {
    return `${bytes} B`
  }
  if (bytes < 1_000_000) {
    return `${(bytes / 1_000).toFixed(1)} KB`
  }
  return `${(bytes / 1_000_000).toFixed(1)} MB`
}

function fileNameOf(path: string): string {
  const slash = path.lastIndexOf("/")
  return slash < 0 ? path : path.slice(slash + 1)
}

export function transferBusyView(
  progress: TransferProgress,
  locale: UiLocale
): { message: string; progress: CommandBusyProgress } {
  const key =
    progress.direction === "send" ? "shell.commandBusy.transferSend" : "shell.commandBusy.transferReceive"
  const message = tShell(key, locale, {
    name: fileNameOf(progress.name),
    done: formatTransferBytes(progress.done),
    total: formatTransferBytes(progress.total)
  })
  const batch = progress.batch
  if (batch !== null) {
    const ratio = progress.total > 0 ? progress.done / progress.total : 1
    return {
      message,
      progress: {
        kind: "fraction",
        current: Math.round(((batch.index - 1 + ratio) / batch.total) * 100),
        total: 100,
        detail: tShell("shell.commandBusy.transferBatch", locale, {
          index: String(batch.index),
          count: String(batch.total)
        })
      }
    }
  }
  if (progress.total <= 0) {
    return { message, progress: { kind: "indeterminate" } }
  }
  return {
    message,
    progress: { kind: "fraction", current: Math.round((progress.done / progress.total) * 100), total: 100 }
  }
}

export function bindBusyTransfer(
  token: CommandBusyToken,
  locale: UiLocale,
  show: (message: string, progress: CommandBusyProgress) => void
): void {
  const scope = createTransferScope("prompt")
  registerTransferScope(scope)
  let lastShown = 0
  const entry: BusyTransfer = { scope, stop: () => undefined, transferred: false }
  entry.stop = watchTransferProgress(scope.id, (progress) => {
    entry.transferred = true
    const now = Date.now()
    const edge = progress.done === 0 || progress.done >= progress.total
    if (!edge && now - lastShown < COMMAND_BUSY_FRAME_MS) {
      return
    }
    lastShown = now
    const view = transferBusyView(progress, locale)
    show(view.message, view.progress)
  })
  byToken.set(token.id, entry)
}

export function transferScopeForBusy(token: CommandBusyToken | null | undefined): TransferScope | undefined {
  if (token === null || token === undefined) {
    return undefined
  }
  return byToken.get(token.id)?.scope
}

export function releaseBusyTransfer(tokenId: number): void {
  const entry = byToken.get(tokenId)
  if (entry === undefined) {
    return
  }
  entry.stop()
  unregisterTransferScope(entry.scope)
  byToken.delete(tokenId)
}

/** EN: Cancel the transfers of a busy session. Returns true when one had started. */
export function cancelBusyTransfer(tokenId: number): boolean {
  const entry = byToken.get(tokenId)
  if (entry === undefined) {
    return false
  }
  cancelTransferScope(entry.scope)
  sendPromptLinkCancel(entry.scope.id)
  return entry.transferred
}
