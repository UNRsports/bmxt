/**
 * EN: Firefox only — page `accesskey` uses Alt+Shift (Windows / Linux), so a page with
 *     `accesskey="c"` (e.g. Wikipedia) consumes Alt+Shift+C before the extension
 *     `commands` shortcut fires. The https content script catches the matching keydown
 *     on such pages and asks the background to run the same launch / reset.
 *     Pages without a conflicting accesskey keep the native `commands` path.
 * JA: Firefox 専用。ページの accesskey は Alt+Shift（Windows / Linux）のため、
 *     `accesskey="c"` を持つページ（ウィキペディア等）では Alt+Shift+C がページに取られ
 *     拡張機能の commands が発火しない。https 常駐 CS が該当 keydown を拾い、
 *     バックグラウンドに同じ起動／リセットを依頼する。衝突しないページは従来の commands のまま。
 */

export const SHORTCUT_FALLBACK_MESSAGE_TYPE = "BMXT_SHORTCUT_FALLBACK"

/** EN: Current `commands` shortcuts published by the background for the content script. */
export const SHORTCUT_FALLBACK_STORAGE_KEY = "bmxt_shortcut_fallback_v1"

export const SHORTCUT_COMMAND_NAMES = ["launch-bmxt", "reset-bmxt"] as const

export type ShortcutCommandName = (typeof SHORTCUT_COMMAND_NAMES)[number]

/** EN: Firefox manifest defaults (`hosts/manifest-base.ts`). */
export const DEFAULT_FIREFOX_SHORTCUTS: Readonly<Record<ShortcutCommandName, string>> = {
  "launch-bmxt": "Alt+Shift+C",
  "reset-bmxt": "Alt+Shift+R"
}

const MAX_SHORTCUT_LENGTH = 64

export type ParsedShortcut = {
  altKey: boolean
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  /** EN: `KeyboardEvent.code` (`KeyC`, `Digit1`). */
  code: string
  /** EN: Lower-case character compared with page `accesskey` values. */
  accessKeyChar: string
}

export type ShortcutKeyEventLike = {
  altKey: boolean
  shiftKey: boolean
  ctrlKey: boolean
  metaKey: boolean
  code: string
}

export type ShortcutFallbackMessage = {
  type: typeof SHORTCUT_FALLBACK_MESSAGE_TYPE
  command: ShortcutCommandName
}

export function isShortcutCommandName(value: unknown): value is ShortcutCommandName {
  if (typeof value !== "string") {
    return false
  }
  for (const name of SHORTCUT_COMMAND_NAMES) {
    if (name === value) {
      return true
    }
  }
  return false
}

/**
 * EN: Parse a WebExtensions `commands` shortcut string. Only letter / digit keys are
 *     supported because only those can collide with a page `accesskey`; anything else → null.
 *     On macOS, `Ctrl` / `Command` mean ⌘ and `MacCtrl` means Control.
 */
export function parseCommandShortcut(shortcut: string, isMac: boolean): ParsedShortcut | null {
  if (typeof shortcut !== "string") {
    return null
  }
  const trimmed = shortcut.trim()
  if (trimmed.length === 0 || trimmed.length > MAX_SHORTCUT_LENGTH) {
    return null
  }
  const parts = trimmed.split("+").map((part) => part.trim())
  if (parts.length < 2) {
    return null
  }
  const keyPart = parts[parts.length - 1]!
  const modifierParts = parts.slice(0, parts.length - 1)

  const parsed: ParsedShortcut = {
    altKey: false,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    code: "",
    accessKeyChar: ""
  }
  for (const modifier of modifierParts) {
    switch (modifier) {
      case "Alt":
        parsed.altKey = true
        break
      case "Shift":
        parsed.shiftKey = true
        break
      case "Ctrl":
        if (isMac) {
          parsed.metaKey = true
        } else {
          parsed.ctrlKey = true
        }
        break
      case "Command":
        parsed.metaKey = true
        break
      case "MacCtrl":
        parsed.ctrlKey = true
        break
      default:
        return null
    }
  }
  if (!parsed.altKey && !parsed.ctrlKey && !parsed.metaKey) {
    return null
  }

  if (/^[A-Za-z]$/.test(keyPart)) {
    parsed.code = `Key${keyPart.toUpperCase()}`
    parsed.accessKeyChar = keyPart.toLowerCase()
    return parsed
  }
  if (/^[0-9]$/.test(keyPart)) {
    parsed.code = `Digit${keyPart}`
    parsed.accessKeyChar = keyPart
    return parsed
  }
  return null
}

export function keyEventMatchesShortcut(
  event: ShortcutKeyEventLike,
  shortcut: ParsedShortcut
): boolean {
  if (event.code !== shortcut.code) {
    return false
  }
  if (event.altKey !== shortcut.altKey) {
    return false
  }
  if (event.shiftKey !== shortcut.shiftKey) {
    return false
  }
  if (event.ctrlKey !== shortcut.ctrlKey) {
    return false
  }
  return event.metaKey === shortcut.metaKey
}

/** EN: `accesskey` is a space-separated list of single characters (HTML spec). */
export function accessKeyValueHasChar(value: string, accessKeyChar: string): boolean {
  if (accessKeyChar.length === 0) {
    return false
  }
  const tokens = value.split(/\s+/)
  for (const token of tokens) {
    if (token.toLowerCase() === accessKeyChar) {
      return true
    }
  }
  return false
}

/**
 * EN: Storage value → shortcut per command. A stored empty string means the user removed
 *     the shortcut (no fallback); a missing / invalid entry falls back to the manifest default.
 */
export function resolveStoredShortcuts(raw: unknown): Record<ShortcutCommandName, string> {
  const out: Record<ShortcutCommandName, string> = { ...DEFAULT_FIREFOX_SHORTCUTS }
  if (raw === null || typeof raw !== "object") {
    return out
  }
  const record = raw as Record<string, unknown>
  for (const name of SHORTCUT_COMMAND_NAMES) {
    const value = record[name]
    if (typeof value === "string" && value.length <= MAX_SHORTCUT_LENGTH) {
      out[name] = value
    }
  }
  return out
}

export function isShortcutFallbackMessage(raw: unknown): raw is ShortcutFallbackMessage {
  if (raw === null || typeof raw !== "object") {
    return false
  }
  const record = raw as Record<string, unknown>
  if (record.type !== SHORTCUT_FALLBACK_MESSAGE_TYPE) {
    return false
  }
  return isShortcutCommandName(record.command)
}
