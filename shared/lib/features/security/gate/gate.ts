/**
 * EN: BMXt-gate, receiver side — the single hook at the top of the bus inbound path.
 *     Every decision (request or not, allow / hold / deny, queue, expiry, approval, audit) is made
 *     by Rust `bmxt_gate::step` (todo §38.H). This file is the host: it feeds events and the raw
 *     storage snapshot in, and carries out the returned effects, branching only on their `kind`.
 *     Handlers receive only an `AdmittedCommand`, minted solely from a Rust `run` effect.
 * JA: BMXt-gate の受信側（バス受信経路の先頭の 1 フック）。要求か否か · 許可 / 保留 / 拒否 · 列 ·
 *     期限 · 承認 · 監査の判断はすべて Rust `bmxt_gate::step`（todo §38.H）。このファイルはホストで、
 *     出来事と生の保存値を渡し、返った効果を `kind` だけで分岐して実行する。処理側が受け取れるのは
 *     Rust の `run` 効果からだけ作られる `AdmittedCommand` のみ。
 */

import { ensureBmxtCore, wasmSecurityGateStep } from "../../bmxt-core/wasm-host.ts"
import type { SyncBusCommand } from "../../sync/types.ts"
import { decodeStepReply, type GateEffect, type GateStepReply } from "../host/effects.ts"
import { applyStoreEffects } from "../host/security-ops.ts"
import { readSecuritySnapshot, runSecurityExclusive, securityEntropyB64 } from "../host/storage-io.ts"
import type { SecurityGrantDuration } from "../policy/policy-glue.ts"

declare const ADMITTED: unique symbol

/**
 * EN: Proof that BMXt-gate let one inbound command through. Opaque: read it once with
 *     `takeAdmittedCommand`; a forged or reused value yields `null`.
 * JA: BMXt-gate を通過した証明。中身は `takeAdmittedCommand` で一度だけ取り出せる。
 *     偽造や再利用は `null` になる。
 */
export type AdmittedCommand = { readonly [ADMITTED]: true }

const admitted = new WeakMap<object, SyncBusCommand>()

function admitCommand(command: SyncBusCommand): AdmittedCommand {
  const token = Object.freeze({})
  admitted.set(token, command)
  return token as AdmittedCommand
}

export function takeAdmittedCommand(token: AdmittedCommand): SyncBusCommand | null {
  if (token === null || typeof token !== "object") {
    return null
  }
  const command = admitted.get(token)
  if (command === undefined) {
    return null
  }
  admitted.delete(token)
  return command
}

export type HoldNoticeState = "held" | "approved" | "denied" | "expired" | "rejected" | "paused"

/** EN: Runs a command Rust admitted; only BMXt-gate can produce the argument. */
export type HeldExecute = (command: AdmittedCommand) => Promise<void>

/** EN: Where the opaque Rust gate state lives (survives a bus re-install in the same window). */
export type GateStateCell = { get(): string; set(next: string): void }

export type SecurityGateDeps = {
  selfId: () => Promise<string>
  /** EN: Bus reply path (completes idempotency bookkeeping). */
  reply: (to: string, command: SyncBusCommand) => Promise<void>
  /** EN: Best-effort informational message (hold_notice). */
  notify: (to: string, command: SyncBusCommand) => Promise<void>
  /** EN: Runs a held command after a human approved it. */
  execute: HeldExecute
  /** EN: Latest held-request list for the UI (Rust `view` effect). */
  onView: (holds: readonly unknown[]) => void
  /** EN: Active prompt session grants and the red frame (Rust `view` effect, todo §49). */
  onSessions?: (sessions: readonly unknown[], watch: boolean) => void
  /** EN: One activity entry for the prompt log (Rust `log` effect). */
  onLog?: (entry: unknown) => void
  state: GateStateCell
  now?: () => number
}

export type GateDecision = { kind: "run"; admitted: AdmittedCommand } | { kind: "handled" }

export type SecurityGate = {
  /** EN: `run` = caller executes the admitted command now; `handled` = replied, held, or dropped. */
  admit(command: SyncBusCommand): Promise<GateDecision>
  /** EN: `confirm` = the confirmation code typed in the approval picker (Rust compares it). */
  approve(holdId: string, grant: SecurityGrantDuration | null, confirm: string): Promise<boolean>
  deny(holdId: string): Promise<boolean>
  /** EN: The approval picker started / ended a dialogue on this request (Rust stops / restarts its clock). */
  engage(holdId: string): Promise<void>
  release(holdId: string): Promise<void>
  /** EN: The following never throw: when storage fails, Rust drops every prompt session grant. */
  revokeSession(deviceId: string): Promise<void>
  peerGone(deviceId: string): Promise<void>
  vaultChanged(): Promise<void>
  /** EN: Record a reply this browser is sending (activity log only; never throws). */
  recordReply(to: string, command: SyncBusCommand): Promise<void>
  dispose(): void
}

type GateEvent =
  | { kind: "inbound"; command: SyncBusCommand }
  | { kind: "approve"; holdId: string; confirm: string; grant?: SecurityGrantDuration }
  | { kind: "deny"; holdId: string }
  | { kind: "engage"; holdId: string }
  | { kind: "release"; holdId: string }
  | { kind: "tick" }
  | { kind: "session_revoke"; deviceId: string }
  | { kind: "peer_gone"; deviceId: string }
  | { kind: "vault_changed" }
  | { kind: "abandon_sessions" }
  | { kind: "replied"; to: string; command: ReplyHead }

/** EN: Envelope and outcome of a reply; result bodies are not copied into WASM for the log. */
type ReplyHead = {
  type: string
  id: string
  from: string
  replyTo?: string
  eof?: boolean
  ok?: boolean
  detail?: string
}

function replyHeadOf(command: SyncBusCommand): ReplyHead {
  const head: ReplyHead = { type: command.type, id: command.id, from: command.from }
  if ("replyTo" in command && typeof command.replyTo === "string") {
    head.replyTo = command.replyTo
  }
  if ("eof" in command && typeof command.eof === "boolean") {
    head.eof = command.eof
  }
  if ("ok" in command && typeof command.ok === "boolean") {
    head.ok = command.ok
  }
  if ("detail" in command && typeof command.detail === "string") {
    head.detail = command.detail
  }
  return head
}

/**
 * EN: A command object from a Rust effect. Rust only emits the inbound command it was given or
 *     messages it built from the bus vocabulary, so the object is a `SyncBusCommand`.
 */
function asBusCommand(value: unknown): SyncBusCommand {
  return value as SyncBusCommand
}

export function createSecurityGate(deps: SecurityGateDeps): SecurityGate {
  const now = deps.now ?? (() => Date.now())
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  function step(event: GateEvent): Promise<GateStepReply | null> {
    return runSecurityExclusive(async () => {
      await ensureBmxtCore()
      const eventJson = JSON.stringify(event)
      let reply = decodeStepReply(wasmSecurityGateStep(deps.state.get(), eventJson, "", "", now()))
      if (reply === null) {
        return null
      }
      if (reply.effects.some((effect) => effect.kind === "need_snapshot")) {
        const snapshot = await readSecuritySnapshot(await deps.selfId())
        reply = decodeStepReply(
          wasmSecurityGateStep(
            deps.state.get(),
            eventJson,
            JSON.stringify(snapshot),
            securityEntropyB64(),
            now()
          )
        )
        if (reply === null) {
          return null
        }
      }
      deps.state.set(reply.state)
      await applyStoreEffects(reply.effects)
      return reply
    })
  }

  function schedule(atMs: number | null): void {
    if (expiryTimer !== null) {
      clearTimeout(expiryTimer)
      expiryTimer = null
    }
    if (disposed || atMs === null) {
      return
    }
    expiryTimer = setTimeout(() => {
      expiryTimer = null
      void runEvent({ kind: "tick" })
    }, Math.max(0, atMs - now()))
  }

  /** EN: Carry out every effect except `run`; returns the commands Rust admitted. */
  async function perform(effects: readonly GateEffect[]): Promise<SyncBusCommand[]> {
    const runs: SyncBusCommand[] = []
    for (const effect of effects) {
      switch (effect.kind) {
        case "run":
          runs.push(asBusCommand(effect.command))
          break
        case "reply":
          await deps.reply(effect.to, asBusCommand(effect.command))
          break
        case "notify":
          try {
            await deps.notify(effect.to, asBusCommand(effect.command))
          } catch (err) {
            console.warn("[bmxt-security] hold_notice failed", err)
          }
          break
        case "timer":
          schedule(effect.atMs)
          break
        case "view":
          deps.onView(effect.holds)
          deps.onSessions?.(effect.sessions, effect.watch)
          break
        case "log":
          try {
            deps.onLog?.(effect.entry)
          } catch (err) {
            console.warn("[bmxt-security] activity log failed", err)
          }
          break
        default:
          break
      }
    }
    return runs
  }

  async function runEvent(event: GateEvent): Promise<{ runs: SyncBusCommand[]; accepted: boolean }> {
    const reply = await step(event)
    if (reply === null) {
      return { runs: [], accepted: false }
    }
    const runs = await perform(reply.effects)
    return { runs, accepted: reply.accepted === true }
  }

  async function runEndingEvent(event: GateEvent): Promise<void> {
    try {
      await runEvent(event)
      return
    } catch (err) {
      console.warn("[bmxt-security] could not end a grant normally", err)
    }
    try {
      await runEvent({ kind: "abandon_sessions" })
    } catch (err) {
      console.warn("[bmxt-security] could not drop grants; clearing gate state", err)
      deps.state.set("")
      deps.onView([])
      deps.onSessions?.([], false)
    }
  }

  return {
    async admit(command) {
      const result = await runEvent({ kind: "inbound", command })
      const first = result.runs[0]
      if (first === undefined) {
        return { kind: "handled" }
      }
      return { kind: "run", admitted: admitCommand(first) }
    },

    async approve(holdId, grant, confirm) {
      const event: GateEvent =
        grant === null
          ? { kind: "approve", holdId, confirm }
          : { kind: "approve", holdId, confirm, grant }
      const result = await runEvent(event)
      for (const command of result.runs) {
        try {
          await deps.execute(admitCommand(command))
        } catch (err) {
          console.warn("[bmxt-security] approved request failed", err)
        }
      }
      return result.accepted
    },

    async deny(holdId) {
      const result = await runEvent({ kind: "deny", holdId })
      return result.accepted
    },

    async engage(holdId) {
      await runEvent({ kind: "engage", holdId })
    },

    async release(holdId) {
      await runEvent({ kind: "release", holdId })
    },

    revokeSession(deviceId) {
      return runEndingEvent({ kind: "session_revoke", deviceId })
    },

    peerGone(deviceId) {
      return runEndingEvent({ kind: "peer_gone", deviceId })
    },

    vaultChanged() {
      return runEndingEvent({ kind: "vault_changed" })
    },

    async recordReply(to, command) {
      if (deps.onLog === undefined) {
        return
      }
      try {
        await runEvent({ kind: "replied", to, command: replyHeadOf(command) })
      } catch (err) {
        console.warn("[bmxt-security] activity log failed", err)
      }
    },

    dispose() {
      disposed = true
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer)
        expiryTimer = null
      }
    }
  }
}
