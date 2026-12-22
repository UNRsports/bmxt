/**
 * EN: `bmxt setup` claim API client (todo §33) — `POST /v1/setup/claim`, `POST /v1/setup/claim/<id>`
 *     (POST so Chrome always sends the extension `Origin`; GETs to permitted hosts omit it).
 *     Background only (extension origin is required by the door). Responses are validated here.
 * JA: `bmxt setup` の claim API クライアント（todo §33）。background 専用（door は拡張オリジン必須）。
 *     応答の検証はここで行う。
 */

import { exceedsUtf8Bytes } from "../../../format/utf8-text.ts"
import { doorFetch } from "./door-fetch.ts"

const CLAIM_TIMEOUT_MS = 5000
const MAX_RESPONSE_BYTES = 8192

export type DoorSetupFailure =
  | "unavailable"
  | "expired"
  | "forbidden"
  | "conflict"
  | "rejected"
  | "network"

export type DoorSetupClaimRequest = {
  claimToken: string
  extPublicB64: string
  extVersion: string
  features: readonly string[]
  browser: string
  deviceId: string
  settingsCustomized: boolean
}

export type DoorSetupClaimAccepted = {
  claimId: string
  daemonPublicB64: string
}

export type DoorSetupSealedResult = {
  ivB64: string
  ciphertextB64: string
}

export type DoorSetupClaimOutcome =
  | { ok: true; accepted: DoorSetupClaimAccepted }
  | { ok: false; failure: DoorSetupFailure }

export type DoorSetupPollOutcome =
  | { ok: true; pending: true }
  | { ok: true; pending: false; sealed: DoorSetupSealedResult }
  | { ok: false; failure: DoorSetupFailure }

function isBoundedString(value: unknown, maxBytes: number): value is string {
  return typeof value === "string" && value.length > 0 && !exceedsUtf8Bytes(value, maxBytes)
}

async function readJsonObject(res: Response): Promise<Record<string, unknown> | null> {
  let text: string
  try {
    text = await res.text()
  } catch {
    return null
  }
  if (text.length === 0 || exceedsUtf8Bytes(text, MAX_RESPONSE_BYTES)) {
    return null
  }
  try {
    const parsed: unknown = JSON.parse(text)
    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
      return null
    }
    return parsed as Record<string, unknown>
  } catch {
    return null
  }
}

/** EN: Map door error status + `{ error }` code to a closed failure kind. */
export function classifyDoorSetupError(status: number, errorCode: unknown): DoorSetupFailure {
  if (status === 404) {
    return "unavailable"
  }
  if (status === 410) {
    return "expired"
  }
  if (status === 409) {
    return "conflict"
  }
  if (status === 403) {
    return errorCode === "rejected" ? "rejected" : "forbidden"
  }
  return "network"
}

async function fetchWithTimeout(path: string, init: RequestInit): Promise<Response | null> {
  const controller = new AbortController()
  const timer = setTimeout(() => {
    controller.abort()
  }, CLAIM_TIMEOUT_MS)
  try {
    return await doorFetch(path, { ...init, signal: controller.signal, referrerPolicy: "no-referrer" })
  } catch {
    return null
  } finally {
    clearTimeout(timer)
  }
}

export async function postDoorSetupClaim(request: DoorSetupClaimRequest): Promise<DoorSetupClaimOutcome> {
  const res = await fetchWithTimeout("/v1/setup/claim", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(request)
  })
  if (res === null) {
    return { ok: false, failure: "network" }
  }
  const body = await readJsonObject(res)
  if (res.status !== 200) {
    return { ok: false, failure: classifyDoorSetupError(res.status, body?.error) }
  }
  if (body === null || !isBoundedString(body.claimId, 32) || !isBoundedString(body.daemonPublicB64, 128)) {
    return { ok: false, failure: "network" }
  }
  return {
    ok: true,
    accepted: { claimId: body.claimId, daemonPublicB64: body.daemonPublicB64 }
  }
}

export async function pollDoorSetupClaim(claimId: string): Promise<DoorSetupPollOutcome> {
  const res = await fetchWithTimeout(`/v1/setup/claim/${encodeURIComponent(claimId)}`, {
    method: "POST"
  })
  if (res === null) {
    return { ok: false, failure: "network" }
  }
  const body = await readJsonObject(res)
  if (res.status === 202) {
    return { ok: true, pending: true }
  }
  if (res.status !== 200) {
    return { ok: false, failure: classifyDoorSetupError(res.status, body?.error) }
  }
  if (body === null || !isBoundedString(body.ivB64, 32) || !isBoundedString(body.ciphertextB64, 4096)) {
    return { ok: false, failure: "network" }
  }
  return {
    ok: true,
    pending: false,
    sealed: { ivB64: body.ivB64, ciphertextB64: body.ciphertextB64 }
  }
}
