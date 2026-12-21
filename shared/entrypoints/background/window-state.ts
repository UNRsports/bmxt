/**
 * EN: Shared BMXt popup window id + create/focus (no command dispatch).
 * JA: BMXt ポップアップ窓 ID と create/focus の共有処理。
 */

import { BMXT_WINDOW_ID_KEY } from "../../lib/features/extension-storage/keys"
import { closeApprovalSession } from "../../lib/features/security/vault/vault-actions"
import { loadBmxtWindowBoundsAsync } from "./window-bounds"

/** WXT unlisted page path for the BMXt UI. */
export const BMXT_PAGE = "bmxt.html"

let bmxtWindowId: number | undefined

export async function persistBmxtWindowId(id: number | undefined): Promise<void> {
  if (id === undefined) {
    await chrome.storage.local.remove(BMXT_WINDOW_ID_KEY)
    return
  }
  await chrome.storage.local.set({ [BMXT_WINDOW_ID_KEY]: id })
}

export async function hydrateBmxtWindowIdFromStorage(): Promise<void> {
  if (bmxtWindowId !== undefined) {
    return
  }
  const r = await chrome.storage.local.get(BMXT_WINDOW_ID_KEY)
  const id = r[BMXT_WINDOW_ID_KEY]
  if (typeof id === "number" && Number.isInteger(id)) {
    bmxtWindowId = id
  }
}

export async function focusBmxtWindow(windowId: number): Promise<void> {
  await chrome.windows.update(windowId, { focused: true })
}

export async function createBmxtWindowAsync(): Promise<number | undefined> {
  // EN: A new prompt window never inherits an approval session (sudo tickets are per terminal).
  // JA: 新しいプロンプト窓は承認セッションを引き継がない（sudo の承認は端末ごと）。
  void closeApprovalSession()
  const url = chrome.runtime.getURL(BMXT_PAGE)
  const bounds = await loadBmxtWindowBoundsAsync()
  const w = await chrome.windows.create({
    url,
    type: "popup",
    width: bounds.width,
    height: bounds.height,
    focused: true
  })
  if (w.id !== undefined) {
    bmxtWindowId = w.id
    void persistBmxtWindowId(w.id)
  }
  return w.id
}

/**
 * EN: True when the window still exists and hosts the BMXt page. Window ids are reused after a
 *     browser restart, so a stored id alone may point at an unrelated window.
 * JA: 窓が存在し BMXt ページを表示しているとき true。ブラウザ再起動後は窓 ID が再利用されるため、
 *     保存済み ID だけでは別の窓を指すことがある。
 */
async function isBmxtWindowAsync(windowId: number): Promise<boolean> {
  const pageUrl = chrome.runtime.getURL(BMXT_PAGE)
  try {
    const win = await chrome.windows.get(windowId, { populate: true })
    const tabs = win.tabs ?? []
    for (const tab of tabs) {
      const tabUrl = tab.url ?? tab.pendingUrl ?? ""
      if (tabUrl.startsWith(pageUrl)) {
        return true
      }
    }
    return false
  } catch {
    return false
  }
}

/**
 * EN: Memory + one storage read. Skips tabs.query on the hot path.
 */
export async function resolveBmxtWindowIdFastAsync(): Promise<number | undefined> {
  if (bmxtWindowId !== undefined) {
    if (await isBmxtWindowAsync(bmxtWindowId)) {
      return bmxtWindowId
    }
    bmxtWindowId = undefined
    void persistBmxtWindowId(undefined)
  }
  const r = await chrome.storage.local.get(BMXT_WINDOW_ID_KEY)
  const storedId = r[BMXT_WINDOW_ID_KEY]
  if (typeof storedId !== "number" || !Number.isInteger(storedId)) {
    return undefined
  }
  if (await isBmxtWindowAsync(storedId)) {
    bmxtWindowId = storedId
    return storedId
  }
  void persistBmxtWindowId(undefined)
  return undefined
}

export async function openOrFocusBmxtWindowAsync(): Promise<void> {
  const existingId = await resolveBmxtWindowIdFastAsync()
  if (existingId !== undefined) {
    await focusBmxtWindow(existingId)
    return
  }
  await createBmxtWindowAsync()
}

/** EN: Close duplicate if another bmxt.html window existed (SW slept, stale storage). */
export async function reconcileDuplicateBmxtWindowsAsync(createdWindowId: number): Promise<void> {
  const pageUrl = chrome.runtime.getURL(BMXT_PAGE)
  const tabs = await chrome.tabs.query({ url: pageUrl })
  let existingWindowId: number | undefined
  for (const tab of tabs) {
    if (typeof tab.windowId === "number" && tab.windowId !== createdWindowId) {
      existingWindowId = tab.windowId
      break
    }
  }
  if (existingWindowId === undefined) {
    return
  }
  try {
    await focusBmxtWindow(existingWindowId)
    bmxtWindowId = existingWindowId
    void persistBmxtWindowId(existingWindowId)
    await chrome.windows.remove(createdWindowId)
  } catch {
    /* keep the window we just opened */
  }
}

export function readBmxtWindowIdForTests(): number | undefined {
  return bmxtWindowId
}

export function setBmxtWindowIdForTests(id: number | undefined): void {
  bmxtWindowId = id
}

export function clearBmxtWindowIdInMemory(): void {
  bmxtWindowId = undefined
}

export function readBmxtWindowIdInMemory(): number | undefined {
  return bmxtWindowId
}
