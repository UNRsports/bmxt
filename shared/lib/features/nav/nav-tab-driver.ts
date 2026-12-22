/**
 * EN: Nav target driver — the same overlay operations against either a local tab
 *     (nav-tab-bridge) or a Family peer's tab (BMXT-WIRE/2 `nav_control`).
 *     The controller keeps its own strengths (typing buffer, Translator) and only sends
 *     results; the receiver keeps its page and overlay.
 * JA: nav 対象ドライバ — ローカルタブ（nav-tab-bridge）と Family ピアのタブ（nav_control）を
 *     同じ操作面で扱う。入力バッファ・翻訳は操作側、ページと overlay は受信側のまま。
 */

import type { NavControlResult, NavMenuInput, NavPoint } from "./nav-tab-bridge"
import type { SyncNavControlOutcome } from "../sync/bus/nav-control-detail"
import type { SyncNavControlSendOptions } from "../sync/stabilizers/command-bus"
import type { SyncNavControlOp } from "../sync/types"
import {
  IDEMPOTENCY_RETRY_WINDOW_MS,
  NAV_HEARTBEAT_MS,
  NAV_LEASE_DEFAULT_MS,
  NAV_NO_LEASE_DETAIL,
  NAV_TEXT_MAX_BYTES
} from "../sync/wire/wire.gen.ts"
import { clipUtf8, exceedsUtf8Bytes, toWellFormedText } from "../format/utf8-text.ts"

/** EN: Manifest limit of `jump_query.query` (UTF-8 bytes, §6.4). */
const NAV_JUMP_QUERY_MAX_BYTES = 1536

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
export const NAV_REMOTE_LEASE_MS = NAV_LEASE_DEFAULT_MS
const NAV_REMOTE_HEARTBEAT_MS = NAV_HEARTBEAT_MS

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
  /** EN: Last successful start, so a `no_lease` refusal can re-arm with the same options. */
  let started: { tabId: number; useCenter: boolean } | null = null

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

  /**
   * EN: Send `start`, with a lease when the peer advertised `nav_lease` or `forceLease` is set
   *     (a `no_lease` reply already proved the peer understands leases).
   * JA: start を送る。相手が nav_lease を申告しているか forceLease のときはリース付き
   *     （no_lease の応答が来た時点で相手はリースを理解している）。
   */
  const armStart = async (
    tabId: number,
    useCenter: boolean,
    forceLease: boolean
  ): Promise<NavControlResult> => {
    stopHeartbeat()
    const lease = forceLease || transport.peerSupportsLease(deviceId)
    const res = await send(tabId, {
      kind: "start",
      useCenter,
      ...(lease ? { leaseMs: NAV_REMOTE_LEASE_MS } : {})
    })
    if (!res.ok) {
      started = null
      return res
    }
    started = { tabId, useCenter }
    if (lease) {
      heartbeat = setInterval(() => {
        void transport.send(deviceId, tabId, { kind: "heartbeat" }).then((hb) => {
          if (hb.ok) {
            return
          }
          console.warn(`[BMXt nav] remote heartbeat failed: ${hb.detail ?? "?"}`)
          if (hb.detail === NAV_NO_LEASE_DETAIL) {
            // EN: The receiver already expired the lease; the next overlay op re-arms it.
            stopHeartbeat()
          }
        })
      }, NAV_REMOTE_HEARTBEAT_MS)
    }
    return res
  }

  /**
   * EN: Overlay ops (§6.2): on `no_lease` the receiver ran nothing, so re-arm once and re-send the
   *     same op with the same options (an idempotency key stays valid; the refusal was not
   *     remembered). The re-started overlay begins from its start position.
   * JA: overlay 操作。no_lease なら受信側は何も実行していないので、一度だけリースを張り直し、同じ
   *     操作を同じ options で再送する（冪等キーはそのまま有効。断りは記録されていない）。張り直した
   *     overlay は開始位置から始まる。
   */
  const sendOverlay = async (
    tabId: number,
    op: SyncNavControlOp,
    options?: SyncNavControlSendOptions
  ): Promise<NavControlResult> => {
    const first = await transport.send(deviceId, tabId, op, options)
    if (first.ok || first.detail !== NAV_NO_LEASE_DETAIL) {
      return resultFromOutcome(first)
    }
    if (started === null || started.tabId !== tabId) {
      return resultFromOutcome(first)
    }
    const rearmed = await armStart(tabId, started.useCenter, true)
    if (!rearmed.ok) {
      return rearmed
    }
    return send(tabId, op, options)
  }

  return {
    kind: "remote",
    async start(tabId, _position, useCenter) {
      if (!transport.peerAcceptsRemoteNav(deviceId)) {
        return { ok: false, reason: "remote_nav_disabled" }
      }
      return armStart(tabId, useCenter, false)
    },
    async stop(tabId) {
      stopHeartbeat()
      pendingTyping = null
      started = null
      await transport.send(deviceId, tabId, { kind: "stop" })
    },
    move: (tabId, dx, dy, freeMove) => sendOverlay(tabId, { kind: "move", dx, dy, freeMove }),
    resyncSpatial: unsupported,
    click: (tabId) => sendOverlay(tabId, { kind: "click" }),
    peekSelection: unsupported,
    jumpQuery: (tabId, query, _learned, _cycleDelta, preview) =>
      sendOverlay(tabId, {
        kind: "jump_query",
        query: clipUtf8(toWellFormedText(query), NAV_JUMP_QUERY_MAX_BYTES),
        preview
      }),
    clearTyping: (tabId) => send(tabId, { kind: "clear_typing" }),
    async applyTyping(tabId, text) {
      if (exceedsUtf8Bytes(text, NAV_TEXT_MAX_BYTES)) {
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
      const res = await sendOverlay(
        tabId,
        { kind: "apply_typing", text },
        { idempotencyKey: commit.key }
      )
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
