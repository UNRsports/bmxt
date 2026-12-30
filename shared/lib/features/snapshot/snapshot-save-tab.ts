import {
  isTransferCancelledError,
  throwIfTransferCancelled,
  type TransferScope
} from "../file-transfer/transfer-scope.ts"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url"
import { resolveSnapshotTargetTab, type SnapshotTabResolveContext } from "./snapshot-resolve-tab"
import { resolveSnapshotRuleForUrl } from "./snapshot-rule-store.ts"
import { snapshotRuleSelectionOf, type SnapshotRuleStamp } from "./snapshot-rule-types.ts"
import { SNAPSHOT_BODY_MAX_BYTES } from "./snapshot-spec.gen.ts"
import { saveSnapshot } from "./snapshot-storage"
import { captureSnapshotTab } from "./snapshot-watch-probe.ts"
import { snapshotWatchUrlsEqual } from "./snapshot-watch-url.ts"
import type { SnapshotSaveResult } from "./snapshot-types"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark"

export type SnapshotSaveTabErrorCode =
  | "no_tab"
  | "not_scriptable"
  | "empty_body"
  | "capture_timeout"
  | "cancelled"
  | "save_failed"
  | "rule_not_found"
  | "rule_out_of_scope"
  | "rule_missing"

export type SnapshotSaveFromTabResult =
  | { ok: true; result: SnapshotSaveResult }
  | { ok: false; code: SnapshotSaveTabErrorCode; message: string; url?: string; rule?: string }

export type SnapshotSaveFromTabOptions = SnapshotTabResolveContext & {
  ruleId?: string
  scope?: TransferScope
}

function captureFailure(reason: "timeout" | "failed", url: string): SnapshotSaveFromTabResult {
  if (reason === "timeout") {
    return { ok: false, code: "capture_timeout", message: "capture timed out", url }
  }
  return { ok: false, code: "empty_body", message: "could not read page text", url }
}

export async function saveSnapshotFromTab(
  tabIdRaw: string | undefined,
  options: SnapshotSaveFromTabOptions = {}
): Promise<SnapshotSaveFromTabResult> {
  const tab = await resolveSnapshotTargetTab(tabIdRaw, options)
  if (!tab || tab.id === undefined) {
    return { ok: false, code: "no_tab", message: "tab not found" }
  }
  const url = tab.url ?? ""
  if (!isScriptablePageUrl(url)) {
    return {
      ok: false,
      code: "not_scriptable",
      message: "tab is not a scriptable https page",
      url: url || "(no url)"
    }
  }
  let bodyText: string | null
  let rule: SnapshotRuleStamp | undefined
  if (options.ruleId !== undefined) {
    const ruleId = options.ruleId
    const resolved = await resolveSnapshotRuleForUrl(ruleId, url)
    if (resolved.ok === false) {
      const code = resolved.reason === "out_of_scope" ? "rule_out_of_scope" : "rule_not_found"
      return { ok: false, code, message: resolved.reason, url, rule: ruleId }
    }
    const captured = await captureSnapshotTab(
      tab.id,
      SNAPSHOT_BODY_MAX_BYTES,
      snapshotRuleSelectionOf(resolved.item.rule),
      options.scope
    )
    if (captured.ok === false) {
      return captureFailure(captured.reason, url)
    }
    const facts = captured.facts
    if (!snapshotWatchUrlsEqual(facts.url, url)) {
      return { ok: false, code: "rule_out_of_scope", message: "page changed", url, rule: ruleId }
    }
    if (facts.ruleMissing !== false) {
      return { ok: false, code: "rule_missing", message: "no element matches the rule", url, rule: ruleId }
    }
    bodyText = facts.fullText
    rule = { id: resolved.item.rule.id, hash: resolved.item.hash }
  } else {
    const captured = await captureSnapshotTab(tab.id, SNAPSHOT_BODY_MAX_BYTES, undefined, options.scope)
    if (captured.ok === false) {
      return captureFailure(captured.reason, url)
    }
    bodyText = captured.facts.fullText
  }
  if (bodyText === null || bodyText.trim().length === 0) {
    return { ok: false, code: "empty_body", message: "could not read page text", url }
  }
  const title = stripSnapshotWatchTitleMark(tab.title ?? "")
  try {
    throwIfTransferCancelled(options.scope)
    const result = await saveSnapshot({ title, url, bodyText, rule }, options.scope)
    return { ok: true, result }
  } catch (e) {
    if (isTransferCancelledError(e)) {
      return { ok: false, code: "cancelled", message: "transfer_cancelled", url }
    }
    return {
      ok: false,
      code: "save_failed",
      message: e instanceof Error ? e.message : String(e),
      url
    }
  }
}
