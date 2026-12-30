import { transferFailureReason } from "../../../file-transfer/transfer-failure.ts"
import { getRunLocale } from "../../../setting/i18n/run-locale"
import { snapshotFailed, snapshotSucceeded, type SnapshotOutcome } from "../../../snapshot/snapshot-outcome.ts"
import type { DispatchHostContext } from "../../dispatch-context"
import { resolveSnapshotTargetTab } from "../../../snapshot/snapshot-resolve-tab"
import {
  listSnapshotWatchEntries,
  startSnapshotWatchForTab,
  stopSnapshotWatch
} from "../../../snapshot/snapshot-watch-runtime.ts"
import { isSnapshotWatchEntryActive, isSnapshotWatchStoreWritable } from "../../../snapshot/snapshot-watch-store.ts"
import { normalizeSnapshotWatchUrl } from "../../../snapshot/snapshot-watch-url.ts"
import { isSnapshotRuleId } from "../../../snapshot/snapshot-rule-types.ts"
import { effectT } from "../effect-i18n"
import { snapshotRuleFailureLine } from "./snapshot-rule"

type E = { op: string; tab_id: number; url: string; rule: string }

export async function runSnapshotWatch(ctx: DispatchHostContext, e: E): Promise<SnapshotOutcome> {
  const op = e.op.trim()
  if ((op === "list" || op === "unwatch") && !(await isSnapshotWatchStoreWritable())) {
    return snapshotFailed([effectT(ctx, "effect.snapshotWatch.unknownStoreVersion", {})])
  }

  if (op === "list") {
    const entries = await listSnapshotWatchEntries()
    if (entries.length === 0) {
      return snapshotSucceeded([effectT(ctx, "effect.snapshotWatch.listEmpty", {})])
    }
    return snapshotSucceeded(entries.map((entry) => {
      if (!isSnapshotWatchEntryActive(entry)) {
        return effectT(ctx, "effect.snapshotWatch.listRowPaused", {
          url: entry.url,
          path: entry.fileName,
          capture: entry.capture
        })
      }
      if (entry.capped) {
        return effectT(ctx, "effect.snapshotWatch.listRowCapped", {
          url: entry.url,
          path: entry.fileName
        })
      }
      if (entry.rule) {
        return effectT(
          ctx,
          entry.ruleMissing ? "effect.snapshotWatch.listRowRuleMissing" : "effect.snapshotWatch.listRowRule",
          { url: entry.url, path: entry.fileName, rule: entry.rule.id }
        )
      }
      return effectT(ctx, "effect.snapshotWatch.listRow", {
        url: entry.url,
        path: entry.fileName
      })
    }))
  }

  if (op === "unwatch") {
    const url = e.url.trim()
    if (url.length > 0) {
      const normalized = normalizeSnapshotWatchUrl(url)
      if (!normalized) {
        return snapshotFailed([effectT(ctx, "effect.snapshotWatch.badUrl", { url })])
      }
      const stopped = await stopSnapshotWatch({ url: normalized, scope: ctx.transferScope })
      if (stopped.ok === false) {
        return snapshotFailed([effectT(ctx, "effect.snapshotWatch.notWatching", { url: normalized })])
      }
      return snapshotSucceeded([effectT(ctx, "effect.snapshotWatch.unwatched", { url: stopped.url })])
    }
    const tabIdRaw = e.tab_id > 0 ? String(e.tab_id) : undefined
    const tab = await resolveSnapshotTargetTab(tabIdRaw, {})
    if (!tab || tab.id === undefined) {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.noTab", {})])
    }
    const stopped = await stopSnapshotWatch({ tabId: tab.id, scope: ctx.transferScope })
    if (stopped.ok === false) {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.notWatching", { url: tab.url ?? "" })])
    }
    return snapshotSucceeded([effectT(ctx, "effect.snapshotWatch.unwatched", { url: stopped.url })])
  }

  if (op !== "watch") {
    return snapshotFailed([effectT(ctx, "effect.snapshotWatch.rejected", {})])
  }

  const tabIdRaw = e.tab_id > 0 ? String(e.tab_id) : undefined
  const tab = await resolveSnapshotTargetTab(tabIdRaw, {})
  if (!tab || tab.id === undefined) {
    return snapshotFailed([effectT(ctx, "effect.snapshotWatch.noTab", {})])
  }
  const ruleId = e.rule.trim()
  if (ruleId.length > 0 && !isSnapshotRuleId(ruleId)) {
    return snapshotFailed([effectT(ctx, "effect.snapshotRule.invalid", {})])
  }
  const started = await startSnapshotWatchForTab(
    tab.id,
    ruleId.length > 0 ? ruleId : undefined,
    ctx.transferScope
  )
  if (started.ok === false) {
    if (started.reason.startsWith("rule_")) {
      return snapshotFailed([snapshotRuleFailureLine(ctx, started.reason.slice("rule_".length), ruleId)])
    }
    if (started.reason === "not_scriptable") {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.notScriptable", { url: tab.url ?? "" })])
    }
    if (started.reason === "limit") {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.limit", {})])
    }
    if (started.reason === "capped") {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.capped", {})])
    }
    if (started.reason === "other_capture") {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.otherCapture", { url: tab.url ?? "" })])
    }
    if (started.reason === "unknown_store_version") {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.unknownStoreVersion", {})])
    }
    if (started.reason === "unreadable_archive") {
      return snapshotFailed([effectT(ctx, "effect.snapshotWatch.unreadableArchive", { url: tab.url ?? "" })])
    }
    return snapshotFailed([effectT(ctx, "effect.snapshotWatch.failed", { reason: started.reason })])
  }
  const lines = [
    effectT(ctx, "effect.snapshotWatch.watching", {
      url: started.url,
      path: started.fileName
    })
  ]
  if (started.mirrorWriteFailed) {
    if (started.mirrorFailureReason === undefined) {
      lines.push(effectT(ctx, "effect.snapshotWatch.mirrorFailed", {}))
    } else {
      lines.push(
        effectT(ctx, "effect.snapshotWatch.mirrorFailedReason", {
          reason: transferFailureReason(started.mirrorFailureReason, ctx.uiLocale ?? getRunLocale())
        })
      )
    }
  }
  if (ruleId.length > 0) {
    lines.push(effectT(ctx, "effect.snapshotWatch.usingRule", { rule: ruleId }))
  }
  return snapshotSucceeded(lines)
}
