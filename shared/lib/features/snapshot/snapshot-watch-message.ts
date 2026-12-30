import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import {
  SNAPSHOT_RULE_SELECTOR_MAX_BYTES,
  SNAPSHOT_WATCH_CAPTURE_MAX_BYTES,
  SNAPSHOT_WATCH_URL_MAX_BYTES
} from "./snapshot-spec.gen.ts"
import { isSnapshotRuleHash, isSnapshotRuleSelection, type SnapshotRuleSelection } from "./snapshot-rule-types.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"

export const SNAPSHOT_WATCH_CHANNEL = "bmxt-snapshot-watch" as const

export type SnapshotWatchHelloRequest = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "hello"
  url: string
}

/** EN: UTF-16 units per capture message. Stays far below the 64 MiB extension message limit. */
export const SNAPSHOT_CAPTURE_CHUNK_UNITS = 2_000_000

/** EN: Text the page keeps until the extension has pulled every chunk. */
export type SnapshotHeldText = { id: string; units: number }

/** EN: `facts.fullText` is empty when `held` is present. */
export type SnapshotCaptureEnvelope = {
  facts: SnapshotWatchPageFacts
  held?: SnapshotHeldText
}

export type SnapshotWatchScanRequest = SnapshotCaptureEnvelope & {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "scan"
  url: string
  ruleHash?: string
}

export type SnapshotCaptureChunkMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "capture_chunk"
  id: string
  offset: number
}

export type SnapshotCaptureReleaseMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "capture_release"
  id: string
}

export type SnapshotWatchArmMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "arm"
  url: string
  rule?: SnapshotRuleSelection
  ruleHash?: string
}

export type SnapshotWatchDisarmMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "disarm"
}

export type SnapshotWatchProbeMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "probe"
  maxBytes: number
  rule?: SnapshotRuleSelection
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

export function isOptionalSnapshotRuleSelection(value: unknown): value is SnapshotRuleSelection | undefined {
  return value === undefined || isSnapshotRuleSelection(value)
}

export function isSnapshotWatchArmRule(rule: unknown, ruleHash: unknown): boolean {
  if (rule === undefined) {
    return ruleHash === undefined
  }
  return isSnapshotRuleSelection(rule) && isSnapshotRuleHash(ruleHash)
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
    Number.isFinite(o.scrollTop) &&
    (o.ruleMissing === undefined || typeof o.ruleMissing === "boolean")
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

function isHeldId(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{24}$/.test(value)
}

function isUnitCount(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= SNAPSHOT_WATCH_CAPTURE_MAX_BYTES
}

function isHeldText(raw: unknown): raw is SnapshotHeldText {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotHeldText>
  return isHeldId(o.id) && isUnitCount(o.units) && o.units > 0
}

export function isSnapshotCaptureEnvelope(raw: unknown): raw is SnapshotCaptureEnvelope {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotCaptureEnvelope>
  if (!isSnapshotWatchPageFacts(o.facts)) {
    return false
  }
  if (o.held === undefined) {
    return o.facts.fullText.length <= SNAPSHOT_CAPTURE_CHUNK_UNITS
  }
  return isHeldText(o.held) && o.facts.fullText.length === 0
}

export function isSnapshotWatchScanRequest(raw: unknown): raw is SnapshotWatchScanRequest {
  if (!isSnapshotCaptureEnvelope(raw)) {
    return false
  }
  const o = raw as Partial<SnapshotWatchScanRequest>
  return (
    o.channel === SNAPSHOT_WATCH_CHANNEL &&
    o.op === "scan" &&
    isBoundedWatchUrl(o.url) &&
    (o.ruleHash === undefined || isSnapshotRuleHash(o.ruleHash))
  )
}

export function isSnapshotCaptureChunkMessage(raw: unknown): raw is SnapshotCaptureChunkMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotCaptureChunkMessage>
  return o.channel === SNAPSHOT_WATCH_CHANNEL && o.op === "capture_chunk" && isHeldId(o.id) && isUnitCount(o.offset)
}

export function isSnapshotCaptureReleaseMessage(raw: unknown): raw is SnapshotCaptureReleaseMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotCaptureReleaseMessage>
  return o.channel === SNAPSHOT_WATCH_CHANNEL && o.op === "capture_release" && isHeldId(o.id)
}

export function isSnapshotWatchArmMessage(raw: unknown): raw is SnapshotWatchArmMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchArmMessage>
  return (
    o.channel === SNAPSHOT_WATCH_CHANNEL &&
    o.op === "arm" &&
    isBoundedWatchUrl(o.url) &&
    isSnapshotWatchArmRule(o.rule, o.ruleHash)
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
    o.maxBytes <= SNAPSHOT_WATCH_CAPTURE_MAX_BYTES &&
    isOptionalSnapshotRuleSelection(o.rule)
  )
}

export const SNAPSHOT_SELECTOR_CANDIDATES_MAX = 80
export const SNAPSHOT_SELECTOR_SAMPLE_MAX_BYTES = 240

export type SnapshotWatchCandidatesMessage = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "candidates"
}

export type SnapshotSelectorCandidate = {
  selector: string
  bytes: number
  sample: string
}

export type SnapshotSelectorCandidates = {
  url: string
  candidates: SnapshotSelectorCandidate[]
}

export function isSnapshotWatchCandidatesMessage(raw: unknown): raw is SnapshotWatchCandidatesMessage {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotWatchCandidatesMessage>
  return o.channel === SNAPSHOT_WATCH_CHANNEL && o.op === "candidates"
}

function isSnapshotSelectorCandidate(raw: unknown): raw is SnapshotSelectorCandidate {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotSelectorCandidate>
  return (
    typeof o.selector === "string" &&
    o.selector.trim().length > 0 &&
    !exceedsUtf8Bytes(o.selector, SNAPSHOT_RULE_SELECTOR_MAX_BYTES) &&
    !/[\u0000-\u001f\u007f{}]/.test(o.selector) &&
    typeof o.bytes === "number" &&
    Number.isFinite(o.bytes) &&
    o.bytes >= 0 &&
    typeof o.sample === "string" &&
    !exceedsUtf8Bytes(o.sample, SNAPSHOT_SELECTOR_SAMPLE_MAX_BYTES)
  )
}

export function isSnapshotSelectorCandidates(raw: unknown): raw is SnapshotSelectorCandidates {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotSelectorCandidates>
  return (
    typeof o.url === "string" &&
    !exceedsUtf8Bytes(o.url, SNAPSHOT_WATCH_URL_MAX_BYTES) &&
    Array.isArray(o.candidates) &&
    o.candidates.length <= SNAPSHOT_SELECTOR_CANDIDATES_MAX &&
    o.candidates.every(isSnapshotSelectorCandidate)
  )
}
