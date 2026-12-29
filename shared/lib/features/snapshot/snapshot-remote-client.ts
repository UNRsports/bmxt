/**
 * EN: Forward snapshot effects to a Family peer (`--device <id>`).
 * JA: snapshot の effect を Family ピアへ転送する（`--device <id>`）。
 */

import type { HostEffect } from "../dispatch/effect-types.ts"
import { securityGuidanceText } from "../security/index.ts"
import type { UiLocale } from "../setting/locale.ts"
import { getPeerCompat } from "../sync/compat/peer-compat-store.ts"
import { getSyncService } from "../sync/facade/sync-service.ts"
import type { SyncSnapshotOp, SyncSnapshotQueryOp } from "../sync/types.ts"
import { SNAPSHOT_QUERY_MAX_BYTES } from "../sync/wire/wire.gen.ts"
import { snapshotFailed, snapshotSucceeded, snapshotTextLines, type SnapshotOutcome } from "./snapshot-outcome.ts"
import { snapshotWireText } from "./snapshot-remote-wire.ts"
import { isSnapshotRuleSelection, type SnapshotRule } from "./snapshot-rule-types.ts"

const SNAPSHOT_REMOTE_FEATURE = "snapshot_remote"
const SNAPSHOT_SCAN_FEATURE = "snapshot_scan"

type OpsEffect = Extract<HostEffect, { kind: "snapshot_ops" }>
type QueryEffect = Extract<HostEffect, { kind: "snapshot_query" }>

export type RemoteSnapshotOutcome =
  | { kind: "outcome"; outcome: SnapshotOutcome }
  | { kind: "update_peer" }
  | { kind: "rejected" }
  | { kind: "failed"; reason: string }

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function queryOp(e: QueryEffect): SyncSnapshotQueryOp | null {
  switch (e.op) {
    case "watch_list":
      return { kind: "watch_list" }
    case "rule_list":
      return { kind: "rule_list" }
    case "read":
      return { kind: "read", path: e.path }
    case "rule_candidates":
      return { kind: "rule_candidates", tabId: e.tab_id }
    case "rule_preview": {
      const selection = parseJson(e.selection_json)
      if (!isSnapshotRuleSelection(selection)) {
        return null
      }
      return { kind: "rule_preview", tabId: e.tab_id, include: selection.include, exclude: selection.exclude }
    }
    default:
      return null
  }
}

function changeOp(e: OpsEffect): SyncSnapshotOp | null {
  switch (e.op) {
    case "save":
      return { kind: "save", tabId: e.tab_id, rule: e.rule }
    case "watch":
      return { kind: "watch", tabId: e.tab_id, rule: e.rule }
    case "unwatch":
      return { kind: "unwatch", tabId: e.tab_id, url: e.url }
    case "scan": {
      if (e.url !== "up" && e.url !== "down") {
        return null
      }
      const maxSteps = e.rule.length === 0 ? 0 : Number(e.rule)
      if (!Number.isInteger(maxSteps) || maxSteps < 0 || maxSteps > 10_000) {
        return null
      }
      return { kind: "scan", tabId: e.tab_id, direction: e.url, maxSteps }
    }
    case "rule_set": {
      const raw = parseJson(e.rule_json)
      if (!isSnapshotRuleSelection(raw)) {
        return null
      }
      const draft = raw as Partial<SnapshotRule>
      if (typeof draft.id !== "string" || typeof draft.scope !== "string" || typeof draft.url !== "string") {
        return null
      }
      return {
        kind: "rule_set",
        id: draft.id,
        scope: draft.scope,
        url: draft.url,
        include: raw.include,
        exclude: raw.exclude
      }
    }
    case "rule_delete":
      // EN: Only `snapshot -rule-delete` produces this effect (wire §9.1).
      return { kind: "rule_delete", id: e.rule }
    default:
      return null
  }
}

function peerSupportsSnapshot(deviceId: string): boolean {
  const advert = getPeerCompat(deviceId)
  if (advert === null) {
    // EN: Not announced yet; the send path reports a missing connection.
    return true
  }
  const features = advert.features ?? null
  return features !== null && features.includes(SNAPSHOT_REMOTE_FEATURE)
}

function peerSupportsScan(deviceId: string): boolean {
  const advert = getPeerCompat(deviceId)
  if (advert === null) {
    return true
  }
  const features = advert.features ?? null
  return features !== null && features.includes(SNAPSHOT_SCAN_FEATURE)
}

function outcomeOf(
  deviceId: string,
  locale: UiLocale,
  reply: { ok: boolean; detail: string | null; text: string }
): RemoteSnapshotOutcome {
  const text = snapshotWireText(reply.text, SNAPSHOT_QUERY_MAX_BYTES)
  if (reply.ok) {
    return { kind: "outcome", outcome: snapshotSucceeded(snapshotTextLines(text)) }
  }
  if (text.length > 0) {
    return { kind: "outcome", outcome: snapshotFailed(snapshotTextLines(text)) }
  }
  const guidance = securityGuidanceText(reply.detail, deviceId, locale)
  return { kind: "failed", reason: guidance ?? reply.detail ?? "failed" }
}

export async function runRemoteSnapshotQuery(e: QueryEffect, locale: UiLocale): Promise<RemoteSnapshotOutcome> {
  const op = queryOp(e)
  if (!op) {
    return { kind: "rejected" }
  }
  const deviceId = e.device_id.trim()
  if (!peerSupportsSnapshot(deviceId)) {
    return { kind: "update_peer" }
  }
  const reply = await getSyncService().snapshotQuery(deviceId, op, locale)
  return outcomeOf(deviceId, locale, reply)
}

export async function runRemoteSnapshotOps(e: OpsEffect, locale: UiLocale): Promise<RemoteSnapshotOutcome> {
  const op = changeOp(e)
  if (!op) {
    return { kind: "rejected" }
  }
  const deviceId = e.device_id.trim()
  if (!peerSupportsSnapshot(deviceId)) {
    return { kind: "update_peer" }
  }
  if (op.kind === "scan" && !peerSupportsScan(deviceId)) {
    return { kind: "update_peer" }
  }
  const reply = await getSyncService().snapshotOps(deviceId, op, locale)
  return outcomeOf(deviceId, locale, reply)
}
