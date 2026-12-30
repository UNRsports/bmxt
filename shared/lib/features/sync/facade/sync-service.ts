import {
  loadOrCreateDeviceIdentity,
  setDeviceDisplayName
} from "../device/device-identity.ts"
import {
  buildInviteForLocalDevice,
  createFamilyMembership,
  loadFamilyMembership
} from "../device/family-membership"
import type { SyncConnectRole } from "../bus/connect-role.ts"
import {
  connectTarget,
  doorAnswer,
  doorHello,
  doorStart,
  inboundHandshake,
  peerGate,
  reachableCandidates,
  sessionTargets,
  stageFailureGuidance,
  vaultReaction
} from "../decide/sync-decide.ts"
import { clearReachableSyncPeersCache } from "../connect/reachable-peers-cache.ts"
import {
  clearSyncConnectPending,
  getSyncConnectPending,
  setSyncConnectPending
} from "../handshake/common/sync-connect-pending.ts"
import { isSyncMasterEnabled } from "../sync-master-gate.ts"
import { resetSyncLinkStatus } from "../link/sync-link-status.ts"
import {
  formatRtcHandshakeCode,
  parseRtcHandshakeCodeDetailed,
  RTC_HANDSHAKE_TTL_MS_CONNECT,
  type RtcHandshakePlain
} from "../handshake/common/rtc-handshake-codec.ts"
import { inboundEnvelopeReplayGuard } from "../crypto/envelope-replay-guard.ts"
import { createDefaultSyncStabilizers } from "./default-stabilizers"
import type { SyncStabilizers } from "../stabilizers"
import type {
  SyncBookmarksOp,
  SyncSnapshotOp,
  SyncSnapshotQueryOp,
  SyncNavControlOp,
  SyncRemoteSearchHit,
  SyncRemoteTabRow,
  SyncRosterMember,
  SyncSealedEnvelope,
  SyncStatusSnapshot,
  SyncTabsOp,
  TabsChangedReason,
  TabsChangedSignal
} from "../types"
import type { FamilySignalFirstCommand } from "../bus/family-signal-first.ts"
import type { SyncNavControlOutcome } from "../bus/nav-control-detail.ts"
import type { SyncNavControlSendOptions } from "../stabilizers/command-bus.ts"
import {
  sanitizeGroupColor,
  sanitizeGroupTitle,
  sanitizeRemoteOpenUrls
} from "../bus/remote-open-sanitize.ts"
import { assertPeerTunnelOwner, ensurePeerDocument } from "../peer/ensure-peer-document"
import { mayOwnPeerTunnels } from "../../prompt-link/prompt-realm.ts"
import { installLocalInventoryAnnounce } from "../bus/local-inventory-announce.ts"
import { installAutoMesh, requestFamilyRemesh } from "../mesh/auto-mesh.ts"
import { installPeerCompat, reannouncePeerCompat } from "../compat/install-peer-compat.ts"
import { evaluateCompat } from "../compat/evaluate-compat.ts"
import { compatVerdictToLogTokens } from "../compat/format-compat-lines.ts"
import { rememberPeerCompat } from "../compat/peer-compat-store.ts"
import { rememberLocalhostCliDeviceId } from "../localhost-cli-peer.ts"
import {
  compatAdvertFromDoorHello,
  unsealDoorHello
} from "../handshake/localhost/door-hello.ts"
import { loadLocalRoster, upsertLocalRosterMember } from "../adapters/local-roster-store"
import {
  clearSyncLinkConnecting,
  ensureSyncLinkBridge,
  markSyncLinkConnecting,
  refreshSyncLinkStatusFromBus,
  waitForSyncLinkConnected
} from "../link/sync-link-bridge.ts"
import { doorFetch } from "../handshake/localhost/door-fetch.ts"
import { createSingleFlight } from "../handshake/localhost/single-flight.ts"
import { DISCONNECTED_GRACE_MS } from "../wire/wire.gen.ts"
import {
  loadPeerGrants,
  loadVaultStatus,
  peerGrantKindsToken,
  securityGuidanceToken,
  stagePendingJoin,
  subscribeVaultChanges,
  vaultGuidanceToken,
  vaultStatusGuidanceCode,
  type StageJoinResult
} from "../../security/index.ts"

export type SyncConnectSession = {
  kind: "handshake"
  peerDeviceId: string
  peerDisplayName: string
  role: SyncConnectRole
  outboundCode: string | null
  awaitingInbound: boolean
}

export type SyncConnectResult = {
  ok: boolean
  lines: string[]
  alreadyConnected?: boolean
  session?: SyncConnectSession
}

export type SyncService = {
  status(): Promise<SyncStatusSnapshot>
  /**
   * EN: Empty → issue a `bmxt-inv2.` invite; otherwise stage the invite until the password is
   *     entered in the vault panel (`pendingPassword`).
   */
  pair(rawInvite: string): Promise<{ ok: boolean; lines: string[]; pendingPassword?: boolean }>
  members(): Promise<{ ok: boolean; lines: string[] }>
  /** EN: Create offer code for the other browser to paste. */
  offer(): Promise<{ ok: boolean; lines: string[] }>
  /** EN: Accept offer code; return answer code to paste back. */
  answer(offerCode: string): Promise<{ ok: boolean; lines: string[] }>
  /** EN: Accept answer code on the offerer side; DataChannel should connect. */
  accept(answerCode: string): Promise<{ ok: boolean; lines: string[] }>
  /** EN: Reconnect to a roster member without -setup wizard. */
  connect(deviceId: string): Promise<SyncConnectResult>
  openRemote(
    deviceId: string,
    urls: string[],
    groupTitle: string | null,
    windowId?: number | null,
    groupColor?: string | null
  ): Promise<{ ok: boolean; lines: string[]; openedUrls: string[] }>
  listRemoteTabs(
    deviceId: string,
    showUrl: boolean
  ): Promise<{ ok: boolean; detail: string | null; rows: SyncRemoteTabRow[] }>
  searchRemote(
    deviceId: string,
    dispatchLine: string
  ): Promise<{ ok: boolean; detail: string | null; hits: SyncRemoteSearchHit[] }>
  tabsOps(
    deviceId: string,
    op: SyncTabsOp
  ): Promise<{ ok: boolean; detail: string | null }>
  /**
   * EN: Send bookmarks_import to a remote device (creates bookmarks there).
   * JA: リモートデバイスへ bookmarks_import を送信してブックマークを作成させる。
   */
  importBookmarks(
    deviceId: string,
    parentId: string | null,
    items: Array<{ url: string; title: string }>
  ): Promise<{ ok: boolean; lines: string[]; created: number }>
  bookmarksOps(
    deviceId: string,
    op: SyncBookmarksOp
  ): Promise<{ ok: boolean; detail: string | null }>
  snapshotQuery(
    deviceId: string,
    op: SyncSnapshotQueryOp,
    locale: string
  ): Promise<{ ok: boolean; detail: string | null; text: string }>
  snapshotOps(
    deviceId: string,
    op: SyncSnapshotOp,
    locale: string
  ): Promise<{ ok: boolean; detail: string | null; text: string }>
  navControl(
    deviceId: string,
    tabId: number,
    op: SyncNavControlOp,
    options?: SyncNavControlSendOptions
  ): Promise<SyncNavControlOutcome>
  /**
   * EN: Peer DOM inventory (`dom -list --device --tab` [+ `--scroll-scan`]).
   * JA: peer の DOM 一覧（`dom -list --device --tab`［+ `--scroll-scan`]）。
   */
  domList(
    deviceId: string,
    req: {
      tabId: number
      scope: string
      flavor: string
      showTag: boolean
      pattern: string
      scrollScan?: boolean
      scrollStepVh?: number | null
      scrollMax?: number | null
      scrollStable?: number | null
      paths?: boolean
    }
  ): Promise<{ ok: boolean; detail: string | null; lines: string[] }>
  tabCapture(
    deviceId: string,
    req: {
      tabId: number
      quality: number
    }
  ): Promise<{
    ok: boolean
    detail: string | null
    mime: string
    data: string
    inventory: string
  }>
  ping(deviceId: string): Promise<{ ok: boolean; lines: string[] }>
  /**
   * EN: Roster/discovery peers that currently have a DataChannel and answer ping.
   * JA: いま DataChannel 接続中で ping 応答がある名簿／発見ピア。
   */
  listReachablePeers(): Promise<
    Array<{ deviceId: string; displayName: string; rttMs: number | null }>
  >
  /** EN: Re-sync bus states from bound RTC sessions; return connected peer ids. */
  listConnectedPeerDeviceIds(): Promise<string[]>
  /**
   * EN: Broadcast tabs_changed to connected Family peers (and self subscribers).
   * JA: 接続中 Family へ tabs_changed を广播（自端末の購読者も含む）。
   * @param first First-command selection code (default `"tab"`).
   */
  announceTabsChanged(
    reason: TabsChangedReason,
    first?: FamilySignalFirstCommand
  ): Promise<void>
  /** EN: Subscribe to Family / local tabs_changed signals for open picker refresh. */
  subscribeTabsChanged(listener: (signal: TabsChangedSignal) => void): () => void
  setDisplayName(name: string): Promise<{ ok: boolean; lines: string[] }>
  /**
   * EN: Auto-connect via CLI localhost listener (Family-authenticated). No-op when listener down / already linked.
   * JA: CLI localhost 待ち受けでの自動接続（Family 認証付き）。待ち受け停止・接続済みなら no-op。
   */
  tryLocalhostDoor(): Promise<{ ok: boolean; lines: string[]; skipped?: boolean }>
  /**
   * EN: Tear down all live peer sessions (e.g. `setting -set sync off`). Keeps the prompt / service alive.
   * JA: 全 peer セッションを明示切断（例: `setting -set sync off`）。プロンプト／サービス自体は残す。
   */
  disconnectAllPeers(): Promise<{ closed: number }>
}

function line(text: string): string {
  return text
}

/**
 * EN: Inbound handshake code → plain. The host unseals (v2) and consults the replay guard; Rust
 *     decides whether the code is acceptable for `expectedRole` and picks the refusal line.
 * JA: 受信ハンドシェイクコードから plain を得る。復号（v2）と再送の確認はホスト、受け入れの可否と
 *     断りの行は Rust が決める。
 */
async function openInboundHandshake(args: {
  code: string
  expectedRole: "offer" | "answer"
  seedB64: string
  familyId: string
  selfDeviceId: string
  usePriorName: boolean
}): Promise<
  { ok: true; plain: RtcHandshakePlain; peerDisplayName: string } | { ok: false; errorLine: string }
> {
  const result = await parseRtcHandshakeCodeDetailed(args.code, args.seedB64)
  const plain = result.ok ? result.parsed.plain : null
  const replayed = result.ok
    ? !inboundEnvelopeReplayGuard.checkAndRemember(result.parsed.envelope)
    : false
  const prior = args.usePriorName ? getSyncConnectPending() : null
  const verdict = await inboundHandshake({
    expectedRole: args.expectedRole,
    openFailure: result.ok === false ? result.reason : null,
    replayed,
    plain:
      plain === null
        ? null
        : {
            role: plain.role,
            familyId: plain.familyId,
            toDeviceId: plain.toDeviceId ?? null,
            fromDeviceId: plain.fromDeviceId,
            fromDisplayName: plain.fromDisplayName
          },
    familyId: args.familyId,
    selfDeviceId: args.selfDeviceId,
    prior:
      prior === null
        ? null
        : { peerDeviceId: prior.peerDeviceId, peerDisplayName: prior.peerDisplayName }
  })
  if (verdict.ok === false) {
    return { ok: false, errorLine: line(verdict.line) }
  }
  if (plain === null) {
    throw new Error("sync_decide inbound_handshake: accepted a code that did not open")
  }
  return { ok: true, plain, peerDisplayName: verdict.peerDisplayName }
}

async function stageFailureLine(failure: Extract<StageJoinResult, { ok: false }>): Promise<string> {
  return vaultGuidanceToken(await stageFailureGuidance(failure.error))
}

export function createSyncService(stabilizers: SyncStabilizers = createDefaultSyncStabilizers()): SyncService {
  const s = stabilizers
  syncServiceHolder().stabilizers = s
  ensureSyncLinkBridge({
    commandBus: s.commandBus,
    peerHost: s.peerHost,
    discovery: s.discovery
  })
  installAutoMesh({
    peerHost: s.peerHost,
    commandBus: s.commandBus,
    discovery: s.discovery
  })
  installLocalInventoryAnnounce({
    commandBus: s.commandBus
  })
  installPeerCompat({
    peerHost: s.peerHost,
    commandBus: s.commandBus
  })

  async function ensureFamily(): Promise<void> {
    const existing = await loadFamilyMembership()
    if (existing === null) {
      await createFamilyMembership()
    }
  }

  async function requireFamily() {
    await ensureFamily()
    const membership = await loadFamilyMembership()
    const device = await loadOrCreateDeviceIdentity()
    if (membership === null) {
      return null
    }
    return { membership, device }
  }

  /**
   * EN: Why no Family is available: vault guidance (legacy / none / locked / newer) or no Family yet.
   * JA: Family が使えない理由。金庫の案内（旧データ · 未設定 · ロック中 · 新しい世代）か Family 未作成。
   */
  async function familyBlockedLines(): Promise<string[]> {
    const code = vaultStatusGuidanceCode(await loadVaultStatus())
    if (code !== null) {
      return [vaultGuidanceToken(code)]
    }
    return [line("sync.pair.noFamily")]
  }

  async function refreshConnectionStates(selfDeviceId: string): Promise<void> {
    await ensurePeerDocument()
    await s.peerHost.ensureReady()
    s.commandBus.discardState("pending-offer")
    const targets = await currentSessionTargets(selfDeviceId)
    await Promise.all(targets.refresh.map((remoteId) => s.commandBus.connect(remoteId)))
  }

  async function currentSessionTargets(selfDeviceId: string) {
    return sessionTargets({
      selfDeviceId,
      bound: s.peerHost.listBoundRemoteDeviceIds(),
      rows: s.commandBus.listStates()
    })
  }

  /**
   * EN: Bring the bus link to `deviceId` up and ask Rust whether a remote op may run.
   * JA: `deviceId` へのバス接続を上げ、リモート操作を実行してよいかを Rust に聞く。
   */
  async function connectGate(
    deviceId: string
  ): Promise<
    | { ready: true; wait: false; state: string }
    | { ready: false; wait: boolean; detail: string; state: string }
  > {
    await ensurePeerDocument()
    await s.peerHost.ensureReady()
    const state = await s.commandBus.connect(deviceId)
    const gate = await peerGate(state)
    if (gate.ready === false) {
      return { ready: false, wait: gate.wait, detail: gate.detail, state }
    }
    return { ready: true, wait: false, state }
  }

  /**
   * EN: Wait while Rust says the peer is still coming up (`wait`). Stop when it is ready or not waiting.
   * JA: Rust がまだ立ち上がり中（`wait`）と言うあいだ待つ。接続済みか、待たなくてよい状態で止める。
   */
  async function waitForDoorPeerReady(deviceId: string, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    while (Date.now() < deadline) {
      const gate = await connectGate(deviceId)
      if (gate.ready) {
        return true
      }
      if (gate.wait === false) {
        return false
      }
      await new Promise<void>((resolve) => {
        setTimeout(resolve, 100)
      })
    }
    const gate = await connectGate(deviceId)
    return gate.ready
  }

  const api: SyncService = {
    async status() {
      await ensureFamily()
      const device = await loadOrCreateDeviceIdentity()
      const family = await loadFamilyMembership()
      let members: SyncRosterMember[] = []
      const roster = await loadLocalRoster()
      if (roster) {
        members = roster.members
      }
      const invite = await buildInviteForLocalDevice()
      const vaultCode = vaultStatusGuidanceCode(await loadVaultStatus())
      await s.commandBus.drainQueue()
      await refreshConnectionStates(device.deviceId)
      return {
        device,
        family,
        members,
        connections: s.commandBus.listStates(),
        invite,
        vaultGuidance: vaultCode === null ? null : vaultGuidanceToken(vaultCode)
      }
    },

    async pair(rawInvite: string) {
      await ensureFamily()
      const trimmed = rawInvite.trim()
      if (trimmed.length === 0) {
        const token = await buildInviteForLocalDevice()
        if (token === null) {
          return { ok: false, lines: await familyBlockedLines() }
        }
        setSyncConnectPending({
          kind: "invite",
          peerDeviceId: "*",
          peerDisplayName: "Family",
          role: null,
          outboundCode: token,
          awaitingInbound: false
        })
        return {
          ok: true,
          lines: [line("sync.pair.created"), line("sync.pair.useCopy")]
        }
      }
      const staged = await stagePendingJoin(trimmed)
      if (staged.ok === false) {
        return { ok: false, lines: [await stageFailureLine(staged)] }
      }
      return {
        ok: true,
        pendingPassword: true,
        lines: [vaultGuidanceToken("passwordNeeded")]
      }
    },

    async members() {
      await ensureFamily()
      const roster = await loadLocalRoster()
      const known = await s.discovery.listKnown()
      const lines = [line("sync.members.header")]
      const grants = await loadPeerGrants()
      if (roster) {
        for (const m of roster.members) {
          const granted = peerGrantKindsToken(grants[m.deviceId])
          lines.push(
            line(
              `sync.members.row:${m.displayName}|${m.deviceId}|${m.browser}|${m.updatedAt}|${granted}`
            )
          )
        }
      }
      for (const d of known) {
        if (roster?.members.some((m) => m.deviceId === d.deviceId)) {
          continue
        }
        lines.push(line(`sync.members.discovered:${d.displayName}|${d.deviceId}|${d.source}`))
      }
      if (lines.length === 1) {
        lines.push(line("sync.members.empty"))
      }
      return { ok: true, lines }
    },

    async offer() {
      const ctx = await requireFamily()
      if (ctx === null) {
        return { ok: false, lines: await familyBlockedLines() }
      }
      await ensurePeerDocument()
      await s.peerHost.ensureReady()
      const bundle = await s.peerHost.createOfferHandshake()
      const plain: RtcHandshakePlain = {
        v: 1,
        role: "offer",
        sessionId: bundle.sessionId,
        fromDeviceId: ctx.device.deviceId,
        fromDisplayName: ctx.device.displayName,
        familyId: ctx.membership.familyId,
        sdp: bundle.sdp,
        ice: bundle.ice
      }
      const code = await formatRtcHandshakeCode({
        familyId: ctx.membership.familyId,
        seedB64: ctx.membership.seedB64,
        fromDeviceId: ctx.device.deviceId,
        plain
      })
      if (code === null) {
        return { ok: false, lines: [line("sync.rtc.encodeFailed")] }
      }
      setSyncConnectPending({
        kind: "handshake",
        peerDeviceId: "*",
        peerDisplayName: "peer",
        role: "offer",
        outboundCode: code,
        awaitingInbound: true
      })
      return {
        ok: true,
        lines: [line("sync.rtc.offerCreated"), line("sync.connect.copyThenWaitAnswer")]
      }
    },

    async answer(offerCode: string) {
      const ctx = await requireFamily()
      if (ctx === null) {
        return { ok: false, lines: await familyBlockedLines() }
      }
      const opened = await openInboundHandshake({
        code: offerCode,
        expectedRole: "offer",
        seedB64: ctx.membership.seedB64,
        familyId: ctx.membership.familyId,
        selfDeviceId: ctx.device.deviceId,
        usePriorName: true
      })
      if (opened.ok === false) {
        return { ok: false, lines: [opened.errorLine] }
      }
      const plain = opened.plain
      await ensurePeerDocument()
      await s.peerHost.ensureReady()
      let accepted: { sessionId: string; sdp: string; ice: string[]; remoteDeviceId: string }
      try {
        accepted = await s.peerHost.acceptOfferHandshake(plain)
      } catch {
        return { ok: false, lines: [line("sync.rtc.acceptFailed")] }
      }
      s.commandBus.discardState("pending-offer")
      await s.commandBus.connect(accepted.remoteDeviceId)
      await s.discovery.rememberManual({
        deviceId: plain.fromDeviceId,
        displayName: plain.fromDisplayName,
        familyId: plain.familyId,
        endpointHint: null,
        discoveredAt: new Date().toISOString(),
        source: "manual"
      })
      await upsertLocalRosterMember({
        deviceId: plain.fromDeviceId,
        displayName: plain.fromDisplayName,
        browser: "unknown",
        familyId: plain.familyId,
        updatedAt: new Date().toISOString(),
        endpointHint: null
      })
      const answerPlain: RtcHandshakePlain = {
        v: 1,
        role: "answer",
        sessionId: accepted.sessionId,
        fromDeviceId: ctx.device.deviceId,
        fromDisplayName: ctx.device.displayName,
        familyId: ctx.membership.familyId,
        toDeviceId: plain.fromDeviceId,
        sdp: accepted.sdp,
        ice: accepted.ice
      }
      const code = await formatRtcHandshakeCode({
        familyId: ctx.membership.familyId,
        seedB64: ctx.membership.seedB64,
        fromDeviceId: ctx.device.deviceId,
        toDeviceId: plain.fromDeviceId,
        ttlMs: RTC_HANDSHAKE_TTL_MS_CONNECT,
        plain: answerPlain
      })
      if (code === null) {
        return { ok: false, lines: [line("sync.rtc.encodeFailed")] }
      }
      setSyncConnectPending({
        kind: "handshake",
        peerDeviceId: plain.fromDeviceId,
        peerDisplayName: opened.peerDisplayName,
        role: "answer",
        outboundCode: code,
        awaitingInbound: false
      })
      // EN: Answer side waits for the offerer to apply the answer — tunnel comes up next.
      markSyncLinkConnecting(plain.fromDisplayName)
      void waitForSyncLinkConnected(plain.fromDeviceId).then((ok) => {
        if (!ok) {
          clearSyncLinkConnecting()
        }
      })
      return {
        ok: true,
        lines: [
          line("sync.rtc.answerCreated"),
          line(`sync.rtc.peer:${plain.fromDisplayName}`),
          line("sync.connect.copyThenWaitPeerAccept")
        ]
      }
    },

    async accept(answerCode: string) {
      const ctx = await requireFamily()
      if (ctx === null) {
        return { ok: false, lines: await familyBlockedLines() }
      }
      const opened = await openInboundHandshake({
        code: answerCode,
        expectedRole: "answer",
        seedB64: ctx.membership.seedB64,
        familyId: ctx.membership.familyId,
        selfDeviceId: ctx.device.deviceId,
        usePriorName: false
      })
      if (opened.ok === false) {
        return { ok: false, lines: [opened.errorLine] }
      }
      const plain = opened.plain
      await ensurePeerDocument()
      await s.peerHost.ensureReady()
      markSyncLinkConnecting(plain.fromDisplayName)
      let remoteDeviceId: string
      try {
        remoteDeviceId = await s.peerHost.applyAnswerHandshake(plain)
      } catch {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.rtc.acceptFailed")] }
      }
      s.commandBus.discardState("pending-offer")
      await s.commandBus.connect(remoteDeviceId)
      await s.discovery.rememberManual({
        deviceId: plain.fromDeviceId,
        displayName: plain.fromDisplayName,
        familyId: plain.familyId,
        endpointHint: null,
        discoveredAt: new Date().toISOString(),
        source: "manual"
      })
      await upsertLocalRosterMember({
        deviceId: plain.fromDeviceId,
        displayName: plain.fromDisplayName,
        browser: "unknown",
        familyId: plain.familyId,
        updatedAt: new Date().toISOString(),
        endpointHint: null
      })
      const linked = await waitForSyncLinkConnected(remoteDeviceId)
      if (!linked) {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.rtc.acceptFailed")] }
      }
      // EN: Handshake success is enough to finish setup. Ping may fail briefly
      // right after the DataChannel opens; treat it as diagnostics only.
      const ping = await s.commandBus.ping(remoteDeviceId)
      const lines = [
        line(`sync.rtc.connected:${plain.fromDisplayName}`),
        line(`sync.connect.ping:ok=${ping.ok};rtt=${ping.rttMs ?? "n/a"}`)
      ]
      if (ping.ok === false) {
        lines.push(line("sync.rtc.pingDeferred"))
      }
      clearSyncConnectPending()
      clearReachableSyncPeersCache()
      await refreshSyncLinkStatusFromBus()
      return { ok: true, lines }
    },

    async connect(deviceId: string): Promise<SyncConnectResult> {
      const ctx = await requireFamily()
      if (ctx === null) {
        return { ok: false, lines: await familyBlockedLines() }
      }
      const roster = await loadLocalRoster()
      const target = await connectTarget({
        selfDeviceId: ctx.device.deviceId,
        target: deviceId,
        roster: roster?.members ?? [],
        known: await s.discovery.listKnown()
      })
      if (target.kind === "refuse") {
        return { ok: false, lines: [line(target.line)] }
      }
      const trimmed = target.deviceId
      const peerDisplayName = target.displayName

      const gate = await connectGate(trimmed)
      if (gate.ready) {
        clearSyncConnectPending()
        await refreshSyncLinkStatusFromBus()
        const ping = await s.commandBus.ping(trimmed)
        return {
          ok: ping.ok,
          alreadyConnected: true,
          lines: [
            line(`sync.rtc.connected:${peerDisplayName}`),
            line(`sync.connect.ping:ok=${ping.ok};rtt=${ping.rttMs ?? "n/a"}`)
          ]
        }
      }

      // EN: Explicit reconnect — drop only this peer's prior (failed/zombie) session.
      // JA: 明示的再接続。この peer の旧（失敗／ゾンビ）セッションだけ落とす。
      await s.peerHost.closeSession(trimmed)

      if (target.role === "answer") {
        const session: SyncConnectSession = {
          kind: "handshake",
          peerDeviceId: trimmed,
          peerDisplayName,
          role: "answer",
          outboundCode: null,
          awaitingInbound: true
        }
        setSyncConnectPending(session)
        return {
          ok: true,
          session,
          lines: [
            line(`sync.connect.role:answer`),
            line(`sync.connect.peer:${peerDisplayName}|${trimmed}`),
            line("sync.connect.waitOffer")
          ]
        }
      }

      const bundle = await s.peerHost.createOfferHandshake()
      const plain: RtcHandshakePlain = {
        v: 1,
        role: "offer",
        sessionId: bundle.sessionId,
        fromDeviceId: ctx.device.deviceId,
        fromDisplayName: ctx.device.displayName,
        familyId: ctx.membership.familyId,
        toDeviceId: trimmed,
        sdp: bundle.sdp,
        ice: bundle.ice
      }
      const code = await formatRtcHandshakeCode({
        familyId: ctx.membership.familyId,
        seedB64: ctx.membership.seedB64,
        fromDeviceId: ctx.device.deviceId,
        toDeviceId: trimmed,
        ttlMs: RTC_HANDSHAKE_TTL_MS_CONNECT,
        plain
      })
      if (code === null) {
        return { ok: false, lines: [line("sync.rtc.encodeFailed")] }
      }
      const session: SyncConnectSession = {
        kind: "handshake",
        peerDeviceId: trimmed,
        peerDisplayName,
        role: "offer",
        outboundCode: code,
        awaitingInbound: true
      }
      setSyncConnectPending(session)
      return {
        ok: true,
        session,
        lines: [
          line(`sync.connect.role:offer`),
          line(`sync.connect.peer:${peerDisplayName}|${trimmed}`),
          line("sync.rtc.offerCreated"),
          line("sync.connect.copyThenWaitAnswer")
        ]
      }
    },

    async openRemote(
      deviceId: string,
      urls: string[],
      groupTitle: string | null,
      windowId: number | null = null,
      groupColor: string | null = null
    ) {
      const safeUrls = sanitizeRemoteOpenUrls(urls)
      if (safeUrls.length === 0) {
        return { ok: false, lines: [line("sync.open.noUrls")], openedUrls: [] }
      }
      const title = sanitizeGroupTitle(groupTitle)
      const color = sanitizeGroupColor(groupColor)
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return {
          ok: false,
          lines: [line("sync.open.notConnected"), line(`sync.connect.state:${gate.state}`)],
          openedUrls: []
        }
      }
      const result = await s.commandBus.openTabs(deviceId, safeUrls, title, windowId, color)
      const openLines = [line(`sync.open.done:ok=${result.ok};detail=${result.detail ?? ""}`)]
      const openGuidance = securityGuidanceToken(deviceId, result.detail)
      if (openGuidance !== null) {
        openLines.push(line(openGuidance))
      }
      return {
        ok: result.ok,
        lines: openLines,
        openedUrls: result.openedUrls
      }
    },

    async listRemoteTabs(deviceId: string, showUrl: boolean) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail, rows: [] }
      }
      return s.commandBus.listTabs(deviceId, showUrl)
    },

    async searchRemote(deviceId: string, dispatchLine: string) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail, hits: [] }
      }
      return s.commandBus.searchQuery(deviceId, dispatchLine)
    },

    async tabsOps(deviceId: string, op: SyncTabsOp) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail }
      }
      return s.commandBus.tabsOps(deviceId, op)
    },

    async importBookmarks(
      deviceId: string,
      parentId: string | null,
      items: Array<{ url: string; title: string }>
    ) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return {
          ok: false,
          lines: [line("sync.open.notConnected"), line(`sync.connect.state:${gate.state}`)],
          created: 0
        }
      }
      const result = await s.commandBus.importBookmarks(deviceId, parentId, items)
      const importLines = [
        line(`sync.bookmarksImport.done:ok=${result.ok};created=${result.created};detail=${result.detail ?? ""}`)
      ]
      const importGuidance = securityGuidanceToken(deviceId, result.detail)
      if (importGuidance !== null) {
        importLines.push(line(importGuidance))
      }
      return {
        ok: result.ok,
        lines: importLines,
        created: result.created
      }
    },

    async bookmarksOps(deviceId: string, op: SyncBookmarksOp) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail }
      }
      return s.commandBus.bookmarksOps(deviceId, op)
    },

    async snapshotQuery(deviceId: string, op: SyncSnapshotQueryOp, locale: string) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail, text: "" }
      }
      return s.commandBus.snapshotQuery(deviceId, op, locale)
    },

    async snapshotOps(deviceId: string, op: SyncSnapshotOp, locale: string) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail, text: "" }
      }
      return s.commandBus.snapshotOps(deviceId, op, locale)
    },

    async navControl(deviceId: string, tabId: number, op: SyncNavControlOp, options) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail, extra: null }
      }
      return s.commandBus.navControl(deviceId, tabId, op, options)
    },

    async domList(deviceId, req) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return { ok: false, detail: gate.detail, lines: [] }
      }
      return s.commandBus.domList(deviceId, req)
    },

    async tabCapture(deviceId, req) {
      const gate = await connectGate(deviceId)
      if (gate.ready === false) {
        return {
          ok: false,
          detail: gate.detail,
          mime: "",
          data: "",
          inventory: ""
        }
      }
      return s.commandBus.tabCapture(deviceId, req)
    },

    async ping(deviceId: string) {
      await ensurePeerDocument()
      await s.peerHost.ensureReady()
      const state = await s.commandBus.connect(deviceId)
      const ping = await s.commandBus.ping(deviceId)
      if (ping.ok) {
        clearReachableSyncPeersCache()
      }
      return {
        ok: ping.ok,
        lines: [
          line(`sync.connect.state:${state}`),
          line(`sync.connect.ping:ok=${ping.ok};rtt=${ping.rttMs ?? "n/a"}`)
        ]
      }
    },

    async listConnectedPeerDeviceIds() {
      const device = await loadOrCreateDeviceIdentity()
      await refreshConnectionStates(device.deviceId)
      return (await currentSessionTargets(device.deviceId)).connected
    },

    async listReachablePeers() {
      const family = await loadFamilyMembership()
      if (family === null) {
        return []
      }
      const device = await loadOrCreateDeviceIdentity()
      await refreshConnectionStates(device.deviceId)
      const roster = await loadLocalRoster()
      const candidates = await reachableCandidates({
        selfDeviceId: device.deviceId,
        roster: roster?.members ?? [],
        known: await s.discovery.listKnown(),
        bound: s.peerHost.listBoundRemoteDeviceIds()
      })

      type ReachablePeerRow = { deviceId: string; displayName: string; rttMs: number | null }
      // EN: Ping in parallel — one silent peer must not hold the others for its full timeout.
      const probes = candidates.map(async ({ deviceId, displayName }): Promise<ReachablePeerRow | null> => {
        const gate = await peerGate(await s.commandBus.connect(deviceId))
        if (gate.ready === false) {
          return null
        }
        const ping = await s.commandBus.ping(deviceId)
        if (ping.ok === false) {
          return null
        }
        return { deviceId, displayName, rttMs: ping.rttMs }
      })
      const reachable: ReachablePeerRow[] = []
      for (const row of await Promise.all(probes)) {
        if (row !== null) {
          reachable.push(row)
        }
      }
      return reachable
    },

    async announceTabsChanged(reason: TabsChangedReason, first?: FamilySignalFirstCommand) {
      await s.commandBus.announceTabsChanged(reason, first)
    },

    subscribeTabsChanged(listener) {
      return s.commandBus.subscribeTabsChanged(listener)
    },

    async disconnectAllPeers(): Promise<{ closed: number }> {
      clearSyncConnectPending()
      clearSyncLinkConnecting()
      const localId = (await loadOrCreateDeviceIdentity()).deviceId
      const targets = await currentSessionTargets(localId)
      let closed = 0
      for (const remoteId of targets.disconnect) {
        try {
          await s.commandBus.disconnect(remoteId)
          closed += 1
        } catch {
          try {
            await s.peerHost.closeSession(remoteId)
            closed += 1
          } catch {
            /* EN: Best-effort teardown. */
          }
        }
      }
      // EN: Catch any leftover bound sessions the bus map did not list.
      for (const remoteId of (await currentSessionTargets(localId)).sweep) {
        try {
          await s.peerHost.closeSession(remoteId)
        } catch {
          /* EN: Best-effort. */
        }
      }
      clearReachableSyncPeersCache()
      resetSyncLinkStatus()
      await refreshSyncLinkStatusFromBus()
      return { closed }
    },

    async tryLocalhostDoor(): Promise<{ ok: boolean; lines: string[]; skipped?: boolean }> {
      assertPeerTunnelOwner()
      const membership = await loadFamilyMembership()
      const start = await doorStart({
        syncEnabled: isSyncMasterEnabled(),
        hasFamily: membership !== null
      })
      if (start.kind === "refuse") {
        return { ok: false, skipped: true, lines: [line(start.line)] }
      }
      if (membership === null) {
        throw new Error("sync_decide door_start: allowed without a Family")
      }
      const device = await loadOrCreateDeviceIdentity()
      let helloRes: Response
      try {
        helloRes = await doorFetch("/v1/hello", { method: "GET" })
      } catch {
        return { ok: false, skipped: true, lines: [line("sync.door.unreachable")] }
      }
      if (helloRes.ok === false) {
        return { ok: false, skipped: true, lines: [line("sync.door.unreachable")] }
      }
      let helloJson: { envelope?: SyncSealedEnvelope }
      try {
        helloJson = (await helloRes.json()) as { envelope?: SyncSealedEnvelope }
      } catch {
        return { ok: false, skipped: true, lines: [line("sync.door.badHello")] }
      }
      const envelope = helloJson.envelope
      const looked = await doorHello({
        envelopePresent: envelope !== undefined,
        envelopeVersion: envelope === undefined ? null : (envelope as { version?: unknown }).version,
        opened: null,
        selfDeviceId: device.deviceId
      })
      if (looked.kind === "refuse") {
        return { ok: false, skipped: true, lines: [line(looked.line)] }
      }
      const hello =
        envelope === undefined
          ? null
          : await unsealDoorHello(envelope, membership.seedB64, membership.familyId)
      const verdict = await doorHello({
        envelopePresent: envelope !== undefined,
        envelopeVersion: envelope === undefined ? null : (envelope as { version?: unknown }).version,
        opened: hello === null ? { ok: false } : { ok: true, deviceId: hello.deviceId },
        selfDeviceId: device.deviceId
      })
      if (verdict.kind === "refuse") {
        return { ok: false, skipped: true, lines: [line(verdict.line)] }
      }
      if (verdict.kind === "unseal" || hello === null) {
        throw new Error("sync_decide door_hello: no verdict after unseal")
      }
      const doorAdvert = compatAdvertFromDoorHello(hello)
      rememberPeerCompat(hello.deviceId, doorAdvert)
      rememberLocalhostCliDeviceId(hello.deviceId)
      const doorCompatTokens = compatVerdictToLogTokens(
        evaluateCompat(doorAdvert),
        hello.displayName
      )
      const doorGate = await connectGate(hello.deviceId)
      if (doorGate.ready) {
        // EN: Door already up — still remesh so browser↔browser edges recover after CLI restart.
        // JA: door 済みでも remesh。CLI 再起動後のブラウザ同士辺を復旧する。
        requestFamilyRemesh("door-already")
        return {
          ok: true,
          skipped: true,
          lines: [
            line(`sync.door.already:${hello.displayName}`),
            ...doorCompatTokens.map(line)
          ]
        }
      }
      if (doorGate.ready === false && doorGate.wait) {
        const recovered = await waitForDoorPeerReady(hello.deviceId, DISCONNECTED_GRACE_MS)
        if (recovered) {
          requestFamilyRemesh("door-already")
          return {
            ok: true,
            skipped: true,
            lines: [
              line(`sync.door.already:${hello.displayName}`),
              ...doorCompatTokens.map(line)
            ]
          }
        }
      }
      await s.peerHost.closeSession(hello.deviceId)
      markSyncLinkConnecting(hello.displayName)
      let offerCode: string
      try {
        const bundle = await s.peerHost.createOfferHandshake()
        const plain: RtcHandshakePlain = {
          v: 1,
          role: "offer",
          sessionId: bundle.sessionId,
          fromDeviceId: device.deviceId,
          fromDisplayName: device.displayName,
          familyId: membership.familyId,
          toDeviceId: hello.deviceId,
          sdp: bundle.sdp,
          ice: bundle.ice
        }
        const code = await formatRtcHandshakeCode({
          familyId: membership.familyId,
          seedB64: membership.seedB64,
          fromDeviceId: device.deviceId,
          toDeviceId: hello.deviceId,
          ttlMs: RTC_HANDSHAKE_TTL_MS_CONNECT,
          plain
        })
        if (code === null) {
          clearSyncLinkConnecting()
          return { ok: false, lines: [line("sync.rtc.encodeFailed")] }
        }
        offerCode = code
      } catch {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.door.offerFailed")] }
      }
      let answerRes: Response
      try {
        answerRes = await doorFetch("/v1/handshake/offer", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ sealedOffer: offerCode })
        })
      } catch {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.door.unreachable")] }
      }
      const answerStatus = await doorAnswer(answerRes.status)
      if (answerStatus === "ignored") {
        clearSyncLinkConnecting()
        return { ok: false, skipped: true, lines: [line("sync.door.ignored")] }
      }
      if (answerStatus === "failed") {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.door.handshakeFailed")] }
      }
      let answerJson: { sealedAnswer?: string }
      try {
        answerJson = (await answerRes.json()) as { sealedAnswer?: string }
      } catch {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.door.handshakeFailed")] }
      }
      const sealedAnswer = answerJson.sealedAnswer?.trim() ?? ""
      if (sealedAnswer.length === 0) {
        clearSyncLinkConnecting()
        return { ok: false, lines: [line("sync.door.handshakeFailed")] }
      }
      const accepted = await api.accept(sealedAnswer)
      if (accepted.ok === false) {
        clearSyncLinkConnecting()
        return accepted
      }
      requestFamilyRemesh("door-connected")
      return {
        ok: true,
        lines: [
          line(`sync.door.connected:${hello.displayName}`),
          ...doorCompatTokens.map(line),
          ...accepted.lines
        ]
      }
    },

    async setDisplayName(name: string) {
      const next = await setDeviceDisplayName(name)
      if (next === null) {
        return { ok: false, lines: [line("sync.name.invalid")] }
      }
      // EN: Connected peers record the new name from peer_announce right away.
      await reannouncePeerCompat()
      return { ok: true, lines: [line(`sync.name.ok:${next.displayName}`)] }
    }
  }
  // EN: The retry loop, vault reaction and CLI clients may call at the same moment.
  // JA: 再試行ループ · 金庫の反応 · CLI クライアントが同時に呼ぶことがある。
  const door = createSingleFlight(() => api.tryLocalhostDoor())
  const service: SyncService = { ...api, tryLocalhostDoor: door.run }
  if (mayOwnPeerTunnels()) {
    installVaultReaction(service, door.runFresh)
  }
  return service
}

/**
 * EN: Lock → tear down peer sessions (no Family key while locked). Unlock / join → reconnect now
 *     instead of waiting for the door retry interval.
 * JA: ロック → peer 接続を切る（ロック中は Family 鍵が無い）。解錠 · 参加 → door の再試行間隔を待たずに再接続。
 */
function installVaultReaction(
  api: SyncService,
  connectDoorFresh: () => Promise<unknown>
): void {
  if (typeof chrome === "undefined" || chrome.storage?.onChanged === undefined) {
    return
  }
  let lastUnlocked: boolean | null = null
  subscribeVaultChanges(() => {
    void (async () => {
      const reaction = await vaultReaction({
        last: lastUnlocked,
        status: await loadVaultStatus(),
        syncEnabled: isSyncMasterEnabled()
      })
      lastUnlocked = reaction.last
      if (reaction.action === "disconnect") {
        await api.disconnectAllPeers()
        return
      }
      if (reaction.action === "reconnect") {
        requestFamilyRemesh("vault-unlocked")
        // EN: An attempt begun before the unlock may have seen no Family, so start a new one.
        // JA: 解錠前に始まった試行は Family 無しと判定し得るため、新しく試す。
        await connectDoorFresh()
      }
    })().catch(() => {
      /* EN: Next door retry / remesh will try again. */
    })
  })
}

/** EN: Survive duplicate module graphs / HMR so status and --peers share one bus. */
const SYNC_SERVICE_HOLDER_KEY = "__bmxt_sync_service_holder__" as const

type SyncServiceHolder = {
  current: SyncService | null
  stabilizers: SyncStabilizers | null
}

function syncServiceHolder(): SyncServiceHolder {
  const globalRef = globalThis as typeof globalThis & {
    [SYNC_SERVICE_HOLDER_KEY]?: SyncServiceHolder
  }
  const existing = globalRef[SYNC_SERVICE_HOLDER_KEY]
  if (existing !== undefined) {
    return existing
  }
  const created: SyncServiceHolder = { current: null, stabilizers: null }
  globalRef[SYNC_SERVICE_HOLDER_KEY] = created
  return created
}

export function getSyncService(): SyncService {
  const holder = syncServiceHolder()
  if (holder.current === null) {
    holder.current = createSyncService()
  }
  return holder.current
}

/** EN: Stabilizers of the live sync service (storage_bridge client). */
export function getActiveSyncStabilizers(): SyncStabilizers {
  getSyncService()
  const stabilizers = syncServiceHolder().stabilizers
  if (stabilizers === null) {
    throw new Error("sync stabilizers missing")
  }
  return stabilizers
}

/** EN: Test hook — replace singleton wiring. */
export function setSyncServiceForTests(service: SyncService | null): void {
  syncServiceHolder().current = service
}
