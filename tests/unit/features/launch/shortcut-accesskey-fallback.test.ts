import assert from "node:assert/strict"
import { describe, it } from "node:test"

import {
  accessKeyValueHasChar,
  DEFAULT_FIREFOX_SHORTCUTS,
  isShortcutFallbackMessage,
  keyEventMatchesShortcut,
  parseCommandShortcut,
  resolveStoredShortcuts,
  SHORTCUT_FALLBACK_MESSAGE_TYPE
} from "../../../../shared/lib/features/launch/shortcut-accesskey-fallback.ts"

function keyEvent(
  code: string,
  mods: { alt?: boolean; shift?: boolean; ctrl?: boolean; meta?: boolean }
) {
  return {
    code,
    altKey: mods.alt === true,
    shiftKey: mods.shift === true,
    ctrlKey: mods.ctrl === true,
    metaKey: mods.meta === true
  }
}

describe("shortcut accesskey fallback", () => {
  it("parses the Firefox default launch shortcut", () => {
    const parsed = parseCommandShortcut("Alt+Shift+C", false)
    assert.deepEqual(parsed, {
      altKey: true,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      code: "KeyC",
      accessKeyChar: "c"
    })
  })

  it("maps Ctrl to Command on macOS and MacCtrl to Control", () => {
    assert.equal(parseCommandShortcut("Ctrl+Shift+Y", true)?.metaKey, true)
    assert.equal(parseCommandShortcut("Ctrl+Shift+Y", true)?.ctrlKey, false)
    assert.equal(parseCommandShortcut("MacCtrl+Alt+Y", true)?.ctrlKey, true)
    assert.equal(parseCommandShortcut("Ctrl+Shift+Y", false)?.ctrlKey, true)
  })

  it("parses digits and rejects keys that cannot be accesskeys", () => {
    assert.equal(parseCommandShortcut("Alt+Shift+1", false)?.code, "Digit1")
    assert.equal(parseCommandShortcut("Alt+Shift+F5", false), null)
    assert.equal(parseCommandShortcut("Alt+Comma", false), null)
  })

  it("rejects empty, modifier-less, and unknown-modifier shortcuts", () => {
    assert.equal(parseCommandShortcut("", false), null)
    assert.equal(parseCommandShortcut("C", false), null)
    assert.equal(parseCommandShortcut("Shift+C", false), null)
    assert.equal(parseCommandShortcut("Hyper+C", false), null)
  })

  it("matches keydown modifiers exactly", () => {
    const parsed = parseCommandShortcut("Alt+Shift+C", false)!
    assert.equal(keyEventMatchesShortcut(keyEvent("KeyC", { alt: true, shift: true }), parsed), true)
    assert.equal(keyEventMatchesShortcut(keyEvent("KeyC", { alt: true }), parsed), false)
    assert.equal(
      keyEventMatchesShortcut(keyEvent("KeyC", { alt: true, shift: true, ctrl: true }), parsed),
      false
    )
    assert.equal(keyEventMatchesShortcut(keyEvent("KeyR", { alt: true, shift: true }), parsed), false)
  })

  it("compares accesskey tokens case-insensitively", () => {
    assert.equal(accessKeyValueHasChar("c", "c"), true)
    assert.equal(accessKeyValueHasChar("C", "c"), true)
    assert.equal(accessKeyValueHasChar("x c", "c"), true)
    assert.equal(accessKeyValueHasChar("r", "c"), false)
    assert.equal(accessKeyValueHasChar("", "c"), false)
  })

  it("resolves stored shortcuts with defaults and keeps an explicit empty value", () => {
    assert.deepEqual(resolveStoredShortcuts(undefined), DEFAULT_FIREFOX_SHORTCUTS)
    assert.deepEqual(resolveStoredShortcuts({ "launch-bmxt": "", "reset-bmxt": 3 }), {
      "launch-bmxt": "",
      "reset-bmxt": DEFAULT_FIREFOX_SHORTCUTS["reset-bmxt"]
    })
  })

  it("validates fallback messages", () => {
    assert.equal(
      isShortcutFallbackMessage({ type: SHORTCUT_FALLBACK_MESSAGE_TYPE, command: "launch-bmxt" }),
      true
    )
    assert.equal(
      isShortcutFallbackMessage({ type: SHORTCUT_FALLBACK_MESSAGE_TYPE, command: "other" }),
      false
    )
    assert.equal(isShortcutFallbackMessage({ type: "RUN_CMD", command: "launch-bmxt" }), false)
    assert.equal(isShortcutFallbackMessage(null), false)
  })
})
