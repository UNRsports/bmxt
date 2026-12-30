/**
 * EN: Sender-side wait for held requests: which requests carry `waitExtends`, and how long the
 *     sender waits after `hold_notice` `paused`.
 * JA: 保留されうる要求の送信側の待ち時間（`waitExtends` を付ける要求と、`paused` 後の待ち時間）。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  isHoldableRequest,
  outboundWireCommand,
  pausedReplyTimeoutMs
} from "../../../../shared/lib/features/security/sender/reply-timeout.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"
import {
  SECURITY_HOLD_NOTICE_WAIT_MAX_MS,
  SECURITY_HOLD_TTL_MS,
  SECURITY_MUTATE_REPLY_TIMEOUT_MS
} from "../../../../shared/lib/features/sync/wire/wire.gen.ts"

describe("sender reply wait for held requests", () => {
  it("marks holdable requests with waitExtends and leaves others unchanged", () => {
    const open: SyncBusCommand = {
      type: "open_tabs",
      id: "o1",
      from: "self",
      urls: ["https://example.com/"],
      groupTitle: null,
      groupColor: null,
      windowId: null
    }
    assert.deepEqual(outboundWireCommand(open), { ...open, waitExtends: true })
    const ping: SyncBusCommand = { type: "ping", id: "p1", from: "self", at: 1 }
    assert.equal(outboundWireCommand(ping), ping)
  })

  it("waits the stated time plus the usual margin, within the wire bound", () => {
    const margin = SECURITY_MUTATE_REPLY_TIMEOUT_MS - SECURITY_HOLD_TTL_MS
    assert.equal(pausedReplyTimeoutMs(1_000), 1_000 + margin)
    assert.equal(pausedReplyTimeoutMs(Number.MAX_SAFE_INTEGER), SECURITY_HOLD_NOTICE_WAIT_MAX_MS + margin)
    assert.equal(pausedReplyTimeoutMs(-5), margin)
  })

  it("does not hold nav_control scroll", () => {
    assert.equal(isHoldableRequest("nav_control", "scroll"), false)
    const scroll: SyncBusCommand = {
      type: "nav_control",
      id: "n1",
      from: "self",
      tabId: 2,
      op: { kind: "scroll", direction: "down", selector: "", stepVh: 100 }
    }
    assert.equal(outboundWireCommand(scroll), scroll)
  })
})
