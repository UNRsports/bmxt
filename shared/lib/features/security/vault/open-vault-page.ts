/**
 * EN: Open (or focus) the dedicated password panel page (todo §36). The page has none of the
 *     prompt window's global key handlers, so typed passwords cannot reach the prompt, pickers or
 *     nav typing.
 * JA: 専用のパスワードパネルを開く（既に開いていれば前面へ）。プロンプト窓のグローバルなキー処理が無い
 *     ページなので、入力したパスワードがプロンプト · ピッカー · nav の入力へ流れない。
 */

import { BMXT_UI_PAGE_PATHS } from "../../extension-url/extension-page-url.ts"

const PANEL_WIDTH = 560
const PANEL_HEIGHT = 720

export async function openVaultPage(): Promise<void> {
  const url = chrome.runtime.getURL(BMXT_UI_PAGE_PATHS.vault)
  const existing = await chrome.tabs.query({ url })
  const tab = existing.find((row) => typeof row.id === "number")
  if (tab !== undefined && typeof tab.id === "number") {
    await chrome.tabs.update(tab.id, { active: true })
    if (typeof tab.windowId === "number") {
      await chrome.windows.update(tab.windowId, { focused: true })
    }
    return
  }
  await chrome.windows.create({ url, type: "popup", width: PANEL_WIDTH, height: PANEL_HEIGHT, focused: true })
}
