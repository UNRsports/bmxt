/**
 * EN: Minimal BMXt window launch (shortcut / toolbar). No command dispatch imports.
 * JA: ショートカット・ツールバー用の軽量起動。コマンド dispatch は読み込まない。
 */

import {
  flushLaunchPerf,
  markLaunchPhase,
  resetLaunchPerf
} from "../../lib/features/launch/launch-perf"
import { ensureFirefoxHttpsHostGrant } from "../../lib/features/extension-permissions/ensure-firefox-https-host-grant"
import { broadcastSessionClearToUi } from "../../lib/features/bmxt-window/terminal-sessions/session-runtime-notify"
import { closeApprovalSession } from "../../lib/features/security/vault/vault-actions"
import { loadBackgroundServicesAsync } from "./load-background-services"
import { flushPersistBmxtWindowBounds } from "./window-bounds"
import {
  clearBmxtWindowIdInMemory,
  createBmxtWindowAsync,
  focusBmxtWindow,
  hydrateBmxtWindowIdFromStorage,
  openOrFocusBmxtWindowAsync,
  persistBmxtWindowId,
  readBmxtWindowIdInMemory,
  reconcileDuplicateBmxtWindowsAsync,
  resolveBmxtWindowIdFastAsync
} from "./window-state"

/** EN: Serialize launches so rapid shortcuts do not open multiple windows. */
let bmxtWindowLaunchChain: Promise<void> = Promise.resolve()

function enqueueBmxtWindowLaunch(task: () => Promise<void>): void {
  bmxtWindowLaunchChain = bmxtWindowLaunchChain.then(async () => {
    const chainStart = performance.now()
    try {
      await task()
    } finally {
      markLaunchPhase("launch-chain-done")
      await flushLaunchPerf({
        launchChainMs: Math.round(performance.now() - chainStart)
      })
    }
  }, async () => {
    const chainStart = performance.now()
    try {
      await task()
    } finally {
      markLaunchPhase("launch-chain-done")
      await flushLaunchPerf({
        launchChainMs: Math.round(performance.now() - chainStart)
      })
    }
  })
  void bmxtWindowLaunchChain
}

/** EN: Shortcut — focus existing window or create immediately (no tabs.query before create). */
async function launchBmxtFromShortcutAsync(): Promise<void> {
  void loadBackgroundServicesAsync()
  // EN: User-gesture path — restore Firefox https host grant after temporary Reload.
  // JA: ユーザー操作経路。一時アドオン Reload 後の Firefox https host を戻す。
  await ensureFirefoxHttpsHostGrant()
  markLaunchPhase("resolve-window-start")
  const existingId = await resolveBmxtWindowIdFastAsync()
  markLaunchPhase("resolve-window-done")
  if (existingId !== undefined) {
    await focusBmxtWindow(existingId)
    markLaunchPhase("focus-window-done")
    return
  }
  markLaunchPhase("create-window-start")
  const createdId = await createBmxtWindowAsync()
  markLaunchPhase("create-window-done")
  if (createdId !== undefined) {
    void reconcileDuplicateBmxtWindowsAsync(createdId)
  }
}

async function resetBmxtFromShortcutAsync(): Promise<void> {
  await ensureFirefoxHttpsHostGrant()
  const services = await loadBackgroundServicesAsync()
  await services.resetBmxtFromShortcutAsync(openOrFocusBmxtWindowAsync)
}

function openOrFocusBmxtWindow(): void {
  void loadBackgroundServicesAsync()
  enqueueBmxtWindowLaunch(async () => {
    await ensureFirefoxHttpsHostGrant()
    await openOrFocusBmxtWindowAsync()
  })
}

/**
 * EN: Prompt window closed → end the approval session (per-terminal sudo ticket) and clear terminal
 *     sessions. The vault itself stays unlocked. The id is re-read from storage when the service
 *     worker was asleep.
 * JA: プロンプト窓が閉じたら承認セッション（端末ごとの sudo 承認）を終え、端末セッションを消す。
 *     金庫の解錠は保つ。SW が休止していた場合は窓 ID を storage から読み直す。
 */
async function handleWindowRemovedAsync(windowId: number): Promise<void> {
  await hydrateBmxtWindowIdFromStorage()
  if (readBmxtWindowIdInMemory() !== windowId) {
    return
  }
  flushPersistBmxtWindowBounds()
  clearBmxtWindowIdInMemory()
  void persistBmxtWindowId(undefined)
  broadcastSessionClearToUi("popup")
  void loadBackgroundServicesAsync().then((services) =>
    services.removeAllTerminalSessionsFromStorageAsync()
  )
  await closeApprovalSession()
}

export function setupWindowLaunch(): void {
  // EN: Window bounds are persisted from the popup page (resize/pagehide).
  //     Do not use windows.onBoundsChanged — unsupported on Firefox / flagged by AMO.
  // JA: 窓サイズはポップアップページ側で保存。onBoundsChanged は Firefox/AMO 非対応。

  chrome.windows.onRemoved.addListener((windowId) => {
    void handleWindowRemovedAsync(windowId)
  })

  chrome.action.onClicked.addListener(() => {
    openOrFocusBmxtWindow()
  })

  chrome.commands.onCommand.addListener((command) => {
    if (command === "launch-bmxt") {
      resetLaunchPerf()
      markLaunchPhase("shortcut-received")
      enqueueBmxtWindowLaunch(() => launchBmxtFromShortcutAsync())
      return
    }
    if (command === "reset-bmxt") {
      enqueueBmxtWindowLaunch(() => resetBmxtFromShortcutAsync())
    }
  })

  void hydrateBmxtWindowIdFromStorage()

  resetLaunchPerf()
  markLaunchPhase("sw-listeners-ready")
}
