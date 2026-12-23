/**
 * EN: BMXt-gate operations outside the inbound state machine. Each one reads the raw snapshot,
 *     lets Rust decide (`bmxt-gate`), and writes the slots Rust returns — nothing else.
 * JA: 受信の状態機械の外の BMXt-gate 操作。生の保存値を読み、Rust に決めさせ、Rust が返した保存先へ
 *     書くだけ。
 */

import {
  ensureBmxtCore,
  wasmSecurityGatePeerGrant,
  wasmSecurityGateRekey,
  wasmSecurityGateRosterSeal,
  wasmSecurityGateRosterUpsert,
  wasmSecurityGateView,
  wasmSecurityGateWindowRevoke
} from "../../bmxt-core/wasm-host.ts"
import { decodeOpReply, type GateEffect } from "./effects.ts"
import { readSecuritySnapshot, runSecurityExclusive, writeSecuritySlot } from "./storage-io.ts"
import { decodeSecurityView, type SecurityView } from "./security-view.ts"

export async function applyStoreEffects(effects: readonly GateEffect[]): Promise<void> {
  for (const effect of effects) {
    if (effect.kind === "store") {
      await writeSecuritySlot(effect.slot, effect.value)
    }
  }
}

async function snapshotJson(): Promise<string> {
  await ensureBmxtCore()
  return JSON.stringify(await readSecuritySnapshot(""))
}

/** EN: Verified security state for display and for non-security features (e.g. `sync -members`). */
export function loadSecurityView(): Promise<SecurityView> {
  return runSecurityExclusive(async () => {
    const reply = decodeOpReply(wasmSecurityGateView(await snapshotJson(), Date.now()))
    await applyStoreEffects(reply.effects)
    return decodeSecurityView(reply.ok ? reply.body.view : null)
  })
}

export type PeerGrantOpResult =
  | { status: "done"; dom: boolean; capture: boolean }
  | { status: "blocked"; reason: "key_locked" | "approval_required" | "invalid_input" }
  | { status: "locked" }
  | { status: "invalid" }

function decodePeerGrantResult(raw: unknown): PeerGrantOpResult {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { status: "invalid" }
  }
  const o = raw as Record<string, unknown>
  if (o.status === "done" && typeof o.dom === "boolean" && typeof o.capture === "boolean") {
    return { status: "done", dom: o.dom, capture: o.capture }
  }
  if (o.status === "blocked") {
    if (o.reason === "key_locked" || o.reason === "approval_required") {
      return { status: "blocked", reason: o.reason }
    }
    return { status: "blocked", reason: "invalid_input" }
  }
  if (o.status === "locked") {
    return { status: "locked" }
  }
  return { status: "invalid" }
}

/** EN: `sync -allow` / `sync -deny` (authorization, change and audit decided by Rust). */
export function runPeerGrantOp(deviceId: string, action: string, kinds: string): Promise<PeerGrantOpResult> {
  return runSecurityExclusive(async () => {
    const reply = decodeOpReply(
      wasmSecurityGatePeerGrant(await snapshotJson(), deviceId, action, kinds, Date.now())
    )
    await applyStoreEffects(reply.effects)
    return reply.ok ? decodePeerGrantResult(reply.body.result) : { status: "invalid" }
  })
}

export function revokeWindowGrantOp(deviceId: string): Promise<void> {
  return runSecurityExclusive(async () => {
    const reply = decodeOpReply(wasmSecurityGateWindowRevoke(await snapshotJson(), deviceId, Date.now()))
    await applyStoreEffects(reply.effects)
  })
}

/** EN: Store a roster document, sealed by Rust when the key is open (todo §38.F). */
export function sealAndStoreRoster(doc: unknown): Promise<void> {
  return runSecurityExclusive(async () => {
    const reply = decodeOpReply(
      wasmSecurityGateRosterSeal(await snapshotJson(), JSON.stringify(doc), Date.now())
    )
    await applyStoreEffects(reply.effects)
  })
}

export type RosterUpsertStatus = "done" | "invalid" | "full"

function decodeRosterUpsertStatus(raw: unknown): RosterUpsertStatus {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return "invalid"
  }
  const status = (raw as Record<string, unknown>).status
  if (status === "done" || status === "full") {
    return status
  }
  return "invalid"
}

/**
 * EN: Merge one member into the roster (todo §38.K). Which recorded browser kinds survive, the
 *     Family id and the seal are decided by Rust; `selfDevice` and `member` are passed unchanged.
 * JA: 名簿へ 1 台を結合する（todo §38.K）。残すブラウザの種類 · Family ID · 封印は Rust が決める。
 *     `selfDevice` と `member` はそのまま渡す。
 */
export function upsertRosterMemberOp(selfDevice: unknown, member: unknown): Promise<RosterUpsertStatus> {
  return runSecurityExclusive(async () => {
    const reply = decodeOpReply(
      wasmSecurityGateRosterUpsert(
        await snapshotJson(),
        JSON.stringify(selfDevice),
        JSON.stringify(member),
        Date.now()
      )
    )
    await applyStoreEffects(reply.effects)
    return reply.ok ? decodeRosterUpsertStatus(reply.body.result) : "invalid"
  })
}

/** EN: Re-MAC grants, audit log and roster after a password change. */
export function rekeySecurityState(previousGrantsKey: string, nextGrantsKey: string): Promise<void> {
  return runSecurityExclusive(async () => {
    const reply = decodeOpReply(
      wasmSecurityGateRekey(await snapshotJson(), previousGrantsKey, nextGrantsKey, Date.now())
    )
    await applyStoreEffects(reply.effects)
  })
}
