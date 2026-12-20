/**
 * EN: Host executor for UiAction `sync_peer_grant` (typed on this browser only — remote peers
 *     cannot reach the command line). Persists the change and reports the resulting state.
 * JA: UiAction `sync_peer_grant` の実行。このブラウザで入力されたときだけ動き、結果を表示する。
 */

import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { resolveSenderInfo, senderLabelOf } from "../gate/sender-info.ts"
import {
  parsePeerGrantAction,
  parsePeerGrantKinds,
  peerGrantChangeFor
} from "./peer-grant-change.ts"
import { isGrantableDeviceId, updatePeerGrant } from "./peer-grants-store.ts"
import { recordAuditEvent } from "../audit/audit-store.ts"
import { authorizeGateAction } from "../gate/authorize.ts"

export async function runPeerGrantCommand(
  deviceId: string,
  rawAction: string,
  rawKinds: string,
  locale: UiLocale
): Promise<{ ok: boolean; lines: string[] }> {
  const action = parsePeerGrantAction(rawAction)
  const kinds = parsePeerGrantKinds(rawKinds)
  const id = deviceId.trim()
  if (action === null || kinds === null || !isGrantableDeviceId(id)) {
    return { ok: false, lines: [tSecurity("security.grant.invalidDevice", locale)] }
  }
  const gateAction = action === "allow" ? "peer_allow" : "peer_deny"
  const verdict = await authorizeGateAction(gateAction, Date.now())
  if (verdict.ok === false) {
    void recordAuditEvent({ from: id, kind: gateAction, verdict: "blocked", reason: verdict.reason })
    const key =
      verdict.reason === "key_locked"
        ? "security.vault.guidance.locked"
        : "security.vault.guidance.sessionRequired"
    return { ok: false, lines: [tSecurity(key, locale)] }
  }
  const next = await updatePeerGrant(id, peerGrantChangeFor(action, kinds))
  if (next === null) {
    return { ok: false, lines: [tSecurity("security.vault.guidance.locked", locale)] }
  }
  void recordAuditEvent({
    from: id,
    kind: gateAction,
    verdict: action === "allow" ? "grant" : "revoke",
    reason: kinds
  })
  const sender = await resolveSenderInfo(id)
  const stateText = (on: boolean): string =>
    on
      ? tSecurity("security.grant.state.allowed", locale)
      : tSecurity("security.grant.state.denied", locale)
  const device = sender.label === senderLabelOf(null, id) ? id : sender.label
  return {
    ok: true,
    lines: [
      tSecurity("security.grant.done", locale, {
        device,
        dom: stateText(next.dom),
        capture: stateText(next.capture)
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
