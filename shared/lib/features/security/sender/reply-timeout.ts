/**
 * EN: Sender wait for a reply. Mutate requests may sit in the receiver's hold queue for up to
 *     the hold TTL, so they wait `SECURITY_MUTATE_REPLY_TIMEOUT_MS`; passive overlay ops and
 *     reads keep their normal timeout.
 * JA: 送信側の応答待ち時間。書き換え要求は受信側で保留されうるため長めに待つ。
 */

import type { SyncBusCommandType } from "../../sync/wire/wire.gen.ts"
import {
  SECURITY_MUTATE_REPLY_TIMEOUT_MS,
  SYNC_BUS_MESSAGE_META,
  SYNC_BUS_PASSIVE_OPS
} from "../../sync/wire/wire.gen.ts"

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
