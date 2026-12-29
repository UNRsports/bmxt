import { throwIfTransferCancelled, type TransferScope } from "../file-transfer/transfer-scope.ts"
/**
 * EN: `snapshot -scan` — scroll a watched tab, wait for settle, and capture.
 *     Default `-watch` still does not auto-scroll. The scan region comes from the
 *     watch rule's first `--include`, otherwise the primary scroller.
 * JA: `snapshot -scan`。監視中タブをスクロールし、静止を待って取り込む。
 *     既定の `-watch` は自動スクロールしない。領域はルールの先頭 `--include`、
 *     無ければ主要なスクロール領域。
 */

import { runPageScrollOnTab } from "../page-dom/run-dom-in-page.ts"
import { findSnapshotRule } from "./snapshot-rule-store.ts"
import { findSnapshotWatchEntry, isSnapshotWatchEntryActive, loadSnapshotWatchStore } from "./snapshot-watch-store.ts"
import { captureSnapshotWatchNow } from "./snapshot-watch-runtime.ts"
import { SNAPSHOT_WATCH_SCROLL_SETTLE_MS } from "./snapshot-watch-scroll.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

const DEFAULT_STEP_VH = 100

export type SnapshotScanStopReason = "edge" | "stuck" | "max" | "scroll_failed" | "not_watching"

export type SnapshotScanResult =
  | { ok: true; steps: number; reason: SnapshotScanStopReason; url: string }
  | { ok: false; reason: string }

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function selectorForTab(tabId: number): Promise<{ ok: true; selector: string; url: string } | { ok: false; reason: string }> {
  let tab: chrome.tabs.Tab
  try {
    tab = await chrome.tabs.get(tabId)
  } catch {
    return { ok: false, reason: "no_tab" }
  }
  const url = normalizeSnapshotWatchUrl(tab.url)
  if (!url) {
    return { ok: false, reason: "not_scriptable" }
  }
  const store = await loadSnapshotWatchStore()
  const entry = findSnapshotWatchEntry(store, url)
  if (!entry || !isSnapshotWatchEntryActive(entry)) {
    return { ok: false, reason: "not_watching" }
  }
  if (!entry.rule) {
    return { ok: true, selector: "", url }
  }
  const item = await findSnapshotRule(entry.rule.id)
  if (item === null) {
    return { ok: false, reason: "rule_missing" }
  }
  const include = item.rule.include[0]
  return { ok: true, selector: typeof include === "string" ? include : "", url }
}

export async function runSnapshotWatchScan(input: {
  tabId: number
  direction: "up" | "down"
  maxSteps: number
  scope?: TransferScope
}): Promise<SnapshotScanResult> {
  const target = await selectorForTab(input.tabId)
  if (target.ok === false) {
    return target
  }
  if (!(await captureSnapshotWatchNow(input.tabId, input.scope))) {
    return { ok: false, reason: "capture_failed" }
  }
  let steps = 0
  let reason: SnapshotScanStopReason = "edge"
  for (;;) {
    throwIfTransferCancelled(input.scope)
    if (input.maxSteps > 0 && steps >= input.maxSteps) {
      reason = "max"
      break
    }
    const scrolled = await runPageScrollOnTab(input.tabId, input.direction, target.selector, DEFAULT_STEP_VH)
    if (!scrolled.ok) {
      return { ok: false, reason: scrolled.reason ?? "scroll_failed" }
    }
    steps += 1
    await sleepMs(SNAPSHOT_WATCH_SCROLL_SETTLE_MS)
    if (!(await captureSnapshotWatchNow(input.tabId, input.scope))) {
      return { ok: false, reason: "capture_failed" }
    }
    if (!scrolled.moved) {
      reason = scrolled.atEdge ? "edge" : "stuck"
      break
    }
    if (scrolled.atEdge) {
      reason = "edge"
      break
    }
  }
  return { ok: true, steps, reason, url: target.url }
}
