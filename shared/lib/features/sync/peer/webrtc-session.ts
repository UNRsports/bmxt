import { bytesToBase64Url, randomBytes } from "../crypto/bytes"
import { SEARCH_WIRE_BUFFERED_AMOUNT_HIGH } from "../../search/peer/remote-search-wire-limits.ts"
import { outboundWireCommand } from "../../security/sender/reply-timeout.ts"
import { stringifyBusCommand } from "../wire/stringify-bus-command.ts"
import type { SyncBusCommand, SyncDeviceId } from "../types"
import { parseSyncBusCommandText } from "../wire/parse-bus-command.ts"
import { DATA_CHANNEL_LABEL } from "../wire/wire.gen.ts"
import {
  localBundleHasIceCandidate,
  waitForIceGatheringComplete
} from "./wait-ice-gathering.ts"
import { utf8ByteLength } from "../../format/utf8-text.ts"
import { exceedsDataChannelLimit, type PeerSendOutcome } from "./send-outcome.ts"

/** EN: Host-candidate-only RTC — no public STUN/TURN (keeps connect-src / no external send). */
const RTC_CONFIG: RTCConfiguration = {
  iceServers: []
}

export type WebrtcSessionCallbacks = {
  /** EN: Called only for messages that pass BMXT-WIRE/2 structural validation. */
  onCommand: (command: SyncBusCommand) => void
  onConnectionState: (state: string) => void
  onChannelClosed?: () => void
}

export type WebrtcLocalDescriptionBundle = {
  sdp: string
  ice: string[]
}

export class WebrtcPeerSession {
  readonly sessionId: string
  readonly remoteDeviceId: SyncDeviceId
  private readonly pc: RTCPeerConnection
  private channel: RTCDataChannel | null = null
  private readonly callbacks: WebrtcSessionCallbacks
  private readonly collectedIce: string[] = []
  private readonly pendingCandidates: string[] = []

  constructor(remoteDeviceId: SyncDeviceId, callbacks: WebrtcSessionCallbacks, sessionId?: string) {
    this.remoteDeviceId = remoteDeviceId
    this.sessionId = sessionId ?? bytesToBase64Url(randomBytes(12))
    this.callbacks = callbacks
    this.pc = new RTCPeerConnection(RTC_CONFIG)
    this.pc.onicecandidate = (ev) => {
      if (ev.candidate) {
        this.collectedIce.push(JSON.stringify(ev.candidate.toJSON()))
      }
    }
    this.pc.onconnectionstatechange = () => {
      // EN: Report state. Host closes on failed/closed; transient disconnected keeps the PC.
      // JA: 状態を報告。failed/closed は宿主が破棄。一時 disconnected では PC を残す。
      this.callbacks.onConnectionState(this.pc.connectionState)
    }
    this.pc.oniceconnectionstatechange = () => {
      // EN: Transient ICE disconnect — attempt restart without tearing the session down.
      // JA: ICE の一時断ではセッションを壊さず restart を試す。
      if (this.pc.iceConnectionState !== "disconnected") {
        return
      }
      try {
        this.pc.restartIce()
      } catch {
        /* EN: restartIce unsupported or failed — keep PC open for possible recovery. */
      }
    }
    this.pc.ondatachannel = (ev) => {
      this.bindChannel(ev.channel)
    }
  }

  private bindChannel(channel: RTCDataChannel): void {
    this.channel = channel
    channel.binaryType = "arraybuffer"
    channel.onclose = () => {
      // EN: The local `close()` detaches this handler first.
      this.callbacks.onChannelClosed?.()
    }
    channel.bufferedAmountLowThreshold = SEARCH_WIRE_BUFFERED_AMOUNT_HIGH
    channel.onmessage = (ev) => {
      const text = typeof ev.data === "string" ? ev.data : ""
      const parsed = parseSyncBusCommandText(text)
      if (parsed.ok === true) {
        this.callbacks.onCommand(parsed.command)
        return
      }
      if (parsed.ok !== false) {
        return
      }
      if (parsed.code === "unknown_type") {
        console.debug(`[bmxt-wire] ignore unknown type ${parsed.unknownType ?? "?"}`)
        return
      }
      console.warn(`[bmxt-wire] drop invalid inbound message: ${parsed.code} at ${parsed.path}`)
    }
  }

  private localBundle(): WebrtcLocalDescriptionBundle {
    const sdp = this.pc.localDescription?.sdp ?? ""
    return { sdp, ice: [...this.collectedIce] }
  }

  private requireLocalCandidates(bundle: WebrtcLocalDescriptionBundle): WebrtcLocalDescriptionBundle {
    if (!localBundleHasIceCandidate(bundle.sdp, bundle.ice)) {
      throw new Error("ICE gathering produced no host candidates")
    }
    return bundle
  }

  async createOffer(): Promise<WebrtcLocalDescriptionBundle> {
    this.bindChannel(this.pc.createDataChannel(DATA_CHANNEL_LABEL, { ordered: true }))
    const offer = await this.pc.createOffer()
    await this.pc.setLocalDescription(offer)
    await waitForIceGatheringComplete(this.pc)
    return this.requireLocalCandidates(this.localBundle())
  }

  async acceptOffer(sdp: string, remoteIce: string[]): Promise<WebrtcLocalDescriptionBundle> {
    await this.pc.setRemoteDescription({ type: "offer", sdp })
    for (const candidateJson of remoteIce) {
      await this.addIceCandidate(candidateJson)
    }
    const answer = await this.pc.createAnswer()
    await this.pc.setLocalDescription(answer)
    await waitForIceGatheringComplete(this.pc)
    await this.flushPendingIce()
    return this.requireLocalCandidates(this.localBundle())
  }

  async applyAnswer(sdp: string, remoteIce: string[]): Promise<void> {
    await this.pc.setRemoteDescription({ type: "answer", sdp })
    for (const candidateJson of remoteIce) {
      await this.addIceCandidate(candidateJson)
    }
    await this.flushPendingIce()
  }

  async addIceCandidate(candidateJson: string): Promise<void> {
    if (!this.pc.remoteDescription) {
      this.pendingCandidates.push(candidateJson)
      return
    }
    try {
      const init = JSON.parse(candidateJson) as RTCIceCandidateInit
      await this.pc.addIceCandidate(init)
    } catch {
      /* ignore bad candidate */
    }
  }

  private async flushPendingIce(): Promise<void> {
    while (this.pendingCandidates.length > 0) {
      const next = this.pendingCandidates.shift()
      if (next) {
        await this.addIceCandidate(next)
      }
    }
  }

  sendCommand(command: SyncBusCommand): boolean {
    return this.sendCommandDetailed(command).ok
  }

  /** EN: `sendCommand` that also says why a frame was not sent. */
  sendCommandDetailed(command: SyncBusCommand): PeerSendOutcome {
    if (!this.channel || this.channel.readyState !== "open") {
      return { ok: false, reason: "not_connected" }
    }
    if (this.channel.bufferedAmount > SEARCH_WIRE_BUFFERED_AMOUNT_HIGH) {
      return { ok: false, reason: "buffer_full" }
    }
    let text: string
    try {
      text = stringifyBusCommand(outboundWireCommand(command))
    } catch {
      return { ok: false, reason: "send_error" }
    }
    const limit = this.pc.sctp?.maxMessageSize
    if (exceedsDataChannelLimit(utf8ByteLength(text), limit)) {
      return { ok: false, reason: "too_large" }
    }
    try {
      this.channel.send(text)
      return { ok: true }
    } catch {
      return { ok: false, reason: "send_error" }
    }
  }

  /**
   * EN: Wait until bufferedAmount is at/below the high-water mark (or timeout).
   * JA: bufferedAmount が高水位以下になるまで待つ（またはタイムアウト）。
   */
  waitForSendBudget(timeoutMs = 20_000): Promise<boolean> {
    const channel = this.channel
    if (!channel || channel.readyState !== "open") {
      return Promise.resolve(false)
    }
    if (channel.bufferedAmount <= SEARCH_WIRE_BUFFERED_AMOUNT_HIGH) {
      return Promise.resolve(true)
    }
    channel.bufferedAmountLowThreshold = SEARCH_WIRE_BUFFERED_AMOUNT_HIGH
    return new Promise((resolve) => {
      let settled = false
      const finish = (ok: boolean): void => {
        if (settled) {
          return
        }
        settled = true
        channel.removeEventListener("bufferedamountlow", onLow)
        clearTimeout(timer)
        resolve(ok)
      }
      const onLow = (): void => {
        finish(channel.bufferedAmount <= SEARCH_WIRE_BUFFERED_AMOUNT_HIGH)
      }
      const timer = setTimeout(() => {
        finish(channel.bufferedAmount <= SEARCH_WIRE_BUFFERED_AMOUNT_HIGH)
      }, timeoutMs)
      channel.addEventListener("bufferedamountlow", onLow)
    })
  }

  getBufferedAmount(): number {
    return this.channel?.bufferedAmount ?? 0
  }

  getConnectionState(): string {
    return this.pc.connectionState
  }

  isChannelOpen(): boolean {
    return this.channel !== null && this.channel.readyState === "open"
  }

  close(): void {
    try {
      if (this.channel) {
        this.channel.onclose = null
      }
      this.channel?.close()
    } catch {
      /* ignore */
    }
    try {
      this.pc.close()
    } catch {
      /* ignore */
    }
  }
}
