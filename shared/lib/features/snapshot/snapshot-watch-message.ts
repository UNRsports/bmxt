import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { SNAPSHOT_WATCH_CAPTURE_MAX_BYTES, SNAPSHOT_WATCH_URL_MAX_BYTES } from "./snapshot-spec.gen.ts"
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
  text: string
  facts: SnapshotWatchPageFacts
}

export type SnapshotWatchArmMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "arm"
  url: string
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

function isBoundedWatchUrl(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= SNAPSHOT_WATCH_URL_MAX_BYTES &&
    !exceedsUtf8Bytes(value, SNAPSHOT_WATCH_URL_MAX_BYTES)
  )
}

function isBoundedCaptureText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= SNAPSHOT_WATCH_CAPTURE_MAX_BYTES &&
    !exceedsUtf8Bytes(value, SNAPSHOT_WATCH_CAPTURE_MAX_BYTES)
  )
}

export function isSnapshotWatchPageFacts(raw: unknown): raw is SnapshotWatchPageFacts {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchPageFacts>
  return (
    o.probeOk === true &&
    isBoundedCaptureText(o.fullText) &&
    typeof o.fullTextBytes === "number" &&
    Number.isFinite(o.fullTextBytes) &&
    typeof o.scrollHeight === "number" &&
    Number.isFinite(o.scrollHeight) &&
    typeof o.clientHeight === "number" &&
    Number.isFinite(o.clientHeight) &&
    typeof o.title === "string" &&
    typeof o.url === "string" &&
    typeof o.scrollTop === "number" &&
    Number.isFinite(o.scrollTop)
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
    isBoundedWatchUrl(o.url)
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
    isBoundedWatchUrl(o.url) &&
    isBoundedCaptureText(o.text) &&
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
    isBoundedWatchUrl(o.url)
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
    o.maxBytes <= SNAPSHOT_WATCH_CAPTURE_MAX_BYTES
  )
}
