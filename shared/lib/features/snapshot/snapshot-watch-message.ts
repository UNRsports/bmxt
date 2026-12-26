import type { SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"

export const SNAPSHOT_WATCH_CHANNEL = "bmxt-snapshot-watch" as const

export type SnapshotWatchHelloRequest = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "hello"
  url: string
}

export type SnapshotWatchScanRequest = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "scan"
  url: string
  mode: SnapshotWatchCaptureMode
  text: string
  facts: SnapshotWatchPageFacts
}

export type SnapshotWatchArmMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "arm"
  url: string
  mode: SnapshotWatchCaptureMode
}

export type SnapshotWatchDisarmMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "disarm"
}

export type SnapshotWatchProbeMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "probe"
  maxBytes: number
}

const MAX_WATCH_URL_CHARS = 2048
const MAX_WATCH_SCAN_CHARS = 1_500_000

export function isSnapshotWatchPageFacts(raw: unknown): raw is SnapshotWatchPageFacts {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchPageFacts>
  return (
    o.probeOk === true &&
    typeof o.fullText === "string" &&
    typeof o.viewportText === "string" &&
    typeof o.fullTextBytes === "number" &&
    Number.isFinite(o.fullTextBytes) &&
    typeof o.viewportTextBytes === "number" &&
    Number.isFinite(o.viewportTextBytes) &&
    typeof o.scrollHeight === "number" &&
    Number.isFinite(o.scrollHeight) &&
    typeof o.clientHeight === "number" &&
    Number.isFinite(o.clientHeight) &&
    typeof o.innerScroller === "boolean" &&
    typeof o.virtualizedHint === "boolean" &&
    typeof o.fullContainsViewport === "boolean" &&
    typeof o.title === "string" &&
    typeof o.url === "string" &&
    typeof o.scrollTop === "number" &&
    Number.isFinite(o.scrollTop) &&
    (o.scrollerKind === "window" || o.scrollerKind === "element")
  )
}

export function isSnapshotWatchHelloRequest(raw: unknown): raw is SnapshotWatchHelloRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchHelloRequest>
  return (
    o.channel === SNAPSHOT_WATCH_CHANNEL &&
    o.op === "hello" &&
    typeof o.url === "string" &&
    o.url.length > 0 &&
    o.url.length <= MAX_WATCH_URL_CHARS
  )
}

export function isSnapshotWatchScanRequest(raw: unknown): raw is SnapshotWatchScanRequest {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchScanRequest>
  return (
    o.channel === SNAPSHOT_WATCH_CHANNEL &&
    o.op === "scan" &&
    typeof o.url === "string" &&
    o.url.length > 0 &&
    o.url.length <= MAX_WATCH_URL_CHARS &&
    (o.mode === "full-document" || o.mode === "viewport-stitch") &&
    typeof o.text === "string" &&
    o.text.length <= MAX_WATCH_SCAN_CHARS &&
    isSnapshotWatchPageFacts(o.facts)
  )
}

export function isSnapshotWatchArmMessage(raw: unknown): raw is SnapshotWatchArmMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchArmMessage>
  return (
    o.channel === SNAPSHOT_WATCH_CHANNEL &&
    o.op === "arm" &&
    typeof o.url === "string" &&
    (o.mode === "full-document" || o.mode === "viewport-stitch")
  )
}

export function isSnapshotWatchDisarmMessage(raw: unknown): raw is SnapshotWatchDisarmMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchDisarmMessage>
  return o.channel === SNAPSHOT_WATCH_CHANNEL && o.op === "disarm"
}

export function isSnapshotWatchProbeMessage(raw: unknown): raw is SnapshotWatchProbeMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchProbeMessage>
  return (
    o.channel === SNAPSHOT_WATCH_CHANNEL &&
    o.op === "probe" &&
    typeof o.maxBytes === "number" &&
    Number.isFinite(o.maxBytes) &&
    o.maxBytes > 0 &&
    o.maxBytes <= 1_500_000
  )
}
