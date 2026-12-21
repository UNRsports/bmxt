/**
 * EN: Sub-prompt frame (todo §38.P): a picker column's own prompt — log, candidate menu, input line
 *     with a caret, masked field and key hint — drawn like the main prompt. It owns only editing
 *     and keys; every meaning comes from the adapter (`subprompt-adapter.ts`). Text is typed into
 *     the column's hidden textarea (`inputRef`), so native editing (←→, Home/End, IME) works and
 *     the caret is read back from it. The candidate menu keys follow the main prompt (`menuKey`).
 *     Only trusted Enter presses submit. No history is kept.
 * JA: サブプロンプト枠（todo §38.P）。列の専用プロンプト（ログ · 候補メニュー · キャレット付きの入力行 ·
 *     伏せ字欄 · キー案内）をメインのプロンプトと同じ形で描く。枠が持つのは編集とキーだけで、意味は
 *     すべてアダプタが決める。入力は列の隠し textarea に入るため、標準の編集（←→ · Home/End · IME）が
 *     使え、キャレット位置もそこから読む。候補メニューのキーはメインのプロンプトに合わせる（`menuKey`）。
 *     送信は人の Enter のみ。履歴は持たない。
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react"
import { SecretPromptInput } from "../../bmxt-window/shell/SecretPromptInput"
import { useWindowKeydownCapture } from "../hooks/use-window-keydown-capture"
import { pickerArrowLeft } from "../interaction/picker-key-event"
import { physicalArrowVerticalNavDirection } from "../interaction/picker-vertical-nav"
import type { SubPromptAdapter } from "./subprompt-adapter.ts"
import {
  caretSegments,
  clampMenuHi,
  menuKey,
  menuMatches,
  SUBPROMPT_MENU_START,
  type SubPromptMenu
} from "./subprompt-model.ts"

const MENU_ITEM_PREFIX = "bmxt-subprompt-item"

export type SubPromptPaneProps = {
  adapter: SubPromptAdapter
  line: string
  onLineChange: (line: string) => void
  /** EN: The column's (hidden) textarea that receives typed text. */
  inputRef: RefObject<HTMLTextAreaElement | null>
  keyboardActive: boolean
}

function stopKey(e: KeyboardEvent): void {
  e.preventDefault()
  e.stopPropagation()
}

function isCtrlC(e: KeyboardEvent): boolean {
  return e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "c" || e.key === "C")
}

function isPlainKey(e: KeyboardEvent): boolean {
  return !e.ctrlKey && !e.metaKey && !e.altKey
}

export function SubPromptPane({
  adapter,
  line,
  onLineChange,
  inputRef,
  keyboardActive
}: SubPromptPaneProps) {
  const [menu, setMenu] = useState<SubPromptMenu>(SUBPROMPT_MENU_START)
  const [caret, setCaret] = useState(line.length)
  const scrollRef = useRef<HTMLDivElement | null>(null)
  const adapterRef = useRef(adapter)
  adapterRef.current = adapter
  const lineRef = useRef(line)
  lineRef.current = line
  const menuRef = useRef(menu)
  menuRef.current = menu

  // EN: Typing filters from the first match; a dismissed menu stays closed until Tab (main prompt).
  useEffect(() => {
    setMenu((prev) => ({ query: line, hi: 0, dismissed: prev.dismissed }))
  }, [line])

  // EN: A new question offers its words again.
  useEffect(() => {
    setMenu({ query: lineRef.current, hi: 0, dismissed: false })
  }, [adapter.candidates])

  const readCaret = useCallback(() => {
    const el = inputRef.current
    if (el === null) {
      setCaret(lineRef.current.length)
      return
    }
    setCaret(el.selectionEnd ?? lineRef.current.length)
  }, [inputRef])

  useLayoutEffect(() => {
    readCaret()
  }, [line, readCaret])

  useEffect(() => {
    const onSelectionChange = () => {
      if (document.activeElement === inputRef.current) {
        readCaret()
      }
    }
    // EN: `keyup` / `mouseup` cover engines that do not fire `selectionchange` for textareas.
    document.addEventListener("selectionchange", onSelectionChange)
    document.addEventListener("keyup", onSelectionChange, true)
    document.addEventListener("mouseup", onSelectionChange, true)
    return () => {
      document.removeEventListener("selectionchange", onSelectionChange)
      document.removeEventListener("keyup", onSelectionChange, true)
      document.removeEventListener("mouseup", onSelectionChange, true)
    }
  }, [inputRef, readCaret])

  // EN: Like the main terminal, new output and a new question keep the prompt line in view.
  const logLength = adapter.log.length
  const secret = adapter.secret
  const busy = adapter.busy
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el !== null) {
      el.scrollTop = el.scrollHeight
    }
  }, [logLength, secret, busy])

  const onWindowKeydownCapture = useCallback(
    (e: KeyboardEvent) => {
      if (!keyboardActive) {
        return
      }
      const ev = e as KeyboardEvent & { isComposing?: boolean }
      if (ev.isComposing) {
        return
      }
      const current = adapterRef.current
      // EN: The masked field handles its own keys (Enter / Esc / Ctrl+C); nothing else may read them.
      if (current.secret) {
        return
      }
      const text = lineRef.current
      if (e.key === "Enter" && !e.shiftKey && isPlainKey(e)) {
        stopKey(e)
        if (!e.isTrusted || current.busy) {
          return
        }
        const picked = menuKey(current.candidates, text, menuRef.current, "enter")
        if (picked.kind === "fill") {
          setMenu(picked.menu)
          onLineChange(picked.line)
          return
        }
        current.submitLine(text)
        onLineChange("")
        setMenu(SUBPROMPT_MENU_START)
        return
      }
      if (e.key === "Tab" && isPlainKey(e)) {
        stopKey(e)
        if (current.busy) {
          return
        }
        const moved = menuKey(current.candidates, text, menuRef.current, e.shiftKey ? "shiftTab" : "tab")
        if (moved.kind === "menu") {
          setMenu(moved.menu)
        }
        return
      }
      if (e.key === "Escape" && isPlainKey(e) && !e.shiftKey) {
        const closed = menuKey(current.candidates, text, menuRef.current, "escape")
        if (closed.kind === "menu") {
          stopKey(e)
          setMenu(closed.menu)
          return
        }
      }
      if (e.key === "Escape" || isCtrlC(e)) {
        stopKey(e)
        if (!current.idle) {
          current.cancel()
          onLineChange("")
          return
        }
        if (text.length > 0) {
          onLineChange("")
          return
        }
        if (e.key === "Escape") {
          current.leave()
        }
        return
      }
      if (!isPlainKey(e)) {
        return
      }
      const dir = physicalArrowVerticalNavDirection(e)
      if (dir !== null) {
        stopKey(e)
        if (current.busy) {
          return
        }
        const moved = menuKey(current.candidates, text, menuRef.current, dir)
        if (moved.kind === "menu") {
          setMenu(moved.menu)
          return
        }
        if (current.idle && current.arrow !== undefined) {
          current.arrow(dir)
        }
        return
      }
      if (pickerArrowLeft(e) && text.length === 0) {
        stopKey(e)
        if (current.exitLeft !== undefined) {
          current.exitLeft()
        }
      }
    },
    [keyboardActive, onLineChange]
  )

  useWindowKeydownCapture(onWindowKeydownCapture)

  const onSecretSubmit = useCallback((value: string) => {
    if (value.length === 0) {
      adapterRef.current.cancel()
      return
    }
    adapterRef.current.submitSecret(value)
  }, [])

  const onSecretCancel = useCallback(() => {
    adapterRef.current.cancel()
  }, [])

  const matches = adapter.secret || adapter.busy ? [] : menuMatches(adapter.candidates, menu)
  const hi = clampMenuHi(menu.hi, matches.length)
  const highlighted = matches[hi]

  const menuView =
    matches.length === 0 ? null : (
      <div className="bmxt-subprompt-menu">
        <div
          className="bmxt-subprompt-menu-list"
          role="listbox"
          aria-label={adapter.menuLabel}
          aria-activedescendant={`${MENU_ITEM_PREFIX}-${String(hi)}`}>
          {matches.map((candidate, index) => (
            <div
              key={candidate.token}
              id={`${MENU_ITEM_PREFIX}-${String(index)}`}
              role="option"
              aria-selected={index === hi}
              className={`bmxt-subcmd-picker-item${index === hi ? " bmxt-subcmd-picker-item--hi" : ""}`}>
              {candidate.token}
            </div>
          ))}
        </div>
        <div className="bmxt-subprompt-menu-help">{highlighted === undefined ? null : highlighted.help}</div>
      </div>
    )

  const segments = caretSegments(line, caret)
  const promptLine = adapter.secret ? (
    <SecretPromptInput
      label={adapter.label}
      hint={adapter.secretHint}
      promptPaneFocused={keyboardActive}
      approvalActive={false}
      onSubmit={onSecretSubmit}
      onCancel={onSecretCancel}
    />
  ) : (
    <div className="bmxt-prompt-line bmxt-subprompt-line" aria-busy={adapter.busy}>
      <span className="bmxt-prompt-glyph">{`${adapter.label}${adapter.sign}`}</span>
      <span className={`bmxt-prompt-text${adapter.emphasizeInput === true ? " bmxt-subprompt-text--strong" : ""}`}>
        {segments.before}
        <span
          className={`bmxt-cursor-cell${segments.atEnd ? " bmxt-cursor-cell--eol" : ""}${keyboardActive ? "" : " bmxt-cursor-cell--inactive"}`}
          aria-hidden>
          {segments.at}
        </span>
        {segments.after}
      </span>
    </div>
  )

  return (
    <div ref={scrollRef} className="bmxt-scroll bmxt-scroll--scrollable bmxt-subprompt">
      <div className="bmxt-subprompt-log" role="log" aria-label={adapter.logLabel} aria-live="polite">
        {adapter.log.map((entry, index) => (
          <div
            key={`${String(index)}-${entry.tone}`}
            className={`bmxt-out-line bmxt-subprompt-log--${entry.tone}`}>
            {entry.text}
          </div>
        ))}
      </div>
      {promptLine}
      {menuView}
      <div className="bmxt-subprompt-hint">{adapter.secret ? null : adapter.hint}</div>
    </div>
  )
}
