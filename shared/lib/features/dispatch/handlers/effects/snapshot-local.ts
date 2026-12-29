/**
 * EN: Run a snapshot effect on this browser. Used by the prompt and by peer requests.
 * JA: snapshot の effect をこのブラウザで実行する。プロンプトとピアからの要求の両方が使う。
 */

import { ensureTransferCore, readShownBytes } from "../../../file-transfer/file-transfer-core.ts"
import { clipUtf8, utf8ByteLength } from "../../../format/utf8-text.ts"
import { getRunLocale } from "../../../setting/i18n/run-locale"
import { isScriptablePageUrl } from "../../../url/is-scriptable-page-url"
import { loadSnapshotDocument } from "../../../snapshot/snapshot-load-document"
import { isSafeSnapshotPath } from "../../../snapshot/snapshot-open-path"
import {
  snapshotFailed,
  snapshotSucceeded,
  snapshotTextLines,
  type SnapshotOutcome
} from "../../../snapshot/snapshot-outcome.ts"
import { resolveSnapshotTargetTab } from "../../../snapshot/snapshot-resolve-tab"
import { snapshotRuleScopeChoices } from "../../../snapshot/snapshot-rule-core.ts"
import { isSnapshotRuleId, isSnapshotRuleSelection, type SnapshotRuleSelection } from "../../../snapshot/snapshot-rule-types.ts"
import { snapshotSaveLogLinesForResult } from "../../../snapshot/snapshot-save-log-lines"
import { saveSnapshotFromTab } from "../../../snapshot/snapshot-save-tab"
import { listSnapshotSelectorCandidates, probeSnapshotWatchTab } from "../../../snapshot/snapshot-watch-probe.ts"
import type { DispatchHostContext } from "../../dispatch-context"
import type { HostEffect } from "../../effect-types"
import { effectT } from "../effect-i18n"
import { runSnapshotRule } from "./snapshot-rule"
import { runSnapshotWatch } from "./snapshot-watch"
import { runSnapshotWatchScan } from "../../../snapshot/snapshot-watch-scan.ts"

export type SnapshotOpsEffect = Extract<HostEffect, { kind: "snapshot_ops" }>
export type SnapshotQueryEffect = Extract<HostEffect, { kind: "snapshot_query" }>

function rejected(ctx: DispatchHostContext): SnapshotOutcome {
  return snapshotFailed([effectT(ctx, "effect.snapshotRemote.rejected")])
}

function tabIdArg(tabId: number): string | undefined {
  return tabId > 0 ? String(tabId) : undefined
}

export async function runLocalSnapshotOps(ctx: DispatchHostContext, e: SnapshotOpsEffect): Promise<SnapshotOutcome> {
  switch (e.op) {
    case "watch":
    case "unwatch":
      return runSnapshotWatch(ctx, { op: e.op, tab_id: e.tab_id, url: e.url, rule: e.rule })
    case "scan": {
      const direction = e.url === "up" || e.url === "down" ? e.url : null
      if (direction === null) {
        return rejected(ctx)
      }
      const maxSteps = e.rule.length === 0 ? 0 : Number(e.rule)
      if (!Number.isInteger(maxSteps) || maxSteps < 0 || maxSteps > 10_000) {
        return rejected(ctx)
      }
      const tab = await scriptableTab(ctx, e.tab_id)
      if (tab.ok === false) {
        return tab.outcome
      }
      const scanned = await runSnapshotWatchScan({
        tabId: tab.tabId,
        direction,
        maxSteps,
        scope: ctx.transferScope
      })
      if (scanned.ok === false) {
        return snapshotFailed([
          effectT(ctx, "effect.snapshotScan.failed", { reason: scanned.reason })
        ])
      }
      return snapshotSucceeded([
        effectT(ctx, "effect.snapshotScan.done", {
          url: scanned.url,
          direction,
          steps: String(scanned.steps),
          reason: scanned.reason
        })
      ])
    }
    case "rule_set":
      return runSnapshotRule(ctx, { op: "set", id: e.rule, rule_json: e.rule_json })
    case "rule_delete":
      return runSnapshotRule(ctx, { op: "delete", id: e.rule, rule_json: "" })
    case "save": {
      if (e.rule.length > 0 && !isSnapshotRuleId(e.rule)) {
        return rejected(ctx)
      }
      const result = await saveSnapshotFromTab(tabIdArg(e.tab_id), {
        ruleId: e.rule.length > 0 ? e.rule : undefined,
        scope: ctx.transferScope
      })
      const lines = snapshotSaveLogLinesForResult(ctx.uiLocale ?? getRunLocale(), result)
      return result.ok ? snapshotSucceeded(lines) : snapshotFailed(lines)
    }
    default:
      return rejected(ctx)
  }
}

async function scriptableTab(
  ctx: DispatchHostContext,
  tabId: number
): Promise<{ ok: true; tabId: number } | { ok: false; outcome: SnapshotOutcome }> {
  const tab = await resolveSnapshotTargetTab(tabIdArg(tabId), {})
  if (!tab || tab.id === undefined) {
    return { ok: false, outcome: snapshotFailed([effectT(ctx, "effect.snapshotWatch.noTab", {})]) }
  }
  if (!isScriptablePageUrl(tab.url ?? "")) {
    return {
      ok: false,
      outcome: snapshotFailed([effectT(ctx, "effect.snapshotWatch.notScriptable", { url: tab.url ?? "" })])
    }
  }
  return { ok: true, tabId: tab.id }
}

function probeFailed(ctx: DispatchHostContext, tabId: number): SnapshotOutcome {
  return snapshotFailed([effectT(ctx, "effect.snapshotQuery.probeFailed", { tabId: String(tabId) })])
}

function parseSelection(json: string): SnapshotRuleSelection | null {
  try {
    const raw: unknown = JSON.parse(json)
    return isSnapshotRuleSelection(raw) ? { include: raw.include, exclude: raw.exclude } : null
  } catch {
    return null
  }
}

async function readSnapshot(ctx: DispatchHostContext, path: string): Promise<SnapshotOutcome> {
  if (!isSafeSnapshotPath(path)) {
    return rejected(ctx)
  }
  const doc = await loadSnapshotDocument("internal", path)
  if (!doc) {
    return snapshotFailed([effectT(ctx, "effect.snapshotOpen.notFound", { store: "internal", path })])
  }
  return snapshotSucceeded(await shownSnapshotLines(ctx, doc.markdown))
}

async function shownSnapshotLines(ctx: DispatchHostContext, text: string): Promise<string[]> {
  await ensureTransferCore()
  const total = utf8ByteLength(text)
  const shown = readShownBytes(total)
  if (shown.ok === false) {
    throw new Error(shown.detail)
  }
  if (!shown.value.truncated) {
    return snapshotTextLines(text)
  }
  const lines = snapshotTextLines(clipUtf8(text, shown.value.shown))
  lines.push(
    effectT(ctx, "effect.snapshotRead.truncated", {
      shown: String(shown.value.shown),
      total: String(total)
    })
  )
  return lines
}

async function listCandidates(ctx: DispatchHostContext, tabId: number): Promise<SnapshotOutcome> {
  const target = await scriptableTab(ctx, tabId)
  if (target.ok === false) {
    return target.outcome
  }
  const found = await listSnapshotSelectorCandidates(target.tabId)
  if (!found) {
    return probeFailed(ctx, target.tabId)
  }
  const lines = [effectT(ctx, "effect.snapshotQuery.candidatesHeader", { tabId: String(target.tabId), url: found.url })]
  const scopes = await snapshotRuleScopeChoices(found.url)
  for (const choice of scopes?.items ?? []) {
    lines.push(effectT(ctx, "effect.snapshotQuery.scopeRow", { scope: choice.scope, url: choice.url }))
  }
  if (found.candidates.length === 0) {
    lines.push(effectT(ctx, "effect.snapshotQuery.noCandidates"))
  }
  for (const candidate of found.candidates) {
    lines.push(`${candidate.selector}\t${candidate.bytes}B\t${candidate.sample}`)
  }
  return snapshotSucceeded(lines)
}

async function previewRule(ctx: DispatchHostContext, e: SnapshotQueryEffect): Promise<SnapshotOutcome> {
  const selection = parseSelection(e.selection_json)
  if (!selection) {
    return rejected(ctx)
  }
  const target = await scriptableTab(ctx, e.tab_id)
  if (target.ok === false) {
    return target.outcome
  }
  const facts = await probeSnapshotWatchTab(target.tabId, selection, ctx.transferScope)
  if (!facts) {
    return probeFailed(ctx, target.tabId)
  }
  if (facts.ruleMissing !== false) {
    return snapshotFailed([effectT(ctx, "effect.snapshotQuery.previewMissing")])
  }
  if (facts.fullText.trim().length === 0) {
    return snapshotSucceeded([effectT(ctx, "effect.snapshotQuery.previewEmpty")])
  }
  return snapshotSucceeded(await shownSnapshotLines(ctx, facts.fullText))
}

export async function runLocalSnapshotQuery(ctx: DispatchHostContext, e: SnapshotQueryEffect): Promise<SnapshotOutcome> {
  switch (e.op) {
    case "watch_list":
      return runSnapshotWatch(ctx, { op: "list", tab_id: 0, url: "", rule: "" })
    case "rule_list":
      return runSnapshotRule(ctx, { op: "list", id: "", rule_json: "" })
    case "read":
      return readSnapshot(ctx, e.path)
    case "rule_candidates":
      return listCandidates(ctx, e.tab_id)
    case "rule_preview":
      return previewRule(ctx, e)
    default:
      return rejected(ctx)
  }
}
