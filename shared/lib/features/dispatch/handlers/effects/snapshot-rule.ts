import { exceedsUtf8Bytes } from "../../../format/utf8-text.ts"
import type { SnapshotRuleItem } from "../../../snapshot/snapshot-rule-core.ts"
import { mirrorSnapshotRule, removeMirroredSnapshotRule } from "../../../snapshot/snapshot-rule-mirror.ts"
import {
  deleteSnapshotRule,
  listSnapshotRules,
  upsertSnapshotRule
} from "../../../snapshot/snapshot-rule-store.ts"
import {
  isSnapshotRuleId,
  isSnapshotRuleScope,
  isSnapshotRuleSelection,
  type SnapshotRule
} from "../../../snapshot/snapshot-rule-types.ts"
import { SNAPSHOT_RULE_FILE_MAX_BYTES } from "../../../snapshot/snapshot-spec.gen.ts"
import { stopSnapshotWatchesForRule } from "../../../snapshot/snapshot-watch-runtime.ts"
import type { DispatchHostContext } from "../../dispatch-context"
import { snapshotFailed, snapshotSucceeded, type SnapshotOutcome } from "../../../snapshot/snapshot-outcome.ts"
import { effectT } from "../effect-i18n"

type E = { op: string; id: string; rule_json: string }

export function snapshotRuleFailureLine(ctx: DispatchHostContext, reason: string, id: string): string {
  switch (reason) {
    case "not_found":
      return effectT(ctx, "effect.snapshotRule.notFound", { id })
    case "out_of_scope":
      return effectT(ctx, "effect.snapshotRule.outOfScope", { id })
    case "limit":
      return effectT(ctx, "effect.snapshotRule.limit", {})
    case "unknown_store_version":
      return effectT(ctx, "effect.snapshotWatch.unknownStoreVersion", {})
    case "missing":
      return effectT(ctx, "effect.snapshotRule.missing", { id })
    default:
      return effectT(ctx, "effect.snapshotRule.invalid", {})
  }
}

function parseDraft(ruleJson: string): SnapshotRule | null {
  if (exceedsUtf8Bytes(ruleJson, SNAPSHOT_RULE_FILE_MAX_BYTES)) {
    return null
  }
  let raw: unknown
  try {
    raw = JSON.parse(ruleJson)
  } catch {
    return null
  }
  if (!isSnapshotRuleSelection(raw)) {
    return null
  }
  const o = raw as Partial<SnapshotRule>
  if (
    typeof o.version !== "number" ||
    typeof o.id !== "string" ||
    (o.id.length > 0 && !isSnapshotRuleId(o.id)) ||
    !isSnapshotRuleScope(o.scope) ||
    typeof o.url !== "string" ||
    typeof o.updatedAt !== "string"
  ) {
    return null
  }
  return {
    version: o.version,
    id: o.id,
    scope: o.scope,
    url: o.url,
    include: raw.include,
    exclude: raw.exclude,
    updatedAt: o.updatedAt
  }
}

function rowLine(ctx: DispatchHostContext, item: SnapshotRuleItem): string {
  return effectT(ctx, "effect.snapshotRule.listRow", {
    id: item.rule.id,
    scope: item.rule.scope,
    url: item.rule.url,
    include: item.rule.include.join(" | ")
  })
}

function stoppedLines(ctx: DispatchHostContext, urls: readonly string[]): string[] {
  return urls.map((url) => effectT(ctx, "effect.snapshotRule.watchStopped", { url }))
}

export async function runSnapshotRule(ctx: DispatchHostContext, e: E): Promise<SnapshotOutcome> {
  if (e.op === "list") {
    const items = await listSnapshotRules()
    if (items.length === 0) {
      return snapshotSucceeded([effectT(ctx, "effect.snapshotRule.listEmpty", {})])
    }
    return snapshotSucceeded(items.map((item) => rowLine(ctx, item)))
  }

  if (e.op === "set") {
    const draft = parseDraft(e.rule_json)
    if (!draft) {
      return snapshotFailed([effectT(ctx, "effect.snapshotRule.invalid", {})])
    }
    const result = await upsertSnapshotRule(draft)
    if (result.ok === false) {
      return snapshotFailed([snapshotRuleFailureLine(ctx, result.reason, draft.id)])
    }
    const { rule } = result.saved
    const lines = [
      effectT(ctx, result.updated ? "effect.snapshotRule.updated" : "effect.snapshotRule.created", {
        id: rule.id,
        scope: rule.scope,
        url: rule.url
      })
    ]
    if (result.updated) {
      lines.push(...stoppedLines(ctx, await stopSnapshotWatchesForRule(rule.id)))
    }
    if (!(await mirrorSnapshotRule(result.saved, ctx.transferScope))) {
      lines.push(effectT(ctx, "effect.snapshotRule.mirrorFailed", {}))
    }
    return snapshotSucceeded(lines)
  }

  if (e.op === "delete" && isSnapshotRuleId(e.id)) {
    const result = await deleteSnapshotRule(e.id)
    if (result.ok === false) {
      return snapshotFailed([snapshotRuleFailureLine(ctx, result.reason, e.id)])
    }
    const lines = [effectT(ctx, "effect.snapshotRule.deleted", { id: e.id })]
    lines.push(...stoppedLines(ctx, await stopSnapshotWatchesForRule(e.id)))
    if (!(await removeMirroredSnapshotRule(result.removed, ctx.transferScope))) {
      lines.push(effectT(ctx, "effect.snapshotRule.mirrorFailed", {}))
    }
    return snapshotSucceeded(lines)
  }

  return snapshotFailed([effectT(ctx, "effect.snapshotRule.invalid", {})])
}
