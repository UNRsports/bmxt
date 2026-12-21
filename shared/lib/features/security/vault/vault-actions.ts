/**
 * EN: Vault operations for trusted extension UI and the background (todo §36 / §37 / §38.K-2).
 *     Passwords reach these functions only from the prompt's secret input (`password -…`
 *     dialogues; `type=password`, trusted key events). Every decision is Rust
 *     (`bmxt_vault::ops`); these wrappers only name the operation and pass the password through.
 * JA: 金庫の操作（todo §36 / §37 / §38.K-2）。パスワードはプロンプトの秘密入力（`password -…` の対話。
 *     `type=password` · 人のキー操作のみ）からだけ渡される。判断はすべて Rust（`bmxt_vault::ops`）で、
 *     ここは操作名とパスワードを渡すだけ。
 */

import type { FamilySecret } from "./vault-types.ts"
import { runVaultOp, type JoinedPeer, type VaultEffectHooks, type VaultOpResult } from "./vault-io.ts"
import type { ApprovalSessionMinutes } from "./vault-session-minutes.ts"

/** EN: Error codes are Rust's (`bmxt_vault::ops::OpError`); kept as text for display only. */
export type VaultActionError = string

export type VaultActionResult = { ok: true } | { ok: false; error: VaultActionError; keyGen?: number }

export { APPROVAL_SESSION_MINUTES, type ApprovalSessionMinutes } from "./vault-session-minutes.ts"

function errorOf(result: VaultOpResult): VaultActionError {
  return typeof result.error === "string" ? result.error : "bad_input"
}

function toActionResult(result: VaultOpResult): VaultActionResult {
  if (result.ok) {
    return { ok: true }
  }
  const error = errorOf(result)
  if (typeof result.keyGen === "number") {
    return { ok: false, error, keyGen: result.keyGen }
  }
  return { ok: false, error }
}

/** EN: First password (status `none`). The vault starts without a Family. */
export async function createVault(password: string): Promise<VaultActionResult> {
  return toActionResult(await runVaultOp({ op: "create" }, password, ""))
}

export async function unlockVault(password: string): Promise<VaultActionResult> {
  return toActionResult(await runVaultOp({ op: "unlock" }, password, ""))
}

export async function lockVault(): Promise<void> {
  await runVaultOp({ op: "lock" }, "", "")
}

/**
 * EN: New password → new salt and new sub-keys; the Family secret is kept. Stored grants are
 *     re-MACed under the new grants key first (`rekey` effect).
 * JA: 新しいパスワードで salt とサブ鍵を作り直す（Family 鍵は維持）。保存済みの許可は先に新しい鍵で
 *     MAC を付け直す（`rekey` 効果）。
 */
export async function changeVaultPassword(current: string, next: string): Promise<VaultActionResult> {
  return toActionResult(await runVaultOp({ op: "change" }, current, next))
}

/** EN: Create a new Family inside the unlocked vault when it has none. */
export async function ensureFamilyInVault(): Promise<VaultActionResult> {
  return toActionResult(await runVaultOp({ op: "ensure_family" }, "", ""))
}

/** EN: Join (replace) the Family inside the unlocked vault (`bmxt setup`). */
export async function joinFamilyInVault(family: FamilySecret): Promise<VaultActionResult> {
  return toActionResult(
    await runVaultOp({ op: "join_family", familyId: family.familyId, seedB64: family.seedB64 }, "", "")
  )
}

/** EN: `bmxt-inv2.` code sealed under the vault password (KDF spec of this vault). */
export async function issueInviteCode(device: {
  deviceId: string
  displayName: string
}): Promise<{ ok: true; code: string } | { ok: false; error: VaultActionError }> {
  const result = await runVaultOp(
    { op: "issue_invite", deviceId: device.deviceId, displayName: device.displayName },
    "",
    ""
  )
  if (result.ok && typeof result.code === "string") {
    return { ok: true, code: result.code }
  }
  return { ok: false, error: errorOf(result) }
}

/**
 * EN: sudo-style approval session: the password is checked against the vault, then a 5 / 15-minute
 *     session opens (also unlocks the vault when it was locked).
 * JA: sudo 式承認セッション。パスワードを金庫で確かめ、5 / 15 分のセッションを開く（ロック中なら解錠も兼ねる）。
 */
export async function openApprovalSession(
  password: string,
  minutes: ApprovalSessionMinutes
): Promise<VaultActionResult> {
  return toActionResult(await runVaultOp({ op: "session_open", minutes }, password, ""))
}

/**
 * EN: End the approval session but keep the vault unlocked (sudo ticket of the closed prompt window).
 * JA: 承認セッションだけを終え、解錠は保つ（閉じたプロンプト窓の sudo 承認に相当）。
 */
export async function closeApprovalSession(): Promise<void> {
  await runVaultOp({ op: "session_close" }, "", "")
}

/** EN: True while the vault is unlocked and the approval session has not expired. */
export async function isApprovalSessionActive(nowMs: number): Promise<boolean> {
  const result = await runVaultOp({ op: "session_state" }, "", "", {}, nowMs)
  return result.ok && result.active === true
}

export type StageJoinResult = VaultActionResult

/** EN: Stage a pasted `bmxt-inv2.` invite (header checked by Rust) for `password -join`. */
export async function stagePendingJoin(rawInvite: string): Promise<StageJoinResult> {
  return toActionResult(await runVaultOp({ op: "stage_join", raw: rawInvite }, "", ""))
}

export async function cancelPendingJoin(): Promise<void> {
  await runVaultOp({ op: "cancel_join" }, "", "")
}

/** EN: Staged invite still waiting for the password (expired records are removed). */
export async function loadPendingJoin(nowMs: number): Promise<{ savedAtMs: number } | null> {
  const result = await runVaultOp({ op: "pending_join" }, "", "", {}, nowMs)
  if (!result.ok || result.state !== "waiting" || typeof result.savedAtMs !== "number") {
    return null
  }
  return { savedAtMs: result.savedAtMs }
}

export type CompleteJoinResult = { ok: true; peer: JoinedPeer } | { ok: false; error: VaultActionError }

/**
 * EN: Open the staged invite with the shared password; Rust creates / unlocks this vault with it
 *     when needed and seals the Family. `hooks.onJoinedPeer` records the inviting device.
 * JA: 預けた招待を共通のパスワードで開く。必要なら Rust が同じパスワードで金庫を作成 · 解錠し、
 *     Family 鍵を封印する。`hooks.onJoinedPeer` で招待元の端末を記録する。
 */
export async function completePendingJoin(password: string, hooks: VaultEffectHooks): Promise<CompleteJoinResult> {
  const result = await runVaultOp({ op: "complete_join" }, password, "", hooks)
  const { familyId, fromDeviceId, fromDisplayName } = result
  if (
    result.ok &&
    typeof familyId === "string" &&
    typeof fromDeviceId === "string" &&
    typeof fromDisplayName === "string"
  ) {
    return { ok: true, peer: { familyId, fromDeviceId, fromDisplayName } }
  }
  return { ok: false, error: errorOf(result) }
}

/**
 * EN: Remove pre-§36 data. Call only after a trusted human confirmation; Rust refuses unless the
 *     stored data is legacy, so a stray call cannot wipe a current vault.
 * JA: §36 以前のデータを消す。人の確認の後だけ呼ぶ。旧データでなければ Rust が断る。
 */
export async function purgeLegacyData(): Promise<boolean> {
  const result = await runVaultOp({ op: "purge_legacy" }, "", "")
  return result.ok && result.purged === true
}

/** EN: Forgotten-password reset (todo §37). Call only after the confirmation word was typed. */
export async function resetSecurityData(): Promise<void> {
  await runVaultOp({ op: "reset" }, "", "")
}
