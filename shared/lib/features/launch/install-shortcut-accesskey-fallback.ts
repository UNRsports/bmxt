/**
 * EN: Content-script half of the Firefox accesskey fallback (see `shortcut-accesskey-fallback.ts`).
 *     Keyboard interception is a browser constraint: the page accesskey consumes the key
 *     before the extension `commands` shortcut, so it can only be caught in the page.
 * JA: Firefox accesskey フォールバックの CS 側。ページの accesskey が拡張機能の commands より先に
 *     キーを消費するため、ページ内でしか捕まえられない（ブラウザ側の制約）。
 */

import {
  accessKeyValueHasChar,
  keyEventMatchesShortcut,
  parseCommandShortcut,
  resolveStoredShortcuts,
  SHORTCUT_COMMAND_NAMES,
  SHORTCUT_FALLBACK_MESSAGE_TYPE,
  SHORTCUT_FALLBACK_STORAGE_KEY,
  type ParsedShortcut,
  type ShortcutCommandName,
  type ShortcutFallbackMessage
} from "./shortcut-accesskey-fallback"

type ParsedShortcutTable = Record<ShortcutCommandName, ParsedShortcut | null>

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined" || typeof navigator.userAgent !== "string") {
    return false
  }
  return /Macintosh|Mac OS X/.test(navigator.userAgent)
}

function parseTable(raw: unknown, isMac: boolean): ParsedShortcutTable {
  const shortcuts = resolveStoredShortcuts(raw)
  return {
    "launch-bmxt": parseCommandShortcut(shortcuts["launch-bmxt"], isMac),
    "reset-bmxt": parseCommandShortcut(shortcuts["reset-bmxt"], isMac)
  }
}

function documentHasAccessKey(doc: Document, accessKeyChar: string): boolean {
  const elements = doc.querySelectorAll("[accesskey]")
  for (const element of elements) {
    const value = element.getAttribute("accesskey")
    if (value !== null && accessKeyValueHasChar(value, accessKeyChar)) {
      return true
    }
  }
  return false
}

function extensionContextAlive(): boolean {
  try {
    return typeof chrome.runtime?.id === "string" && chrome.runtime.id.length > 0
  } catch {
    return false
  }
}

/** EN: Install the keydown + storage listeners; returns a disposer for idempotent re-inject. */
export function installShortcutAccessKeyFallback(): () => void {
  const isMac = isMacPlatform()
  let table: ParsedShortcutTable = parseTable(undefined, isMac)

  void chrome.storage.local
    .get(SHORTCUT_FALLBACK_STORAGE_KEY)
    .then((items) => {
      table = parseTable(items[SHORTCUT_FALLBACK_STORAGE_KEY], isMac)
    })
    .catch(() => {
      /* keep defaults */
    })

  const onStorageChanged = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string
  ): void => {
    if (areaName !== "local") {
      return
    }
    const change = changes[SHORTCUT_FALLBACK_STORAGE_KEY]
    if (change === undefined) {
      return
    }
    table = parseTable(change.newValue, isMac)
  }

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!event.isTrusted || event.repeat || event.isComposing) {
      return
    }
    for (const name of SHORTCUT_COMMAND_NAMES) {
      const shortcut = table[name]
      if (shortcut === null || !keyEventMatchesShortcut(event, shortcut)) {
        continue
      }
      if (!documentHasAccessKey(document, shortcut.accessKeyChar)) {
        return
      }
      if (!extensionContextAlive()) {
        return
      }
      event.preventDefault()
      event.stopImmediatePropagation()
      const message: ShortcutFallbackMessage = {
        type: SHORTCUT_FALLBACK_MESSAGE_TYPE,
        command: name
      }
      try {
        void chrome.runtime.sendMessage(message).catch(() => {
          /* background unavailable — nothing to recover in the page */
        })
      } catch {
        /* orphaned extension context */
      }
      return
    }
  }

  window.addEventListener("keydown", onKeyDown, true)
  chrome.storage.onChanged.addListener(onStorageChanged)

  return () => {
    window.removeEventListener("keydown", onKeyDown, true)
    try {
      chrome.storage.onChanged.removeListener(onStorageChanged)
    } catch {
      /* orphaned extension context — ignore */
    }
  }
}
