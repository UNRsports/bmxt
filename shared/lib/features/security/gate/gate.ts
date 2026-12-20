/**
 * EN: Receiver-side security gate — the single hook at the top of the bus inbound path.
 *     Rust decides allow / hold / deny; a held request runs only after a human click in this
 *     window, and then exactly the frozen command that was shown.
 * JA: 受信側のセキュリティ gate（バス受信経路の先頭の 1 フック）。判定は Rust。
 *     保留した要求はこのウィンドウでのクリック後にだけ、表示したとおりの凍結命令を実行する。
 */

import { bytesToBase64Url, randomBytes } from "../../sync/crypto/bytes.ts"
import type { SyncBusCommand } from "../../sync/types.ts"
import { SYNC_BUS_MESSAGE_META } from "../../sync/wire/wire.gen.ts"
import {
  ensureSecurityCore,
  securityEvaluate,
  securityGrantExpiry,
  securityNormalizeReason,
  securityOffersWindowGrant,
  type SecurityGrantDuration,
  type SecurityPolicyState
} from "../policy/policy-glue.ts"
import type { HeldExecute, HeldRecord, HoldStore } from "../hold/hold-store.ts"
import { opKindOf, summarizeHeldCommand } from "../hold/summarize-held.ts"
import {
  buildFailureReply,
  HOLD_DENIED_DETAIL,
  HOLD_EXPIRED_DETAIL,
  HOLD_REJECTED_DETAIL,
  SECURITY_INVALID_REASON_DETAIL
} from "./failure-reply.ts"
import type { SenderInfo } from "./sender-info.ts"

export type HoldNoticeState = "held" | "approved" | "denied" | "expired" | "rejected"

export type SecurityGateDeps = {
  store: HoldStore
  selfId: () => Promise<string>
  /** EN: Bus reply path (completes idempotency bookkeeping). */
  reply: (to: string, command: SyncBusCommand) => Promise<void>
  /** EN: Best-effort informational message (hold_notice). */
  notify: (to: string, command: SyncBusCommand) => Promise<void>
  senderInfo: (deviceId: string) => Promise<SenderInfo>
  loadState: (nowMs: number) => Promise<SecurityPolicyState>
  saveWindowGrant: (deviceId: string, expiresAtMs: number | null, nowMs: number) => Promise<void>
  now?: () => number
}

export type GateDecision = "run" | "handled"

export type SecurityGate = {
  /** EN: `"run"` = caller executes now; `"handled"` = replied, held, or dropped. */
  admit(command: SyncBusCommand, execute: HeldExecute): Promise<GateDecision>
  approve(holdId: string, grant: SecurityGrantDuration | null): Promise<boolean>
  deny(holdId: string): Promise<boolean>
  dispose(): void
}

function isRequest(command: SyncBusCommand): boolean {
  const meta = SYNC_BUS_MESSAGE_META[command.type]
  return meta !== undefined && meta.role === "request"
}

function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value as Record<string, unknown>)) {
      deepFreeze(child)
    }
    Object.freeze(value)
  }
  return value
}

export function createSecurityGate(deps: SecurityGateDeps): SecurityGate {
  const now = deps.now ?? (() => Date.now())
  let expiryTimer: ReturnType<typeof setTimeout> | null = null
  let disposed = false

  async function sendNotice(
    request: Readonly<SyncBusCommand>,
    state: HoldNoticeState
  ): Promise<void> {
    try {
      const selfId = await deps.selfId()
      const notice: SyncBusCommand = {
        type: "hold_notice",
        id: bytesToBase64Url(randomBytes(8)),
        from: selfId,
        holdFor: request.id,
        requestType: request.type,
        state
      }
      await deps.notify(request.from, notice)
    } catch (err) {
      console.warn("[bmxt-security] hold_notice failed", err)
    }
  }

  async function sendFailure(request: Readonly<SyncBusCommand>, detail: string): Promise<void> {
    const selfId = await deps.selfId()
    const reply = buildFailureReply(request, selfId, detail)
    if (reply === null) {
      return
    }
    await deps.reply(request.from, reply)
  }

  async function finishExpired(records: readonly HeldRecord[]): Promise<void> {
    for (const record of records) {
      await sendNotice(record.command, "expired")
      await sendFailure(record.command, HOLD_EXPIRED_DETAIL)
    }
  }

  function scheduleExpiry(): void {
    if (expiryTimer !== null) {
      clearTimeout(expiryTimer)
      expiryTimer = null
    }
    if (disposed) {
      return
    }
    const next = deps.store.nextExpiryMs()
    if (next === null) {
      return
    }
    const delay = Math.max(0, next - now()) + 5
    expiryTimer = setTimeout(() => {
      expiryTimer = null
      const expired = deps.store.expire(now())
      void finishExpired(expired).finally(scheduleExpiry)
    }, delay)
  }

  async function hold(
    command: SyncBusCommand,
    execute: HeldExecute
  ): Promise<GateDecision> {
    const reason = securityNormalizeReason("reason" in command ? command.reason : undefined)
    if (!reason.ok) {
      await sendFailure(command, SECURITY_INVALID_REASON_DETAIL)
      return "handled"
    }
    const frozen = deepFreeze(structuredClone(command))
    const sender = await deps.senderInfo(frozen.from)
    const result = deps.store.admit(
      {
        holdId: bytesToBase64Url(randomBytes(12)),
        command: frozen,
        execute,
        senderLabel: sender.label,
        senderKind: sender.kind,
        offersWindowGrant: securityOffersWindowGrant(sender.kind),
        reason: reason.reason,
        summary: summarizeHeldCommand(frozen)
      },
      now()
    )
    await finishExpired(result.expired)
    if (result.outcome === "admitted") {
      await sendNotice(frozen, "held")
    } else if (result.outcome !== "duplicate") {
      await sendNotice(frozen, "rejected")
      await sendFailure(frozen, HOLD_REJECTED_DETAIL)
    }
    scheduleExpiry()
    return "handled"
  }

  return {
    async admit(command, execute) {
      if (!isRequest(command)) {
        return "run"
      }
      await ensureSecurityCore()
      const nowMs = now()
      const state = await deps.loadState(nowMs)
      const sender = await deps.senderInfo(command.from)
      const verdict = securityEvaluate(
        {
          commandType: command.type,
          from: command.from,
          senderKind: sender.kind,
          opKind: opKindOf(command)
        },
        state,
        nowMs
      )
      if (verdict.verdict === "allow") {
        return "run"
      }
      if (verdict.verdict === "deny") {
        await sendFailure(command, verdict.detail)
        return "handled"
      }
      return hold(command, execute)
    },

    async approve(holdId, grant) {
      const taken = deps.store.take(holdId, now())
      scheduleExpiry()
      if (taken.kind === "expired") {
        await finishExpired([taken.record])
        return false
      }
      if (taken.kind === "missing") {
        return false
      }
      const record = taken.record
      if (grant !== null && record.view.offersWindowGrant) {
        const nowMs = now()
        const window = securityGrantExpiry(grant, nowMs)
        if (window !== undefined) {
          await deps.saveWindowGrant(record.view.from, window.expiresAtMs, nowMs)
        }
      }
      await sendNotice(record.command, "approved")
      try {
        // EN: A fresh copy of the frozen command — handlers may not expect frozen objects.
        await record.execute(structuredClone(record.command) as SyncBusCommand)
      } catch (err) {
        console.warn("[bmxt-security] approved request failed", err)
      }
      return true
    },

    async deny(holdId) {
      const taken = deps.store.take(holdId, now())
      scheduleExpiry()
      if (taken.kind === "missing") {
        return false
      }
      if (taken.kind === "expired") {
        await finishExpired([taken.record])
        return false
      }
      await sendNotice(taken.record.command, "denied")
      await sendFailure(taken.record.command, HOLD_DENIED_DETAIL)
      return true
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
