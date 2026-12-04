/**
 * EN: Detect HostEffects that need page APIs (WebRTC / FSA) — apply in the prompt window, not the SW.
 * JA: WebRTC / FSA を要する HostEffect を検出する（SW ではなくプロンプト窓で適用）。
 */

import type { HostEffect } from "./effect-types.ts"

/**
 * EN: True when this effect needs RTCPeerConnection / SyncService living on the prompt page.
 * JA: プロンプト頁の RTCPeerConnection / SyncService が必要な effect のとき真。
 */
export function hostEffectRequiresPromptWebRtc(effect: HostEffect): boolean {
  if (effect.kind === "probe_capabilities") {
    return true
  }
  if (!("device_id" in effect)) {
    return false
  }
  const deviceId = effect.device_id
  if (typeof deviceId !== "string") {
    return false
  }
  return deviceId.trim().length > 0
}

/**
 * EN: True when any effect in the bundle must run on the prompt window.
 * JA: バンドル内にプロンプト窓適用が必要な effect があるとき真。
 */
export function effectsRequirePromptWebRtc(effects: readonly HostEffect[]): boolean {
  for (const effect of effects) {
    if (hostEffectRequiresPromptWebRtc(effect)) {
      return true
    }
  }
  return false
}
