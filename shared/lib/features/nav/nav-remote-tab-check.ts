/**
 * EN: `nav -enter --device <id> --tab <n>` success log — peer tab title + URL, and a warning
 *     when the URL differs from the last time this (device, tab) was entered.
 * JA: `nav -enter --device <id> --tab <n>` の成功ログ — 相手タブのタイトルと URL、前回から URL が変わっていれば警告。
 */

import { NAV_REMOTE_TAB_URLS_KEY } from "../extension-storage/keys"
import { tNav } from "../setting/i18n/ns/nav"
import type { UiLocale } from "../setting/locale"
import { getSyncService } from "../sync/facade/sync-service"
import {
  evaluateRemoteTabCheck,
  normalizeRemoteTabUrlMemory,
  rememberRemoteTabUrl,
  remoteTabLogTitle,
  remoteTabLogUrl,
  remoteTabMemoryKey,
  sanitizeRemoteLogText,
  type RemoteTabUrlMemory
} from "./nav-remote-tab-identity"

async function loadMemory(): Promise<RemoteTabUrlMemory> {
  const stored = await chrome.storage.local.get(NAV_REMOTE_TAB_URLS_KEY)
  return normalizeRemoteTabUrlMemory(stored[NAV_REMOTE_TAB_URLS_KEY])
}

async function saveMemory(memory: RemoteTabUrlMemory): Promise<void> {
  await chrome.storage.local.set({ [NAV_REMOTE_TAB_URLS_KEY]: memory })
}

async function lookupRemoteTab(
  deviceId: string,
  tabId: number
): Promise<
  { ok: true; tab: { title: string; url: string | null } | null } | { ok: false; detail: string }
> {
  try {
    const result = await getSyncService().listRemoteTabs(deviceId, true)
    if (!result.ok) {
      return { ok: false, detail: result.detail ?? "tabs_list_failed" }
    }
    for (const row of result.rows) {
      if (row.kind === "tab" && row.tabId === tabId) {
        const url = typeof row.url === "string" && row.url.length > 0 ? row.url : null
        return { ok: true, tab: { title: row.title, url } }
      }
    }
    return { ok: true, tab: null }
  } catch (error: unknown) {
    const detail = error instanceof Error ? error.message : "tabs_list_failed"
    return { ok: false, detail }
  }
}

/** EN: Log lines to append after the armed line. Remembers the URL when the tab was found. */
export async function checkRemoteNavTab(
  deviceId: string,
  tabId: number,
  locale: UiLocale
): Promise<string[]> {
  const key = remoteTabMemoryKey(deviceId, tabId)
  const memory = key === null ? {} : await loadMemory()
  const previous = key === null ? null : (memory[key] ?? null)
  const check = evaluateRemoteTabCheck(await lookupRemoteTab(deviceId, tabId), previous)

  if (check.kind === "lookup_failed") {
    return [
      tNav("nav.remote.tabLookupFailed", locale, {
        detail: sanitizeRemoteLogText(check.detail, 600)
      })
    ]
  }
  if (check.kind === "missing") {
    return [tNav("nav.remote.tabMissing", locale, { tabId: String(tabId), device: deviceId })]
  }

  const lines = [
    tNav("nav.remote.tabInfo", locale, {
      tabId: String(tabId),
      title: remoteTabLogTitle(check.title),
      url: check.url === null ? tNav("nav.remote.urlUnknown", locale) : remoteTabLogUrl(check.url)
    })
  ]
  if (check.drift && check.previousUrl !== null && check.url !== null) {
    lines.push(
      tNav("nav.remote.urlDrift", locale, {
        before: remoteTabLogUrl(check.previousUrl),
        now: remoteTabLogUrl(check.url)
      })
    )
  }
  if (key !== null && check.url !== null) {
    try {
      await saveMemory(rememberRemoteTabUrl(memory, key, check.url, Date.now()))
    } catch {
      // EN: Memory is advisory; a failed write must not fail `nav -enter`.
    }
  }
  return lines
}
