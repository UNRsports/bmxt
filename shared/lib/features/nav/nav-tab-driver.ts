/**
 * EN: Nav target driver — the same overlay operations against either a local tab
 *     (nav-tab-bridge) or a Family peer's tab (BMXT-WIRE/1 `nav_control`).
 *     The controller keeps its own strengths (typing buffer, Translator) and only sends
 *     results; the receiver keeps its page and overlay.
 * JA: nav 対象ドライバ — ローカルタブ（nav-tab-bridge）と Family ピアのタブ（nav_control）を
 *     同じ操作面で扱う。入力バッファ・翻訳は操作側、ページと overlay は受信側のまま。
 */

import type { NavControlResult, NavMenuInput, NavPoint } from "./nav-tab-bridge"
import type { SyncNavControlOutcome } from "../sync/bus/nav-control-detail"
import type { SyncNavControlSendOptions } from "../sync/stabilizers/command-bus"
import type { SyncNavControlOp } from "../sync/types"
import { IDEMPOTENCY_RETRY_WINDOW_MS, NAV_TEXT_MAX_CHARS } from "../sync/wire/wire.gen.ts"

export type NavRemoteTarget = {
  deviceId: string
  tabId: number
}

export type NavTabDriver = {
  kind: "local" | "remote"
  start: (tabId: number, position: NavPoint | null, useCenter: boolean) => Promise<NavControlResult>
  stop: (tabId: number) => Promise<void>
  move: (tabId: number, dx: number, dy: number, freeMove: boolean) => Promise<NavControlResult>
  resyncSpatial: (tabId: number) => Promise<NavControlResult>
  click: (tabId: number) => Promise<NavControlResult>
  peekSelection: (tabId: number) => Promise<NavControlResult>
  jumpQuery: (
    tabId: number,
    query: string,
    learned: readonly string[],
    cycleDelta: number,
    preview: boolean
  ) => Promise<NavControlResult>
  clearTyping: (tabId: number) => Promise<NavControlResult>
  applyTyping: (tabId: number, text: string) => Promise<NavControlResult>
  revertTyping: (tabId: number) => Promise<NavControlResult>
  toggleMenu: (tabId: number) => Promise<NavControlResult>
  menuInput: (tabId: number, input: NavMenuInput) => Promise<NavControlResult>
  textSelMark: (tabId: number) => Promise<NavControlResult>
  textSelCancel: (tabId: number) => Promise<NavControlResult>
  tabTitle: (tabId: number) => Promise<string>
  /** EN: Release timers (remote heartbeat). */
  dispose: () => void
}

/** EN: Reason for overlay ops the wire does not carry (menu, text selection, spatial resync). */
export const NAV_REMOTE_UNSUPPORTED_REASON = "remote-unsupported"

/**
 * EN: A failed commit is older than `IDEMPOTENCY_RETRY_WINDOW_MS`: re-sending its key could apply
 *     the text twice, so nothing is sent; the next commit is a new request (§4.3 / §6.5).
 * JA: 失敗したコミットが再送期限を過ぎた。同じキーの再送は二重適用になり得るため送らない。次のコミットは新しい要求。
 */
export const NAV_COMMIT_OUTCOME_UNKNOWN_REASON = "commit-outcome-unknown"

/** EN: Receiver lease while a remote driver is started; heartbeat at a third of it. */
export const NAV_REMOTE_LEASE_MS = 15_000
const NAV_REMOTE_HEARTBEAT_MS = 5_000

export type RemoteNavTransport = {
  send: (
    deviceId: string,
    tabId: number,
    op: SyncNavControlOp,
    options?: SyncNavControlSendOptions
  ) => Promise<SyncNavControlOutcome>
  /** EN: Peer advertised `nav_lease` (safe to send `heartbeat` / `leaseMs`). */
  peerSupportsLease: (deviceId: string) => boolean
  /** EN: False only when the peer advertised capabilities without `nav_remote_accept`. */
  peerAcceptsRemoteNav: (deviceId: string) => boolean
  tabTitle: (deviceId: string, tabId: number) => string
}

function resultFromOutcome(outcome: SyncNavControlOutcome): NavControlResult {
  if (!outcome.ok) {
    return { ok: false, reason: outcome.detail ?? "nav_control failed" }
  }
  return { ok: true, x: 0, y: 0, ...(outcome.extra ?? {}) }
}

const unsupported = async (): Promise<NavControlResult> => ({
  ok: false,
  reason: NAV_REMOTE_UNSUPPORTED_REASON
})

export function createRemoteNavTabDriver(
  deviceId: string,
  transport: RemoteNavTransport
): NavTabDriver {
  let heartbeat: ReturnType<typeof setInterval> | null = null
  /**
   * EN: Same text re-committed after a failure reuses its key so the receiver de-duplicates, but
   *     only within `IDEMPOTENCY_RETRY_WINDOW_MS` of the first attempt (below the receiver TTL).
   */
  let pendingTyping: { tabId: number; text: string; key: string; firstSentAtMs: number } | null = null

  const stopHeartbeat = (): void => {
    if (heartbeat !== null) {
      clearInterval(heartbeat)
      heartbeat = null
    }
  }

  const send = async (
    tabId: number,
    op: SyncNavControlOp,
    options?: SyncNavControlSendOptions
  ): Promise<NavControlResult> => {
    return resultFromOutcome(await transport.send(deviceId, tabId, op, options))
  }

  return {
    kind: "remote",
    async start(tabId, _position, useCenter) {
      if (!transport.peerAcceptsRemoteNav(deviceId)) {
        return { ok: false, reason: "remote_nav_disabled" }
      }
      stopHeartbeat()
      const lease = transport.peerSupportsLease(deviceId)
      const res = await send(tabId, {
        kind: "start",
        useCenter,
        ...(lease ? { leaseMs: NAV_REMOTE_LEASE_MS } : {})
      })
      if (res.ok && lease) {
        heartbeat = setInterval(() => {
          void transport.send(deviceId, tabId, { kind: "heartbeat" }).then((hb) => {
            if (!hb.ok) {
              console.warn(`[BMXt nav] remote heartbeat failed: ${hb.detail ?? "?"}`)
            }
          })
        }, NAV_REMOTE_HEARTBEAT_MS)
      }
      return res
    },
    async stop(tabId) {
      stopHeartbeat()
      pendingTyping = null
      await transport.send(deviceId, tabId, { kind: "stop" })
    },
    move: (tabId, dx, dy, freeMove) => send(tabId, { kind: "move", dx, dy, freeMove }),
    resyncSpatial: unsupported,
    click: (tabId) => send(tabId, { kind: "click" }),
    peekSelection: unsupported,
    jumpQuery: (tabId, query, _learned, _cycleDelta, preview) =>
      send(tabId, { kind: "jump_query", query: query.slice(0, 512), preview }),
    clearTyping: (tabId) => send(tabId, { kind: "clear_typing" }),
    async applyTyping(tabId, text) {
      if (text.length > NAV_TEXT_MAX_CHARS) {
        return { ok: false, reason: "text-too-long" }
      }
      const now = Date.now()
      let commit = pendingTyping
      if (commit !== null && (commit.tabId !== tabId || commit.text !== text)) {
        commit = null
      }
      if (commit !== null && now - commit.firstSentAtMs >= IDEMPOTENCY_RETRY_WINDOW_MS) {
        pendingTyping = null
        return { ok: false, reason: NAV_COMMIT_OUTCOME_UNKNOWN_REASON }
      }
      if (commit === null) {
        const bytes = crypto.getRandomValues(new Uint8Array(12))
        const key = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("")
        commit = { tabId, text, key, firstSentAtMs: now }
        pendingTyping = commit
      }
      const res = await send(tabId, { kind: "apply_typing", text }, { idempotencyKey: commit.key })
      if (res.ok) {
        pendingTyping = null
      }
      return res
    },
    // EN: Typing is buffered on the controller, so the remote field is untouched until commit;
    //     cancelling only needs to leave the receiver's typing state.
    revertTyping: (tabId) => send(tabId, { kind: "clear_typing" }),
    toggleMenu: unsupported,
    menuInput: unsupported,
    textSelMark: unsupported,
    textSelCancel: unsupported,
    tabTitle: async (tabId) => transport.tabTitle(deviceId, tabId),
    dispose: stopHeartbeat
  }
}
