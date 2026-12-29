/**
 * EN: Progress of file transfers in the prompt document.
 * JA: プロンプト頁でのファイル転送の進捗。
 */

import type { TransferBatch, TransferScope } from "./transfer-scope.ts"

export type TransferProgress = {
  scopeId: string
  name: string
  direction: "send" | "receive"
  done: number
  total: number
  batch: TransferBatch | null
}

type ProgressListener = (progress: TransferProgress) => void
type ActivityListener = () => void

const progressListeners = new Map<string, ProgressListener>()
const activityListeners = new Set<ActivityListener>()

export function watchTransferProgress(scopeId: string, listener: ProgressListener): () => void {
  progressListeners.set(scopeId, listener)
  return () => {
    if (progressListeners.get(scopeId) === listener) {
      progressListeners.delete(scopeId)
    }
  }
}

/** EN: Called whenever any transfer moves, including background ones. */
export function watchTransferActivity(listener: ActivityListener): () => void {
  activityListeners.add(listener)
  return () => {
    activityListeners.delete(listener)
  }
}

export function noteTransferActivity(): void {
  for (const listener of activityListeners) {
    listener()
  }
}

export function reportTransferProgress(
  scope: TransferScope,
  name: string,
  direction: TransferProgress["direction"],
  done: number,
  total: number
): void {
  noteTransferActivity()
  const listener = progressListeners.get(scope.id)
  if (listener === undefined) {
    return
  }
  listener({ scopeId: scope.id, name, direction, done, total, batch: scope.batch })
}
