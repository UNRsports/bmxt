/**
 * EN: Host executor for UiAction `sync_peer_grant` (typed on this browser only — remote peers
 *     cannot reach the command line). Rust validates, authorizes, changes and audits; this file
 *     shows the outcome.
 * JA: UiAction `sync_peer_grant` の実行。このブラウザで入力されたときだけ動く。検証 · 承認判定 ·
 *     変更 · 監査は Rust で、ここは結果を表示するだけ。
 */

import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { resolveSenderLabel, senderLabelOf } from "../gate/sender-info.ts"
import { runPeerGrantOp } from "../host/security-ops.ts"

export async function runPeerGrantCommand(
  deviceId: string,
  rawAction: string,
  rawKinds: string,
  locale: UiLocale
): Promise<{ ok: boolean; lines: string[] }> {
  const id = deviceId.trim()
  const result = await runPeerGrantOp(id, rawAction, rawKinds)
  if (result.status === "invalid") {
    return { ok: false, lines: [tSecurity("security.grant.invalidDevice", locale)] }
  }
  if (result.status === "locked") {
    return { ok: false, lines: [tSecurity("security.vault.guidance.locked", locale)] }
  }
  if (result.status === "blocked") {
    const key =
      result.reason === "key_locked"
        ? "security.vault.guidance.locked"
        : "security.vault.guidance.sessionRequired"
    return { ok: false, lines: [tSecurity(key, locale)] }
  }
  const label = await resolveSenderLabel(id)
  const stateText = (on: boolean): string =>
    on
      ? tSecurity("security.grant.state.allowed", locale)
      : tSecurity("security.grant.state.denied", locale)
  const device = label === senderLabelOf(null, id) ? id : label
  return {
    ok: true,
    lines: [
      tSecurity("security.grant.done", locale, {
        device,
        dom: stateText(result.dom),
        capture: stateText(result.capture)
      })
    ]
  }
}

/** EN: Suffix for a `sync -members` row from its `dom,capture` token. */
export function formatPeerGrantColumn(kindsToken: string, locale: UiLocale): string {
  const kinds = kindsToken
    .split(",")
    .map((k) => k.trim())
    .filter((k) => k === "dom" || k === "capture")
  if (kinds.length === 0) {
    return tSecurity("security.grant.members.none", locale)
  }
  return tSecurity("security.grant.members.list", locale, { kinds: kinds.join(", ") })
}
