/**
 * EN: Typed host wrappers over the Rust sync decisions (`bmxt_sync::decide`, todo §38.K-5).
 *     The sync service and auto-mesh pass what they observed and act on the returned `kind` /
 *     `route`; every rule (who may connect, who offers, which peers to announce, retries, …)
 *     lives in Rust. A reply that does not match the expected shape throws (fail closed).
 * JA: Rust の同期の判断（`bmxt_sync::decide`、todo §38.K-5）を型付きで呼ぶホスト側の薄い層。
 *     同期サービスと自動メッシュは観測した値を渡し、返った `kind` / `route` に従って動くだけ。
 *     規則（接続の可否 · offer 側 · 広告する相手 · 再試行など）はすべて Rust にある。
 *     期待した形でない応答は例外にする（失敗で閉じる）。
 */

import { ensureBmxtCore, wasmSyncDecide } from "../../bmxt-core/wasm-host.ts"
import {
  VAULT_GUIDANCE_CODES,
  type VaultGuidanceCode
} from "../../security/vault/vault-guidance.ts"

export type NamedPeer = { deviceId: string; displayName: string }

export type MeshSnapshotInput = {
  selfDeviceId: string
  nowMs: number
  peers: Array<{ deviceId: string; state: string; channelOpen: boolean }>
  busyUntil: Array<{ deviceId: string; untilMs: number }>
}

export type MeshSignalInput = {
  targetDeviceId: string
  originDeviceId: string
  originDisplayName: string
  familyId: string
  role: string
  sessionId: string
  sdp: string
  ice: readonly string[]
}

type Reply = Record<string, unknown>

class SyncDecideShapeError extends Error {
  constructor(kind: string) {
    super(`sync_decide ${kind}: unexpected reply`)
  }
}

function isRecord(value: unknown): value is Reply {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

async function decide(kind: string, input: Record<string, unknown>): Promise<Reply> {
  await ensureBmxtCore()
  const raw = wasmSyncDecide(kind, JSON.stringify(input))
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new SyncDecideShapeError(kind)
  }
  if (!isRecord(parsed) || Object.hasOwn(parsed, "error")) {
    throw new SyncDecideShapeError(kind)
  }
  return parsed
}

function str(kind: string, reply: Reply, key: string): string {
  const value = reply[key]
  if (typeof value !== "string") {
    throw new SyncDecideShapeError(kind)
  }
  return value
}

function bool(kind: string, reply: Reply, key: string): boolean {
  const value = reply[key]
  if (typeof value !== "boolean") {
    throw new SyncDecideShapeError(kind)
  }
  return value
}

function num(kind: string, reply: Reply, key: string): number {
  const value = reply[key]
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new SyncDecideShapeError(kind)
  }
  return value
}

function strList(kind: string, reply: Reply, key: string): string[] {
  const value = reply[key]
  if (!Array.isArray(value)) {
    throw new SyncDecideShapeError(kind)
  }
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new SyncDecideShapeError(kind)
    }
    out.push(entry)
  }
  return out
}

function peerList(kind: string, reply: Reply, key: string): NamedPeer[] {
  const value = reply[key]
  if (!Array.isArray(value)) {
    throw new SyncDecideShapeError(kind)
  }
  const out: NamedPeer[] = []
  for (const entry of value) {
    if (!isRecord(entry)) {
      throw new SyncDecideShapeError(kind)
    }
    out.push({
      deviceId: str(kind, entry, "deviceId"),
      displayName: str(kind, entry, "displayName")
    })
  }
  return out
}

function named(list: readonly NamedPeer[]): NamedPeer[] {
  return list.map((peer) => ({ deviceId: peer.deviceId, displayName: peer.displayName }))
}

/* ---------- Family mesh ---------- */

export async function meshPeersPlan(args: {
  snapshot: MeshSnapshotInput
  peers: readonly NamedPeer[]
  syncEnabled: boolean
}): Promise<{ remember: NamedPeer[]; offers: NamedPeer[]; expired: string[] }> {
  const kind = "mesh_peers"
  const reply = await decide(kind, {
    snapshot: args.snapshot,
    peers: named(args.peers),
    syncEnabled: args.syncEnabled
  })
  return {
    remember: peerList(kind, reply, "remember"),
    offers: peerList(kind, reply, "offers"),
    expired: strList(kind, reply, "expired")
  }
}

export type MeshOfferStart =
  | { kind: "skip"; maxAttempts: number; expired: string[] }
  | { kind: "live"; maxAttempts: number; expired: string[] }
  | { kind: "busy"; closeFirst: boolean; maxAttempts: number; expired: string[] }
  | {
      kind: "start"
      closeFirst: boolean
      attempt: number
      busyUntilMs: number
      maxAttempts: number
      expired: string[]
    }

export async function meshOfferStart(args: {
  snapshot: MeshSnapshotInput
  remoteDeviceId: string
  attempts: number
  syncEnabled: boolean
  hasFamily: boolean
}): Promise<MeshOfferStart> {
  const kind = "mesh_offer_start"
  const reply = await decide(kind, args)
  const maxAttempts = num(kind, reply, "maxAttempts")
  const expired = strList(kind, reply, "expired")
  const decision = str(kind, reply, "kind")
  if (decision === "skip" || decision === "live") {
    return { kind: decision, maxAttempts, expired }
  }
  if (decision === "busy") {
    return { kind: "busy", closeFirst: bool(kind, reply, "closeFirst"), maxAttempts, expired }
  }
  if (decision === "start") {
    return {
      kind: "start",
      closeFirst: bool(kind, reply, "closeFirst"),
      attempt: num(kind, reply, "attempt"),
      busyUntilMs: num(kind, reply, "busyUntilMs"),
      maxAttempts,
      expired
    }
  }
  throw new SyncDecideShapeError(kind)
}

export async function meshOfferFailed(
  attempts: number
): Promise<{ retry: boolean; delayMs: number; maxAttempts: number }> {
  const kind = "mesh_offer_failed"
  const reply = await decide(kind, { attempts })
  return {
    retry: bool(kind, reply, "retry"),
    delayMs: num(kind, reply, "delayMs"),
    maxAttempts: num(kind, reply, "maxAttempts")
  }
}

export type MeshSignalRoute =
  | { route: "drop"; reason: string }
  | { route: "forward" }
  | { route: "accept_offer"; rememberName: string }
  | { route: "apply_answer"; rememberName: string }

export async function meshSignalRoute(args: {
  snapshot: MeshSnapshotInput
  familyId: string | null
  syncEnabled: boolean
  via: string
  signal: MeshSignalInput
}): Promise<MeshSignalRoute> {
  const kind = "mesh_signal"
  const reply = await decide(kind, {
    snapshot: args.snapshot,
    familyId: args.familyId,
    syncEnabled: args.syncEnabled,
    via: args.via,
    signal: {
      targetDeviceId: args.signal.targetDeviceId,
      originDeviceId: args.signal.originDeviceId,
      originDisplayName: args.signal.originDisplayName,
      familyId: args.signal.familyId,
      role: args.signal.role,
      sessionId: args.signal.sessionId,
      sdp: args.signal.sdp,
      ice: [...args.signal.ice]
    }
  })
  const route = str(kind, reply, "route")
  if (route === "drop") {
    return { route, reason: str(kind, reply, "reason") }
  }
  if (route === "forward") {
    return { route }
  }
  if (route === "accept_offer" || route === "apply_answer") {
    return { route, rememberName: str(kind, reply, "rememberName") }
  }
  throw new SyncDecideShapeError(kind)
}

export async function meshAnnounce(args: {
  snapshot: MeshSnapshotInput
  neighborDeviceId: string
}): Promise<string[]> {
  const kind = "mesh_announce"
  return strList(kind, await decide(kind, args), "peers")
}

export type MeshConnectedChange = {
  key: string
  changed: boolean
  newcomers: string[]
  dropped: string[]
  announce: string[]
  remesh: boolean
}

export async function meshConnected(args: {
  snapshot: MeshSnapshotInput
  lastKey: string
}): Promise<MeshConnectedChange> {
  const kind = "mesh_connected"
  const reply = await decide(kind, args)
  return {
    key: str(kind, reply, "key"),
    changed: bool(kind, reply, "changed"),
    newcomers: strList(kind, reply, "newcomers"),
    dropped: strList(kind, reply, "dropped"),
    announce: strList(kind, reply, "announce"),
    remesh: bool(kind, reply, "remesh")
  }
}

export async function meshLive(args: {
  snapshot: MeshSnapshotInput
  syncEnabled: boolean
}): Promise<string[]> {
  const kind = "mesh_live"
  return strList(kind, await decide(kind, args), "connected")
}

export async function peerName(args: {
  deviceId: string
  roster: readonly NamedPeer[]
  known: readonly NamedPeer[]
}): Promise<string> {
  const kind = "peer_name"
  const reply = await decide(kind, {
    deviceId: args.deviceId,
    roster: named(args.roster),
    known: named(args.known)
  })
  return str(kind, reply, "displayName")
}

/* ---------- Sync service ---------- */

export type ConnectTarget =
  | { kind: "refuse"; line: string }
  | { kind: "ok"; deviceId: string; displayName: string; role: "offer" | "answer" }

export async function connectTarget(args: {
  selfDeviceId: string
  target: string
  roster: readonly NamedPeer[]
  known: readonly NamedPeer[]
}): Promise<ConnectTarget> {
  const kind = "connect_target"
  const reply = await decide(kind, {
    selfDeviceId: args.selfDeviceId,
    target: args.target,
    roster: named(args.roster),
    known: named(args.known)
  })
  const decision = str(kind, reply, "kind")
  if (decision === "refuse") {
    return { kind: "refuse", line: str(kind, reply, "line") }
  }
  if (decision === "ok") {
    const role = str(kind, reply, "role")
    if (role !== "offer" && role !== "answer") {
      throw new SyncDecideShapeError(kind)
    }
    return {
      kind: "ok",
      deviceId: str(kind, reply, "deviceId"),
      displayName: str(kind, reply, "displayName"),
      role
    }
  }
  throw new SyncDecideShapeError(kind)
}

export async function peerGate(
  state: string
): Promise<{ ready: true; wait: false } | { ready: false; detail: string; wait: boolean }> {
  const kind = "peer_gate"
  const reply = await decide(kind, { state })
  const wait = bool(kind, reply, "wait")
  if (bool(kind, reply, "ready")) {
    return { ready: true, wait: false }
  }
  return { ready: false, detail: str(kind, reply, "detail"), wait }
}

export async function inboundHandshake(args: {
  expectedRole: "offer" | "answer"
  openFailure: string | null
  replayed: boolean
  plain: {
    role: string
    familyId: string
    toDeviceId: string | null
    fromDeviceId: string
    fromDisplayName: string
  } | null
  familyId: string
  selfDeviceId: string
  prior: { peerDeviceId: string; peerDisplayName: string } | null
}): Promise<{ ok: true; peerDisplayName: string } | { ok: false; line: string }> {
  const kind = "inbound_handshake"
  const reply = await decide(kind, args)
  if (bool(kind, reply, "ok")) {
    return { ok: true, peerDisplayName: str(kind, reply, "peerDisplayName") }
  }
  return { ok: false, line: str(kind, reply, "line") }
}

export async function stageFailureGuidance(error: string): Promise<VaultGuidanceCode> {
  const kind = "stage_failure"
  const guidance = str(kind, await decide(kind, { error }), "guidance")
  const known = VAULT_GUIDANCE_CODES.find((code) => code === guidance)
  if (known === undefined) {
    throw new SyncDecideShapeError(kind)
  }
  return known
}

export async function doorStart(args: {
  syncEnabled: boolean
  hasFamily: boolean
}): Promise<{ kind: "ok" } | { kind: "refuse"; line: string }> {
  const kind = "door_start"
  const reply = await decide(kind, args)
  const decision = str(kind, reply, "kind")
  if (decision === "ok") {
    return { kind: "ok" }
  }
  if (decision === "refuse") {
    return { kind: "refuse", line: str(kind, reply, "line") }
  }
  throw new SyncDecideShapeError(kind)
}

export async function doorHello(args: {
  envelopePresent: boolean
  envelopeVersion: unknown
  opened: { ok: false } | { ok: true; deviceId: string } | null
  selfDeviceId: string
}): Promise<{ kind: "ok" } | { kind: "unseal" } | { kind: "refuse"; line: string }> {
  const kind = "door_hello"
  const reply = await decide(kind, {
    envelopePresent: args.envelopePresent,
    envelopeVersion: args.envelopeVersion === undefined ? null : args.envelopeVersion,
    opened: args.opened,
    selfDeviceId: args.selfDeviceId
  })
  const decision = str(kind, reply, "kind")
  if (decision === "ok" || decision === "unseal") {
    return { kind: decision }
  }
  if (decision === "refuse") {
    return { kind: "refuse", line: str(kind, reply, "line") }
  }
  throw new SyncDecideShapeError(kind)
}

export async function doorAnswer(status: number): Promise<"ok" | "ignored" | "failed"> {
  const kind = "door_answer"
  const decision = str(kind, await decide(kind, { status }), "kind")
  if (decision === "ok" || decision === "ignored" || decision === "failed") {
    return decision
  }
  throw new SyncDecideShapeError(kind)
}

export async function vaultReaction(args: {
  last: boolean | null
  status: unknown
  syncEnabled: boolean
}): Promise<{ last: boolean; action: "none" | "disconnect" | "reconnect" }> {
  const kind = "vault_reaction"
  const reply = await decide(kind, args)
  const action = str(kind, reply, "action")
  if (action !== "none" && action !== "disconnect" && action !== "reconnect") {
    throw new SyncDecideShapeError(kind)
  }
  return { last: bool(kind, reply, "last"), action }
}

export async function sessionTargets(args: {
  selfDeviceId: string
  bound: readonly string[]
  rows: ReadonlyArray<{ deviceId: string; state: string }>
}): Promise<{ refresh: string[]; connected: string[]; disconnect: string[]; sweep: string[] }> {
  const kind = "session_targets"
  const reply = await decide(kind, {
    selfDeviceId: args.selfDeviceId,
    bound: [...args.bound],
    rows: args.rows.map((row) => ({ deviceId: row.deviceId, state: row.state }))
  })
  return {
    refresh: strList(kind, reply, "refresh"),
    connected: strList(kind, reply, "connected"),
    disconnect: strList(kind, reply, "disconnect"),
    sweep: strList(kind, reply, "sweep")
  }
}

export async function reachableCandidates(args: {
  selfDeviceId: string
  roster: readonly NamedPeer[]
  known: readonly NamedPeer[]
  bound: readonly string[]
}): Promise<NamedPeer[]> {
  const kind = "reachable_candidates"
  const reply = await decide(kind, {
    selfDeviceId: args.selfDeviceId,
    roster: named(args.roster),
    known: named(args.known),
    bound: [...args.bound]
  })
  return peerList(kind, reply, "peers")
}
