/**
 * EN: Vault host I/O (todo §38.K-2). Reads the raw stored values `bmxt-vault` interprets, calls it,
 *     and executes the returned effects by `kind` only. Which operation is allowed in which state,
 *     the order of the checks and what gets stored are all Rust (`bmxt_vault::ops`).
 * JA: 金庫のホスト側の入出力（todo §38.K-2）。`bmxt-vault` が解釈する生の保存値を読んで渡し、
 *     返ってきた効果を `kind` だけで実行する。どの状態で何を許すか · 確認の順序 · 何を保存するかは
 *     すべて Rust（`bmxt_vault::ops`）。
 */

import { ensureBmxtCore, wasmPasswordDialogueStep, wasmVaultOp } from "../../bmxt-core/wasm-host.ts"
import { CLI_SETUP_SESSION_KEY } from "../../cli-setup/setup-session-store.ts"
import {
  SECURITY_PENDING_JOIN_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SYNC_DISCOVERY_CACHE_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY
} from "../../extension-storage/keys.ts"
import { bytesToBase64Url, randomBytes } from "../../sync/crypto/bytes.ts"
import { rekeySecurityState } from "../host/security-ops.ts"
import { runSecurityExclusive, writeSecuritySlot, type SecurityStoreSlot } from "../host/storage-io.ts"

/** EN: Same length as Rust `bmxt_vault::ops::VAULT_ENTROPY_BYTES`. */
const VAULT_ENTROPY_BYTES = 96

/** EN: Same field names as Rust `bmxt_vault::ops::VaultStorage`; `undefined` = key absent. */
type VaultStorageInput = {
  legacyMembership: boolean
  sessionAvailable: boolean
  vaultRecord?: unknown
  unlocked?: unknown
  pendingJoin?: unknown
}

/** EN: Inviting device reported by a completed join (no secret material). */
export type JoinedPeer = { familyId: string; fromDeviceId: string; fromDisplayName: string }

export type VaultEffectHooks = {
  onJoinedPeer?: (peer: JoinedPeer) => Promise<void>
}

/** EN: Result object of one op: `{ ok: true, ... }` or `{ ok: false, error, keyGen? }`. */
export type VaultOpResult = Record<string, unknown> & { ok: boolean }

type SlotTarget = { area: "local" | "session"; key: string }

/** EN: Slots the vault owns; everything else is a BMXt-gate slot and may only be removed. */
const VAULT_SLOT_TARGETS: Readonly<Record<string, SlotTarget>> = {
  vault_record: { area: "local", key: SECURITY_VAULT_KEY },
  unlocked: { area: "session", key: SECURITY_UNLOCKED_KEY },
  pending_join: { area: "session", key: SECURITY_PENDING_JOIN_KEY },
  family_membership: { area: "local", key: SYNC_FAMILY_MEMBERSHIP_KEY },
  discovery_cache: { area: "local", key: SYNC_DISCOVERY_CACHE_KEY },
  setup_session: { area: "session", key: CLI_SETUP_SESSION_KEY }
}

const GATE_SLOTS: readonly SecurityStoreSlot[] = ["roster", "peer_grants", "window_grants", "grant_alert"]

/** EN: Slots that may only be removed through a vault effect (never given a value). */
const REMOVE_ONLY_SLOTS: readonly string[] = ["family_membership", "discovery_cache", "setup_session"]

function isObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value)
}

function sessionArea(): chrome.storage.StorageArea | null {
  if (typeof chrome === "undefined" || chrome.storage?.session === undefined) {
    return null
  }
  return chrome.storage.session
}

function areaOf(name: "local" | "session"): chrome.storage.StorageArea | null {
  return name === "local" ? chrome.storage.local : sessionArea()
}

function isGateSlot(slot: string): slot is SecurityStoreSlot {
  return (GATE_SLOTS as readonly string[]).includes(slot)
}

/** EN: 96 random bytes (base64url) for the salt, nonces, Family id and seed Rust may need. */
export function vaultEntropyB64(): string {
  return bytesToBase64Url(randomBytes(VAULT_ENTROPY_BYTES))
}

/** EN: One read of the stored values the vault interprets (nothing is interpreted here). */
export async function readVaultStorage(): Promise<VaultStorageInput> {
  const session = sessionArea()
  const [local, sess] = await Promise.all([
    chrome.storage.local.get([SECURITY_VAULT_KEY, SYNC_FAMILY_MEMBERSHIP_KEY]),
    session === null
      ? Promise.resolve({} as Record<string, unknown>)
      : session.get([SECURITY_UNLOCKED_KEY, SECURITY_PENDING_JOIN_KEY])
  ])
  return {
    legacyMembership: local[SYNC_FAMILY_MEMBERSHIP_KEY] !== undefined,
    sessionAvailable: session !== null,
    vaultRecord: local[SECURITY_VAULT_KEY],
    unlocked: sess[SECURITY_UNLOCKED_KEY],
    pendingJoin: sess[SECURITY_PENDING_JOIN_KEY]
  }
}

async function storeSlot(slot: string, value: unknown): Promise<void> {
  if (isGateSlot(slot)) {
    if (value !== null) {
      throw new Error(`vault effect tried to write the BMXt-gate slot ${slot}`)
    }
    await runSecurityExclusive(() => writeSecuritySlot(slot, null))
    return
  }
  const target = VAULT_SLOT_TARGETS[slot]
  if (target === undefined) {
    throw new Error(`unknown vault slot ${slot}`)
  }
  if (value !== null && REMOVE_ONLY_SLOTS.includes(slot)) {
    throw new Error(`vault effect tried to write the remove-only slot ${slot}`)
  }
  const area = areaOf(target.area)
  if (area === null) {
    return
  }
  if (value === null) {
    await area.remove(target.key)
    return
  }
  await area.set({ [target.key]: value })
}

function decodeJoinedPeer(effect: Record<string, unknown>): JoinedPeer | null {
  const { familyId, fromDeviceId, fromDisplayName } = effect
  if (typeof familyId !== "string" || typeof fromDeviceId !== "string" || typeof fromDisplayName !== "string") {
    return null
  }
  return { familyId, fromDeviceId, fromDisplayName }
}

/**
 * EN: Execute effects in order, dispatching only on `kind`. Unknown kinds are a contract break
 *     between this host and the WASM build and stop the run.
 * JA: 効果を順に `kind` だけで実行する。未知の `kind` はホストと WASM の不整合なので止める。
 */
export async function applyVaultEffects(effects: readonly unknown[], hooks: VaultEffectHooks): Promise<void> {
  for (const effect of effects) {
    if (!isObject(effect)) {
      throw new Error("malformed vault effect")
    }
    switch (effect.kind) {
      case "store": {
        if (typeof effect.slot !== "string") {
          throw new Error("vault store effect without a slot")
        }
        await storeSlot(effect.slot, effect.value ?? null)
        break
      }
      case "rekey": {
        if (typeof effect.previous !== "string" || typeof effect.next !== "string") {
          throw new Error("malformed vault rekey effect")
        }
        await rekeySecurityState(effect.previous, effect.next)
        break
      }
      case "joined_peer": {
        const peer = decodeJoinedPeer(effect)
        if (peer === null) {
          throw new Error("malformed vault joined_peer effect")
        }
        if (hooks.onJoinedPeer !== undefined) {
          await hooks.onJoinedPeer(peer)
        }
        break
      }
      default:
        throw new Error(`unknown vault effect ${String(effect.kind)}`)
    }
  }
}

let chain: Promise<unknown> = Promise.resolve()

/**
 * EN: Serialize read → decide → write across vault operations in this context. Separate from
 *     `runSecurityExclusive` because the `rekey` effect itself runs on that chain.
 * JA: このコンテキストの金庫操作で「読む → 決める → 書く」を直列化する。`rekey` 効果が
 *     `runSecurityExclusive` の上で動くため、そちらとは別の鎖にする。
 */
export function runVaultExclusive<T>(task: () => Promise<T>): Promise<T> {
  const next = chain.then(task, task)
  chain = next.catch(() => undefined)
  return next
}

const INPUT_FAILED: VaultOpResult = { ok: false, error: "bad_input" }

/** EN: Decode the reply of `vault_op` without interpreting the result. */
function decodeOpReply(raw: string): { result: VaultOpResult; effects: readonly unknown[] } {
  let reply: unknown
  try {
    reply = JSON.parse(raw)
  } catch {
    return { result: INPUT_FAILED, effects: [] }
  }
  if (!isObject(reply) || reply.ok !== true || !isObject(reply.result) || !Array.isArray(reply.effects)) {
    return { result: INPUT_FAILED, effects: [] }
  }
  const result = reply.result
  if (typeof result.ok !== "boolean") {
    return { result: INPUT_FAILED, effects: [] }
  }
  return { result: { ...result, ok: result.ok }, effects: reply.effects }
}

/**
 * EN: Run one vault operation: read → Rust → apply effects. `secretA` / `secretB` are typed
 *     passwords for this call only (`""` when the op takes none).
 * JA: 金庫の操作を 1 回実行する（読む → Rust → 効果を実行）。`secretA` / `secretB` はこの呼び出しだけの
 *     パスワード（不要な操作では `""`）。
 */
export function runVaultOp(
  op: Record<string, unknown>,
  secretA: string,
  secretB: string,
  hooks: VaultEffectHooks = {},
  nowMs: number = Date.now()
): Promise<VaultOpResult> {
  return runVaultExclusive(async () => {
    const storage = await readVaultStorage()
    await ensureBmxtCore()
    const raw = wasmVaultOp(JSON.stringify(storage), JSON.stringify(op), secretA, secretB, vaultEntropyB64(), nowMs)
    const { result, effects } = decodeOpReply(raw)
    await applyVaultEffects(effects, hooks)
    return result
  })
}

const VAULT_EFFECT_KINDS: readonly string[] = ["store", "rekey", "joined_peer"]

export type PasswordDialogueSecrets = { answer: string; heldCurrent: string; heldFirst: string }

/**
 * EN: One `password` dialogue step: read → Rust → execute the vault effects. Returns the raw reply;
 *     the dialogue itself handles the secret effects (`hold` / `forget`) and the turn.
 * JA: `password` の対話の 1 手（読む → Rust → 金庫の効果を実行）。生の返り値を返し、秘密の効果
 *     （`hold` / `forget`）と turn は対話側が扱う。
 */
export function runPasswordDialogueStep(
  stateJson: string,
  eventJson: string,
  secrets: PasswordDialogueSecrets,
  hooks: VaultEffectHooks = {},
  nowMs: number = Date.now()
): Promise<string> {
  return runVaultExclusive(async () => {
    const storage = await readVaultStorage()
    await ensureBmxtCore()
    const raw = wasmPasswordDialogueStep(
      stateJson,
      eventJson,
      JSON.stringify(storage),
      secrets,
      vaultEntropyB64(),
      nowMs
    )
    let reply: unknown
    try {
      reply = JSON.parse(raw)
    } catch {
      return raw
    }
    if (isObject(reply) && Array.isArray(reply.effects)) {
      const vaultEffects = reply.effects.filter(
        (effect: unknown) => isObject(effect) && typeof effect.kind === "string" && VAULT_EFFECT_KINDS.includes(effect.kind)
      )
      await applyVaultEffects(vaultEffects, hooks)
    }
    return raw
  })
}

/** EN: Same as `subscribeVaultChanges`; does nothing in a context without storage events. */
export function subscribeVaultChangesIfAvailable(listener: () => void): () => void {
  if (typeof chrome === "undefined" || chrome.storage?.onChanged === undefined) {
    return () => {}
  }
  return subscribeVaultChanges(listener)
}

/**
 * EN: Fires when the vault, unlocked state or legacy membership changes in any context.
 * JA: いずれかのコンテキストで金庫 · 解錠状態 · 旧参加情報が変わったときに呼ばれる。
 */
export function subscribeVaultChanges(listener: () => void): () => void {
  const handler = (changes: Record<string, chrome.storage.StorageChange>, areaName: string): void => {
    if (areaName === "local" && (SECURITY_VAULT_KEY in changes || SYNC_FAMILY_MEMBERSHIP_KEY in changes)) {
      listener()
      return
    }
    if (areaName === "session" && SECURITY_UNLOCKED_KEY in changes) {
      listener()
    }
  }
  chrome.storage.onChanged.addListener(handler)
  return () => {
    chrome.storage.onChanged.removeListener(handler)
  }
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
