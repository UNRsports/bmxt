import type { RtcHandshakePlain } from "../handshake/common/rtc-handshake-codec.ts"
import type { PeerSendOutcome } from "../peer/send-outcome.ts"
import type { SyncBusCommand, SyncDeviceId } from "../types"

export type PeerHostSessionHandlers = {
  /**
   * EN: `via` is the remote device bound to the DataChannel the message arrived on.
   *     The host only delivers messages whose `from === via` (BMXT-WIRE/2 L2 sender binding).
   * JA: `via` は到着した DataChannel に結び付いた相手。宿主は `from === via` のものだけ渡す。
   */
  onCommand: (command: SyncBusCommand, via: SyncDeviceId) => void | Promise<void>
  onConnectionState: (deviceId: SyncDeviceId, state: string) => void
  /** EN: A bound session was dropped or replaced, or its DataChannel closed. */
  onSessionEnded?: (deviceId: SyncDeviceId) => void
}

/**
 * EN: Stabilizer — BMXt prompt document that owns RTCPeerConnection / DataChannel.
 * JA: プロンプト窓上で RTCPeerConnection / DataChannel を持つ peer 宿主スタビライザー。
 */
export type PeerHostStabilizer = {
  readonly hostKind: "in-page"
  ensureReady(): Promise<void>
  /**
   * EN: Create local offer + gather ICE; returns session id for the answer code.
   * JA: ローカル offer 作成と ICE 収集。answer コード用の session id を返す。
   */
  createOfferHandshake(): Promise<{
    sessionId: string
    sdp: string
    ice: string[]
  }>
  /**
   * EN: Mesh directed offer bound to a known remote (does not use pending-offer slot).
   * JA: 既知 remote 向けメッシュ offer（pending-offer スロットを使わない）。
   */
  createDirectedOfferHandshake(remoteDeviceId: SyncDeviceId): Promise<{
    sessionId: string
    sdp: string
    ice: string[]
  }>
  /**
   * EN: Apply remote offer; return local answer bundle + remote device id from plain.
   * JA: 相手 offer を適用し、ローカル answer と plain 上の相手 device id を返す。
   */
  acceptOfferHandshake(plain: RtcHandshakePlain): Promise<{
    sessionId: string
    sdp: string
    ice: string[]
    remoteDeviceId: SyncDeviceId
  }>
  /**
   * EN: Apply remote answer on the matching session (manual pending or directed mesh).
   * JA: 対応セッションへ相手 answer を適用（手動 pending またはメッシュ directed）。
   */
  applyAnswerHandshake(plain: RtcHandshakePlain): Promise<SyncDeviceId>
  sendCommand(remoteDeviceId: SyncDeviceId, command: SyncBusCommand): Promise<boolean>
  /** EN: `sendCommand` that also reports why the frame was not sent. */
  sendCommandDetailed(remoteDeviceId: SyncDeviceId, command: SyncBusCommand): Promise<PeerSendOutcome>
  /**
   * EN: Wait for DataChannel send budget (bufferedAmount backpressure).
   * JA: DataChannel 送信予算待ち（bufferedAmount 背圧）。
   */
  waitForSendBudget(remoteDeviceId: SyncDeviceId, timeoutMs?: number): Promise<boolean>
  getConnectionState(remoteDeviceId: SyncDeviceId): string
  /**
   * EN: True when the DataChannel to this remote is open (live mesh / bus send).
   * JA: この remote 向け DataChannel が open のとき真（生存メッシュ／バス送信）。
   */
  isChannelOpen(remoteDeviceId: SyncDeviceId): boolean
  listBoundRemoteDeviceIds(): SyncDeviceId[]
  setHandlers(handlers: PeerHostSessionHandlers): void
  /**
   * EN: Tear down a remote session (user reconnect / disconnect / failed|closed PC).
   *     Do not call on transient ICE `disconnected` blips.
   * JA: remote セッション破棄（再握手・disconnect・PC failed|closed）。
   *     ICE の一時 `disconnected` では呼ばない。
   */
  closeSession(remoteDeviceId: SyncDeviceId): Promise<void>
}
