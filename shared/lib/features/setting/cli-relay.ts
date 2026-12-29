/**
 * EN: Carry localhost-CLI client calls from the background to the prompt document, which owns
 *     the only tunnel to the CLI.
 * JA: localhost CLI クライアントの呼び出しを、background から CLI への唯一のトンネルを持つ
 *     プロンプト頁へ運ぶ。
 */

import {
  clipIndexEntry,
  type StoredFileRef,
  type TransferIndexEntry,
  type TransferWriteOptions
} from "../file-transfer/transfer-options.ts"
import {
  createTransferScope,
  findTransferScope,
  newTransferScopeId,
  scopeOrIdle,
  throwIfTransferCancelled,
  type TransferScope
} from "../file-transfer/transfer-scope.ts"
import { requestFromPrompt } from "../prompt-link/prompt-link-background.ts"
import { snapshotMarkdownFileName, type SnapshotOpenStore } from "../snapshot/snapshot-open-path.ts"
import { FILE_TRANSFER_IDLE_TIMEOUT_MS } from "../sync/wire/wire.gen.ts"
import {
  RELAY_CHUNK_BYTES,
  RELAY_FILE_MAX_BYTES,
  clipRelayDetail,
  decodeRelayBytes,
  encodeRelayBytes,
  parseCliRelayReply,
  parseCliRelayRequest,
  parseRelayBridgeResolve,
  parseRelayFileList,
  parseRelayFileResolve,
  parseRelayOpenResult,
  parseRelayPayload,
  parseRelayStageResult,
  type CliRelayBridgeResolve,
  type CliRelayFileResolve,
  type CliRelayOpenResult,
  type CliRelayOrigin,
  type CliRelayPayload,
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

function originOf(scope: TransferScope | undefined): CliRelayOrigin {
  const owner = scopeOrIdle(scope)
  throwIfTransferCancelled(owner)
  return { id: owner.id, origin: owner.origin, batch: owner.batch }
}

async function dropStage(stageId: string): Promise<void> {
  try {
    await call({ op: "stage_drop", stageId })
  } catch {
    /* EN: The prompt drops idle stages by itself. */
  }
}

async function payloadFor(
  bytes: Uint8Array,
  stored: StoredFileRef | undefined,
  scope: TransferScope | undefined
): Promise<CliRelayPayload> {
  if (bytes.length > RELAY_FILE_MAX_BYTES) {
    throw new Error("too_large")
  }
  if (stored !== undefined && snapshotMarkdownFileName(stored.fileName) === stored.fileName) {
    return { kind: stored.kind, fileName: stored.fileName }
  }
  if (bytes.length <= RELAY_CHUNK_BYTES) {
    return { kind: "inline", data: required("bridge_put", encodeRelayBytes(bytes)) }
  }
  const stageId = newTransferScopeId()
  try {
    for (let offset = 0; offset < bytes.length; offset += RELAY_CHUNK_BYTES) {
      throwIfTransferCancelled(scope)
      const data = required("stage_put", encodeRelayBytes(bytes.subarray(offset, offset + RELAY_CHUNK_BYTES)))
      await call({ op: "stage_put", stageId, size: bytes.length, offset, data })
    }
  } catch (error) {
    await dropStage(stageId)
    throw error
  }
  return { kind: "staged", stageId, size: bytes.length }
}

async function withPayload<T>(
  bytes: Uint8Array,
  options: TransferWriteOptions,
  run: (payload: CliRelayPayload) => Promise<T>
): Promise<T> {
  const payload = await payloadFor(bytes, options.stored, options.scope)
  try {
    return await run(payload)
  } finally {
    if (payload.kind === "staged") {
      await dropStage(payload.stageId)
    }
  }
}

export async function relayBridgeResolve(): Promise<CliRelayBridgeResolve> {
  try {
    return required("bridge_resolve", parseRelayBridgeResolve(await call({ op: "bridge_resolve" })))
  } catch (error) {
    return { ok: false, message: errorText(error) }
  }
}

export async function relayBridgePut(
  peer: CliRelayPeer,
  relPath: string,
  bytes: Uint8Array,
  options: TransferWriteOptions = {}
): Promise<void> {
  const from = originOf(options.scope)
  const index = options.index === undefined ? null : clipIndexEntry(options.index)
  await withPayload(bytes, options, (payload) => call({ op: "bridge_put", peer, relPath, payload, index, from }))
}

export async function relayBridgeGet(
  peer: CliRelayPeer,
  relPath: string,
  scope?: TransferScope
): Promise<Uint8Array | null> {
  const value = await call({ op: "bridge_get", peer, relPath, from: originOf(scope) })
  if (value === null) {
    return null
  }
  const payload = required("bridge_get", parseRelayPayload(value))
  if (payload.kind === "inline") {
    return required("bridge_get", decodeRelayBytes(payload.data))
  }
  if (payload.kind !== "staged") {
    throw new Error("invalid CLI relay result")
  }
  const out = new Uint8Array(payload.size)
  try {
    for (let offset = 0; offset < payload.size; offset += RELAY_CHUNK_BYTES) {
      throwIfTransferCancelled(scope)
      const part = required(
        "stage_get",
        decodeRelayBytes(await call({ op: "stage_get", stageId: payload.stageId, offset }))
      )
      if (part.length !== Math.min(RELAY_CHUNK_BYTES, payload.size - offset)) {
        throw new Error("invalid CLI relay result")
      }
      out.set(part, offset)
    }
  } finally {
    await dropStage(payload.stageId)
  }
  return out
}

export async function relayBridgeList(peer: CliRelayPeer, scope?: TransferScope): Promise<string[]> {
  return required(
    "bridge_list",
    parseRelayFileList(await call({ op: "bridge_list", peer, from: originOf(scope) }))
  )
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
  bytes: Uint8Array,
  options: TransferWriteOptions = {}
): Promise<CliRelayStageResult> {
  if (bytes.length > RELAY_FILE_MAX_BYTES) {
    return { ok: false, detail: "too_large" }
  }
  const from = originOf(options.scope)
  const value = await withPayload(bytes, options, (payload) =>
    call({ op: "file_stage", peer, fileName, payload, from })
  )
  return required("file_stage", parseRelayStageResult(value))
}

export async function relayFileOpen(
  peer: CliRelayPeer,
  store: SnapshotOpenStore,
  path: string
): Promise<CliRelayOpenResult> {
  return required("file_open", parseRelayOpenResult(await call({ op: "file_open", peer, store, path })))
}

/* ---------- prompt side ---------- */

export type CliRelayLoad = () => Promise<Uint8Array>

export type CliRelayDirect = {
  /** EN: The localhost CLI this prompt is linked to; requests may target no other peer. */
  localhostCliPeer: () => Promise<CliRelayPeer | null>
  bridgeResolve: () => Promise<CliRelayBridgeResolve>
  bridgePut: (
    peer: CliRelayPeer,
    relPath: string,
    load: CliRelayLoad,
    scope: TransferScope,
    index: TransferIndexEntry | undefined
  ) => Promise<void>
  bridgeGet: (peer: CliRelayPeer, relPath: string, scope: TransferScope) => Promise<Uint8Array | null>
  bridgeList: (peer: CliRelayPeer, scope: TransferScope) => Promise<string[]>
  fileResolve: () => Promise<CliRelayFileResolve>
  fileStage: (
    peer: CliRelayPeer,
    fileName: string,
    load: CliRelayLoad,
    scope: TransferScope
  ) => Promise<CliRelayStageResult>
  fileOpen: (peer: CliRelayPeer, store: SnapshotOpenStore, path: string) => Promise<CliRelayOpenResult>
  readStored: (ref: StoredFileRef) => Promise<Uint8Array | null>
}

type Stage = { bytes: Uint8Array; filled: number; touched: number }

const MAX_STAGES = 4
const stages = new Map<string, Stage>()

function expireStages(): void {
  const now = Date.now()
  for (const [id, stage] of stages) {
    if (now - stage.touched >= FILE_TRANSFER_IDLE_TIMEOUT_MS) {
      stages.delete(id)
    }
  }
}

function addStage(id: string, bytes: Uint8Array, filled: number): Stage {
  expireStages()
  if (stages.size >= MAX_STAGES) {
    throw new Error("busy")
  }
  const stage: Stage = { bytes, filled, touched: Date.now() }
  stages.set(id, stage)
  return stage
}

function takeStage(id: string): Stage {
  expireStages()
  const stage = stages.get(id)
  if (stage === undefined) {
    throw new Error("no_transfer")
  }
  stage.touched = Date.now()
  return stage
}

function putStage(stageId: string, size: number, offset: number, data: string): void {
  const part = required("stage_put", decodeRelayBytes(data))
  const stage = offset === 0 && !stages.has(stageId) ? addStage(stageId, new Uint8Array(size), 0) : takeStage(stageId)
  if (stage.bytes.length !== size || offset !== stage.filled || offset + part.length > size) {
    stages.delete(stageId)
    throw new Error("out_of_order")
  }
  stage.bytes.set(part, offset)
  stage.filled += part.length
}

function getStage(stageId: string, offset: number): string {
  const stage = takeStage(stageId)
  if (offset >= stage.filled) {
    throw new Error("out_of_order")
  }
  return required("stage_get", encodeRelayBytes(stage.bytes.subarray(offset, offset + RELAY_CHUNK_BYTES)))
}

async function ownCliPeer(direct: CliRelayDirect, requested: CliRelayPeer): Promise<CliRelayPeer> {
  const own = await direct.localhostCliPeer()
  if (own === null || own.deviceId !== requested.deviceId || own.browser !== requested.browser) {
    throw new Error("localhost CLI peer is not connected")
  }
  return own
}

/**
 * EN: A foreground relay must name a scope this prompt started. Unknown ids run in the
 *     background, and cancelled ones are refused.
 * JA: 前面の中継は、このプロンプトが始めたスコープを指す必要がある。知らない id は裏で流し、
 *     中止済みのものは拒否する。
 */
function scopeOf(from: CliRelayOrigin): TransferScope {
  if (from.origin !== "prompt") {
    return createTransferScope(from.origin, from.id)
  }
  const known = findTransferScope(from.id)
  if (known === null) {
    const unknown = createTransferScope("prompt", from.id)
    throwIfTransferCancelled(unknown)
    return createTransferScope("idle", from.id)
  }
  throwIfTransferCancelled(known)
  known.batch = from.batch
  return known
}

function loaderFor(direct: CliRelayDirect, payload: CliRelayPayload): CliRelayLoad {
  switch (payload.kind) {
    case "inline": {
      const bytes = required("bridge_put", decodeRelayBytes(payload.data))
      return async () => bytes
    }
    case "staged": {
      const stage = takeStage(payload.stageId)
      if (stage.bytes.length !== payload.size || stage.filled !== payload.size) {
        throw new Error("invalid_chunk")
      }
      stages.delete(payload.stageId)
      return async () => stage.bytes
    }
    case "snapshot":
    case "cache":
      return async () => {
        const bytes = await direct.readStored(payload)
        if (bytes === null) {
          throw new Error("missing_file")
        }
        return bytes
      }
  }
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
      const scope = scopeOf(request.from)
      const load = loaderFor(direct, request.payload)
      await direct.bridgePut(peer, request.relPath, load, scope, request.index ?? undefined)
      return null
    }
    case "bridge_get": {
      const peer = await ownCliPeer(direct, request.peer)
      const bytes = await direct.bridgeGet(peer, request.relPath, scopeOf(request.from))
      if (bytes === null) {
        return null
      }
      if (bytes.length <= RELAY_CHUNK_BYTES) {
        const inline: CliRelayPayload = {
          kind: "inline",
          data: required("bridge_get", encodeRelayBytes(bytes))
        }
        return inline
      }
      const stageId = newTransferScopeId()
      addStage(stageId, bytes, bytes.length)
      const staged: CliRelayPayload = { kind: "staged", stageId, size: bytes.length }
      return staged
    }
    case "bridge_list":
      return await direct.bridgeList(await ownCliPeer(direct, request.peer), scopeOf(request.from))
    case "file_resolve":
      return await direct.fileResolve()
    case "file_stage": {
      const peer = await ownCliPeer(direct, request.peer)
      const scope = scopeOf(request.from)
      const load = loaderFor(direct, request.payload)
      return clipFailure(await direct.fileStage(peer, request.fileName, load, scope))
    }
    case "file_open": {
      const peer = await ownCliPeer(direct, request.peer)
      return clipFailure(await direct.fileOpen(peer, request.store, request.path))
    }
    case "stage_put":
      putStage(request.stageId, request.size, request.offset, request.data)
      return null
    case "stage_get":
      return getStage(request.stageId, request.offset)
    case "stage_drop":
      stages.delete(request.stageId)
      return null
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
