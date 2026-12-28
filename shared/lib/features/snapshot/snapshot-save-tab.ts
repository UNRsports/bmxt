import { readOpenTabInnerText } from "../page-extract/read-tab-inner-text"
import { MAX_PAGE_TEXT_BYTES } from "../search/limits"
import { isScriptablePageUrl } from "../url/is-scriptable-page-url"
import { resolveSnapshotTargetTab, type SnapshotTabResolveContext } from "./snapshot-resolve-tab"
import { resolveSnapshotRuleForUrl } from "./snapshot-rule-store.ts"
import { snapshotRuleSelectionOf, type SnapshotRuleStamp } from "./snapshot-rule-types.ts"
import { saveSnapshot } from "./snapshot-storage"
import { probeSnapshotWatchTab } from "./snapshot-watch-probe.ts"
import { snapshotWatchUrlsEqual } from "./snapshot-watch-url.ts"
import type { SnapshotSaveResult } from "./snapshot-types"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark"

export type SnapshotSaveTabErrorCode =
  | "no_tab"
  | "not_scriptable"
  | "empty_body"
  | "save_failed"
  | "rule_not_found"
  | "rule_out_of_scope"
  | "rule_missing"

export type SnapshotSaveFromTabResult =
  | { ok: true; result: SnapshotSaveResult }
  | { ok: false; code: SnapshotSaveTabErrorCode; message: string; url?: string; rule?: string }

export type SnapshotSaveFromTabOptions = SnapshotTabResolveContext & {
  ruleId?: string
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
    const facts = await probeSnapshotWatchTab(tab.id, snapshotRuleSelectionOf(resolved.item.rule))
    if (!facts) {
      return { ok: false, code: "empty_body", message: "could not read page text", url }
    }
    if (!snapshotWatchUrlsEqual(facts.url, url)) {
      return { ok: false, code: "rule_out_of_scope", message: "page changed", url, rule: ruleId }
    }
    if (facts.ruleMissing !== false) {
      return { ok: false, code: "rule_missing", message: "no element matches the rule", url, rule: ruleId }
    }
    bodyText = facts.fullText
    rule = { id: resolved.item.rule.id, hash: resolved.item.hash }
  } else {
    bodyText = await readOpenTabInnerText(tab, MAX_PAGE_TEXT_BYTES)
  }
  if (bodyText === null || bodyText.trim().length === 0) {
    return { ok: false, code: "empty_body", message: "could not read page text", url }
  }
  const title = stripSnapshotWatchTitleMark(tab.title ?? "")
  try {
    const result = await saveSnapshot({ title, url, bodyText, rule })
    return { ok: true, result }
  } catch (e) {
    return {
      ok: false,
      code: "save_failed",
      message: e instanceof Error ? e.message : String(e),
      url
    }
  }
}
