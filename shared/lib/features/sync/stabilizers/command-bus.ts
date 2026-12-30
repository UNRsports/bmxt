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
import type { FamilySignalFirstCommand } from "../bus/family-signal-first.ts"
import type { SyncNavControlOutcome } from "../bus/nav-control-detail.ts"

export type SyncNavControlSendOptions = {
  /** EN: Reuse the same key when re-sending after a reconnect so the receiver de-duplicates. */
  idempotencyKey?: string
}

/**
 * EN: Stabilizer — low-latency command bus over DataChannel (+ queue fallback).
 * JA: DataChannel コマンドバス（キュー退避付き）スタビライザー。
 */
export type CommandBusStabilizer = {
  connect(remoteDeviceId: SyncDeviceId): Promise<SyncConnectionState>
  disconnect(remoteDeviceId: SyncDeviceId): Promise<void>
  ping(remoteDeviceId: SyncDeviceId): Promise<{ ok: boolean; rttMs: number | null }>
  openTabs(
    remoteDeviceId: SyncDeviceId,
    urls: string[],
    groupTitle: string | null,
    windowId?: number | null,
    groupColor?: string | null
  ): Promise<{ ok: boolean; detail: string | null; openedUrls: string[] }>
  listTabs(
    remoteDeviceId: SyncDeviceId,
    showUrl: boolean
  ): Promise<{ ok: boolean; detail: string | null; rows: SyncRemoteTabRow[] }>
  searchQuery(
    remoteDeviceId: SyncDeviceId,
    dispatchLine: string
  ): Promise<{ ok: boolean; detail: string | null; hits: SyncRemoteSearchHit[] }>
  tabsOps(
    remoteDeviceId: SyncDeviceId,
    op: SyncTabsOp
  ): Promise<{ ok: boolean; detail: string | null }>
  importBookmarks(
    remoteDeviceId: SyncDeviceId,
    parentId: string | null,
    items: Array<{ url: string; title: string }>
  ): Promise<{ ok: boolean; detail: string | null; created: number }>
  bookmarksOps(
    remoteDeviceId: SyncDeviceId,
    op: SyncBookmarksOp
  ): Promise<{ ok: boolean; detail: string | null }>
  probeCapabilities(
    remoteDeviceId: SyncDeviceId,
    locale: string
  ): Promise<{ ok: boolean; detail: string | null; lines: string[] }>
  domList(
    remoteDeviceId: SyncDeviceId,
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
    remoteDeviceId: SyncDeviceId,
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
  snapshotQuery(
    remoteDeviceId: SyncDeviceId,
    op: SyncSnapshotQueryOp,
    locale: string
  ): Promise<{ ok: boolean; detail: string | null; text: string }>
  snapshotOps(
    remoteDeviceId: SyncDeviceId,
    op: SyncSnapshotOp,
    locale: string
  ): Promise<{ ok: boolean; detail: string | null; text: string }>
  navControl(
    remoteDeviceId: SyncDeviceId,
    tabId: number,
    op: SyncNavControlOp,
    options?: SyncNavControlSendOptions
  ): Promise<SyncNavControlOutcome>
  /**
   * EN: Broadcast tabs_changed to all connected Family peers and notify local subscribers.
   * JA: 接続中 Family ピアへ tabs_changed を广播し、ローカル購読者にも通知する。
   * @param first First-command selection code (default `"tab"`).
   */
  announceTabsChanged(
    reason: TabsChangedReason,
    first?: FamilySignalFirstCommand
  ): Promise<void>
  getState(remoteDeviceId: SyncDeviceId): SyncConnectionState
  listStates(): Array<{ deviceId: SyncDeviceId; state: SyncConnectionState }>
  /** EN: Drop a tracked device id (e.g. offer placeholder after answer binds the real peer). */
  discardState(remoteDeviceId: SyncDeviceId): void
  /** EN: Notify when any tracked connection state changes. */
  subscribeStates(listener: () => void): () => void
  /** EN: Notify when Family inventory may have changed (local or remote signal). */
  subscribeTabsChanged(listener: (signal: TabsChangedSignal) => void): () => void
  /** EN: Drain FSA command queue for this device (peer wake). */
  drainQueue(): Promise<number>
  /**
   * EN: Subscribe to every inbound bus command (fan-out; does not replace prior handlers).
   * JA: 受信バスコマンドを購読（fan-out。既存ハンドラは上書きしない）。
   */
  onCommand(handler: (command: SyncBusCommand) => void | Promise<void>): () => void
}
