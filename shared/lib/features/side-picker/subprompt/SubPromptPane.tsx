/**
 * EN: Sub-prompt frame (todo §38.P): a picker column's own prompt — log, candidate menu, input line
 *     with a caret, masked field and key hint — drawn like the main prompt. It owns only editing
 *     and keys; every meaning comes from the adapter (`subprompt-adapter.ts`). Text is typed into
 *     the column's hidden textarea (`inputRef`), so native editing (←→, Home/End, IME) works and
 *     the caret is read back from it. Keys read that textarea's current value: React `line` can
 *     lag on a slow machine. The candidate menu keys follow the main prompt (`menuKey`).
 *     Only trusted Enter presses submit. No history is kept.
 * JA: サブプロンプト枠（todo §38.P）。列の専用プロンプト（ログ · 候補メニュー · キャレット付きの入力行 ·
 *     伏せ字欄 · キー案内）をメインのプロンプトと同じ形で描く。枠が持つのは編集とキーだけで、意味は
 *     すべてアダプタが決める。入力は列の隠し textarea に入るため、標準の編集（←→ · Home/End · IME）が
 *     使え、キャレット位置もそこから読む。キー判断はその textarea の現在値を正本にする（遅い環境では
 *     React の `line` が遅れる）。候補メニューのキーはメインのプロンプトに合わせる（`menuKey`）。
 *     送信は人の Enter のみ。履歴は持たない。
 */

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type RefObject,
  type WheelEvent
} from "react"
import { CSP_DYNAMIC_SCOPE_ATTR, useCspDynamicStyle } from "../../bmxt-window/csp-dynamic-stylesheet"
import { SecretPromptInput } from "../../bmxt-window/shell/SecretPromptInput"
import { useWindowKeydownCapture } from "../hooks/use-window-keydown-capture"
import { pickerArrowLeft } from "../interaction/picker-key-event"
import { physicalArrowVerticalNavDirection } from "../interaction/picker-vertical-nav"
import type { SubPromptAdapter } from "./subprompt-adapter.ts"
import {
  caretSegments,
  clampMenuHi,
  liveSubPromptLine,
  menuAlignedToLiveLine,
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

const MODIFIER_KEYS: ReadonlySet<string> = new Set([
  "Control",
  "Meta",
  "Shift",
  "Alt",
  "AltGraph",
  "CapsLock"
])

function isCopyChord(e: KeyboardEvent): boolean {
  return (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && (e.key === "c" || e.key === "C")
}

function hasPageSelection(): boolean {
  const selection = window.getSelection()
  return selection !== null && !selection.isCollapsed && selection.toString().length > 0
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
  //     If a key already aligned the menu to this line, keep the highlight.
  useEffect(() => {
    setMenu((prev) => {
      if (prev.query === line) {
        return prev
      }
      return { query: line, hi: 0, dismissed: prev.dismissed }
    })
  }, [line])

  // EN: A new question offers its words again. Prefer the textarea: React `line` may still be empty.
  useEffect(() => {
    const input = inputRef.current
    const live = liveSubPromptLine(input === null ? null : input.value, lineRef.current)
    setMenu({ query: live, hi: 0, dismissed: false })
  }, [adapter.candidates, inputRef])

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

  const matches = adapter.secret || adapter.busy ? [] : menuMatches(adapter.candidates, menu)
  const menuShown = matches.length > 0

  // EN: Space under the prompt line: the menu's height, kept as a blank reserve after the menu closes
  //     so the log that moved up for it does not drop back (released when the person scrolls up).
  const menuElRef = useRef<HTMLDivElement | null>(null)
  const [menuPx, setMenuPx] = useState(0)
  const [reservePeakPx, setReservePeakPx] = useState(0)
  useLayoutEffect(() => {
    const el = menuElRef.current
    const measured = menuShown && el !== null ? Math.ceil(el.getBoundingClientRect().height) : 0
    if (measured !== menuPx) {
      setMenuPx(measured)
    }
    if (measured > reservePeakPx) {
      setReservePeakPx(measured)
    }
  })
  const reservePx = Math.max(0, reservePeakPx - menuPx)
  const reserveScopeId = `bmxt-subprompt-reserve-${useId().replace(/[^A-Za-z0-9_-]/g, "")}`
  useCspDynamicStyle(reservePx > 0 ? reserveScopeId : null, { height: `${String(reservePx)}px` })

  const onScrollWheel = useCallback(
    (e: WheelEvent<HTMLDivElement>) => {
      if (e.deltaY < 0 && reservePeakPx > menuPx) {
        setReservePeakPx(menuPx)
      }
    },
    [reservePeakPx, menuPx]
  )

  // EN: Like the main terminal, new output, a new question, typing and a (taller) menu keep the
  //     prompt line and the whole menu in view.
  const logLength = adapter.log.length
  const secret = adapter.secret
  const busy = adapter.busy
  useLayoutEffect(() => {
    const el = scrollRef.current
    if (el !== null) {
      el.scrollTop = el.scrollHeight
    }
  }, [logLength, secret, busy, line, menuPx, reservePeakPx])

  // EN: A click in the column (log, menu) takes focus from the hidden textarea; give it back when
  //     no text was selected, like the main prompt.
  const onColumnMouseUp = useCallback(() => {
    if (!keyboardActive || adapterRef.current.secret) {
      return
    }
    const selection = window.getSelection()
    if (selection !== null && !selection.isCollapsed) {
      return
    }
    inputRef.current?.focus({ preventScroll: true })
  }, [inputRef, keyboardActive])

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
      const input = inputRef.current
      const inputFocused = input !== null && document.activeElement === input
      // EN: A modifier alone must not move focus: that would clear a selection before Ctrl+C.
      if (MODIFIER_KEYS.has(e.key)) {
        return
      }
      // EN: Text selected in the log: the copy chord is the browser's (not cancel / clear line).
      if (isCopyChord(e) && !inputFocused && hasPageSelection()) {
        return
      }
      // EN: Focus moved away (e.g. a click in the column): take it back before the key is
      //     delivered, so the typed or pasted text lands on the line instead of being lost.
      if (input !== null && !inputFocused) {
        input.focus({ preventScroll: true })
      }
      // EN: The textarea already holds the completed keystrokes. React `line` / menu query lag
      //     behind on a slow machine, so keys decide from this live value.
      const text = liveSubPromptLine(input === null ? null : input.value, lineRef.current)
      const menuNow = menuAlignedToLiveLine(menuRef.current, text)
      const writeLine = (next: string) => {
        lineRef.current = next
        if (input !== null) {
          input.value = next
        }
        onLineChange(next)
      }
      if (e.key === "Enter" && !e.shiftKey && isPlainKey(e)) {
        stopKey(e)
        if (!e.isTrusted || current.busy) {
          return
        }
        const picked = menuKey(current.candidates, text, menuNow, "enter")
        if (picked.kind === "fill") {
          setMenu(picked.menu)
          writeLine(picked.line)
          return
        }
        current.submitLine(text)
        writeLine("")
        setMenu(SUBPROMPT_MENU_START)
        return
      }
      if (e.key === "Tab" && isPlainKey(e)) {
        stopKey(e)
        if (current.busy) {
          return
        }
        const moved = menuKey(current.candidates, text, menuNow, e.shiftKey ? "shiftTab" : "tab")
        if (moved.kind === "menu") {
          setMenu(moved.menu)
        }
        return
      }
      if (e.key === "Escape" && isPlainKey(e) && !e.shiftKey) {
        const closed = menuKey(current.candidates, text, menuNow, "escape")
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
          writeLine("")
          return
        }
        if (text.length > 0) {
          writeLine("")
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
        const moved = menuKey(current.candidates, text, menuNow, dir)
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
    [keyboardActive, onLineChange, inputRef]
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

  const hi = clampMenuHi(menu.hi, matches.length)
  const highlighted = matches[hi]

  const menuView = !menuShown ? null : (
    <div ref={menuElRef} className="bmxt-subprompt-menu-slot">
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
    <div
      ref={scrollRef}
      className="bmxt-scroll bmxt-scroll--scrollable bmxt-subprompt"
      onMouseUp={onColumnMouseUp}
      onWheel={onScrollWheel}>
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
      {reservePx > 0 ? (
        <div className="bmxt-subprompt-reserve" {...{ [CSP_DYNAMIC_SCOPE_ATTR]: reserveScopeId }} aria-hidden />
      ) : null}
    </div>
  )
}
