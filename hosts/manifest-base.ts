/**
 * EN: Shared manifest fields for Chrome / Firefox host packages.
 * JA: Chrome / Firefox ホスト向けの共通マニフェスト項目。
 */

export type HostBrowser = "chrome" | "firefox"

/** EN: Permissions shared by both hosts (Firefox omits Chrome-only / invalid-on-Gecko entries below). */
const sharedPermissions = [
  "tabs",
  "tabGroups",
  "storage",
  "unlimitedStorage",
  "scripting",
  "history",
  "bookmarks"
] as const

/**
 * EN: Required https + CLI loopback door origins (keep in sync with `http-host-access.ts`).
 * JA: 必須 https と CLI loopback（`http-host-access.ts` と同期）。
 */
export const HOST_ORIGIN_PERMISSIONS = [
  "https://*/*",
  "http://127.0.0.1:17653/*",
  "http://localhost:17653/*"
] as const

export function hostPermissionsList(browser: HostBrowser): string[] {
  if (browser === "chrome") {
    // Chrome: favicon API + windows permission (required for chrome.windows.create popup).
    // Family sync WebRTC lives in the BMXt prompt window only (no offscreen host).
    return ["favicon", ...sharedPermissions, "windows"]
  }
  // Firefox: no `favicon` permission; `windows` is not a valid Gecko permission string
  // (browser.windows still works under the WebExtensions API without declaring it).
  // Family sync WebRTC lives in the BMXt prompt window only (no dedicated peer tab).
  return [...sharedPermissions]
}

/**
 * EN: Firefox-only manifest extras for MV3 Origin Controls.
 *     - `granted_host_permissions`: temporary about:debugging installs auto-grant on
 *       ADDON_INSTALL (permanent AMO installs force this false at parse time).
 *     - `optional_host_permissions`: allows `permissions.request` after Reload when
 *       Origin Controls dropped the install-time grant.
 *     The AMO package (`storePackage`) omits `granted_host_permissions`: AMO's linter
 *     warns that it is privileged-only, and permanent installs ignore it anyway.
 * JA: Firefox MV3 Origin Controls 向け。一時アドオンの INSTALL 時自動付与と、
 *     Reload 後の permissions.request 再取得用 optional_host_permissions。
 *     AMO 提出用（`storePackage`）では granted_host_permissions を出さない
 *     （AMO の linter が特権専用と警告し、通常インストールでは無視されるため）。
 */
export function firefoxHostPermissionManifestExtras(storePackage: boolean): {
  granted_host_permissions?: true
  optional_host_permissions: string[]
} {
  const optionalHostPermissions = [...HOST_ORIGIN_PERMISSIONS]
  if (storePackage) {
    return {
      optional_host_permissions: optionalHostPermissions
    }
  }
  return {
    granted_host_permissions: true,
    optional_host_permissions: optionalHostPermissions
  }
}

/**
 * EN: Set by `scripts/package-extension.mjs` for the AMO zip only (`wxt build` / dev leave it unset).
 * JA: AMO 提出用 zip の生成時だけ `scripts/package-extension.mjs` が設定する（build / dev では未設定）。
 */
export const FIREFOX_STORE_PACKAGE_ENV = "BMXT_FIREFOX_STORE_PACKAGE"

export function hostCommands(browser: HostBrowser) {
  // Chrome accepts `Shift+Alt+…`. Firefox MDN requires primary modifier first:
  // Ctrl|Alt|Command|MacCtrl, then optional Shift — e.g. `Alt+Shift+C`.
  // Same physical keys; string order differs or Gecko ignores the suggestion.
  // Chrome: at most 4 `suggested_key` entries in `commands` (MV3 load fails otherwise).
  const chromeKeys = {
    launch: { default: "Shift+Alt+C", mac: "Shift+Alt+C" },
    reset: { default: "Shift+Alt+R", mac: "Shift+Alt+R" }
  }
  const firefoxKeys = {
    launch: { default: "Alt+Shift+C", mac: "Alt+Shift+C" },
    reset: { default: "Alt+Shift+R", mac: "Alt+Shift+R" }
  }
  const keys = browser === "chrome" ? chromeKeys : firefoxKeys

  const launch = {
    suggested_key: keys.launch,
    description: "__MSG_commandLaunchBmxt__"
  }
  const reset = {
    suggested_key: keys.reset,
    description: "__MSG_commandResetBmxt__"
  }

  if (browser === "chrome") {
    return {
      "launch-bmxt": { ...launch, global: true },
      "reset-bmxt": { ...reset, global: true }
    }
  }

  // Firefox: `commands.*.global` is not supported — shortcuts work only while Firefox is focused.
  return {
    "launch-bmxt": launch,
    "reset-bmxt": reset
  }
}

/**
 * EN: Chrome favicons are same-origin (`/_favicon/`). Firefox uses `tabs.Tab.favIconUrl`
 * (often https:/http:/chrome:/moz-anno:), so img-src must allow those schemes.
 * JA: Chrome の favicon は同一オリジン。Firefox は `favIconUrl`（https 等）のため img-src を拡張。
 */
export function hostContentSecurityPolicy(browser: HostBrowser): {
  extension_pages: string
} {
  const imgSrc =
    browser === "firefox"
      ? "img-src 'self' data: blob: https: http: chrome: moz-anno:;"
      : "img-src 'self' data: blob:;"
  return {
    // EN: connect-src keeps 'self' plus the fixed CLI localhost listener only (todo §11).
    // JA: connect-src は 'self' と固定 CLI localhost 待ち受けのみ（todo §11）。
    extension_pages: `default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; object-src 'self'; connect-src 'self' http://127.0.0.1:17653 http://localhost:17653; style-src 'self'; ${imgSrc} font-src 'self' data:; worker-src 'self';`
  }
}

/** EN: Sized PNGs (pixel size must match key — AMO rejects a single 128 reused as 16/32/48). */
export const hostIcons = {
  16: "icon-16.png",
  32: "icon-32.png",
  48: "icon-48.png",
  128: "icon-128.png"
}

/** Fixed Firefox extension ID for AMO / temporary install. Confirm before AMO listing. */
export const FIREFOX_GECKO_ID = "bmxt@unrsports"

/**
 * EN: gecko.data_collection_permissions needs Firefox 140 on desktop and 142 on Android.
 *     Without `gecko_android` (BMXt is desktop-only), AMO's linter checks Android against
 *     this same value, so it must be ≥142 to avoid the warning. Also covers tabGroups.
 * JA: data_collection_permissions は desktop 140 · Android 142 から。`gecko_android` を
 *     持たない（デスクトップ専用）ため AMO の linter は Android もこの値で判定する → 142 以上。
 */
export const FIREFOX_STRICT_MIN_VERSION = "142.0"
