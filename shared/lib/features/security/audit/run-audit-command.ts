/**
 * EN: Host executor for UiAction `sync_audit` — show the BMXt-gate audit log of this browser,
 *     newest first. Records are locale-independent tokens; only the verdict label and the
 *     surrounding text are translated here.
 * JA: UiAction `sync_audit` の実行。このブラウザの BMXt-gate 監査記録を新しい順に表示する。
 *     記録は言語に依存しない記号で、ここでは判定の名前と見出しだけを訳す。
 */

import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { resolveSenderInfo } from "../gate/sender-info.ts"
import { loadAuditLog } from "./audit-store.ts"
import { formatAuditLines } from "./format-audit.ts"

export async function runAuditCommand(locale: UiLocale): Promise<{ ok: boolean; lines: string[] }> {
  const log = await loadAuditLog()
  const lines = await formatAuditLines(log, {
    t: (key, params) => tSecurity(key, locale, params),
    deviceLabel: async (deviceId) => (await resolveSenderInfo(deviceId)).label
  })
  return { ok: log.status === "ok", lines }
}
