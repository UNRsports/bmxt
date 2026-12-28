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

export type SnapshotWatchScanRequest = {
  channel: typeof SNAPSHOT_WATCH_CHANNEL
  op: "scan"
  url: string
  text: string
  facts: SnapshotWatchPageFacts
  ruleHash?: string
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
    isSnapshotWatchPageFacts(o.facts) &&
    (o.ruleHash === undefined || isSnapshotRuleHash(o.ruleHash))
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
