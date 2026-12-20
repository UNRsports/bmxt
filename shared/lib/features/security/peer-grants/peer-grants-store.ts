/**
 * EN: Per-peer persistent read grants for `dom_list` / `tab_capture` (default deny). Verifying the
 *     stored MAC, normalizing and changing them is Rust (`bmxt-gate`, todo §36 V6 / §38.G); this
 *     file only reads the verified map for display (`sync -members`).
 * JA: `dom_list` / `tab_capture` の端末別の永続許可（既定は拒否）。保存 MAC の検証 · 正規化 · 変更は
 *     Rust（`bmxt-gate`、todo §36 V6 / §38.G）。ここは検証済みの一覧を表示用に読むだけ。
 */

import { loadSecurityView } from "../host/security-ops.ts"
import type { PeerGrantMap } from "../host/security-view.ts"

export type { PeerGrantMap } from "../host/security-view.ts"

/** EN: Verified grants; empty while locked or when the stored MAC does not match. */
export async function loadPeerGrants(): Promise<PeerGrantMap> {
  const view = await loadSecurityView()
  return view.peerGrants
}
