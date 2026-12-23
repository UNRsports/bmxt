/**
 * EN: File transport for Family invite tokens (`bmxt-inv2.…`, password-sealed; todo §36).
 * JA: Family 招待トークン（`bmxt-inv2.…` · パスワードで封印 · todo §36）のファイル輸送。
 */

import { exceedsUtf8Bytes } from "../../../format/utf8-text.ts"
import { scanInviteToken } from "../../discovery/invite-codec.ts"
import { formatBmxtTicketStamp } from "./ticket-stamp.ts"

export const FAMILY_INVITE_FILE_KIND = "bmxt-family-invite" as const
export const FAMILY_INVITE_FILE_VERSION = 1 as const

const MAX_FILE_BYTES = 16_384

export type FamilyInviteFileDocument = {
  v: typeof FAMILY_INVITE_FILE_VERSION
  kind: typeof FAMILY_INVITE_FILE_KIND
  code: string
}

export type FamilyInviteFileParseResult =
  | { ok: true; code: string }
  | { ok: false; reason: "empty" | "tooLarge" | "invalidJson" | "invalidShape" | "invalidCode" | "legacyCode" }

function extractInviteCode(raw: string): string | null {
  const scan = scanInviteToken(raw)
  if (scan.kind !== "v2") {
    return null
  }
  return scan.code
}

function codeFailure(raw: string): FamilyInviteFileParseResult {
  if (scanInviteToken(raw).kind === "legacy") {
    return { ok: false, reason: "legacyCode" }
  }
  return { ok: false, reason: "invalidCode" }
}

/**
 * EN: Example: `bmxt-20261117-114200-invite.json`
 * JA: 例: `bmxt-20261117-114200-invite.json`
 */
export function familyInviteFileName(now: Date = new Date()): string {
  return `bmxt-${formatBmxtTicketStamp(now)}-invite.json`
}

export function buildFamilyInviteFileDocument(args: {
  code: string
}): FamilyInviteFileDocument | null {
  const code = extractInviteCode(args.code)
  if (code === null) {
    return null
  }
  return {
    v: FAMILY_INVITE_FILE_VERSION,
    kind: FAMILY_INVITE_FILE_KIND,
    code
  }
}

export function buildFamilyInviteFileJson(args: { code: string }): string | null {
  const doc = buildFamilyInviteFileDocument(args)
  if (doc === null) {
    return null
  }
  return `${JSON.stringify(doc, null, 2)}\n`
}

export function parseFamilyInviteFileText(raw: string): FamilyInviteFileParseResult {
  if (typeof raw !== "string") {
    return { ok: false, reason: "empty" }
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    return { ok: false, reason: "empty" }
  }
  if (exceedsUtf8Bytes(trimmed, MAX_FILE_BYTES)) {
    return { ok: false, reason: "tooLarge" }
  }

  if (trimmed.startsWith("{")) {
    let parsed: unknown
    try {
      parsed = JSON.parse(trimmed) as unknown
    } catch {
      return { ok: false, reason: "invalidJson" }
    }
    if (parsed === null || typeof parsed !== "object") {
      return { ok: false, reason: "invalidShape" }
    }
    const o = parsed as Record<string, unknown>
    if (o.v !== FAMILY_INVITE_FILE_VERSION) {
      return { ok: false, reason: "invalidShape" }
    }
    if (o.kind !== FAMILY_INVITE_FILE_KIND) {
      return { ok: false, reason: "invalidShape" }
    }
    if (typeof o.code !== "string") {
      return { ok: false, reason: "invalidShape" }
    }
    const code = extractInviteCode(o.code)
    if (code === null) {
      return codeFailure(o.code)
    }
    return { ok: true, code }
  }

  const bare = extractInviteCode(trimmed)
  if (bare === null) {
    return codeFailure(trimmed)
  }
  return { ok: true, code: bare }
}

export function downloadFamilyInviteFile(args: {
  code: string
  now?: Date
}): string | null {
  const json = buildFamilyInviteFileJson(args)
  if (json === null) {
    return null
  }
  if (typeof document === "undefined") {
    return null
  }
  const filename = familyInviteFileName(args.now)
  const blob = new Blob([json], { type: "application/json" })
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
  return filename
}
