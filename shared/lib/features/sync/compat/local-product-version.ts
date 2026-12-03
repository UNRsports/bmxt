/**
 * EN: Extension product version for compat advert (manifest); Node tests → unknown.
 * JA: 互換広告用の拡張製品版（manifest）。Node テストでは unknown。
 */

export function localExtensionProductVersion(): string {
  try {
    if (
      typeof chrome !== "undefined" &&
      typeof chrome.runtime?.getManifest === "function"
    ) {
      const version = chrome.runtime.getManifest().version
      if (typeof version === "string" && version.trim().length > 0) {
        return version.trim()
      }
    }
  } catch {
    /* EN: Non-extension host. */
  }
  return "unknown"
}
