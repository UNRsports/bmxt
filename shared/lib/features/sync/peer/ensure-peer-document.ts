/**
 * EN: Sync peer host is the BMXt prompt document only.
 *     Do not open offscreen documents or dedicated peer tabs.
 * JA: sync の peer 宿主はプロンプト窓（bmxt.html）のみ。
 *     offscreen / 専用 peer タブは開かない。
 */

import { mayOwnPeerTunnels } from "../../prompt-link/prompt-realm.ts"

/**
 * EN: Refuse to create a tunnel outside the prompt document. The Firefox background page has
 *     `RTCPeerConnection`, so its presence alone does not identify the prompt.
 * JA: プロンプト頁以外でのトンネル作成を拒否する。Firefox の background 頁にも
 *     `RTCPeerConnection` があるため、その有無だけではプロンプトを判別できない。
 */
export function assertPeerTunnelOwner(): void {
  if (!mayOwnPeerTunnels()) {
    throw new Error(
      "RTCPeerConnection unavailable here — Family sync tunnel must run in the BMXt prompt window"
    )
  }
}

/**
 * EN: Verify this JS realm is the prompt page and can own RTCPeerConnection.
 *     No side effects — background hosts are intentionally not created.
 * JA: この JS レルムがプロンプト頁で RTCPeerConnection を持てるか確認するだけ。
 *     副作用なし（バックグラウンド宿主は作らない）。
 */
export async function ensurePeerDocument(): Promise<void> {
  if (typeof RTCPeerConnection === "undefined") {
    throw new Error(
      "RTCPeerConnection unavailable — Family sync tunnel must run in the BMXt prompt window"
    )
  }
  assertPeerTunnelOwner()
}
