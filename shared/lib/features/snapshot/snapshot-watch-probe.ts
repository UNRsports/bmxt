import { throwIfTransferCancelled, type TransferScope } from "../file-transfer/transfer-scope.ts"
import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { ensurePageContentScript } from "../page-scripting/ensure-content-script"
import type { SnapshotRuleSelection } from "./snapshot-rule-types.ts"
import { SNAPSHOT_WATCH_CAPTURE_MAX_BYTES } from "./snapshot-spec.gen.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"
import {
  SNAPSHOT_CAPTURE_CHUNK_UNITS,
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotCaptureEnvelope,
  isSnapshotSelectorCandidates,
  type SnapshotCaptureChunkMessage,
  type SnapshotCaptureEnvelope,
  type SnapshotCaptureReleaseMessage,
  type SnapshotSelectorCandidates,
  type SnapshotWatchCandidatesMessage,
  type SnapshotWatchProbeMessage
} from "./snapshot-watch-message.ts"

/** EN: Budget for each step of a capture. A timeout fails the capture; nothing partial is kept. */
const CAPTURE_STEP_TIMEOUT_MS = 30_000

export type SnapshotCaptureResult =
  | { ok: true; facts: SnapshotWatchPageFacts }
  | { ok: false; reason: "timeout" | "failed" }

class CaptureTimeout extends Error {}

async function askTab(tabId: number, message: unknown): Promise<unknown> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new CaptureTimeout()), CAPTURE_STEP_TIMEOUT_MS)
  })
  try {
    return await Promise.race([chrome.tabs.sendMessage(tabId, message, { frameId: 0 }), timeout])
  } finally {
    clearTimeout(timer)
  }
}

function releaseCapture(tabId: number, id: string): void {
  const message: SnapshotCaptureReleaseMessage = { channel: SNAPSHOT_WATCH_CHANNEL, op: "capture_release", id }
  void chrome.tabs.sendMessage(tabId, message, { frameId: 0 }).catch(() => undefined)
}

/** EN: Pull the body a page is holding, one chunk at a time. */
export async function pullSnapshotCapture(
  tabId: number,
  envelope: SnapshotCaptureEnvelope,
  scope?: TransferScope
): Promise<SnapshotCaptureResult> {
  const held = envelope.held
  if (held === undefined) {
    return { ok: true, facts: envelope.facts }
  }
  const parts: string[] = []
  let offset = 0
  try {
    while (offset < held.units) {
      throwIfTransferCancelled(scope)
      const message: SnapshotCaptureChunkMessage = {
        channel: SNAPSHOT_WATCH_CHANNEL,
        op: "capture_chunk",
        id: held.id,
        offset
      }
      const chunk = await askTab(tabId, message)
      if (typeof chunk !== "string" || chunk.length === 0 || chunk.length > SNAPSHOT_CAPTURE_CHUNK_UNITS) {
        return { ok: false, reason: "failed" }
      }
      offset += chunk.length
      if (offset > held.units) {
        return { ok: false, reason: "failed" }
      }
      parts.push(chunk)
    }
  } catch (error) {
    throwIfTransferCancelled(scope)
    return { ok: false, reason: error instanceof CaptureTimeout ? "timeout" : "failed" }
  } finally {
    releaseCapture(tabId, held.id)
  }
  const fullText = parts.join("")
  if (exceedsUtf8Bytes(fullText, SNAPSHOT_WATCH_CAPTURE_MAX_BYTES)) {
    return { ok: false, reason: "failed" }
  }
  return { ok: true, facts: { ...envelope.facts, fullText } }
}

export async function captureSnapshotTab(
  tabId: number,
  maxBytes: number,
  rule?: SnapshotRuleSelection,
  scope?: TransferScope
): Promise<SnapshotCaptureResult> {
  const ready = await ensurePageContentScript(tabId)
  if (!ready) {
    return { ok: false, reason: "failed" }
  }
  const message: SnapshotWatchProbeMessage = {
    channel: SNAPSHOT_WATCH_CHANNEL,
    op: "probe",
    maxBytes: Math.min(maxBytes, SNAPSHOT_WATCH_CAPTURE_MAX_BYTES),
    rule
  }
  let response: unknown
  try {
    response = await askTab(tabId, message)
  } catch (error) {
    return { ok: false, reason: error instanceof CaptureTimeout ? "timeout" : "failed" }
  }
  if (!isSnapshotCaptureEnvelope(response)) {
    return { ok: false, reason: "failed" }
  }
  return await pullSnapshotCapture(tabId, response, scope)
}

export async function probeSnapshotWatchTab(
  tabId: number,
  rule?: SnapshotRuleSelection,
  scope?: TransferScope
): Promise<SnapshotWatchPageFacts | null> {
  const captured = await captureSnapshotTab(tabId, SNAPSHOT_WATCH_CAPTURE_MAX_BYTES, rule, scope)
  return captured.ok ? captured.facts : null
}

export async function listSnapshotSelectorCandidates(tabId: number): Promise<SnapshotSelectorCandidates | null> {
  const ready = await ensurePageContentScript(tabId)
  if (!ready) {
    return null
  }
  try {
    const message: SnapshotWatchCandidatesMessage = { channel: SNAPSHOT_WATCH_CHANNEL, op: "candidates" }
    const response: unknown = await chrome.tabs.sendMessage(tabId, message)
    return isSnapshotSelectorCandidates(response) ? response : null
  } catch {
    return null
  }
}
