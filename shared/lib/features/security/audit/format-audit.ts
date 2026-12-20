/**
 * EN: Pure formatting of the BMXt-gate audit log for `sync -audit` (newest first). Records hold
 *     locale-independent tokens; only the verdict label and the surrounding text are translated,
 *     through the injected translator.
 * JA: `sync -audit` 用の監査記録の整形（新しい順 · 純粋関数）。記録は言語に依存しない記号で、
 *     判定の名前と見出しだけを渡された翻訳関数で訳す。
 */

import { APPROVAL_PROMPT_SIGN } from "../../command-line/prompt-echo.ts"
import {
  AUDIT_LOCAL_SENDER,
  type AuditLoad,
  type AuditRecord,
  type AuditVerdict
} from "./audit-store.ts"

/** EN: Rows shown per `sync -audit` (the store keeps more). */
export const AUDIT_SHOW_MAX = 50

/** EN: Same symbol family as the approval prompt sign (`!!!>` without the `>`). */
export const AUDIT_APPROVAL_MARK = APPROVAL_PROMPT_SIGN.slice(0, -1)

/** EN: Every key this formatter may ask for (all present in `security.json`; tsc checks it). */
export type AuditMessageKey =
  | "security.audit.title"
  | "security.audit.legend"
  | "security.audit.empty"
  | "security.audit.locked"
  | "security.audit.tampered"
  | "security.audit.local"
  | `security.audit.verdict.${AuditVerdict}`

export type AuditFormatDeps = {
  t: (key: AuditMessageKey, params?: Record<string, string>) => string
  deviceLabel: (deviceId: string) => Promise<string>
}

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

export function formatAuditTime(atMs: number): string {
  const d = new Date(atMs)
  const date = `${String(d.getFullYear())}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
  const time = `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
  return `${date} ${time}`
}

export function formatAuditRow(
  record: AuditRecord,
  deviceLabel: string,
  t: AuditFormatDeps["t"]
): string {
  const parts = [
    formatAuditTime(record.atMs),
    t(`security.audit.verdict.${record.verdict}`),
    record.kind,
    deviceLabel
  ]
  if (record.reason !== null) {
    parts.push(record.reason)
  }
  if (record.approval) {
    parts.push(AUDIT_APPROVAL_MARK)
  }
  return parts.join("  ")
}

export async function formatAuditLines(log: AuditLoad, deps: AuditFormatDeps): Promise<string[]> {
  if (log.status === "locked") {
    return [deps.t("security.audit.locked")]
  }
  if (log.status === "tampered") {
    return [deps.t("security.audit.tampered")]
  }
  if (log.records.length === 0) {
    return [deps.t("security.audit.empty")]
  }
  const newest = log.records.slice(-AUDIT_SHOW_MAX).reverse()
  const lines = [
    deps.t("security.audit.title", {
      shown: String(newest.length),
      total: String(log.records.length)
    }),
    deps.t("security.audit.legend")
  ]
  const labels = new Map<string, string>()
  for (const record of newest) {
    let label = labels.get(record.from)
    if (label === undefined) {
      label =
        record.from === AUDIT_LOCAL_SENDER
          ? deps.t("security.audit.local")
          : await deps.deviceLabel(record.from)
      labels.set(record.from, label)
    }
    lines.push(`  ${formatAuditRow(record, label, deps.t)}`)
  }
  return lines
}
