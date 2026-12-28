import {
  isSnapshotRuleScope,
  isSnapshotRuleSelection,
  type SnapshotRuleSelection
} from "./snapshot-rule-types.ts"
import { SNAPSHOT_RULE_SCOPES, SNAPSHOT_WATCH_URL_MAX_BYTES, type SnapshotRuleScope } from "./snapshot-spec.gen.ts"

export const SNAPSHOT_RULE_PICKER_PORT = "bmxt-snapshot-rule-picker"

export const SNAPSHOT_RULE_PICKER_LABEL_KEYS = [
  "title",
  "hint",
  "include",
  "exclude",
  "includeList",
  "excludeList",
  "remove",
  "preview",
  "previewEmpty",
  "scope",
  "save",
  "cancel",
  "noSelector",
  "limit",
  "scopeExact",
  "scopePath",
  "scopeHost",
  "scopeDomain"
] as const

export type SnapshotRulePickerLabelKey = (typeof SNAPSHOT_RULE_PICKER_LABEL_KEYS)[number]
export type SnapshotRulePickerLabels = Record<SnapshotRulePickerLabelKey, string>

const LABEL_MAX_CHARS = 300

export type SnapshotRulePickerStart = {
  op: "start"
  scopes: { scope: SnapshotRuleScope; url: string }[]
  defaultScope: SnapshotRuleScope
  labels: SnapshotRulePickerLabels
}

export type SnapshotRulePickerResult =
  | ({ op: "save"; scope: SnapshotRuleScope } & SnapshotRuleSelection)
  | { op: "cancel" }

function isLabels(value: unknown): value is SnapshotRulePickerLabels {
  if (!value || typeof value !== "object") {
    return false
  }
  const o = value as Record<string, unknown>
  return SNAPSHOT_RULE_PICKER_LABEL_KEYS.every((key) => {
    const label = o[key]
    return typeof label === "string" && label.length <= LABEL_MAX_CHARS
  })
}

function isScopeChoice(value: unknown): value is { scope: SnapshotRuleScope; url: string } {
  if (!value || typeof value !== "object") {
    return false
  }
  const o = value as { scope?: unknown; url?: unknown }
  return (
    isSnapshotRuleScope(o.scope) &&
    typeof o.url === "string" &&
    o.url.length > 0 &&
    o.url.length <= SNAPSHOT_WATCH_URL_MAX_BYTES
  )
}

export function isSnapshotRulePickerStart(raw: unknown): raw is SnapshotRulePickerStart {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as Partial<SnapshotRulePickerStart>
  return (
    o.op === "start" &&
    Array.isArray(o.scopes) &&
    o.scopes.length > 0 &&
    o.scopes.length <= SNAPSHOT_RULE_SCOPES.length &&
    o.scopes.every(isScopeChoice) &&
    isSnapshotRuleScope(o.defaultScope) &&
    isLabels(o.labels)
  )
}

export function isSnapshotRulePickerResult(raw: unknown): raw is SnapshotRulePickerResult {
  if (!raw || typeof raw !== "object") {
    return false
  }
  const o = raw as { op?: unknown; scope?: unknown }
  if (o.op === "cancel") {
    return true
  }
  return o.op === "save" && isSnapshotRuleScope(o.scope) && isSnapshotRuleSelection(raw)
}
