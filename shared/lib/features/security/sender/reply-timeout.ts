/**
 * EN: Sender wait for a reply. Mutate requests may sit in the receiver's hold queue for up to
 *     the hold TTL, so they wait `SECURITY_MUTATE_REPLY_TIMEOUT_MS`; passive overlay ops and
 *     reads keep their normal timeout.
 * JA: 送信側の応答待ち時間。書き換え要求は受信側で保留されうるため長めに待つ。
 */

import type { SyncBusCommand } from "../../sync/types.ts"
import type { SyncBusCommandType } from "../../sync/wire/wire.gen.ts"
import {
  SECURITY_HOLD_NOTICE_WAIT_MAX_MS,
  SECURITY_HOLD_TTL_MS,
  SECURITY_MUTATE_REPLY_TIMEOUT_MS,
  SYNC_BUS_MESSAGE_META,
  SYNC_BUS_PASSIVE_OPS
} from "../../sync/wire/wire.gen.ts"

/** EN: Extra wait beyond what the receiver states (same margin as the normal mutate wait). */
const PAUSED_REPLY_MARGIN_MS = SECURITY_MUTATE_REPLY_TIMEOUT_MS - SECURITY_HOLD_TTL_MS

export function isHoldableRequest(type: SyncBusCommandType, opKind: string | null): boolean {
  if (SYNC_BUS_MESSAGE_META[type].policyClass !== "mutate") {
    return false
  }
  for (const [passiveType, tag] of SYNC_BUS_PASSIVE_OPS) {
    if (passiveType === type && tag === opKind) {
      return false
    }
  }
  return true
}

export function senderReplyTimeoutMs(
  type: SyncBusCommandType,
  opKind: string | null,
  defaultMs: number
): number {
  if (isHoldableRequest(type, opKind)) {
    return Math.max(defaultMs, SECURITY_MUTATE_REPLY_TIMEOUT_MS)
  }
  return defaultMs
}

/**
 * EN: New reply wait after the receiver sent `hold_notice` `paused` with `waitMs` (the user is
 *     answering in its approval picker). `waitMs` is capped by the wire limit.
 * JA: 受信側が `paused`（承認 picker で回答中）と `waitMs` を送ったあとの応答待ち時間。
 */
export function pausedReplyTimeoutMs(waitMs: number): number {
  const bounded = Math.min(Math.max(0, waitMs), SECURITY_HOLD_NOTICE_WAIT_MAX_MS)
  return bounded + PAUSED_REPLY_MARGIN_MS
}

function outboundOpTag(command: SyncBusCommand): string | null {
  if (!("op" in command)) {
    return null
  }
  const op: unknown = command.op
  if (op !== null && typeof op === "object" && "kind" in op && typeof op.kind === "string") {
    return op.kind
  }
  return null
}

/**
 * EN: What goes on the wire: holdable requests carry `waitExtends: true`, because this sender
 *     extends its wait on `hold_notice` `paused` (`pausedReplyTimeoutMs`).
 * JA: 送信する形。保留されうる要求には `waitExtends: true` を付ける（`paused` で待ち時間を延ばすため）。
 */
export function outboundWireCommand(command: SyncBusCommand): SyncBusCommand | Readonly<Record<string, unknown>> {
  if (!isHoldableRequest(command.type, outboundOpTag(command))) {
    return command
  }
  return { ...command, waitExtends: true }
}
