/**
 * EN: Shared BMXt-gate vocabulary for TypeScript. Every decision lives in Rust (`bmxt-gate`,
 *     todo §38.E–H); this file holds only names the UI and host need.
 * JA: TypeScript 側で共有する BMXt-gate の語彙。判断はすべて Rust（`bmxt-gate`、todo §38.E–H）。
 *     ここには UI とホストが使う名前だけを置く。
 */

import { ensureBmxtCore } from "../../bmxt-core/wasm-host.ts"

export type { SecuritySenderKind } from "../host/security-view.ts"

export type SecurityGrantDuration = "min15" | "hour1" | "browser_session" | "prompt_session"

export const SECURITY_GRANT_DURATIONS: readonly SecurityGrantDuration[] = [
  "min15",
  "hour1",
  "browser_session",
  "prompt_session"
]

export type SecurityAuthorizeDenyReason = "key_locked" | "approval_required" | "invalid_input"

export async function ensureSecurityCore(): Promise<void> {
  await ensureBmxtCore()
}
