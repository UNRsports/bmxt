/**
 * EN: Wait until host ICE gathering finishes (no STUN — usually quick).
 *     Resolve on timeout so a stuck gatherer cannot block the door handshake.
 * JA: host ICE 収集完了待ち（STUN なし・通常は短い）。
 *     収集が止まっても door handshake を塞がないよう、期限でも戻る。
 */
export function waitForIceGatheringComplete(
  pc: RTCPeerConnection,
  timeoutMs = 15000
): Promise<void> {
  if (pc.iceGatheringState === "complete") {
    return Promise.resolve()
  }
  return new Promise((resolve) => {
    let settled = false
    const finish = () => {
      if (settled) {
        return
      }
      settled = true
      pc.removeEventListener("icegatheringstatechange", onChange)
      resolve()
    }
    const onChange = () => {
      if (pc.iceGatheringState === "complete") {
        finish()
      }
    }
    pc.addEventListener("icegatheringstatechange", onChange)
    setTimeout(finish, timeoutMs)
  })
}

/** EN: True when the local SDP or ICE JSON list has at least one candidate line. */
export function localBundleHasIceCandidate(sdp: string, ice: readonly string[]): boolean {
  if (sdp.split(/\r?\n/).some((line) => line.startsWith("a=candidate:"))) {
    return true
  }
  for (const raw of ice) {
    try {
      const parsed = JSON.parse(raw) as { candidate?: unknown }
      if (typeof parsed.candidate === "string" && parsed.candidate.includes("candidate:")) {
        return true
      }
    } catch {
      if (raw.includes("candidate:")) {
        return true
      }
    }
  }
  return false
}
