/**
 * EN: Invite join waiting for the password (todo §36). `sync -pair <bmxt-inv2.…>` only stages the
 *     code (header checked); the password is typed in the secret input of `password -join`,
 *     never on the prompt line.
 * JA: パスワード待ちの招待参加（todo §36）。`sync -pair <bmxt-inv2.…>` はコードを預けるだけ
 *     （ヘッダは検査済み）。パスワードは `password -join` の秘密入力で受け取り、プロンプト行では受け取らない。
 */

import { SECURITY_PENDING_JOIN_KEY } from "../../extension-storage/keys.ts"
import { scanInviteToken } from "../../sync/discovery/invite-codec.ts"
import { createVault, joinFamilyInVault, unlockVault, type VaultActionError } from "./vault-actions.ts"
import { loadVaultStatus } from "./vault-store.ts"
import { vaultInviteInspect, vaultInviteOpen, type InvitePlain } from "./vault-wasm.ts"

export const PENDING_JOIN_TTL_MS = 10 * 60 * 1000

type PendingJoinRecord =
  | { v: 1; state: "waiting"; code: string; savedAtMs: number }
  | { v: 1; state: "joined"; familyId: string; savedAtMs: number }

export type PendingJoin = { code: string; savedAtMs: number }

export type StageJoinResult =
  | { ok: true }
  | { ok: false; error: "legacy_invite" | "invalid_invite" | "older_generation" | "newer_generation" | "session_unavailable" | "legacy_pending" | "newer_vault" }

export type CompleteJoinResult =
  | { ok: true; plain: InvitePlain }
  | { ok: false; error: VaultActionError | "no_pending" }

function sessionArea(): chrome.storage.StorageArea | null {
  return chrome.storage?.session ?? null
}

function parseRecord(raw: unknown): PendingJoinRecord | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const o = raw as Record<string, unknown>
  if (o.v !== 1 || typeof o.savedAtMs !== "number" || !Number.isFinite(o.savedAtMs)) {
    return null
  }
  if (o.state === "waiting" && typeof o.code === "string") {
    const scan = scanInviteToken(o.code)
    if (scan.kind !== "v2") {
      return null
    }
    return { v: 1, state: "waiting", code: scan.code, savedAtMs: o.savedAtMs }
  }
  if (o.state === "joined" && typeof o.familyId === "string" && o.familyId.length <= 64) {
    return { v: 1, state: "joined", familyId: o.familyId, savedAtMs: o.savedAtMs }
  }
  return null
}

export async function loadPendingJoin(nowMs: number): Promise<PendingJoin | null> {
  const area = sessionArea()
  if (area === null) {
    return null
  }
  const stored = await area.get(SECURITY_PENDING_JOIN_KEY)
  const record = parseRecord(stored[SECURITY_PENDING_JOIN_KEY])
  if (record === null || record.state !== "waiting") {
    return null
  }
  if (nowMs - record.savedAtMs > PENDING_JOIN_TTL_MS || nowMs < record.savedAtMs) {
    await area.remove(SECURITY_PENDING_JOIN_KEY)
    return null
  }
  return { code: record.code, savedAtMs: record.savedAtMs }
}

/** EN: Validate the invite header (legacy / generation) and stage it for the vault panel. */
export async function stagePendingJoin(rawInvite: string): Promise<StageJoinResult> {
  const scan = scanInviteToken(rawInvite)
  if (scan.kind === "legacy") {
    return { ok: false, error: "legacy_invite" }
  }
  if (scan.kind === "invalid") {
    return { ok: false, error: "invalid_invite" }
  }
  const status = await loadVaultStatus()
  if (status.kind === "legacy") {
    return { ok: false, error: "legacy_pending" }
  }
  if (status.kind === "newer") {
    return { ok: false, error: "newer_vault" }
  }
  const inspected = await vaultInviteInspect(scan.code)
  if (inspected.ok === false) {
    if (
      inspected.error === "legacy_invite" ||
      inspected.error === "older_generation" ||
      inspected.error === "newer_generation"
    ) {
      return { ok: false, error: inspected.error }
    }
    return { ok: false, error: "invalid_invite" }
  }
  const area = sessionArea()
  if (area === null) {
    return { ok: false, error: "session_unavailable" }
  }
  const record: PendingJoinRecord = { v: 1, state: "waiting", code: scan.code, savedAtMs: Date.now() }
  await area.set({ [SECURITY_PENDING_JOIN_KEY]: record })
  return { ok: true }
}

export async function cancelPendingJoin(): Promise<void> {
  const area = sessionArea()
  if (area === null) {
    return
  }
  await area.remove(SECURITY_PENDING_JOIN_KEY)
}

/**
 * EN: Open the staged invite with the (shared) password, set up / unlock this vault with the same
 *     password when needed, then seal the Family into it. `onJoined` records the inviting peer.
 * JA: 預けた招待を（共通の）パスワードで開き、必要なら同じパスワードで金庫を作成 · 解錠してから
 *     Family 鍵を封印する。`onJoined` で招待元の端末を記録する。
 */
export async function completePendingJoin(
  password: string,
  onJoined: (plain: InvitePlain) => Promise<void>
): Promise<CompleteJoinResult> {
  const pending = await loadPendingJoin(Date.now())
  if (pending === null) {
    return { ok: false, error: "no_pending" }
  }
  const opened = await vaultInviteOpen(password, pending.code)
  if (opened.ok === false) {
    return { ok: false, error: opened.error }
  }
  const status = await loadVaultStatus()
  if (status.kind === "none") {
    const created = await createVault(password)
    if (created.ok === false) {
      return created
    }
  } else if (status.kind === "locked") {
    const unlocked = await unlockVault(password)
    if (unlocked.ok === false) {
      return unlocked
    }
  } else if (status.kind === "legacy") {
    return { ok: false, error: "legacy_pending" }
  } else if (status.kind === "newer") {
    return { ok: false, error: "newer_vault" }
  }
  const joined = await joinFamilyInVault({ familyId: opened.plain.familyId, seedB64: opened.plain.seedB64 })
  if (joined.ok === false) {
    return joined
  }
  await onJoined(opened.plain)
  const area = sessionArea()
  if (area !== null) {
    const record: PendingJoinRecord = {
      v: 1,
      state: "joined",
      familyId: opened.plain.familyId,
      savedAtMs: Date.now()
    }
    await area.set({ [SECURITY_PENDING_JOIN_KEY]: record })
  }
  return { ok: true, plain: opened.plain }
}

/**
 * EN: Resolves when the staged join completes (`joined`) or is cancelled / expires (`cancelled`).
 * JA: 預けた参加が完了（`joined`）または取り消し · 期限切れ（`cancelled`）になったら解決する。
 */
export function waitForPendingJoin(timeoutMs: number = PENDING_JOIN_TTL_MS): Promise<"joined" | "cancelled"> {
  return new Promise((resolve) => {
    let settled = false
    const finish = (outcome: "joined" | "cancelled"): void => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      chrome.storage.onChanged.removeListener(handler)
      resolve(outcome)
    }
    const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
      if (areaName !== "session" || !(SECURITY_PENDING_JOIN_KEY in changes)) {
        return
      }
      const next = parseRecord(changes[SECURITY_PENDING_JOIN_KEY]?.newValue)
      if (next === null) {
        finish("cancelled")
        return
      }
      if (next.state === "joined") {
        finish("joined")
      }
    }
    const timer = setTimeout(() => {
      finish("cancelled")
    }, timeoutMs)
    chrome.storage.onChanged.addListener(handler)
  })
}

/** EN: Fires when a join is staged, completed or cancelled. */
export function subscribePendingJoin(listener: () => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName === "session" && SECURITY_PENDING_JOIN_KEY in changes) {
      listener()
    }
  }
  chrome.storage.onChanged.addListener(handler)
  return () => {
    chrome.storage.onChanged.removeListener(handler)
  }
}
