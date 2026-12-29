/**
 * EN: Carry localhost-CLI client calls from the background to the prompt document, which owns
 *     the only tunnel to the CLI.
 * JA: localhost CLI クライアントの呼び出しを、background から CLI への唯一のトンネルを持つ
 *     プロンプト頁へ運ぶ。
 */

import { requestFromPrompt } from "../prompt-link/prompt-link-background.ts"
import type { SnapshotOpenStore } from "../snapshot/snapshot-open-path.ts"
import {
  clipRelayDetail,
  decodeRelayBytes,
  encodeRelayBytes,
  parseCliRelayReply,
  parseCliRelayRequest,
  parseRelayBridgeResolve,
  parseRelayFileList,
  parseRelayFileResolve,
  parseRelayOpenResult,
  parseRelayStageResult,
  type CliRelayBridgeResolve,
  type CliRelayFileResolve,
  type CliRelayOpenResult,
  type CliRelayPeer,
  type CliRelayReply,
  type CliRelayRequest,
  type CliRelayStageResult
} from "./cli-relay-protocol.ts"

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

/* ---------- background side ---------- */

async function call(request: CliRelayRequest): Promise<unknown> {
  try {
    if (parseCliRelayRequest(request) === null) {
      throw new Error("invalid CLI relay request")
    }
    const reply = parseCliRelayReply(await requestFromPrompt(request))
    if (reply === null) {
      throw new Error("invalid CLI relay reply")
    }
    if (reply.ok === false) {
      throw new Error(reply.error)
    }
    return reply.value
  } catch (error) {
    console.warn(`[bmxt-cli-relay] ${request.op} failed: ${errorText(error)}`)
    throw error
  }
}

function required<T>(op: CliRelayRequest["op"], value: T | null): T {
  if (value === null) {
    console.warn(`[bmxt-cli-relay] ${op} failed: invalid result`)
    throw new Error("invalid CLI relay result")
  }
  return value
}

export async function relayBridgeResolve(): Promise<CliRelayBridgeResolve> {
  try {
    return required("bridge_resolve", parseRelayBridgeResolve(await call({ op: "bridge_resolve" })))
  } catch (error) {
    return { ok: false, message: errorText(error) }
  }
}

export async function relayBridgePut(peer: CliRelayPeer, relPath: string, bytes: Uint8Array): Promise<void> {
  const data = encodeRelayBytes(bytes)
  if (data === null) {
    console.warn("[bmxt-cli-relay] bridge_put failed: storage bridge file is too large")
    throw new Error("storage bridge file is too large")
  }
  await call({ op: "bridge_put", peer, relPath, data })
}

export async function relayBridgeGet(peer: CliRelayPeer, relPath: string): Promise<Uint8Array | null> {
  const value = await call({ op: "bridge_get", peer, relPath })
  if (value === null) {
    return null
  }
  return required("bridge_get", decodeRelayBytes(value))
}

export async function relayBridgeList(peer: CliRelayPeer): Promise<string[]> {
  return required("bridge_list", parseRelayFileList(await call({ op: "bridge_list", peer })))
}

export async function relayFileResolve(): Promise<CliRelayFileResolve> {
  try {
    return required("file_resolve", parseRelayFileResolve(await call({ op: "file_resolve" })))
  } catch {
    return { ok: false, reason: "needs_cli" }
  }
}

export async function relayFileStage(
  peer: CliRelayPeer,
  fileName: string,
  bytes: Uint8Array
): Promise<CliRelayStageResult> {
  const data = encodeRelayBytes(bytes)
  if (data === null) {
    return { ok: false, detail: "too_large" }
  }
  return required("file_stage", parseRelayStageResult(await call({ op: "file_stage", peer, fileName, data })))
}

export async function relayFileOpen(
  peer: CliRelayPeer,
  store: SnapshotOpenStore,
  path: string
): Promise<CliRelayOpenResult> {
  return required("file_open", parseRelayOpenResult(await call({ op: "file_open", peer, store, path })))
}

/* ---------- prompt side ---------- */

export type CliRelayDirect = {
  /** EN: The localhost CLI this prompt is linked to; requests may target no other peer. */
  localhostCliPeer: () => Promise<CliRelayPeer | null>
  bridgeResolve: () => Promise<CliRelayBridgeResolve>
  bridgePut: (peer: CliRelayPeer, relPath: string, bytes: Uint8Array) => Promise<void>
  bridgeGet: (peer: CliRelayPeer, relPath: string) => Promise<Uint8Array | null>
  bridgeList: (peer: CliRelayPeer) => Promise<string[]>
  fileResolve: () => Promise<CliRelayFileResolve>
  fileStage: (peer: CliRelayPeer, fileName: string, bytes: Uint8Array) => Promise<CliRelayStageResult>
  fileOpen: (peer: CliRelayPeer, store: SnapshotOpenStore, path: string) => Promise<CliRelayOpenResult>
}

async function ownCliPeer(direct: CliRelayDirect, requested: CliRelayPeer): Promise<CliRelayPeer> {
  const own = await direct.localhostCliPeer()
  if (own === null || own.deviceId !== requested.deviceId || own.browser !== requested.browser) {
    throw new Error("localhost CLI peer is not connected")
  }
  return own
}

function requestBytes(data: string): Uint8Array {
  return required("bridge_put", decodeRelayBytes(data))
}

function clipFailure<T extends { ok: true } | { ok: false; detail: string }>(result: T): T {
  if (result.ok === false) {
    return { ...result, detail: clipRelayDetail(result.detail) }
  }
  return result
}

async function execute(direct: CliRelayDirect, request: CliRelayRequest): Promise<unknown> {
  switch (request.op) {
    case "bridge_resolve": {
      const resolved = await direct.bridgeResolve()
      if (resolved.ok === false) {
        return { ok: false, message: clipRelayDetail(resolved.message) }
      }
      return resolved
    }
    case "bridge_put": {
      const peer = await ownCliPeer(direct, request.peer)
      await direct.bridgePut(peer, request.relPath, requestBytes(request.data))
      return null
    }
    case "bridge_get": {
      const peer = await ownCliPeer(direct, request.peer)
      const bytes = await direct.bridgeGet(peer, request.relPath)
      if (bytes === null) {
        return null
      }
      const data = encodeRelayBytes(bytes)
      if (data === null) {
        throw new Error("storage bridge file is too large")
      }
      return data
    }
    case "bridge_list":
      return await direct.bridgeList(await ownCliPeer(direct, request.peer))
    case "file_resolve":
      return await direct.fileResolve()
    case "file_stage": {
      const peer = await ownCliPeer(direct, request.peer)
      return clipFailure(await direct.fileStage(peer, request.fileName, requestBytes(request.data)))
    }
    case "file_open": {
      const peer = await ownCliPeer(direct, request.peer)
      return clipFailure(await direct.fileOpen(peer, request.store, request.path))
    }
  }
}

export async function serveCliRelay(direct: CliRelayDirect, raw: unknown): Promise<CliRelayReply> {
  const request = parseCliRelayRequest(raw)
  if (request === null) {
    console.warn("[bmxt-cli-relay] refused an invalid request")
    return { ok: false, error: "invalid CLI relay request" }
  }
  try {
    return { ok: true, value: await execute(direct, request) }
  } catch (error) {
    const detail = clipRelayDetail(errorText(error))
    console.warn(`[bmxt-cli-relay] ${request.op} failed: ${detail}`)
    return { ok: false, error: detail }
  }
}
