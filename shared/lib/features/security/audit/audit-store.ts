/**
 * EN: BMXt-gate audit log (todo §38.C/G). Records are written, capped, MAC'd and checked for
 *     tampering by Rust (`bmxt-gate`, scope `audit`); this file only reads the verified result
 *     for display. While locked nothing is written and nothing is shown.
 * JA: BMXt-gate の監査記録（todo §38.C/G）。書き込み · 上限 · MAC · 改ざん判定は Rust
 *     （`bmxt-gate`、scope `audit`）。ここは検証済みの結果を表示用に読むだけ。ロック中は書かず、見せない。
 */

import { loadSecurityView } from "../host/security-ops.ts"
import type { AuditLoad } from "../host/security-view.ts"

export {
  AUDIT_VERDICTS,
  type AuditLoad,
  type AuditRecord,
  type AuditVerdict
} from "../host/security-view.ts"

/** EN: Sender column for records that are not about a peer (tamper notice). */
export const AUDIT_LOCAL_SENDER = "local"

/** EN: Verified records (oldest first); `locked` without a key, `tampered` on a MAC mismatch. */
export async function loadAuditLog(): Promise<AuditLoad> {
  const view = await loadSecurityView()
  return view.audit
}
