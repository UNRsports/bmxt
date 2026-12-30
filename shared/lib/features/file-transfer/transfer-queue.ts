/**
 * EN: One file transfer at a time in the prompt document. Rust picks the order (todo §51).
 * JA: プロンプト頁のファイル転送は同時に 1 本。順序は Rust が決める（todo §51）。
 */

import {
  ensureTransferCore,
  laneForOrigin,
  nextInQueue,
  replacesWaiting,
  type TransferLane
} from "./file-transfer-core.ts"
import {
  TRANSFER_CANCELLED,
  onTransferCancel,
  type TransferScope
} from "./transfer-scope.ts"

type Waiter = {
  resolve: () => void
  reject: (error: Error) => void
}

type QueuedTransfer = {
  lane: TransferLane
  /** EN: Writes to the same key may replace each other while waiting. */
  writeKey: string | null
  run: () => Promise<void>
  waiters: Waiter[]
  release: () => void
}

export type TransferQueue = {
  write(scope: TransferScope, writeKey: string, run: () => Promise<void>): Promise<void>
  read<T>(scope: TransferScope, run: () => Promise<T>): Promise<T>
  size(): number
}

function laneOf(scope: TransferScope): TransferLane {
  const reply = laneForOrigin(scope.origin)
  if (reply.ok === false) {
    throw new Error(reply.detail)
  }
  return reply.value.lane
}

function asError(error: unknown): Error {
  return error instanceof Error ? error : new Error(String(error))
}

export function createTransferQueue(onActivity?: () => void): TransferQueue {
  const waiting: QueuedTransfer[] = []
  let running = false

  function pump(): void {
    if (running || waiting.length === 0) {
      return
    }
    const reply = nextInQueue(waiting.map((item) => item.lane))
    const index = reply.ok ? (reply.value.index ?? 0) : 0
    const [item] = waiting.splice(index, 1)
    if (item === undefined) {
      return
    }
    item.release()
    running = true
    void (async () => {
      try {
        await item.run()
        for (const waiter of item.waiters) {
          waiter.resolve()
        }
      } catch (error) {
        for (const waiter of item.waiters) {
          waiter.reject(asError(error))
        }
      } finally {
        running = false
        onActivity?.()
        pump()
      }
    })()
  }

  function enqueue(scope: TransferScope, item: QueuedTransfer): void {
    const stop = onTransferCancel(scope, () => {
      const index = waiting.indexOf(item)
      if (index < 0) {
        return
      }
      waiting.splice(index, 1)
      item.release()
      for (const waiter of item.waiters) {
        waiter.reject(new Error(TRANSFER_CANCELLED))
      }
    })
    item.release = stop
    waiting.push(item)
    pump()
  }

  async function write(scope: TransferScope, writeKey: string, run: () => Promise<void>): Promise<void> {
    await ensureTransferCore()
    if (scope.cancelled) {
      throw new Error(TRANSFER_CANCELLED)
    }
    const lane = laneOf(scope)
    await new Promise<void>((resolve, reject) => {
      for (const item of waiting) {
        const reply = replacesWaiting(item.lane, lane, item.writeKey === writeKey)
        if (reply.ok && reply.value.replace) {
          item.run = run
          item.waiters.push({ resolve, reject })
          return
        }
      }
      enqueue(scope, { lane, writeKey, run, waiters: [{ resolve, reject }], release: () => {} })
    })
  }

  async function read<T>(scope: TransferScope, run: () => Promise<T>): Promise<T> {
    await ensureTransferCore()
    if (scope.cancelled) {
      throw new Error(TRANSFER_CANCELLED)
    }
    const lane = laneOf(scope)
    let result: T | undefined
    await new Promise<void>((resolve, reject) => {
      enqueue(scope, {
        lane,
        writeKey: null,
        run: async () => {
          result = await run()
        },
        waiters: [{ resolve, reject }],
        release: () => {}
      })
    })
    return result as T
  }

  return {
    write,
    read,
    size: () => waiting.length + (running ? 1 : 0)
  }
}
