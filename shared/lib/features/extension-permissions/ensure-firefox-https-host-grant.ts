/**
 * EN: Firefox MV3 treats `host_permissions` as Origin Controls (optional). Temporary
 *     about:debugging installs auto-grant on ADDON_INSTALL only; Reload often leaves
 *     `permissions.contains(https)` false until the user re-grants. Temporary add-ons
 *     have no about:addons site-access switch, so recovery must be `permissions.request`.
 *     Firefox accepts that call only as the first synchronous step of a user-action
 *     handler. Any `await` before `request` drops the gesture and the call is refused,
 *     which makes a later capability check look like a status-only command.
 * JA: Firefox MV3 の host_permissions は Origin Controls（実質 optional）。
 *     一時アドオンは ADDON_INSTALL 時のみ自動付与され、Reload 後は contains が false になりやすい。
 *     一時アドオンには about:addons のサイトアクセス切替が無いので、復帰は permissions.request。
 *     Firefox はその呼び出しを、ユーザー操作ハンドラの最初の同期処理としてだけ受け付ける。
 *     request の前に await すると操作資格が消え、呼び出しは拒否される。
 *     その結果、後段の能力検査だけが動き、確認専用のコマンドに見えてしまう。
 *     The local door origins are requested too: without them the static `/setup` content script
 *     never runs and `bmxt setup` reports the extension as missing / outdated.
 *     ローカル door の origin も同時に request する（無いと `/setup` の静的コンテンツスクリプトが
 *     動かず、`bmxt setup` が「拡張機能が無いか古い」と判定する）。
 */

import { DOOR_HOST_ORIGINS, HTTPS_HOST_ORIGINS } from "./host-origins.ts"

export { DOOR_HOST_ORIGINS }

/** EN: In-flight grant started synchronously from a user-action handler. */
let gestureGrant: Promise<boolean> | null = null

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
 * EN: Start `permissions.request` immediately. Call this as the first statement of a
 *     toolbar click, extension shortcut, or prompt Enter handler — before any await.
 *     Already-granted origins resolve without a prompt. A second call while a request
 *     is open reuses the same prompt.
 * JA: `permissions.request` を直ちに始める。ツールバー、拡張ショートカット、プロンプト Enter の
 *     ハンドラ先頭で、await より前に呼ぶ。付与済みなら画面は出ない。要求中の再呼び出しは同じ確認を使う。
 */
export function beginFirefoxHttpsHostGrantFromGesture(): void {
  if (!isGeckoExtensionRuntime()) {
    return
  }
  if (gestureGrant !== null) {
    return
  }
  if (typeof chrome === "undefined" || typeof chrome.permissions?.request !== "function") {
    return
  }
  const origins = [...HTTPS_HOST_ORIGINS, ...DOOR_HOST_ORIGINS]
  try {
    // EN: Invoke request before returning. Do not await contains first.
    gestureGrant = chrome.permissions.request({ origins }).then(
      (granted) => granted === true,
      () => false
    )
  } catch {
    gestureGrant = Promise.resolve(false)
  }
}

/**
 * EN: Wait for a grant started from the current user action, then report whether
 *     https and local-door origins are present. Does not call `permissions.request`
 *     itself: a call made after an await is refused by Firefox.
 * JA: いまのユーザー操作から始めた許可要求を待ち、https と door の origin があるかを返す。
 *     ここでは permissions.request を呼ばない。await の後の呼び出しは Firefox が拒否する。
 */
export async function ensureFirefoxHttpsHostGrant(): Promise<boolean> {
  if (!isGeckoExtensionRuntime()) {
    return true
  }
  if (gestureGrant !== null) {
    const pending = gestureGrant
    const granted = await pending
    if (gestureGrant === pending) {
      gestureGrant = null
    }
    if (granted) {
      return true
    }
  }
  const hasHttps = await permissionsContainHttpsHost()
  const hasDoor = await permissionsContainDoorHost()
  return hasHttps && hasDoor
}
