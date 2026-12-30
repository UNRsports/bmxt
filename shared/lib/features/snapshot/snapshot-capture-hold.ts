/**
 * EN: Page side of chunked capture. Large bodies stay here until the extension pulls them.
 * JA: 分割取得のページ側。大きな本文は拡張機能が取りに来るまでここに保持する。
 */

import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"
import { SNAPSHOT_CAPTURE_CHUNK_UNITS, type SnapshotCaptureEnvelope } from "./snapshot-watch-message.ts"

const HOLD_MS = 120_000
const MAX_HELD = 3

type Held = { text: string; timer: ReturnType<typeof setTimeout> }

const held = new Map<string, Held>()

function newHeldId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  let out = ""
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0")
  }
  return out
}

function expireLater(id: string): ReturnType<typeof setTimeout> {
  return setTimeout(() => {
    held.delete(id)
  }, HOLD_MS)
}

export function releaseHeldCapture(id: string): void {
  const entry = held.get(id)
  if (entry !== undefined) {
    clearTimeout(entry.timer)
    held.delete(id)
  }
}

export function holdCapture(facts: SnapshotWatchPageFacts): SnapshotCaptureEnvelope {
  const text = facts.fullText
  if (text.length <= SNAPSHOT_CAPTURE_CHUNK_UNITS) {
    return { facts }
  }
  while (held.size >= MAX_HELD) {
    const oldest = held.keys().next().value
    if (oldest === undefined) {
      break
    }
    releaseHeldCapture(oldest)
  }
  const id = newHeldId()
  held.set(id, { text, timer: expireLater(id) })
  return { facts: { ...facts, fullText: "" }, held: { id, units: text.length } }
}

export function readHeldCaptureChunk(id: string, offset: number): string | null {
  const entry = held.get(id)
  if (entry === undefined || offset >= entry.text.length) {
    return null
  }
  clearTimeout(entry.timer)
  entry.timer = expireLater(id)
  let end = Math.min(entry.text.length, offset + SNAPSHOT_CAPTURE_CHUNK_UNITS)
  const last = entry.text.charCodeAt(end - 1)
  if (end < entry.text.length && last >= 0xd800 && last <= 0xdbff) {
    end -= 1
  }
  return entry.text.slice(offset, end)
}
