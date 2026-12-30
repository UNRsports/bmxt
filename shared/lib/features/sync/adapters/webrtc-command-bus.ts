import { bytesToBase64Url, randomBytes } from "../crypto/bytes"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import type { CommandBusStabilizer } from "../stabilizers/command-bus"
import type { CommandQueueStabilizer } from "../stabilizers/command-queue"
import type { PeerHostStabilizer } from "../stabilizers/peer-host"
import type {
  SyncBookmarksOp,
  SyncBusCommand,
  SyncConnectionState,
  SyncDeviceId,
  SyncNavControlOp,
  SyncRemoteSearchHit,
  SyncRemoteTabRow,
  SyncSnapshotOp,
  SyncSnapshotQueryOp,
  SyncTabsOp,
  TabsChangedReason,
  TabsChangedSignal
} from "../types"
import { applyRemoteOpenTabs } from "../bus/remote-open"
import { applyRemoteTabsList } from "../bus/apply-remote-tabs-list"
import { applyRemoteSearchQuery } from "../bus/apply-remote-search-query"
import { applyRemoteTabsOps } from "../bus/apply-remote-tabs-ops.ts"
import { applyRemoteBookmarksOps } from "../bus/apply-remote-bookmarks-ops.ts"
import { applyRemoteProbeCapabilities } from "../bus/apply-remote-probe-capabilities.ts"
import { applyRemoteDomList } from "../bus/apply-remote-dom-list.ts"
import { applyRemoteTabCapture } from "../bus/apply-remote-tab-capture.ts"
import { applyRemoteNavControl, REMOTE_NAV_NO_LEASE_DETAIL } from "../bus/apply-remote-nav-control.ts"
import { navDetailFromResult, type SyncNavControlOutcome } from "../bus/nav-control-detail.ts"
import { applyRemoteBookmarksImport } from "../bus/remote-bookmarks-import.ts"
import { applyRemoteSettingsChunk } from "../../cli-setup/settings-apply-receiver.ts"
import {
  FAMILY_SIGNAL_FIRST_DEFAULT_TAB,
  buildTabsChangedSignal,
  listTabsChangedAnnounceTargets
} from "../bus/tabs-changed-announce.ts"
import { createCommandHandlerFanout } from "../bus/command-handler-fanout.ts"
import { createIdempotencyCache } from "../bus/idempotency-cache.ts"
import { ensureBmxtCore, wasmWireIdempotencyBusyReply } from "../../bmxt-core/wasm-host.ts"
import { DISCONNECTED_GRACE_MS, SNAPSHOT_QUERY_MAX_BYTES } from "../wire/wire.gen.ts"
import { packSnapshotQueryChunks } from "../../snapshot/snapshot-remote-wire.ts"
import {
  installSecurityGate,
  pausedReplyTimeoutMs,
  senderReplyTimeoutMs,
  takeAdmittedCommand,
  type AdmittedCommand,
  type GateDecision
} from "../../security/index.ts"
import type { FamilySignalFirstCommand } from "../bus/family-signal-first.ts"
import {
  SYNC_REMOTE_QUERY_TIMEOUT_MS,
  WIRE_SOFT_CAP_BYTES
} from "../bus/remote-query-limits"
import {
  DOM_REMOTE_SINGLE_RESULT_MAX_LINES,
  packRemoteDomLinesIntoChunks,
  shrinkLinesForDomWire
} from "../../dom/remote-dom-list-wire.ts"
import {
  packTabCaptureDataIntoChunks,
  tabCaptureFitsSingleResult
} from "../../tabs/remote-tab-capture-wire.ts"
import { TAB_SHOT_MAX_BASE64_BYTES } from "../../tabs/dom-view-map.ts"
import {
  packRemoteSearchHitsIntoChunks,
  shrinkHitsForSearchWire,
  utf8ByteLength
} from "../../search/peer/remote-search-hit-pack.ts"
import { SEARCH_REMOTE_MAX_HITS_PER_PEER } from "../../search/peer/remote-search-wire-limits.ts"
import { getRunLocale } from "../../setting/i18n/run-locale"

/** EN: Allow multi-chunk search/dom streams longer than a single RPC round-trip. */
const SEARCH_STREAM_TIMEOUT_MS = 60_000
const DOM_STREAM_TIMEOUT_MS = SEARCH_STREAM_TIMEOUT_MS
const TAB_CAPTURE_STREAM_TIMEOUT_MS = SEARCH_STREAM_TIMEOUT_MS
/** EN: Soft line cap when accumulating inbound dom chunks (defense). */
const DOM_REMOTE_MAX_LINES = 4_000

function mapPeerState(raw: string): SyncConnectionState {
  if (raw === "connected") {
    return "connected"
  }
  if (raw === "connecting" || raw === "checking") {
    return "signaling"
  }
  // EN: Transient "disconnected" still holds the PC — surface as signaling so UI does not
  //     treat the tunnel as gone until failed/closed (explicit reconnect replaces the session).
  // JA: 一時的な disconnected でも PC は保持。failed/closed までトンネル消失扱いしない。
  if (raw === "disconnected") {
    return "signaling"
  }
  if (raw === "failed" || raw === "closed") {
    return "disconnected"
  }
  return "idle"
}

type PendingOpen = {
  kind: "open"
  at: number
  resolve: (value: {
    ok: boolean
    detail: string | null
    openedUrls: string[]
    rttMs: number | null
  }) => void
}

type PendingAck = {
  kind: "ack"
  at: number
  resolve: (value: { ok: boolean; detail: string | null; rttMs: number | null }) => void
}

type PendingTabsList = {
  kind: "tabs_list"
  at: number
  resolve: (value: {
    ok: boolean
    detail: string | null
    rows: SyncRemoteTabRow[]
    rttMs: number | null
  }) => void
}

type PendingSearch = {
  kind: "search_query"
  at: number
  hits: SyncRemoteSearchHit[]
  nextSeq: number
  timeoutId: ReturnType<typeof setTimeout> | null
  resolve: (value: {
    ok: boolean
    detail: string | null
    hits: SyncRemoteSearchHit[]
    rttMs: number | null
  }) => void
}

type PendingTabsOps = {
  kind: "tabs_ops"
  at: number
  resolve: (value: { ok: boolean; detail: string | null; rttMs: number | null }) => void
}

type PendingBookmarksImport = {
  kind: "bookmarks_import"
  at: number
  resolve: (value: { ok: boolean; detail: string | null; created: number; rttMs: number | null }) => void
}

type PendingBookmarksOps = {
  kind: "bookmarks_ops"
  at: number
  resolve: (value: { ok: boolean; detail: string | null; rttMs: number | null }) => void
}

type PendingProbeCapabilities = {
  kind: "probe_capabilities"
  at: number
  resolve: (value: {
    ok: boolean
    detail: string | null
    lines: string[]
    rttMs: number | null
  }) => void
}

type PendingDomList = {
  kind: "dom_list"
  at: number
  lines: string[]
  nextSeq: number
  timeoutId: ReturnType<typeof setTimeout> | null
  resolve: (value: {
    ok: boolean
    detail: string | null
    lines: string[]
    rttMs: number | null
  }) => void
}

type PendingTabCapture = {
  kind: "tab_capture"
  at: number
  mime: string
  inventory: string
  dataParts: string[]
  nextSeq: number
  timeoutId: ReturnType<typeof setTimeout> | null
  resolve: (value: {
    ok: boolean
    detail: string | null
    mime: string
    data: string
    inventory: string
    rttMs: number | null
  }) => void
}

type SnapshotReply = { ok: boolean; detail: string | null; text: string }

type PendingSnapshot = {
  kind: "snapshot"
  at: number
  parts: string[]
  bytes: number
  nextSeq: number
  resolve: (value: SnapshotReply) => void
}

type PendingNavControl = {
  kind: "nav_control"
  at: number
  resolve: (value: SyncNavControlOutcome & { rttMs: number | null }) => void
}

type PendingWaiter =
  | PendingOpen
  | PendingAck
  | PendingTabsList
  | PendingSearch
  | PendingTabsOps
  | PendingBookmarksImport
  | PendingBookmarksOps
  | PendingProbeCapabilities
  | PendingDomList
  | PendingTabCapture
  | PendingSnapshot
  | PendingNavControl

/** EN: Opaque per-request key so a receiver can de-duplicate retried non-idempotent requests. */
function newIdempotencyKey(): string {
  return bytesToBase64Url(randomBytes(12))
}

/** EN: nav ops whose replay would double an effect (click / typing) carry a key. */
function navOpIdempotencyKey(op: SyncNavControlOp): string | undefined {
  switch (op.kind) {
    case "click":
    case "click_path":
    case "type_path":
    case "apply_typing":
      return newIdempotencyKey()
    default:
      return undefined
  }
}

export function createWebrtcCommandBusStabilizer(
  peerHost: PeerHostStabilizer,
  commandQueue: CommandQueueStabilizer
): CommandBusStabilizer {
  const states = new Map<SyncDeviceId, SyncConnectionState>()
  const stateListeners = new Set<() => void>()
  const tabsChangedListeners = new Set<(signal: TabsChangedSignal) => void>()
  const commandFanout = createCommandHandlerFanout()
  const pending = new Map<string, PendingWaiter>()
  /** EN: Request id → remote it was sent to (reply sender check + fail-fast on disconnect). */
  const pendingRemote = new Map<string, SyncDeviceId>()
  /** EN: Request id → its reply timer (re-armed when the receiver pauses a held request). */
  const replyTimers = new Map<string, ReturnType<typeof setTimeout>>()
  /** EN: Remote → timer that fails its pending requests if a transient disconnect persists. */
  const disconnectGraceTimers = new Map<SyncDeviceId, ReturnType<typeof setTimeout>>()
  const idempotency = createIdempotencyCache<SyncBusCommand>()
  const securityGate = installSecurityGate({
    selfId: async () => (await loadOrCreateDeviceIdentity()).deviceId,
    // EN: The gate already logged why it refuses.
    reply: (to, command) => replyTo(to, command, { fromGate: true }),
    notify: async (to, command) => {
      await peerHost.sendCommand(to, command)
    },
    execute: executeCommand
  })

  /** EN: Re-address a stored reply to a retried request id (fresh message id). */
  function readdressReply(reply: SyncBusCommand, requestId: string): SyncBusCommand | null {
    if (!("replyTo" in reply)) {
      return null
    }
    return { ...reply, id: bytesToBase64Url(randomBytes(8)), replyTo: requestId }
  }

  /**
   * EN: §4.2 — the key table is full of keys inside their TTL; refuse without running. Rust builds
   *     the matching `*_result` (`detail: "busy"`); the sender may retry with the same key.
   * JA: §4.2 — TTL 内のキーで表が満杯。実行せずに断る。対応する `*_result` は Rust が作る。
   */
  async function replyIdempotencyBusy(command: SyncBusCommand): Promise<void> {
    await ensureBmxtCore()
    const selfId = (await loadOrCreateDeviceIdentity()).deviceId
    const replyId = bytesToBase64Url(randomBytes(8))
    const raw = wasmWireIdempotencyBusyReply(JSON.stringify(command), selfId, replyId)
    let parsed: unknown = null
    try {
      parsed = JSON.parse(raw)
    } catch {
      parsed = null
    }
    if (parsed === null || typeof parsed !== "object") {
      console.warn(`[bmxt-wire] busy: no refusal for ${command.type}`)
      return
    }
    // EN: Rust built it from the request's own vocabulary (see `failure_reply`).
    void securityGate.recordReply(command.from, parsed as SyncBusCommand)
    await sendOrQueueReply(command.from, parsed as SyncBusCommand)
  }

  function notifyStates(): void {
    for (const listener of stateListeners) {
      listener()
    }
  }

  function notifyTabsChanged(signal: TabsChangedSignal): void {
    for (const listener of tabsChangedListeners) {
      listener(signal)
    }
  }

  async function announceTabsChanged(
    reason: TabsChangedReason,
    first: FamilySignalFirstCommand = FAMILY_SIGNAL_FIRST_DEFAULT_TAB
  ): Promise<void> {
    const signal = buildTabsChangedSignal({ reason, first })
    if (signal === null) {
      return
    }
    const device = await loadOrCreateDeviceIdentity()
    const command: SyncBusCommand = {
      type: "tabs_changed",
      id: bytesToBase64Url(randomBytes(8)),
      from: device.deviceId,
      at: Date.now(),
      reason: signal.reason,
      first: signal.first
    }
    notifyTabsChanged(signal)
    const targets = listTabsChangedAnnounceTargets(device.deviceId, [
      ...states.entries()
    ].map(([deviceId, state]) => ({ deviceId, state })))
    for (const remoteDeviceId of targets) {
      // EN: Ephemeral signal — do not enqueue if the peer is mid-disconnect.
      // JA: 一時シグナル。切断中ピアへはキューしない。
      void peerHost.sendCommand(remoteDeviceId, command)
    }
  }

  function setMappedState(remoteDeviceId: SyncDeviceId, mapped: SyncConnectionState): void {
    const prev = states.get(remoteDeviceId)
    states.set(remoteDeviceId, mapped)
    if (prev !== mapped) {
      notifyStates()
    }
  }

  /**
   * EN: `nothingRan` marks a refusal made before any effect (nav `no_lease`); its key is not
   *     remembered, so the same key re-sent after a new lease executes (§4.2 / §6.2).
   * JA: `nothingRan` は効果の前に断った応答（nav の no_lease）。キーを記録しないので、リースを
   *     張り直した後の同じキーの再送は実行される。
   */
  async function replyTo(
    remoteDeviceId: SyncDeviceId,
    command: SyncBusCommand,
    options?: { nothingRan?: boolean; fromGate?: boolean }
  ): Promise<void> {
    if (options?.fromGate !== true) {
      void securityGate.recordReply(remoteDeviceId, command)
    }
    await sendOrQueueReply(remoteDeviceId, command)
    if (!("replyTo" in command)) {
      return
    }
    const retryIds =
      options?.nothingRan === true
        ? idempotency.abandon(command.replyTo)
        : idempotency.complete(command.replyTo, command)
    // EN: Retries that arrived while the first execution was in flight get the same reply.
    // JA: 初回実行中に届いた再送にも同じ応答を返す。
    for (const retryId of retryIds) {
      const copy = readdressReply(command, retryId)
      if (copy !== null) {
        await sendOrQueueReply(remoteDeviceId, copy)
      }
    }
  }

  async function sendOrQueueReply(
    remoteDeviceId: SyncDeviceId,
    command: SyncBusCommand
  ): Promise<void> {
    const sent = await peerHost.sendCommand(remoteDeviceId, command)
    if (!sent) {
      // EN: Never enqueue search payloads — they are large and unsafe to retry as one blob.
      // JA: search ペイロードはキューしない（大きく、単発再送が危険なため）。
      if (
        command.type === "search_query_result" ||
        command.type === "search_query_chunk" ||
        command.type === "dom_list_result" ||
        command.type === "dom_list_chunk" ||
        command.type === "tab_capture_result" ||
        command.type === "tab_capture_chunk" ||
        command.type === "snapshot_query_result" ||
        command.type === "snapshot_query_chunk"
      ) {
        return
      }
      await commandQueue.enqueue(remoteDeviceId, command)
    }
  }

  async function replySearchChunk(
    remoteDeviceId: SyncDeviceId,
    command: SyncBusCommand
  ): Promise<boolean> {
    const budgetOk = await peerHost.waitForSendBudget(
      remoteDeviceId,
      SEARCH_STREAM_TIMEOUT_MS
    )
    if (!budgetOk) {
      return false
    }
    return peerHost.sendCommand(remoteDeviceId, command)
  }

  async function replyDomChunk(
    remoteDeviceId: SyncDeviceId,
    command: SyncBusCommand
  ): Promise<boolean> {
    const budgetOk = await peerHost.waitForSendBudget(
      remoteDeviceId,
      DOM_STREAM_TIMEOUT_MS
    )
    if (!budgetOk) {
      return false
    }
    return peerHost.sendCommand(remoteDeviceId, command)
  }

  async function replyTabCaptureChunk(
    remoteDeviceId: SyncDeviceId,
    command: SyncBusCommand
  ): Promise<boolean> {
    const budgetOk = await peerHost.waitForSendBudget(
      remoteDeviceId,
      TAB_CAPTURE_STREAM_TIMEOUT_MS
    )
    if (!budgetOk) {
      return false
    }
    return peerHost.sendCommand(remoteDeviceId, command)
  }

  async function handleIncoming(command: SyncBusCommand, via: SyncDeviceId): Promise<void> {
    // EN: L3 — a reply must come from the remote the request was sent to.
    // JA: L3 — 応答は依頼を送った相手から届かなければならない。
    if ("replyTo" in command) {
      const expected = pendingRemote.get(command.replyTo)
      if (expected !== undefined && expected !== via) {
        console.warn(`[bmxt-wire] drop ${command.type}: reply from ${via}, expected ${expected}`)
        return
      }
    }
    // EN: L3 — de-duplicate retried non-idempotent requests (idempotencyKey).
    // JA: L3 — 非冪等リクエストの再送を idempotencyKey で重複排除する。
    if ("idempotencyKey" in command && typeof command.idempotencyKey === "string") {
      const decision = idempotency.begin(command.from, command.idempotencyKey, command.id, Date.now())
      if (decision.kind === "wait") {
        return
      }
      if (decision.kind === "replay") {
        const copy = readdressReply(decision.reply, command.id)
        if (copy !== null) {
          await sendOrQueueReply(command.from, copy)
        }
        return
      }
      if (decision.kind === "busy") {
        await replyIdempotencyBusy(command)
        return
      }
    }
    // EN: §35 receiver gate — Rust decides allow / hold / deny before any handler runs.
    // JA: §35 受信側 gate — どの処理より先に Rust が許可 · 保留 · 拒否を判定する。
    let decision: GateDecision
    try {
      decision = await securityGate.admit(command)
    } catch (err) {
      console.error(`[bmxt-security] gate failed; dropping ${command.type}`, err)
      return
    }
    if (decision.kind === "handled") {
      return
    }
    await executeCommand(decision.admitted)
  }

  async function executeCommand(admitted: AdmittedCommand): Promise<void> {
    const command = takeAdmittedCommand(admitted)
    if (command === null) {
      console.error("[bmxt-security] drop: command was not admitted by BMXt-gate")
      return
    }
    if (command.type === "ack") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "ack") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: true,
          detail: null,
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "ping") {
      const device = await loadOrCreateDeviceIdentity()
      const ack: SyncBusCommand = {
        type: "ack",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        at: Date.now()
      }
      await replyTo(command.from, ack)
    } else if (command.type === "open_tabs") {
      const result = await applyRemoteOpenTabs({
        urls: command.urls,
        groupTitle: command.groupTitle,
        groupColor: command.groupColor ?? null,
        locale: getRunLocale(),
        windowId: command.windowId ?? null
      })
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "open_tabs_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        openedUrls: result.openedUrls
      }
      await replyTo(command.from, reply)
      if (result.ok) {
        await announceTabsChanged("open_tabs", FAMILY_SIGNAL_FIRST_DEFAULT_TAB)
      }
    } else if (command.type === "open_tabs_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "open") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          openedUrls: Array.isArray(command.openedUrls) ? command.openedUrls : [],
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "tabs_list") {
      const result = await applyRemoteTabsList({ locale: getRunLocale() })
      const device = await loadOrCreateDeviceIdentity()
      let rows = result.rows
      // EN: Defense — if UTF-8 wire size would exceed the DataChannel receive soft cap,
      //     drop optional favIconUrl fields (title/url rows stay).
      // JA: 防御。UTF-8 ワイヤ長が DataChannel 受信ソフト上限を超えそうなら、
      //     任意の favIconUrl だけ落とす（title/url 行は残す）。
      const buildProbe = (probeRows: SyncRemoteTabRow[]): SyncBusCommand => ({
        type: "tabs_list_result",
        id: "probe",
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        rows: probeRows
      })
      if (utf8ByteLength(JSON.stringify(buildProbe(rows))) > WIRE_SOFT_CAP_BYTES) {
        rows = rows.map((row) => {
          if (row.kind !== "tab") {
            return row
          }
          return {
            kind: "tab" as const,
            tabId: row.tabId,
            windowId: row.windowId,
            groupId: row.groupId,
            title: row.title,
            url: row.url,
            active: row.active
          }
        })
      }
      const reply: SyncBusCommand = {
        type: "tabs_list_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        rows
      }
      await replyTo(command.from, reply)
    } else if (command.type === "tabs_list_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "tabs_list") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          rows: command.rows,
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "search_query") {
      const result = await applyRemoteSearchQuery({
        dispatchLine: command.dispatchLine,
        locale: getRunLocale()
      })
      const device = await loadOrCreateDeviceIdentity()
      const chunks = packRemoteSearchHitsIntoChunks(result.hits)
      // EN: Tiny sets use one soft-capped result. Larger sets always stream chunks
      //     (never one huge blob — that hangs CLI waiting on a single SCTP frame).
      // JA: 極小は soft cap 単発。大きい結果は必ずチャンク分割（巨大1通は CLI が固まる）。
      if (chunks.length === 1 && chunks[0]!.hits.length <= 50) {
        const shrunk = shrinkHitsForSearchWire(chunks[0]!.hits)
        const detail =
          shrunk.detailSuffix !== null
            ? `${result.detail};${shrunk.detailSuffix}`
            : result.detail
        const reply: SyncBusCommand = {
          type: "search_query_result",
          id: bytesToBase64Url(randomBytes(8)),
          replyTo: command.id,
          from: device.deviceId,
          ok: result.ok,
          detail,
          hits: shrunk.hits
        }
        await replyTo(command.from, reply)
      } else {
        let sentChunks = 0
        let sendOk = true
        const chunkTotal = chunks.length
        for (const chunk of chunks) {
          const detailWithProgress = `${result.detail};chunk=${chunk.seq + 1}/${chunkTotal};hits=${result.hits.length}`
          const reply: SyncBusCommand = {
            type: "search_query_chunk",
            id: bytesToBase64Url(randomBytes(8)),
            replyTo: command.id,
            from: device.deviceId,
            ok: result.ok,
            detail: detailWithProgress,
            seq: chunk.seq,
            eof: chunk.eof,
            hits: chunk.hits
          }
          const ok = await replySearchChunk(command.from, reply)
          if (!ok) {
            sendOk = false
            break
          }
          sentChunks += 1
        }
        if (!sendOk) {
          if (sentChunks === 0) {
            // EN: Nothing delivered — fall back to soft-capped single result.
            // JA: 1 通も送れなかったので soft cap 単発結果へフォールバック。
            const shrunk = shrinkHitsForSearchWire(result.hits)
            const detailParts = [result.detail, "truncated_send_budget"]
            if (shrunk.detailSuffix !== null) {
              detailParts.push(shrunk.detailSuffix)
            }
            const reply: SyncBusCommand = {
              type: "search_query_result",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: result.ok,
              detail: detailParts.filter((p) => p.length > 0).join(";"),
              hits: shrunk.hits
            }
            await replyTo(command.from, reply)
          } else {
            // EN: Partial stream already delivered — close with truncated eof (ok stays true).
            // JA: 一部は届いているので truncated eof で閉じる（ok は true のまま）。
            const fail: SyncBusCommand = {
              type: "search_query_chunk",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: true,
              detail: `${result.detail};truncated_send_budget;chunk=${sentChunks}/${chunkTotal}`,
              seq: sentChunks,
              eof: true,
              hits: []
            }
            await replySearchChunk(command.from, fail)
          }
        }
      }
    } else if (command.type === "tabs_ops") {
      const result = await applyRemoteTabsOps(command.op)
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "tabs_ops_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail
      }
      await replyTo(command.from, reply)
      if (result.ok) {
        await announceTabsChanged("tabs_ops", FAMILY_SIGNAL_FIRST_DEFAULT_TAB)
      }
    } else if (command.type === "tabs_ops_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "tabs_ops") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "search_query_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "search_query") {
        if (waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          hits: command.hits,
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "search_query_chunk") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "search_query") {
        if (command.seq === waiter.nextSeq) {
          for (const hit of command.hits) {
            if (waiter.hits.length >= SEARCH_REMOTE_MAX_HITS_PER_PEER) {
              break
            }
            waiter.hits.push(hit)
          }
          waiter.nextSeq += 1
        }
        if (waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        if (command.eof || !command.ok) {
          pending.delete(command.replyTo)
          waiter.resolve({
            ok: command.ok,
            detail: command.detail,
            hits: waiter.hits,
            rttMs: Math.max(0, Date.now() - waiter.at)
          })
        } else {
          waiter.timeoutId = setTimeout(() => {
            const still = pending.get(command.replyTo)
            if (!still || still.kind !== "search_query") {
              return
            }
            pending.delete(command.replyTo)
            still.resolve({
              ok: false,
              detail: "timeout",
              hits: still.hits,
              rttMs: null
            })
          }, SEARCH_STREAM_TIMEOUT_MS)
        }
      }
    } else if (command.type === "bookmarks_import") {
      const result = await applyRemoteBookmarksImport(
        command.parentId,
        Array.isArray(command.items) ? command.items : []
      )
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "bookmarks_import_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        created: result.created
      }
      await replyTo(command.from, reply)
    } else if (command.type === "bookmarks_import_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "bookmarks_import") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          created: typeof command.created === "number" ? command.created : 0,
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "bookmarks_ops") {
      const result = await applyRemoteBookmarksOps(command.op)
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "bookmarks_ops_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail
      }
      await replyTo(command.from, reply)
    } else if (command.type === "bookmarks_ops_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "bookmarks_ops") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (
      command.type === "storage_bridge_put" ||
      command.type === "storage_bridge_get" ||
      command.type === "storage_bridge_list"
    ) {
      const device = await loadOrCreateDeviceIdentity()
      const replyType =
        command.type === "storage_bridge_put"
          ? "storage_bridge_put_result"
          : command.type === "storage_bridge_get"
            ? "storage_bridge_get_result"
            : "storage_bridge_list_result"
      const reply: SyncBusCommand =
        replyType === "storage_bridge_put_result"
          ? {
              type: "storage_bridge_put_result",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: false,
              detail: "cli_only",
              written: false
            }
          : replyType === "storage_bridge_get_result"
            ? {
                type: "storage_bridge_get_result",
                id: bytesToBase64Url(randomBytes(8)),
                replyTo: command.id,
                from: device.deviceId,
                ok: false,
                detail: "cli_only",
                total: 0
              }
            : {
                type: "storage_bridge_list_result",
                id: bytesToBase64Url(randomBytes(8)),
                replyTo: command.id,
                from: device.deviceId,
                ok: false,
                detail: "cli_only",
                files: []
              }
      await replyTo(command.from, reply)
    } else if (
      command.type === "snapshot_file_stage" ||
      command.type === "snapshot_file_open"
    ) {
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand =
        command.type === "snapshot_file_stage"
          ? {
              type: "snapshot_file_stage_result",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: false,
              detail: "cli_only",
              written: false
            }
          : {
              type: "snapshot_file_open_result",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: false,
              detail: "cli_only"
            }
      await replyTo(command.from, reply)
    } else if (
      command.type === "file_transfer_begin" ||
      command.type === "file_transfer_chunk" ||
      command.type === "file_transfer_abort" ||
      command.type === "file_transfer_get"
    ) {
      const device = await loadOrCreateDeviceIdentity()
      const head = {
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: false,
        detail: "cli_only"
      }
      let reply: SyncBusCommand
      if (command.type === "file_transfer_begin") {
        reply = { ...head, type: "file_transfer_begin_result", written: false }
      } else if (command.type === "file_transfer_chunk") {
        reply = { ...head, type: "file_transfer_chunk_result", received: 0, written: false }
      } else if (command.type === "file_transfer_abort") {
        reply = { ...head, type: "file_transfer_abort_result" }
      } else {
        reply = {
          ...head,
          type: "file_transfer_get_result",
          present: false,
          size: 0,
          sha256: "",
          total: 0
        }
      }
      await replyTo(command.from, reply)
    } else if (command.type === "settings_apply") {
      const result = await applyRemoteSettingsChunk(command.from, command.setupSessionId, {
        transferId: command.transferId,
        seq: command.seq,
        total: command.total,
        data: command.data
      })
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "settings_apply_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        applied: result.applied
      }
      await replyTo(command.from, reply)
    } else if (command.type === "probe_capabilities") {
      const result = await applyRemoteProbeCapabilities(command.locale)
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "probe_capabilities_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        lines: result.lines
      }
      await replyTo(command.from, reply)
    } else if (command.type === "probe_capabilities_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "probe_capabilities") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          lines: Array.isArray(command.lines) ? command.lines : [],
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "dom_list") {
      const result = await applyRemoteDomList({
        tabId: command.tabId,
        scope: command.scope,
        flavor: command.flavor,
        showTag: command.showTag === true,
        pattern: command.pattern,
        scrollScan: command.scrollScan === true,
        scrollStepVh: command.scrollStepVh,
        scrollMax: command.scrollMax,
        scrollStable: command.scrollStable,
        paths: command.paths === true
      })
      const device = await loadOrCreateDeviceIdentity()
      const chunks = packRemoteDomLinesIntoChunks(result.lines)
      // EN: Tiny sets use one soft-capped result. Larger sets always stream chunks.
      // JA: 極小は soft cap 単発。大きい結果は必ずチャンク分割。
      if (
        chunks.length === 1 &&
        chunks[0]!.lines.length <= DOM_REMOTE_SINGLE_RESULT_MAX_LINES
      ) {
        const shrunk = shrinkLinesForDomWire(chunks[0]!.lines)
        const detail =
          shrunk.detailSuffix !== null
            ? `${result.detail ?? ""};${shrunk.detailSuffix}`.replace(/^;/, "")
            : result.detail
        const reply: SyncBusCommand = {
          type: "dom_list_result",
          id: bytesToBase64Url(randomBytes(8)),
          replyTo: command.id,
          from: device.deviceId,
          ok: result.ok,
          detail: detail && detail.length > 0 ? detail : null,
          lines: shrunk.lines
        }
        await replyTo(command.from, reply)
      } else {
        let sentChunks = 0
        let sendOk = true
        const chunkTotal = chunks.length
        for (const chunk of chunks) {
          const detailWithProgress = `${result.detail ?? ""};chunk=${chunk.seq + 1}/${chunkTotal};lines=${result.lines.length}`.replace(
            /^;/,
            ""
          )
          const reply: SyncBusCommand = {
            type: "dom_list_chunk",
            id: bytesToBase64Url(randomBytes(8)),
            replyTo: command.id,
            from: device.deviceId,
            ok: result.ok,
            detail: detailWithProgress.length > 0 ? detailWithProgress : null,
            seq: chunk.seq,
            eof: chunk.eof,
            lines: chunk.lines
          }
          const ok = await replyDomChunk(command.from, reply)
          if (!ok) {
            sendOk = false
            break
          }
          sentChunks += 1
        }
        if (!sendOk) {
          if (sentChunks === 0) {
            const shrunk = shrinkLinesForDomWire(result.lines)
            const detailParts = [result.detail, "truncated_send_budget"]
            if (shrunk.detailSuffix !== null) {
              detailParts.push(shrunk.detailSuffix)
            }
            const reply: SyncBusCommand = {
              type: "dom_list_result",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: result.ok,
              detail: detailParts.filter((p) => p !== null && p.length > 0).join(";"),
              lines: shrunk.lines
            }
            await replyTo(command.from, reply)
          } else {
            const fail: SyncBusCommand = {
              type: "dom_list_chunk",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: true,
              detail: `${result.detail ?? ""};truncated_send_budget;chunk=${sentChunks}/${chunkTotal}`.replace(
                /^;/,
                ""
              ),
              seq: sentChunks,
              eof: true,
              lines: []
            }
            await replyDomChunk(command.from, fail)
          }
        }
      }
    } else if (command.type === "dom_list_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "dom_list") {
        if (waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          lines: Array.isArray(command.lines) ? command.lines : [],
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "dom_list_chunk") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "dom_list") {
        if (command.seq === waiter.nextSeq) {
          for (const line of command.lines) {
            if (waiter.lines.length >= DOM_REMOTE_MAX_LINES) {
              break
            }
            waiter.lines.push(line)
          }
          waiter.nextSeq += 1
        }
        if (waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        if (command.eof || !command.ok) {
          pending.delete(command.replyTo)
          waiter.resolve({
            ok: command.ok,
            detail: command.detail,
            lines: waiter.lines,
            rttMs: Math.max(0, Date.now() - waiter.at)
          })
        } else {
          waiter.timeoutId = setTimeout(() => {
            const still = pending.get(command.replyTo)
            if (!still || still.kind !== "dom_list") {
              return
            }
            pending.delete(command.replyTo)
            still.resolve({
              ok: false,
              detail: "timeout",
              lines: still.lines,
              rttMs: null
            })
          }, DOM_STREAM_TIMEOUT_MS)
        }
      }
    } else if (command.type === "tab_capture") {
      const result = await applyRemoteTabCapture({
        tabId: command.tabId,
        quality: command.quality
      })
      const device = await loadOrCreateDeviceIdentity()
      const inventory =
        typeof result.inventory === "string" ? result.inventory : ""
      if (!result.ok) {
        const reply: SyncBusCommand = {
          type: "tab_capture_result",
          id: bytesToBase64Url(randomBytes(8)),
          replyTo: command.id,
          from: device.deviceId,
          ok: false,
          detail: result.detail,
          mime: "",
          data: "",
          inventory: ""
        }
        await replyTo(command.from, reply)
      } else if (tabCaptureFitsSingleResult(result.mime, result.data, inventory)) {
        const reply: SyncBusCommand = {
          type: "tab_capture_result",
          id: bytesToBase64Url(randomBytes(8)),
          replyTo: command.id,
          from: device.deviceId,
          ok: true,
          detail: result.detail,
          mime: result.mime,
          data: result.data,
          inventory
        }
        await replyTo(command.from, reply)
      } else {
        const chunks = packTabCaptureDataIntoChunks(result.mime, result.data, inventory)
        let sentChunks = 0
        let sendOk = true
        const chunkTotal = chunks.length
        for (const chunk of chunks) {
          const detailWithProgress =
            `${result.detail ?? ""};chunk=${chunk.seq + 1}/${chunkTotal}`.replace(
              /^;/,
              ""
            )
          const reply: SyncBusCommand = {
            type: "tab_capture_chunk",
            id: bytesToBase64Url(randomBytes(8)),
            replyTo: command.id,
            from: device.deviceId,
            ok: true,
            detail: detailWithProgress.length > 0 ? detailWithProgress : null,
            seq: chunk.seq,
            eof: chunk.eof,
            mime: chunk.mime,
            data: chunk.data,
            inventory: chunk.inventory
          }
          const ok = await replyTabCaptureChunk(command.from, reply)
          if (!ok) {
            sendOk = false
            break
          }
          sentChunks += 1
        }
        if (!sendOk) {
          const fail: SyncBusCommand = {
            type: "tab_capture_chunk",
            id: bytesToBase64Url(randomBytes(8)),
            replyTo: command.id,
            from: device.deviceId,
            ok: false,
            detail: `${result.detail ?? ""};truncated_send_budget;chunk=${sentChunks}/${chunkTotal}`.replace(
              /^;/,
              ""
            ),
            seq: sentChunks,
            eof: true,
            mime: "",
            data: "",
            inventory: ""
          }
          await replyTabCaptureChunk(command.from, fail)
        }
      }
    } else if (command.type === "tab_capture_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "tab_capture") {
        if (waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          mime: typeof command.mime === "string" ? command.mime : "",
          data: typeof command.data === "string" ? command.data : "",
          inventory: typeof command.inventory === "string" ? command.inventory : "",
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "tab_capture_chunk") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "tab_capture") {
        if (command.seq === waiter.nextSeq) {
          if (command.seq === 0 && typeof command.mime === "string" && command.mime.length > 0) {
            waiter.mime = command.mime
          }
          if (
            command.seq === 0 &&
            typeof command.inventory === "string" &&
            command.inventory.length > 0
          ) {
            waiter.inventory = command.inventory
          }
          const fragment = typeof command.data === "string" ? command.data : ""
          const soFar = waiter.dataParts.reduce((n, p) => n + utf8ByteLength(p), 0)
          if (soFar + utf8ByteLength(fragment) <= TAB_SHOT_MAX_BASE64_BYTES) {
            waiter.dataParts.push(fragment)
          }
          waiter.nextSeq += 1
        }
        if (waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        if (command.eof || !command.ok) {
          pending.delete(command.replyTo)
          waiter.resolve({
            ok: command.ok,
            detail: command.detail,
            mime: waiter.mime,
            data: waiter.dataParts.join(""),
            inventory: waiter.inventory,
            rttMs: Math.max(0, Date.now() - waiter.at)
          })
        } else {
          waiter.timeoutId = setTimeout(() => {
            const still = pending.get(command.replyTo)
            if (!still || still.kind !== "tab_capture") {
              return
            }
            pending.delete(command.replyTo)
            still.resolve({
              ok: false,
              detail: "timeout",
              mime: still.mime,
              data: still.dataParts.join(""),
              inventory: still.inventory,
              rttMs: null
            })
          }, TAB_CAPTURE_STREAM_TIMEOUT_MS)
        }
      }
    } else if (command.type === "snapshot_query") {
      const { applyRemoteSnapshotQuery } = await import("../bus/apply-remote-snapshot.ts")
      const result = await applyRemoteSnapshotQuery(command.op, command.locale)
      const device = await loadOrCreateDeviceIdentity()
      const chunks = packSnapshotQueryChunks(result.text)
      if (chunks.length === 1) {
        const reply: SyncBusCommand = {
          type: "snapshot_query_result",
          id: bytesToBase64Url(randomBytes(8)),
          replyTo: command.id,
          from: device.deviceId,
          ok: result.ok,
          detail: result.detail,
          text: result.text
        }
        await replyTo(command.from, reply)
      } else {
        for (const chunk of chunks) {
          const reply: SyncBusCommand = {
            type: "snapshot_query_chunk",
            id: bytesToBase64Url(randomBytes(8)),
            replyTo: command.id,
            from: device.deviceId,
            ok: result.ok,
            detail: result.detail,
            seq: chunk.seq,
            eof: chunk.eof,
            text: chunk.text
          }
          const sent = await replyDomChunk(command.from, reply)
          if (!sent) {
            const fail: SyncBusCommand = {
              type: "snapshot_query_chunk",
              id: bytesToBase64Url(randomBytes(8)),
              replyTo: command.id,
              from: device.deviceId,
              ok: false,
              detail: "send_budget",
              seq: chunk.seq,
              eof: true,
              text: ""
            }
            await replyTo(command.from, fail)
            break
          }
        }
      }
    } else if (command.type === "snapshot_ops") {
      const { applyRemoteSnapshotOps } = await import("../bus/apply-remote-snapshot.ts")
      const result = await applyRemoteSnapshotOps(command.op, command.locale)
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "snapshot_ops_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        text: result.text
      }
      await replyTo(command.from, reply)
    } else if (command.type === "snapshot_query_result" || command.type === "snapshot_ops_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "snapshot") {
        pending.delete(command.replyTo)
        waiter.resolve({ ok: command.ok, detail: command.detail, text: command.text })
      }
    } else if (command.type === "snapshot_query_chunk") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "snapshot") {
        const size = utf8ByteLength(command.text)
        if (!command.ok) {
          pending.delete(command.replyTo)
          waiter.resolve({ ok: false, detail: command.detail, text: "" })
        } else if (command.seq !== waiter.nextSeq) {
          pending.delete(command.replyTo)
          waiter.resolve({ ok: false, detail: "out_of_order", text: "" })
        } else if (waiter.bytes + size > SNAPSHOT_QUERY_MAX_BYTES) {
          pending.delete(command.replyTo)
          waiter.resolve({ ok: false, detail: "too_large", text: "" })
        } else {
          waiter.parts.push(command.text)
          waiter.bytes += size
          waiter.nextSeq += 1
          if (command.eof) {
            pending.delete(command.replyTo)
            waiter.resolve({ ok: true, detail: command.detail, text: waiter.parts.join("") })
          } else {
            rearmTimeout(command.replyTo, DOM_STREAM_TIMEOUT_MS)
          }
        }
      }
    } else if (command.type === "nav_control") {
      const result = await applyRemoteNavControl(command.from, command.tabId, command.op)
      const device = await loadOrCreateDeviceIdentity()
      const reply: SyncBusCommand = {
        type: "nav_control_result",
        id: bytesToBase64Url(randomBytes(8)),
        replyTo: command.id,
        from: device.deviceId,
        ok: result.ok,
        detail: result.detail,
        ...(result.extra ?? {})
      }
      await replyTo(command.from, reply, {
        nothingRan: !result.ok && result.detail === REMOTE_NAV_NO_LEASE_DETAIL
      })
    } else if (command.type === "nav_control_result") {
      const waiter = pending.get(command.replyTo)
      if (waiter && waiter.kind === "nav_control") {
        pending.delete(command.replyTo)
        waiter.resolve({
          ok: command.ok,
          detail: command.detail,
          extra: navDetailFromResult(command),
          rttMs: Math.max(0, Date.now() - waiter.at)
        })
      }
    } else if (command.type === "hold_notice") {
      // EN: Only the peer we sent `holdFor` to may report on it; anything else is dropped.
      // JA: `holdFor` の送り先からの通知だけを受け付ける。
      const expected = pendingRemote.get(command.holdFor)
      if (expected === undefined || expected !== command.from) {
        return
      }
      // EN: The user is answering this request in the receiver's approval picker: wait longer.
      // JA: 受信側の承認 picker で回答中なので、待ち時間を延ばす。
      if (command.state === "paused" && typeof command.waitMs === "number") {
        rearmTimeout(command.holdFor, pausedReplyTimeoutMs(command.waitMs))
      }
    } else if (command.type === "tabs_changed") {
      const signal = buildTabsChangedSignal({
        reason: command.reason,
        first: "first" in command ? command.first : undefined
      })
      if (signal !== null) {
        notifyTabsChanged(signal)
      }
    }
    // EN: Fan-out so auto-mesh and peer-compat (and future subscribers) all see inbound commands.
    // JA: fan-out。auto-mesh と peer-compat（将来の購読者）が受信コマンドを共有できるようにする。
    await commandFanout.dispatch(command)
  }

  /**
   * EN: Resolve a pending request as failed (`timeout` / `disconnected`). Partial stream data
   *     received so far is kept (BMXT-WIRE/2 L3: streams are not resumed).
   * JA: 保留リクエストを失敗で確定する。受信済みのストリーム分は部分結果として残す。
   */
  function failWaiter(id: string, detail: string): void {
    const waiter = pending.get(id)
    pendingRemote.delete(id)
    const replyTimer = replyTimers.get(id)
    if (replyTimer !== undefined) {
      clearTimeout(replyTimer)
      replyTimers.delete(id)
    }
    if (!waiter) {
      return
    }
    pending.delete(id)
    if (
      (waiter.kind === "search_query" || waiter.kind === "dom_list" || waiter.kind === "tab_capture") &&
      waiter.timeoutId !== null
    ) {
      clearTimeout(waiter.timeoutId)
    }
    if (waiter.kind === "tabs_list") {
      waiter.resolve({ ok: false, detail, rows: [], rttMs: null })
      return
    }
    if (waiter.kind === "search_query") {
      waiter.resolve({ ok: false, detail, hits: waiter.hits, rttMs: null })
      return
    }
    if (waiter.kind === "open") {
      waiter.resolve({ ok: false, detail, openedUrls: [], rttMs: null })
      return
    }
    if (waiter.kind === "bookmarks_import") {
      waiter.resolve({ ok: false, detail, created: 0, rttMs: null })
      return
    }
    if (waiter.kind === "probe_capabilities") {
      waiter.resolve({ ok: false, detail, lines: [], rttMs: null })
      return
    }
    if (waiter.kind === "dom_list") {
      waiter.resolve({ ok: false, detail, lines: waiter.lines, rttMs: null })
      return
    }
    if (waiter.kind === "tab_capture") {
      waiter.resolve({
        ok: false,
        detail,
        mime: waiter.mime,
        data: waiter.dataParts.join(""),
        inventory: waiter.inventory,
        rttMs: null
      })
      return
    }
    if (waiter.kind === "snapshot") {
      waiter.resolve({ ok: false, detail, text: "" })
      return
    }
    if (waiter.kind === "nav_control") {
      waiter.resolve({ ok: false, detail, rttMs: null, extra: null })
      return
    }
    waiter.resolve({ ok: false, detail, rttMs: null })
  }

  /** EN: L3 fail-fast — every pending request to `remoteDeviceId` ends with `detail`. */
  function failPendingForRemote(remoteDeviceId: SyncDeviceId, detail: string): void {
    for (const [id, remote] of [...pendingRemote.entries()]) {
      if (remote === remoteDeviceId) {
        failWaiter(id, detail)
      }
    }
  }

  function endPeerGrant(remoteDeviceId: SyncDeviceId): void {
    void securityGate.peerGone(remoteDeviceId)
  }

  function clearDisconnectGrace(remoteDeviceId: SyncDeviceId): void {
    const timer = disconnectGraceTimers.get(remoteDeviceId)
    if (timer !== undefined) {
      clearTimeout(timer)
      disconnectGraceTimers.delete(remoteDeviceId)
    }
  }

  peerHost.setHandlers({
    onCommand: (command, via) => {
      void handleIncoming(command, via)
    },
    onSessionEnded: (deviceId) => {
      endPeerGrant(deviceId)
    },
    onConnectionState: (deviceId, state) => {
      setMappedState(deviceId, mapPeerState(state))
      if (state === "connected") {
        clearDisconnectGrace(deviceId)
      } else if (state === "disconnected" && !disconnectGraceTimers.has(deviceId)) {
        // EN: Transient ICE drop — wait a bounded grace period before failing pending requests.
        // JA: 一時的な ICE 断 — 上限付きの猶予を置いてから保留リクエストを失敗させる。
        disconnectGraceTimers.set(
          deviceId,
          setTimeout(() => {
            disconnectGraceTimers.delete(deviceId)
            if (peerHost.getConnectionState(deviceId) !== "connected") {
              failPendingForRemote(deviceId, "disconnected")
              endPeerGrant(deviceId)
            }
          }, DISCONNECTED_GRACE_MS)
        )
      }
      // EN: Drop dead PCs so mesh remesh is not blocked by zombie "connected"/"connecting".
      // JA: 死んだ PC を捨て、ゾンビ状態でメッシュ再結合が止まらないようにする。
      if (state === "failed" || state === "closed") {
        clearDisconnectGrace(deviceId)
        failPendingForRemote(deviceId, "disconnected")
        endPeerGrant(deviceId)
        void peerHost.closeSession(deviceId).then(() => {
          setMappedState(deviceId, "disconnected")
        })
      }
    }
  })

  function setReplyTimer(id: string, timeoutMs: number): ReturnType<typeof setTimeout> {
    const previous = replyTimers.get(id)
    if (previous !== undefined) {
      clearTimeout(previous)
    }
    const timeoutId = setTimeout(() => {
      replyTimers.delete(id)
      failWaiter(id, "timeout")
    }, timeoutMs)
    replyTimers.set(id, timeoutId)
    return timeoutId
  }

  /** EN: Restart the reply timer of a request that is still waiting (no-op otherwise). */
  function rearmTimeout(id: string, timeoutMs: number): void {
    if (!pending.has(id) || !pendingRemote.has(id)) {
      return
    }
    const timeoutId = setReplyTimer(id, timeoutMs)
    const waiter = pending.get(id)
    if (
      waiter &&
      (waiter.kind === "search_query" ||
        waiter.kind === "dom_list" ||
        waiter.kind === "tab_capture")
    ) {
      waiter.timeoutId = timeoutId
    }
  }

  function armTimeout(id: string, timeoutMs: number, remoteDeviceId: SyncDeviceId): void {
    for (const trackedId of pendingRemote.keys()) {
      if (!pending.has(trackedId)) {
        pendingRemote.delete(trackedId)
      }
    }
    for (const trackedId of replyTimers.keys()) {
      if (!pending.has(trackedId)) {
        const stale = replyTimers.get(trackedId)
        if (stale !== undefined) {
          clearTimeout(stale)
        }
        replyTimers.delete(trackedId)
      }
    }
    pendingRemote.set(id, remoteDeviceId)
    const timeoutId = setReplyTimer(id, timeoutMs)
    const waiter = pending.get(id)
    if (
      waiter &&
      (waiter.kind === "search_query" ||
        waiter.kind === "dom_list" ||
        waiter.kind === "tab_capture")
    ) {
      waiter.timeoutId = timeoutId
    }
  }

  async function sendSnapshotRequest(
    remoteDeviceId: SyncDeviceId,
    command: SyncBusCommand,
    timeoutMs: number
  ): Promise<SnapshotReply> {
    const id = command.id
    const resultPromise = new Promise<SnapshotReply>((resolve) => {
      pending.set(id, { kind: "snapshot", resolve, at: Date.now(), parts: [], bytes: 0, nextSeq: 0 })
      armTimeout(id, timeoutMs, remoteDeviceId)
    })
    const sent = await peerHost.sendCommand(remoteDeviceId, command)
    if (!sent) {
      failWaiter(id, "not_connected")
    }
    return resultPromise
  }

  return {
    async connect(remoteDeviceId: SyncDeviceId) {
      // EN: Handshake must already have established the DataChannel (copy-paste codes).
      await peerHost.ensureReady()
      const mapped = mapPeerState(peerHost.getConnectionState(remoteDeviceId))
      setMappedState(remoteDeviceId, mapped)
      return mapped
    },

    async disconnect(remoteDeviceId: SyncDeviceId) {
      await securityGate.peerGone(remoteDeviceId)
      await peerHost.closeSession(remoteDeviceId)
      setMappedState(remoteDeviceId, "disconnected")
    },

    async ping(remoteDeviceId: SyncDeviceId) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "ping",
        id,
        from: device.deviceId,
        at: Date.now()
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "ack", resolve, at: Date.now() })
        armTimeout(id, 8000, remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        await commandQueue.enqueue(remoteDeviceId, command)
        setMappedState(remoteDeviceId, "queued")
      }
      const result = await resultPromise
      return { ok: result.ok, rttMs: result.rttMs }
    },

    async openTabs(remoteDeviceId, urls, groupTitle, windowId = null, groupColor = null) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "open_tabs",
        id,
        from: device.deviceId,
        idempotencyKey: newIdempotencyKey(),
        urls,
        groupTitle,
        groupColor,
        windowId: windowId ?? null
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        openedUrls: string[]
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "open", resolve, at: Date.now() })
        armTimeout(id, senderReplyTimeoutMs("open_tabs", null, 15_000), remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        await commandQueue.enqueue(remoteDeviceId, command)
        setMappedState(remoteDeviceId, "queued")
        return { ok: false, detail: "not_connected", openedUrls: [] }
      }
      const result = await resultPromise
      if (result.ok) {
        await announceTabsChanged("open_tabs", FAMILY_SIGNAL_FIRST_DEFAULT_TAB)
      }
      return { ok: result.ok, detail: result.detail, openedUrls: result.openedUrls }
    },

    async listTabs(remoteDeviceId, showUrl) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "tabs_list",
        id,
        from: device.deviceId,
        showUrl
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        rows: SyncRemoteTabRow[]
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "tabs_list", resolve, at: Date.now() })
        armTimeout(id, SYNC_REMOTE_QUERY_TIMEOUT_MS, remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected", rows: [] }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail, rows: result.rows }
    },

    async searchQuery(remoteDeviceId, dispatchLine) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "search_query",
        id,
        from: device.deviceId,
        dispatchLine
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        hits: SyncRemoteSearchHit[]
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, {
          kind: "search_query",
          resolve,
          at: Date.now(),
          hits: [],
          nextSeq: 0,
          timeoutId: null
        })
        armTimeout(id, SEARCH_STREAM_TIMEOUT_MS, remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        const waiter = pending.get(id)
        if (waiter && waiter.kind === "search_query" && waiter.timeoutId !== null) {
          clearTimeout(waiter.timeoutId)
        }
        pending.delete(id)
        return { ok: false, detail: "not_connected", hits: [] }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail, hits: result.hits }
    },

    async tabsOps(remoteDeviceId, op: SyncTabsOp) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "tabs_ops",
        id,
        from: device.deviceId,
        idempotencyKey: newIdempotencyKey(),
        op
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "tabs_ops", resolve, at: Date.now() })
        armTimeout(
          id,
          senderReplyTimeoutMs("tabs_ops", op.kind, SYNC_REMOTE_QUERY_TIMEOUT_MS),
          remoteDeviceId
        )
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected" }
      }
      const result = await resultPromise
      if (result.ok) {
        await announceTabsChanged("tabs_ops", FAMILY_SIGNAL_FIRST_DEFAULT_TAB)
      }
      return { ok: result.ok, detail: result.detail }
    },

    async importBookmarks(remoteDeviceId, parentId, items) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "bookmarks_import",
        id,
        from: device.deviceId,
        idempotencyKey: newIdempotencyKey(),
        parentId,
        items
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        created: number
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "bookmarks_import", resolve, at: Date.now() })
        armTimeout(id, senderReplyTimeoutMs("bookmarks_import", null, 15_000), remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected", created: 0 }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail, created: result.created }
    },

    async bookmarksOps(remoteDeviceId, op: SyncBookmarksOp) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "bookmarks_ops",
        id,
        from: device.deviceId,
        idempotencyKey: newIdempotencyKey(),
        op
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "bookmarks_ops", resolve, at: Date.now() })
        armTimeout(
          id,
          senderReplyTimeoutMs("bookmarks_ops", op.kind, SYNC_REMOTE_QUERY_TIMEOUT_MS),
          remoteDeviceId
        )
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected" }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail }
    },

    async probeCapabilities(remoteDeviceId, locale: string) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "probe_capabilities",
        id,
        from: device.deviceId,
        locale
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        lines: string[]
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, { kind: "probe_capabilities", resolve, at: Date.now() })
        armTimeout(id, SYNC_REMOTE_QUERY_TIMEOUT_MS, remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected", lines: [] }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail, lines: result.lines }
    },

    async domList(remoteDeviceId, req) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "dom_list",
        id,
        from: device.deviceId,
        tabId: req.tabId,
        scope: req.scope,
        flavor: req.flavor,
        showTag: req.showTag,
        pattern: req.pattern,
        scrollScan: req.scrollScan === true,
        scrollStepVh: req.scrollStepVh ?? null,
        scrollMax: req.scrollMax ?? null,
        scrollStable: req.scrollStable ?? null,
        paths: req.paths === true
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        lines: string[]
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, {
          kind: "dom_list",
          resolve,
          at: Date.now(),
          lines: [],
          nextSeq: 0,
          timeoutId: null
        })
        armTimeout(id, DOM_STREAM_TIMEOUT_MS, remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected", lines: [] }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail, lines: result.lines }
    },

    async tabCapture(remoteDeviceId, req) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "tab_capture",
        id,
        from: device.deviceId,
        tabId: req.tabId,
        quality: req.quality
      }
      const resultPromise = new Promise<{
        ok: boolean
        detail: string | null
        mime: string
        data: string
        inventory: string
        rttMs: number | null
      }>((resolve) => {
        pending.set(id, {
          kind: "tab_capture",
          resolve,
          at: Date.now(),
          mime: "",
          inventory: "",
          dataParts: [],
          nextSeq: 0,
          timeoutId: null
        })
        armTimeout(id, TAB_CAPTURE_STREAM_TIMEOUT_MS, remoteDeviceId)
      })
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected", mime: "", data: "", inventory: "" }
      }
      const result = await resultPromise
      return {
        ok: result.ok,
        detail: result.detail,
        mime: result.mime,
        data: result.data,
        inventory: result.inventory
      }
    },

    async snapshotQuery(remoteDeviceId, op: SyncSnapshotQueryOp, locale: string) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = { type: "snapshot_query", id, from: device.deviceId, op, locale }
      return sendSnapshotRequest(remoteDeviceId, command, DOM_STREAM_TIMEOUT_MS)
    },

    async snapshotOps(remoteDeviceId, op: SyncSnapshotOp, locale: string) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const command: SyncBusCommand = {
        type: "snapshot_ops",
        id,
        from: device.deviceId,
        idempotencyKey: newIdempotencyKey(),
        op,
        locale
      }
      const timeoutMs =
        op.kind === "scan"
          ? 400_000
          : senderReplyTimeoutMs("snapshot_ops", op.kind, SYNC_REMOTE_QUERY_TIMEOUT_MS)
      return sendSnapshotRequest(remoteDeviceId, command, timeoutMs)
    },

    async navControl(remoteDeviceId, tabId: number, op: SyncNavControlOp, options) {
      const device = await loadOrCreateDeviceIdentity()
      const id = bytesToBase64Url(randomBytes(8))
      const idempotencyKey = options?.idempotencyKey ?? navOpIdempotencyKey(op)
      const command: SyncBusCommand = {
        type: "nav_control",
        id,
        from: device.deviceId,
        tabId,
        op,
        ...(idempotencyKey !== undefined ? { idempotencyKey } : {})
      }
      const resultPromise = new Promise<SyncNavControlOutcome & { rttMs: number | null }>(
        (resolve) => {
          pending.set(id, { kind: "nav_control", resolve, at: Date.now() })
          armTimeout(id, senderReplyTimeoutMs("nav_control", op.kind, 15_000), remoteDeviceId)
        }
      )
      const sent = await peerHost.sendCommand(remoteDeviceId, command)
      if (!sent) {
        pending.delete(id)
        return { ok: false, detail: "not_connected", extra: null }
      }
      const result = await resultPromise
      return { ok: result.ok, detail: result.detail, extra: result.extra }
    },

    announceTabsChanged,

    getState(remoteDeviceId) {
      return states.get(remoteDeviceId) ?? mapPeerState(peerHost.getConnectionState(remoteDeviceId))
    },

    listStates() {
      return [...states.entries()]
        .filter(([deviceId]) => deviceId !== "pending-offer")
        .map(([deviceId, state]) => ({ deviceId, state }))
    },

    discardState(remoteDeviceId) {
      if (!states.has(remoteDeviceId)) {
        return
      }
      states.delete(remoteDeviceId)
      notifyStates()
    },

    subscribeStates(listener) {
      stateListeners.add(listener)
      return () => {
        stateListeners.delete(listener)
      }
    },

    subscribeTabsChanged(listener) {
      tabsChangedListeners.add(listener)
      return () => {
        tabsChangedListeners.delete(listener)
      }
    },

    async drainQueue() {
      const device = await loadOrCreateDeviceIdentity()
      const commands = await commandQueue.dequeueFor(device.deviceId)
      for (const command of commands) {
        // EN: Locally queued commands have no transport peer; their recorded sender stands in.
        await handleIncoming(command, command.from)
      }
      return commands.length
    },

    onCommand(handler) {
      return commandFanout.onCommand(handler)
    }
  }
}
