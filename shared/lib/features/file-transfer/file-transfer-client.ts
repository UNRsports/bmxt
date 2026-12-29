/**
 * EN: Chunked file transfer with the localhost CLI (feature `file_transfer`, todo §51).
 * JA: localhost CLI とのファイル分割転送（feature `file_transfer`、todo §51）。
 */

import { base64UrlToBytes, bytesToBase64Url, randomBytes } from "../sync/crypto/bytes.ts"
import type { PeerSendOutcome } from "../sync/peer/send-outcome.ts"
import type { SyncBusCommand } from "../sync/types.ts"
import {
  FILE_TRANSFER_CHUNK_RAW_BYTES,
  FILE_TRANSFER_IDLE_TIMEOUT_MS,
  FILE_TRANSFER_MAX_CHUNKS
} from "../sync/wire/wire.gen.ts"
import {
  abortSend,
  ackSent,
  beginReceive,
  beginSend,
  ensureTransferCore,
  markSent,
  planTransfer,
  receiveChunk,
  verifyReceive,
  type ReceiveState,
  type SendStep,
  type TransferCoreReply
} from "./file-transfer-core.ts"
import { clipIndexEntry, type TransferIndexEntry } from "./transfer-options.ts"
import { reportTransferProgress } from "./transfer-progress.ts"
import { TRANSFER_CANCELLED, onTransferCancel, type TransferScope } from "./transfer-scope.ts"

export const FILE_TRANSFER_FEATURE = "file_transfer"
export const FILE_TRANSFER_MAX_BYTES = FILE_TRANSFER_CHUNK_RAW_BYTES * FILE_TRANSFER_MAX_CHUNKS
export const FILE_TRANSFER_UPDATE_CLI = "update_cli"

const DISCONNECT_POLL_MS = 1_000

export type TransferPeer = { deviceId: string; browser: "chrome" | "brave" | "firefox" }

export type TransferTarget = "bridge" | "open_cache"

export type TransferTransport = {
  selfId: string
  send(command: SyncBusCommand): Promise<PeerSendOutcome>
  waitForBudget(timeoutMs: number): Promise<boolean>
  isOpen(): boolean
  listen(handler: (command: SyncBusCommand) => void): () => void
  idleTimeoutMs?: number
}

type BeginResult = Extract<SyncBusCommand, { type: "file_transfer_begin_result" }>
type ChunkResult = Extract<SyncBusCommand, { type: "file_transfer_chunk_result" }>
type GetResult = Extract<SyncBusCommand, { type: "file_transfer_get_result" }>
type GetChunk = Extract<SyncBusCommand, { type: "file_transfer_get_chunk" }>

function newId(): string {
  return bytesToBase64Url(randomBytes(8))
}

function valueOf<T>(reply: TransferCoreReply<T>): T {
  if (reply.ok === false) {
    throw new Error(reply.detail)
  }
  return reply.value
}

export async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes as Uint8Array<ArrayBuffer>)
  let out = ""
  for (const byte of new Uint8Array(digest)) {
    out += byte.toString(16).padStart(2, "0")
  }
  return out
}

/** EN: Watches one transfer for idleness, disconnects and cancellation. */
class TransferWatch {
  private failure: Error | null = null
  private wake: (() => void) | null = null
  private lastMove = Date.now()
  private readonly timer: ReturnType<typeof setInterval>
  private readonly stopCancel: () => void
  private readonly idleMs: number
  private readonly scope: TransferScope

  constructor(transport: TransferTransport, scope: TransferScope) {
    this.scope = scope
    this.idleMs = transport.idleTimeoutMs ?? FILE_TRANSFER_IDLE_TIMEOUT_MS
    this.stopCancel = onTransferCancel(scope, () => this.notify())
    this.timer = setInterval(() => {
      if (!transport.isOpen()) {
        this.fail(new Error("not_connected"))
        return
      }
      if (Date.now() - this.lastMove >= this.idleMs) {
        this.fail(new Error("timeout"))
      }
    }, Math.min(DISCONNECT_POLL_MS, this.idleMs))
  }

  moved(): void {
    this.lastMove = Date.now()
    this.notify()
  }

  fail(error: Error): void {
    if (this.failure === null) {
      this.failure = error
    }
    this.notify()
  }

  notify(): void {
    const wake = this.wake
    this.wake = null
    wake?.()
  }

  checkFailure(): void {
    if (this.failure !== null) {
      throw this.failure
    }
  }

  check(): void {
    this.checkFailure()
    if (this.scope.cancelled) {
      throw new Error(TRANSFER_CANCELLED)
    }
  }

  async next(): Promise<void> {
    await new Promise<void>((resolve) => {
      this.wake = resolve
    })
  }

  close(): void {
    clearInterval(this.timer)
    this.stopCancel()
  }
}

async function sendFrame(transport: TransferTransport, watch: TransferWatch, command: SyncBusCommand): Promise<void> {
  const idleMs = transport.idleTimeoutMs ?? FILE_TRANSFER_IDLE_TIMEOUT_MS
  const started = Date.now()
  while (true) {
    watch.check()
    const outcome = await transport.send(command)
    if (outcome.ok === true) {
      return
    }
    if (outcome.reason !== "buffer_full") {
      throw new Error(outcome.reason)
    }
    if (Date.now() - started >= idleMs) {
      throw new Error("buffer_full")
    }
    const ready = await transport.waitForBudget(Math.min(idleMs, DISCONNECT_POLL_MS))
    if (!ready && !transport.isOpen()) {
      throw new Error("not_connected")
    }
  }
}

async function sendAbort(transport: TransferTransport, transferId: string): Promise<void> {
  if (!transport.isOpen()) {
    return
  }
  const command: SyncBusCommand = {
    type: "file_transfer_abort",
    id: newId(),
    from: transport.selfId,
    transferId
  }
  const outcome = await transport.send(command)
  if (outcome.ok === true || outcome.reason !== "buffer_full") {
    return
  }
  if (await transport.waitForBudget(DISCONNECT_POLL_MS)) {
    await transport.send(command)
  }
}

function replyTo(command: SyncBusCommand, peer: TransferPeer): string | null {
  if (command.from !== peer.deviceId || !("replyTo" in command)) {
    return null
  }
  return command.replyTo
}

/** EN: Write one file to the CLI. Resolves once the CLI committed it. */
export async function uploadFile(
  transport: TransferTransport,
  peer: TransferPeer,
  target: TransferTarget,
  path: string,
  bytes: Uint8Array,
  scope: TransferScope,
  index?: TransferIndexEntry
): Promise<void> {
  await ensureTransferCore()
  if (scope.cancelled) {
    throw new Error(TRANSFER_CANCELLED)
  }
  if (bytes.length > FILE_TRANSFER_MAX_BYTES) {
    throw new Error("too_large")
  }
  const plan = valueOf(planTransfer(bytes.length))
  const sha256 = await sha256Hex(bytes)
  const transferId = newId()
  const beginId = newId()
  const watch = new TransferWatch(transport, scope)
  const chunkIds = new Set<string>()
  const upload: { begin: BeginResult | null; step: SendStep } = {
    begin: null,
    step: valueOf(beginSend(plan.total))
  }

  const stopListening = transport.listen((command) => {
    const id = replyTo(command, peer)
    if (id === null) {
      return
    }
    if (command.type === "file_transfer_begin_result" && id === beginId) {
      upload.begin = command
      watch.moved()
      return
    }
    if (command.type !== "file_transfer_chunk_result" || !chunkIds.has(id)) {
      return
    }
    chunkIds.delete(id)
    const result: ChunkResult = command
    if (upload.step.state.phase === "committed") {
      return
    }
    if (!result.ok) {
      watch.fail(new Error(result.detail ?? "write_failed"))
      return
    }
    const acked = ackSent(upload.step.state, result.received, result.written)
    if (acked.ok === false) {
      watch.fail(new Error(acked.detail))
      return
    }
    upload.step = acked.value
    const done = Math.min(bytes.length, upload.step.state.acked * plan.chunkBytes)
    reportTransferProgress(scope, path, "send", done, bytes.length)
    watch.moved()
  })

  try {
    reportTransferProgress(scope, path, "send", 0, bytes.length)
    const head: Extract<SyncBusCommand, { type: "file_transfer_begin" }> = {
      type: "file_transfer_begin",
      id: beginId,
      from: transport.selfId,
      browser: peer.browser,
      transferId,
      target,
      path,
      size: bytes.length,
      sha256,
      total: plan.total
    }
    if (index !== undefined) {
      const clipped = clipIndexEntry(index)
      head.indexTitle = clipped.title
      head.indexUrl = clipped.url
      head.indexSavedAt = clipped.savedAt
    }
    await sendFrame(transport, watch, head)
    while (upload.begin === null) {
      watch.check()
      await watch.next()
    }
    const started = upload.begin
    if (!started.ok) {
      throw new Error(started.detail ?? "write_failed")
    }
    if (plan.total === 0) {
      if (!started.written) {
        throw new Error("write_failed")
      }
      return
    }

    while (upload.step.state.phase !== "committed") {
      const lastSent = upload.step.state.sent === plan.total
      if (scope.cancelled && lastSent) {
        // EN: The last chunk is already on its way; wait for the CLI to say whether it landed.
        await waitForLastChunk(watch, () => upload.step.state.phase === "committed")
        break
      }
      watch.check()
      if (upload.step.sendable > 0) {
        const seq = upload.step.state.sent
        const start = seq * plan.chunkBytes
        const data = bytesToBase64Url(bytes.subarray(start, start + plan.chunkBytes))
        const id = newId()
        chunkIds.add(id)
        upload.step = valueOf(markSent(upload.step.state, 1))
        await sendFrame(transport, watch, {
          type: "file_transfer_chunk",
          id,
          from: transport.selfId,
          transferId,
          seq,
          data
        })
        continue
      }
      await watch.next()
    }
    reportTransferProgress(scope, path, "send", bytes.length, bytes.length)
  } catch (error) {
    if (upload.step.state.phase === "committed" && plan.total > 0) {
      return
    }
    abortSend(upload.step.state)
    const refused = upload.begin !== null && !upload.begin.ok
    if (!refused) {
      await sendAbort(transport, transferId)
    }
    throw error
  } finally {
    stopListening()
    watch.close()
  }
}

async function waitForLastChunk(watch: TransferWatch, committed: () => boolean): Promise<void> {
  while (!committed()) {
    watch.checkFailure()
    await watch.next()
  }
}

/** EN: Read one file (or the file list) from the CLI. Null when the file does not exist. */
export async function downloadFile(
  transport: TransferTransport,
  peer: TransferPeer,
  source: "file" | "list",
  path: string,
  scope: TransferScope
): Promise<Uint8Array | null> {
  await ensureTransferCore()
  if (scope.cancelled) {
    throw new Error(TRANSFER_CANCELLED)
  }
  const transferId = newId()
  const requestId = newId()
  const watch = new TransferWatch(transport, scope)
  const name = source === "list" ? "list" : path
  const download: { head: GetResult | null; state: ReceiveState | null; buffer: Uint8Array | null } = {
    head: null,
    state: null,
    buffer: null
  }
  // EN: The gate admits inbound frames concurrently, so chunks may arrive out of order.
  const early = new Map<number, GetChunk>()

  const accept = (chunk: GetChunk): void => {
    const state = download.state
    const buffer = download.buffer
    if (state === null || buffer === null) {
      return
    }
    const decoded = base64UrlToBytes(chunk.data)
    if (decoded === null) {
      watch.fail(new Error("invalid_chunk"))
      return
    }
    const next = receiveChunk(state, chunk.seq, decoded.length)
    if (next.ok === false) {
      watch.fail(new Error(next.detail))
      return
    }
    buffer.set(decoded, state.received)
    download.state = next.value.state
    reportTransferProgress(scope, name, "receive", download.state.received, download.state.size)
  }

  const drain = (): void => {
    while (download.state !== null && download.state.phase === "receiving") {
      const before = download.state.nextSeq
      const chunk = early.get(before)
      if (chunk === undefined) {
        return
      }
      early.delete(before)
      accept(chunk)
      if (download.state.nextSeq === before) {
        return
      }
    }
  }

  const stopListening = transport.listen((command) => {
    if (replyTo(command, peer) !== requestId) {
      return
    }
    if (command.type === "file_transfer_get_result") {
      if (download.head !== null) {
        return
      }
      download.head = command
      if (!command.ok) {
        watch.fail(new Error(command.detail ?? "read_failed"))
        return
      }
      if (command.present) {
        const begun = beginReceive(command.size, command.total, FILE_TRANSFER_MAX_BYTES)
        if (begun.ok === false) {
          watch.fail(new Error(begun.detail))
          return
        }
        download.state = begun.value.state
        download.buffer = new Uint8Array(command.size)
        reportTransferProgress(scope, name, "receive", 0, command.size)
        drain()
      }
      watch.moved()
      return
    }
    if (command.type !== "file_transfer_get_chunk") {
      return
    }
    if (!command.ok) {
      watch.fail(new Error(command.detail ?? "read_failed"))
      return
    }
    if (early.has(command.seq) || (download.state !== null && command.seq < download.state.nextSeq)) {
      watch.fail(new Error("out_of_order"))
      return
    }
    if (early.size >= FILE_TRANSFER_MAX_CHUNKS) {
      watch.fail(new Error("too_large"))
      return
    }
    early.set(command.seq, command)
    drain()
    watch.moved()
  })

  try {
    await sendFrame(transport, watch, {
      type: "file_transfer_get",
      id: requestId,
      from: transport.selfId,
      browser: peer.browser,
      transferId,
      source,
      path
    })
    while (true) {
      watch.check()
      const started = download.head
      const current = download.state
      if (started !== null && !started.present) {
        return null
      }
      if (started !== null && current !== null && current.phase === "verifying") {
        const bytes = download.buffer
        if (bytes === null) {
          throw new Error("read_failed")
        }
        const digest = await sha256Hex(bytes)
        watch.check()
        valueOf(verifyReceive(current, digest === started.sha256))
        return bytes
      }
      await watch.next()
    }
  } catch (error) {
    early.clear()
    download.buffer = null
    await sendAbort(transport, transferId)
    throw error
  } finally {
    stopListening()
    watch.close()
  }
}
