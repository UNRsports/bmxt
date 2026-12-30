/**
 * EN: Decoding of BMXt-gate replies (Rust `bmxt_gate::Effect`). This only checks the shape of
 *     what Rust returned; an unrecognised effect is dropped, so malformed output never runs
 *     anything (fail-closed).
 * JA: BMXt-gate の応答（Rust `bmxt_gate::Effect`）の読み取り。Rust の返した形を確かめるだけで、
 *     知らない効果は捨てる。不正な出力から何かが実行されることはない（安全側）。
 */

import type { SecurityStoreSlot } from "./storage-io.ts"

export type GateEffect =
  | { kind: "need_snapshot" }
  | { kind: "run"; command: unknown }
  | { kind: "reply"; to: string; command: unknown }
  | { kind: "notify"; to: string; command: unknown }
  | { kind: "store"; slot: SecurityStoreSlot; value: unknown }
  | { kind: "timer"; atMs: number | null }
  | { kind: "view"; holds: unknown[]; sessions: unknown[]; watch: boolean }
  | { kind: "log"; entry: unknown }

const STORE_SLOTS: readonly SecurityStoreSlot[] = [
  "audit",
  "peer_grants",
  "window_grants",
  "roster",
  "grant_alert"
]

export function parseJsonObject(raw: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

function isCommandObject(value: unknown): boolean {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function decodeEffect(raw: unknown): GateEffect | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const o = raw as Record<string, unknown>
  switch (o.kind) {
    case "need_snapshot":
      return { kind: "need_snapshot" }
    case "run":
      return isCommandObject(o.command) ? { kind: "run", command: o.command } : null
    case "reply":
    case "notify":
      if (typeof o.to !== "string" || !isCommandObject(o.command)) {
        return null
      }
      return { kind: o.kind, to: o.to, command: o.command }
    case "store": {
      const slot = STORE_SLOTS.find((s) => s === o.slot)
      if (slot === undefined || !("value" in o)) {
        return null
      }
      return { kind: "store", slot, value: o.value }
    }
    case "timer":
      if (o.atMs === null) {
        return { kind: "timer", atMs: null }
      }
      return typeof o.atMs === "number" ? { kind: "timer", atMs: o.atMs } : null
    case "view":
      if (!Array.isArray(o.holds)) {
        return null
      }
      return {
        kind: "view",
        holds: o.holds,
        sessions: Array.isArray(o.sessions) ? o.sessions : [],
        watch: o.watch === true
      }
    case "log":
      return isCommandObject(o.entry) ? { kind: "log", entry: o.entry } : null
    default:
      return null
  }
}

export function decodeEffects(raw: unknown): GateEffect[] {
  if (!Array.isArray(raw)) {
    return []
  }
  const out: GateEffect[] = []
  for (const item of raw) {
    const effect = decodeEffect(item)
    if (effect !== null) {
      out.push(effect)
    }
  }
  return out
}

export type GateStepReply = {
  state: string
  effects: GateEffect[]
  accepted: boolean | null
}

/** EN: `null` when the reply is unreadable (the caller keeps its previous state). */
export function decodeStepReply(raw: string): GateStepReply | null {
  const o = parseJsonObject(raw)
  if (o === null || typeof o.state !== "string") {
    return null
  }
  return {
    state: o.state,
    effects: decodeEffects(o.effects),
    accepted: typeof o.accepted === "boolean" ? o.accepted : null
  }
}

/** EN: Reply of the non-step operations: `{ ok, effects, ...extra }`. */
export function decodeOpReply(raw: string): { ok: boolean; effects: GateEffect[]; body: Record<string, unknown> } {
  const o = parseJsonObject(raw)
  if (o === null || o.ok !== true) {
    return { ok: false, effects: [], body: {} }
  }
  return { ok: true, effects: decodeEffects(o.effects), body: o }
}
