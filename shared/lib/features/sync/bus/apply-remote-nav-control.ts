/**
 * EN: Handle peer `nav_control` — drive nav overlay via nav-tab-bridge.
 *     Does not activate the tab or focus the browser window (CLI keeps TTY focus).
 *     Enforces the receiver accept policy, the nav lease, and wire length limits.
 * JA: peer `nav_control` — nav-tab-bridge で overlay を駆動。
 *     タブ activate / ウィンドウ focus はしない（CLI は端末フォーカスのまま）。
 *     受け付け設定・リース・wire 長さ上限を受信側で守る。
 */

import type { SyncNavControlOp } from "../types.ts"
import { exceedsUtf8Bytes } from "../../format/utf8-text.ts"
import { NAV_TEXT_MAX_BYTES } from "../wire/wire.gen.ts"
import {
  applyNavTypingOnTab,
  clearNavTypingOnTab,
  clickNavOverlayOnTab,
  forwardNavKeyOnTab,
  jumpQueryNavOverlayOnTab,
  moveNavOverlayOnTab,
  startNavOverlayOnTab,
  stopNavOverlayOnTab,
  type NavControlResult
} from "../../nav/nav-tab-bridge.ts"
import { runDomNavPathOnTab, runPageScrollOnTab } from "../../page-dom/run-dom-in-page.ts"
import { encodeScrollDetail } from "../../page-dom/injected-page-scroll.ts"
import { getPeerCompat } from "../compat/peer-compat-store.ts"
import { NAV_NO_LEASE_DETAIL } from "../wire/wire.gen.ts"
import { navDetailFromLocal, type SyncNavControlOutcome } from "./nav-control-detail.ts"
import {
  createNavRemoteLeaseTracker,
  navOpNeedsLease,
  senderRequiresLease,
  type NavRemoteLeaseTracker
} from "./nav-remote-lease.ts"
import { loadRemoteNavSettings } from "./remote-nav-settings.ts"

export const REMOTE_NAV_REJECTED_DETAIL = "remote_nav_disabled"
export const REMOTE_NAV_NO_LEASE_DETAIL = NAV_NO_LEASE_DETAIL
export const REMOTE_NAV_BAD_LEASE_DETAIL = "bad_lease"

async function expireLease(tabId: number): Promise<void> {
  await clearNavTypingOnTab(tabId)
  await stopNavOverlayOnTab(tabId)
}

let leaseTracker: NavRemoteLeaseTracker | null = null

function leases(): NavRemoteLeaseTracker {
  if (leaseTracker === null) {
    leaseTracker = createNavRemoteLeaseTracker(expireLease)
  }
  return leaseTracker
}

function sanitizePath(raw: readonly number[]): number[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > 128) {
    return null
  }
  const out: number[] = []
  for (const seg of raw) {
    if (!Number.isInteger(seg)) {
      return null
    }
    out.push(seg)
  }
  return out
}

function outcomeFromResult(result: NavControlResult): SyncNavControlOutcome {
  if (result.ok === true) {
    return { ok: true, detail: null, extra: navDetailFromLocal(result) }
  }
  const reason = "reason" in result ? result.reason : undefined
  return { ok: false, detail: reason ?? "nav_control failed", extra: null }
}

async function runOp(tabId: number, op: SyncNavControlOp): Promise<SyncNavControlOutcome> {
  switch (op.kind) {
    case "start":
      return outcomeFromResult(await startNavOverlayOnTab(tabId, null, op.useCenter === true))
    case "stop":
      await stopNavOverlayOnTab(tabId)
      return { ok: true, detail: null, extra: null }
    case "heartbeat":
      return { ok: true, detail: null, extra: null }
    case "move":
      return outcomeFromResult(
        await moveNavOverlayOnTab(tabId, op.dx, op.dy, op.freeMove === true)
      )
    case "click":
      return outcomeFromResult(await clickNavOverlayOnTab(tabId))
    case "key":
      return outcomeFromResult(
        await forwardNavKeyOnTab(tabId, {
          key: op.key,
          code: op.code,
          ctrlKey: op.ctrlKey === true,
          shiftKey: op.shiftKey === true,
          altKey: op.altKey === true,
          metaKey: op.metaKey === true
        })
      )
    case "jump_query":
      return outcomeFromResult(
        await jumpQueryNavOverlayOnTab(tabId, op.query, [], 0, op.preview === true)
      )
    case "apply_typing":
      if (exceedsUtf8Bytes(op.text, NAV_TEXT_MAX_BYTES)) {
        return { ok: false, detail: "text_too_long", extra: null }
      }
      return outcomeFromResult(await applyNavTypingOnTab(tabId, op.text))
    case "clear_typing":
      return outcomeFromResult(await clearNavTypingOnTab(tabId))
    case "scroll": {
      const direction = op.direction === "up" ? "up" : op.direction === "down" ? "down" : null
      if (direction === null) {
        return { ok: false, detail: "bad_direction", extra: null }
      }
      const stepVh = typeof op.stepVh === "number" ? op.stepVh : 100
      const selector = typeof op.selector === "string" ? op.selector : ""
      const scrolled = await runPageScrollOnTab(tabId, direction, selector, stepVh)
      if (!scrolled.ok) {
        return { ok: false, detail: scrolled.reason ?? "scroll_failed", extra: null }
      }
      return { ok: true, detail: encodeScrollDetail(scrolled), extra: null }
    }
    case "click_path":
    case "move_path":
    case "type_path": {
      const path = sanitizePath(op.path)
      if (path === null) {
        return { ok: false, detail: "bad_path", extra: null }
      }
      const text = op.kind === "type_path" ? op.text : ""
      if (exceedsUtf8Bytes(text, NAV_TEXT_MAX_BYTES)) {
        return { ok: false, detail: "text_too_long", extra: null }
      }
      const action =
        op.kind === "click_path" ? "click" : op.kind === "move_path" ? "move" : "type"
      const pathResult = await runDomNavPathOnTab(tabId, action, path, text)
      if (pathResult.ok) {
        return { ok: true, detail: null, extra: null }
      }
      return { ok: false, detail: pathResult.reason ?? "path_action_failed", extra: null }
    }
    default: {
      const _exhaustive: never = op
      void _exhaustive
      return { ok: false, detail: "unknown nav op", extra: null }
    }
  }
}

/**
 * EN: `from` is the bound sender device id (already checked `from === via` by the peer host).
 * JA: `from` は送信元照合済みの device id。
 */
export async function applyRemoteNavControl(
  from: string,
  tabId: number,
  op: SyncNavControlOp
): Promise<SyncNavControlOutcome> {
  if (!Number.isInteger(tabId) || tabId < 0) {
    return { ok: false, detail: "invalid tabId", extra: null }
  }
  const settings = await loadRemoteNavSettings()
  if (!settings.accept) {
    return { ok: false, detail: REMOTE_NAV_REJECTED_DETAIL, extra: null }
  }

  const tracker = leases()
  if (op.kind === "start") {
    if (op.leaseMs !== undefined) {
      if (!tracker.arm(from, tabId, op.leaseMs)) {
        return { ok: false, detail: REMOTE_NAV_BAD_LEASE_DETAIL, extra: null }
      }
    } else {
      tracker.release(from, tabId)
    }
  } else if (op.kind === "stop") {
    tracker.release(from, tabId)
  } else if (op.kind === "heartbeat") {
    if (!tracker.renew(from, tabId)) {
      return { ok: false, detail: REMOTE_NAV_NO_LEASE_DETAIL, extra: null }
    }
  } else {
    const renewed = tracker.renew(from, tabId)
    // EN: A controller that advertised nav_lease_ctl always arms a lease first, so an overlay op
    //     without one arrived after expiry (or before a lease-less start). Running it would leave
    //     typing or the overlay with no controller to clean up (§6.2). Older senders keep the old
    //     behaviour.
    // JA: nav_lease_ctl を申告した操作側は必ず先にリースを張る。リースなしで届いた overlay 操作は
    //     期限切れ後（またはリースなし start の後）のもので、実行すると片付ける操作側のいない入力や
    //     overlay が残る（§6.2）。古い送信側は従来どおり。
    if (!renewed && navOpNeedsLease(op.kind) && senderRequiresLease(getPeerCompat(from)?.features)) {
      return { ok: false, detail: REMOTE_NAV_NO_LEASE_DETAIL, extra: null }
    }
  }

  try {
    return await runOp(tabId, op)
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err)
    return { ok: false, detail: message, extra: null }
  }
}
