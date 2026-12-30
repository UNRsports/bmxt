import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import {
  SNAPSHOT_RULE_ID_MAX_BYTES,
  SNAPSHOT_RULE_MAX_SELECTORS,
  SNAPSHOT_RULE_SCOPES,
  SNAPSHOT_RULE_SELECTOR_MAX_BYTES,
  type SnapshotRuleScope
} from "./snapshot-spec.gen.ts"

export type SnapshotRule = {
  version: number
  id: string
  scope: SnapshotRuleScope
  url: string
  include: string[]
  exclude: string[]
  updatedAt: string
}

/** EN: The part of a rule the page needs to extract text. */
export type SnapshotRuleSelection = {
  include: string[]
  exclude: string[]
}

/** EN: Identity written into a snapshot captured with a rule. */
export type SnapshotRuleStamp = {
  id: string
  hash: string
}

export function isSnapshotRuleId(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length <= SNAPSHOT_RULE_ID_MAX_BYTES &&
    /^[a-z0-9-]+$/.test(value)
  )
}

export function isSnapshotRuleHash(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{1,64}$/.test(value)
}

export function isSnapshotRuleStamp(value: unknown): value is SnapshotRuleStamp {
  if (!value || typeof value !== "object") {
    return false
  }
  const o = value as Partial<SnapshotRuleStamp>
  return isSnapshotRuleId(o.id) && isSnapshotRuleHash(o.hash)
}

export function isSnapshotRuleScope(value: unknown): value is SnapshotRuleScope {
  return typeof value === "string" && (SNAPSHOT_RULE_SCOPES as readonly string[]).includes(value)
}

function isSelectorList(value: unknown, required: boolean): value is string[] {
  if (!Array.isArray(value) || value.length > SNAPSHOT_RULE_MAX_SELECTORS) {
    return false
  }
  if (required && value.length === 0) {
    return false
  }
  return value.every(
    (item) =>
      typeof item === "string" &&
      item.trim().length > 0 &&
      !exceedsUtf8Bytes(item, SNAPSHOT_RULE_SELECTOR_MAX_BYTES)
  )
}

export function isSnapshotRuleSelection(value: unknown): value is SnapshotRuleSelection {
  if (!value || typeof value !== "object") {
    return false
  }
  const o = value as Partial<SnapshotRuleSelection>
  return isSelectorList(o.include, true) && isSelectorList(o.exclude, false)
}

export function snapshotRuleSelectionOf(rule: SnapshotRule): SnapshotRuleSelection {
  return { include: [...rule.include], exclude: [...rule.exclude] }
}
