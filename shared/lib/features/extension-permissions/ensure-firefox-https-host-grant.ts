/**
 * EN: Firefox MV3 treats `host_permissions` as Origin Controls (optional). Temporary
 *     about:debugging installs auto-grant on ADDON_INSTALL only; Reload often leaves
 *     `permissions.contains(https)` false until the user re-grants. Re-request from a
 *     user-gesture path (toolbar / keyboard shortcut) and keep origins in
 *     `optional_host_permissions` (Firefox host adapter).
 * JA: Firefox MV3 の host_permissions は Origin Controls（実質 optional）。
 *     一時アドオンは ADDON_INSTALL 時のみ自動付与され、Reload 後は contains が false になりやすい。
 *     ツールバー／ショートカットのユーザー操作から再 request する。
 *     The local door origins are requested too: without them the static `/setup` content script
 *     never runs and `bmxt setup` reports the extension as missing / outdated.
 *     ローカル door の origin も同時に request する（無いと `/setup` の静的コンテンツスクリプトが
 *     動かず、`bmxt setup` が「拡張機能が無いか古い」と判定する）。
 */

import { DOOR_HOST_ORIGINS, HTTPS_HOST_ORIGINS } from "./host-origins.ts"

export { DOOR_HOST_ORIGINS }

function isGeckoExtensionRuntime(): boolean {
  try {
    const manifest = chrome.runtime.getManifest() as chrome.runtime.Manifest & {
      browser_specific_settings?: { gecko?: unknown }
    }
    if (manifest.browser_specific_settings?.gecko !== undefined) {
      return true
    }
  } catch {
    /* fall through */
  }
  if (typeof navigator !== "undefined" && typeof navigator.userAgent === "string") {
    return /Firefox\//.test(navigator.userAgent)
  }
  return false
}

async function permissionsContainHttpsHost(): Promise<boolean> {
  if (typeof chrome === "undefined" || typeof chrome.permissions?.contains !== "function") {
    return false
  }
  try {
    if (await chrome.permissions.contains({ origins: [...HTTPS_HOST_ORIGINS] })) {
      return true
    }
  } catch {
    /* ignore */
  }
  try {
    if (await chrome.permissions.contains({ origins: ["https://example.com/"] })) {
      return true
    }
  } catch {
    /* ignore */
  }
  return false
}

async function permissionsContainDoorHost(): Promise<boolean> {
  if (typeof chrome === "undefined" || typeof chrome.permissions?.contains !== "function") {
    return false
  }
  try {
    return await chrome.permissions.contains({ origins: [...DOOR_HOST_ORIGINS] })
  } catch {
    return false
  }
}

/**
 * EN: No-op on Chromium. On Gecko, request https host + local door origins when missing.
 *     Must run from a user-gesture handler (commands / action.onClicked).
 * JA: Chromium では何もしない。Gecko で https host が無いとき request する（ユーザー操作必須）。
 */
export async function ensureFirefoxHttpsHostGrant(): Promise<boolean> {
  if (!isGeckoExtensionRuntime()) {
    return true
  }
  const hasHttps = await permissionsContainHttpsHost()
  const hasDoor = await permissionsContainDoorHost()
  if (hasHttps && hasDoor) {
    return true
  }
  if (typeof chrome.permissions?.request !== "function") {
    return false
  }
  const origins: string[] = []
  if (!hasHttps) {
    origins.push(...HTTPS_HOST_ORIGINS)
  }
  if (!hasDoor) {
    origins.push(...DOOR_HOST_ORIGINS)
  }
  try {
    const granted = await chrome.permissions.request({ origins })
    return granted === true
  } catch {
    return false
  }
}
