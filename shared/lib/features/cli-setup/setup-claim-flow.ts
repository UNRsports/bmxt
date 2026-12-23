/**
 * EN: Background-side `bmxt setup` claim flow (todo §33): claim → SAS on the page → poll until the
 *     terminal approves → open the sealed Family secret → join. Dependencies are injected so the
 *     state machine is unit-testable without chrome.* or the network.
 * JA: background 側の `bmxt setup` 引き換えフロー（todo §33）。claim → ページに SAS → 端末承認まで
 *     ポーリング → 暗号化された Family 秘密を復号 → 参加。依存は注入し、chrome.* やネットワーク無しで
 *     状態機械をテストできるようにする。
 */

import { exceedsUtf8Bytes, utf8ByteLength } from "../format/utf8-text.ts"
import type {
  DoorSetupClaimOutcome,
  DoorSetupClaimRequest,
  DoorSetupFailure,
  DoorSetupPollOutcome,
  DoorSetupSealedResult
} from "../sync/handshake/localhost/door-setup-claim.ts"
import { parseSeedB64 } from "../sync/crypto/family-crypto.ts"
import { isWellFormedClaimToken, isWellFormedOpaqueId, type SetupEphemeral, type SetupKeys } from "./setup-claim-crypto.ts"

export const SETUP_CLAIM_TTL_MS = 5 * 60 * 1000
export const SETUP_SESSION_TTL_MS = 10 * 60 * 1000
const SESSION_EXPIRY_SKEW_MS = 60 * 1000
const POLL_INTERVAL_MS = 1000
const MAX_FEATURES = 64
const FEATURE_PATTERN = /^[a-z0-9_]{1,48}$/

export type SetupPageError =
  | DoorSetupFailure
  | "join_failed"
  | "invalid"
  | "busy"
  | "vault_locked"
  | "key_generation"

/** EN: Key generation this build accepts from `bmxt setup` (todo §36; absent = 1 = legacy). */
export const SETUP_CLAIM_KEY_GENERATION = 2

export type SetupPageState =
  | { state: "claiming" }
  | { state: "sas"; sas: string }
  | { state: "joined" }
  | { state: "opened" }
  | { state: "error"; error: SetupPageError }

export type SetupClaimResult = {
  familyId: string
  seedB64: string
  fromDeviceId: string
  fromDisplayName: string
  setupSessionId: string
  sessionExpiresAtMs: number
  cliVersion: string
  features: string[]
}

export type SetupClaimFlowDeps = {
  claim: (request: DoorSetupClaimRequest) => Promise<DoorSetupClaimOutcome>
  poll: (claimId: string) => Promise<DoorSetupPollOutcome>
  generateEphemeral: () => Promise<SetupEphemeral>
  deriveKeys: (args: { ephemeral: SetupEphemeral; token: string; daemonPublicB64: string }) => Promise<SetupKeys | null>
  openResult: (keys: SetupKeys, claimId: string, sealed: DoorSetupSealedResult) => Promise<unknown>
  join: (result: SetupClaimResult) => Promise<boolean>
  sleep: (ms: number) => Promise<void>
  now: () => number
  isCancelled: () => boolean
  extVersion: string
  features: readonly string[]
  browser: string
  deviceId: string
  settingsCustomized: boolean
}

function isBoundedString(value: unknown, minBytes: number, maxBytes: number): value is string {
  return typeof value === "string" && utf8ByteLength(value) >= minBytes && !exceedsUtf8Bytes(value, maxBytes)
}

/**
 * EN: `keyGen` of a decrypted result (absent → 1), or null when it is not an integer.
 * JA: 復号済み結果の `keyGen`（無ければ 1）。整数でなければ null。
 */
export function setupClaimKeyGeneration(raw: unknown): number | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const keyGen = (raw as Record<string, unknown>).keyGen
  if (keyGen === undefined) {
    return 1
  }
  if (typeof keyGen !== "number" || !Number.isSafeInteger(keyGen)) {
    return null
  }
  return keyGen
}

/**
 * EN: Validate the decrypted result (authenticated, but still treated as external input).
 * JA: 復号済み結果を検証する（認証済みでも外部入力として扱う）。
 */
export function parseSetupClaimResult(raw: unknown, nowMs: number): SetupClaimResult | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const record = raw as Record<string, unknown>
  if (record.v !== 1) {
    return null
  }
  if (setupClaimKeyGeneration(record) !== SETUP_CLAIM_KEY_GENERATION) {
    return null
  }
  if (!isBoundedString(record.familyId, 8, 128)) {
    return null
  }
  if (!isBoundedString(record.seedB64, 1, 128) || parseSeedB64(record.seedB64) === null) {
    return null
  }
  if (!isBoundedString(record.fromDeviceId, 1, 128)) {
    return null
  }
  if (!isBoundedString(record.fromDisplayName, 0, 128)) {
    return null
  }
  if (!isWellFormedOpaqueId(record.setupSessionId)) {
    return null
  }
  const expiresAt = record.sessionExpiresAtMs
  if (typeof expiresAt !== "number" || !Number.isFinite(expiresAt)) {
    return null
  }
  if (expiresAt <= nowMs || expiresAt > nowMs + SETUP_SESSION_TTL_MS + SESSION_EXPIRY_SKEW_MS) {
    return null
  }
  if (!isBoundedString(record.cliVersion, 1, 32)) {
    return null
  }
  if (!Array.isArray(record.features) || record.features.length > MAX_FEATURES) {
    return null
  }
  const features: string[] = []
  for (const item of record.features) {
    if (typeof item !== "string" || !FEATURE_PATTERN.test(item)) {
      return null
    }
    features.push(item)
  }
  return {
    familyId: record.familyId,
    seedB64: record.seedB64,
    fromDeviceId: record.fromDeviceId,
    fromDisplayName: record.fromDisplayName,
    setupSessionId: record.setupSessionId,
    sessionExpiresAtMs: expiresAt,
    cliVersion: record.cliVersion,
    features
  }
}

/**
 * EN: Run one claim. Emits page states; returns the joined result or null on failure/cancel.
 * JA: 1 回の引き換えを実行する。ページ状態を通知し、参加結果か null（失敗・中止）を返す。
 */
export async function runSetupClaimFlow(
  token: string,
  deps: SetupClaimFlowDeps,
  emit: (state: SetupPageState) => void
): Promise<SetupClaimResult | null> {
  if (!isWellFormedClaimToken(token)) {
    emit({ state: "error", error: "invalid" })
    return null
  }
  const deadline = deps.now() + SETUP_CLAIM_TTL_MS
  emit({ state: "claiming" })

  const ephemeral = await deps.generateEphemeral()
  const claimed = await deps.claim({
    claimToken: token,
    extPublicB64: ephemeral.publicB64,
    extVersion: deps.extVersion,
    features: deps.features,
    browser: deps.browser,
    deviceId: deps.deviceId,
    settingsCustomized: deps.settingsCustomized
  })
  if (claimed.ok === false) {
    emit({ state: "error", error: claimed.failure })
    return null
  }
  const claimId = claimed.accepted.claimId
  if (!isWellFormedOpaqueId(claimId)) {
    emit({ state: "error", error: "network" })
    return null
  }
  const keys = await deps.deriveKeys({
    ephemeral,
    token,
    daemonPublicB64: claimed.accepted.daemonPublicB64
  })
  if (keys === null) {
    emit({ state: "error", error: "forbidden" })
    return null
  }
  emit({ state: "sas", sas: keys.sas })

  let sealed: DoorSetupSealedResult | null = null
  while (sealed === null) {
    if (deps.isCancelled()) {
      return null
    }
    if (deps.now() >= deadline) {
      emit({ state: "error", error: "expired" })
      return null
    }
    const polled = await deps.poll(claimId)
    if (polled.ok === false) {
      emit({ state: "error", error: polled.failure })
      return null
    }
    if (polled.pending === true) {
      await deps.sleep(POLL_INTERVAL_MS)
      continue
    }
    sealed = polled.sealed
  }

  const opened = await deps.openResult(keys, claimId, sealed)
  const keyGen = setupClaimKeyGeneration(opened)
  if (keyGen !== null && keyGen !== SETUP_CLAIM_KEY_GENERATION) {
    emit({ state: "error", error: "key_generation" })
    return null
  }
  const result = parseSetupClaimResult(opened, deps.now())
  if (result === null) {
    emit({ state: "error", error: "join_failed" })
    return null
  }
  const joined = await deps.join(result)
  if (!joined) {
    emit({ state: "error", error: "join_failed" })
    return null
  }
  emit({ state: "joined" })
  return result
}
