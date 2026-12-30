/**
 * EN: Typed calls into Rust `bmxt_core::file_transfer` (todo §51). Decisions stay in Rust.
 * JA: Rust `bmxt_core::file_transfer` の型付き呼び出し（todo §51）。判断は Rust が行う。
 */

import { ensureBmxtCore, isBmxtCoreReady, wasmFileTransfer } from "../bmxt-core/wasm-host.ts"

export type TransferPhase = "receiving" | "verifying" | "committed" | "discarded"
export type TransferLane = "foreground" | "background"
export type TransferOrigin = "prompt" | "watch" | "remote" | "idle"

export type ReceiveState = {
  size: number
  total: number
  nextSeq: number
  received: number
  phase: TransferPhase
}

export type SendState = {
  total: number
  sent: number
  acked: number
  phase: TransferPhase
}

export type SendStep = { state: SendState; sendable: number }

export type TransferCoreReply<T> = { ok: true; value: T } | { ok: false; detail: string }

export async function ensureTransferCore(): Promise<void> {
  if (!isBmxtCoreReady()) {
    await ensureBmxtCore()
  }
}

function call<T>(request: Record<string, unknown>): TransferCoreReply<T> {
  return JSON.parse(wasmFileTransfer(JSON.stringify(request))) as TransferCoreReply<T>
}

export function planTransfer(size: number): TransferCoreReply<{ total: number; chunkBytes: number }> {
  return call({ op: "plan", size })
}

export function beginReceive(
  size: number,
  total: number,
  limit: number
): TransferCoreReply<{ state: ReceiveState }> {
  return call({ op: "receive_begin", size, total, limit })
}

export function receiveChunk(
  state: ReceiveState,
  seq: number,
  len: number
): TransferCoreReply<{ state: ReceiveState }> {
  return call({ op: "receive_chunk", state, seq, len })
}

export function verifyReceive(
  state: ReceiveState,
  digestMatches: boolean
): TransferCoreReply<{ state: ReceiveState }> {
  return call({ op: "receive_verify", state, digestMatches })
}

export function beginSend(total: number): TransferCoreReply<SendStep> {
  return call({ op: "send_begin", total })
}

export function markSent(state: SendState, count: number): TransferCoreReply<SendStep> {
  return call({ op: "send_mark", state, count })
}

export function ackSent(state: SendState, received: number, written: boolean): TransferCoreReply<SendStep> {
  return call({ op: "send_ack", state, received, written })
}

export function abortSend(state: SendState): TransferCoreReply<SendStep> {
  return call({ op: "send_abort", state })
}

export function laneForOrigin(origin: TransferOrigin): TransferCoreReply<{ lane: TransferLane }> {
  return call({ op: "lane", origin })
}

export function nextInQueue(lanes: readonly TransferLane[]): TransferCoreReply<{ index: number | null }> {
  return call({ op: "queue_next", lanes })
}

export function replacesWaiting(
  waiting: TransferLane,
  incoming: TransferLane,
  sameDestination: boolean
): TransferCoreReply<{ replace: boolean }> {
  return call({ op: "queue_replace", waiting, incoming, sameDestination })
}

export function readShownBytes(size: number): TransferCoreReply<{ shown: number; truncated: boolean }> {
  return call({ op: "read_shown", size })
}

export function searchMatchLimit(emptyPattern: boolean): TransferCoreReply<{ limit: number }> {
  return call({ op: "search_limit", emptyPattern })
}

export function remoteShownBytes(
  size: number,
  limit: number,
  notice: number
): TransferCoreReply<{ shown: number; truncated: boolean }> {
  return call({ op: "remote_shown", size, limit, notice })
}

/** EN: How many of these command lines may move files. */
export function countTransferLines(lines: readonly string[]): TransferCoreReply<{ count: number }> {
  return call({ op: "transfers_files", lines })
}
