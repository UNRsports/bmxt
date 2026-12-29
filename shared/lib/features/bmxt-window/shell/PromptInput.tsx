import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react"
import { tPrompt } from "../../setting/i18n/ns/prompt"
import { tSession } from "../../setting/i18n/ns/session"
import type { UiLocale } from "../../setting/locale"
import { useUiSettings } from "../../setting/use-ui-settings"
import { CSP_DYNAMIC_SCOPE_ATTR } from "../csp-dynamic-stylesheet"
import { TokenPickerPanel, type TokenPickerModel } from "../token-picker-panel"
import { SessionListCandidatePanel, type SessionCandidatePanelVariant, type SessionListRow } from "../../session"
import { renderPromptMirrorChipsOnly, renderPromptMirrorLine } from "./prompt-mirror-chips"
import type { NavReloadTabChipMeta } from "../../nav/nav-reload-tab-token"
import { PromptEffectsOverlay } from "../../prompt-effects"
import { APPROVAL_PROMPT_SIGN } from "../../command-line/prompt-echo.ts"

type PromptMirrorSegments = {
  before: string
  cur: string
  after: string
  composition: string
}

type PromptInputProps = {
  mode: "normal" | "isearch"
  line: string
  cursorPos: number
  /** EN: Selection start; equals cursorPos when collapsed. */
  selectionStart: number
  isComposing: boolean
  promptPaneFocused: boolean
  navPageTyping: boolean
  navTypingMultiline: boolean
  sessionNameTyping: boolean
  /** EN: Set while a dialogue text question is open (todo §37). */
  dialoguePlaceholder: string | null
  /** EN: Approval active — prompt sign `!!!>` instead of `>`. */
  approvalActive: boolean
  showSearchListPatternPlaceholder: boolean
  /** EN: Command work in flight — prompt is input-locked (Ctrl+C only). */
  isCommandBusy: boolean
  /** EN: True after the delay — braille frames are active on the busy label. */
  showCommandBusy: boolean
  commandBusyLabel: string
  mirror: PromptMirrorSegments
  uiLocale: UiLocale
  imeRef: React.RefObject<HTMLTextAreaElement>
  cursorMirrorCellRef: React.RefObject<HTMLSpanElement>
  subCmdPickerHostRef: React.RefObject<HTMLDivElement>
  promptPickerOpen: boolean
  promptPickerScopeId: string | null
  subCmdPickerScopeId: string
  subCmdPicker: TokenPickerModel | null
  sessionListPickerHi: number | null
  sessionListPickerRows: SessionListRow[]
  sessionPickerVariant: SessionCandidatePanelVariant | null
  navReloadTabMeta: ReadonlyMap<number, NavReloadTabChipMeta>
  onImeInput: React.FormEventHandler<HTMLTextAreaElement>
  onBeforeInput: React.FormEventHandler<HTMLTextAreaElement>
  onImeSelect: React.ReactEventHandler<HTMLTextAreaElement>
  onKeyDown: React.KeyboardEventHandler<HTMLTextAreaElement>
  onPaste: React.ClipboardEventHandler<HTMLTextAreaElement>
  onCompositionStart: React.CompositionEventHandler<HTMLTextAreaElement>
  onCompositionUpdate: React.CompositionEventHandler<HTMLTextAreaElement>
  onCompositionEnd: React.CompositionEventHandler<HTMLTextAreaElement>
}

export function PromptInput({
  mode,
  line,
  cursorPos,
  selectionStart,
  isComposing,
  promptPaneFocused,
  navPageTyping,
  navTypingMultiline,
  sessionNameTyping,
  dialoguePlaceholder,
  approvalActive,
  showSearchListPatternPlaceholder,
  isCommandBusy,
  showCommandBusy,
  commandBusyLabel,
  mirror,
  uiLocale,
  imeRef,
  cursorMirrorCellRef,
  subCmdPickerHostRef,
  promptPickerOpen,
  promptPickerScopeId,
  subCmdPickerScopeId,
  subCmdPicker,
  sessionListPickerHi,
  sessionListPickerRows,
  sessionPickerVariant,
  navReloadTabMeta,
  onImeInput,
  onBeforeInput,
  onImeSelect,
  onKeyDown,
  onPaste,
  onCompositionStart,
  onCompositionUpdate,
  onCompositionEnd
}: PromptInputProps) {
  const { settings: uiSettings } = useUiSettings()
  const promptFireEnabled = uiSettings.promptFire === true
  const navPromptValueControlled = !navPageTyping
  const showNavTypingPlaceholder = navPageTyping && line.trim() === "" && !isComposing
  const showSessionNameTypingPlaceholder = sessionNameTyping && !isComposing
  const [imeDomFocused, setImeDomFocused] = useState(false)

  useEffect(() => {
    if (!promptPaneFocused) {
      setImeDomFocused(false)
      return
    }
    const ta = imeRef.current
    if (!ta) {
      return
    }
    setImeDomFocused(document.activeElement === ta)
    const onFocus = () => setImeDomFocused(true)
    const onBlur = () => setImeDomFocused(false)
    ta.addEventListener("focus", onFocus)
    ta.addEventListener("blur", onBlur)
    return () => {
      ta.removeEventListener("focus", onFocus)
      ta.removeEventListener("blur", onBlur)
    }
    // EN: Busy lock remounts the textarea; rebind after that swap so the caret tracks the live node.
  }, [promptPaneFocused, imeRef, isCommandBusy])

  // EN: Hide the mirror caret while a range is selected so the native highlight is clear.
  const caretActive =
    promptPaneFocused && imeDomFocused && selectionStart === cursorPos
  const promptFieldRef = useRef<HTMLDivElement>(null)
  const promptMirrorRef = useRef<HTMLDivElement>(null)

  // EN: Size the field from mirror (+ IME) wrap height so soft-wrapped lines grow/shrink
  //     like a terminal. Mirror caret geometry stays authoritative for fire effects.
  const syncPromptFieldHeight = useCallback(() => {
    const field = promptFieldRef.current
    const mirrorEl = promptMirrorRef.current
    const ta = imeRef.current
    if (!field || !mirrorEl || !ta || isCommandBusy) {
      return
    }
    // EN: Drop prior floors first so delete / narrower panes can shrink.
    field.style.minHeight = ""
    ta.style.minHeight = ""
    ta.style.height = ""
    const linePx = Math.ceil(1.35 * 16)
    const next = Math.max(mirrorEl.scrollHeight, ta.scrollHeight, linePx)
    field.style.minHeight = `${next}px`
    ta.style.minHeight = `${next}px`
  }, [imeRef, isCommandBusy])

  useLayoutEffect(() => {
    syncPromptFieldHeight()
  }, [line, cursorPos, navReloadTabMeta, mirror.composition, syncPromptFieldHeight])

  useLayoutEffect(() => {
    if (isCommandBusy) {
      return
    }
    const field = promptFieldRef.current
    if (!field || typeof ResizeObserver === "undefined") {
      return
    }
    const ro = new ResizeObserver(() => {
      syncPromptFieldHeight()
    })
    ro.observe(field)
    return () => {
      ro.disconnect()
    }
  }, [isCommandBusy, syncPromptFieldHeight])

  useLayoutEffect(() => {
    if (!promptPaneFocused) {
      return
    }
    // EN: Busy / connecting lock swaps the textarea. Refocus on both lock and unlock so
    //     the first key after the prompt is usable again reaches history / editing.
    const ta = imeRef.current
    if (ta && document.activeElement !== ta) {
      ta.focus()
    }
  }, [isCommandBusy, promptPaneFocused, imeRef])

  const blockBusyInput = (e: { preventDefault: () => void }) => {
    e.preventDefault()
  }

  if (isCommandBusy) {
    return (
      <div className="bmxt-prompt-line bmxt-prompt-line--busy" aria-busy="true">
        <span
          className={`bmxt-prompt-busy${showCommandBusy ? " bmxt-prompt-busy--animated" : ""}`}
          role="status"
          aria-live="polite">
          {commandBusyLabel}
        </span>
        <textarea
          ref={imeRef}
          className="bmxt-prompt-ime bmxt-prompt-ime--busy-lock"
          rows={1}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          wrap="soft"
          tabIndex={promptPaneFocused ? 0 : -1}
          aria-label={commandBusyLabel}
          value=""
          readOnly
          onKeyDown={onKeyDown}
          onBeforeInput={blockBusyInput}
          onPaste={blockBusyInput}
          onCompositionStart={blockBusyInput}
          onCompositionUpdate={blockBusyInput}
          onCompositionEnd={blockBusyInput}
        />
      </div>
    )
  }

  return (
    <div
      className={`bmxt-prompt-line${navPageTyping ? " bmxt-prompt-line--nav-typing" : ""}${sessionNameTyping ? " bmxt-prompt-line--session-name-typing" : ""}${dialoguePlaceholder !== null ? " bmxt-prompt-line--dialogue" : ""}${approvalActive ? " bmxt-prompt-line--approval" : ""}`}>
      <span
        className="bmxt-prompt-glyph"
        title={approvalActive ? tPrompt("prompt.glyph.approval", uiLocale) : undefined}>
        {mode === "isearch" ? "?" : approvalActive ? APPROVAL_PROMPT_SIGN : ">"}
      </span>
      <div ref={promptFieldRef} className="bmxt-prompt-field">
        <div ref={promptMirrorRef} className="bmxt-prompt-mirror" aria-hidden>
          {mirror.composition ? (
            <>
              <span>{renderPromptMirrorChipsOnly(mirror.before, navReloadTabMeta, uiLocale)}</span>
              <span className="bmxt-prompt-composition">{mirror.composition}</span>
              {/* EN: Invisible end-of-composition anchor so fire effects track wrap lines. */}
              <span ref={cursorMirrorCellRef} className="bmxt-prompt-effect-origin" aria-hidden />
              <span>{renderPromptMirrorChipsOnly(mirror.after, navReloadTabMeta, uiLocale)}</span>
            </>
          ) : (
            renderPromptMirrorLine(line, cursorPos, navReloadTabMeta, {
              caretActive,
              cursorMirrorCellRef,
              composition: "",
              locale: uiLocale
            })
          )}
        </div>
        <PromptEffectsOverlay
          enabled={promptFireEnabled}
          themeId="fire"
          fieldRef={promptFieldRef}
          caretRef={cursorMirrorCellRef}
          line={line}
          cursorPos={cursorPos}
          composition={mirror.composition}
          candidateMenuOpen={promptPickerOpen}
        />
        <textarea
          ref={imeRef}
          className="bmxt-prompt-ime"
          rows={1}
          spellCheck={false}
          autoCapitalize="off"
          autoCorrect="off"
          autoComplete="off"
          wrap="soft"
          tabIndex={promptPaneFocused ? 0 : -1}
          aria-label={
            mode === "isearch"
              ? tPrompt("prompt.isearch.aria", uiLocale)
              : tPrompt("prompt.commandLine.aria", uiLocale)
          }
          placeholder={
            dialoguePlaceholder !== null && line === "" && !isComposing
              ? dialoguePlaceholder
              : showNavTypingPlaceholder
              ? navTypingMultiline
                ? tPrompt("prompt.navTypingMultiline", uiLocale)
                : tPrompt("prompt.navTyping", uiLocale)
              : showSessionNameTypingPlaceholder
                ? tSession("session.settingName.placeholder", uiLocale)
                : showSearchListPatternPlaceholder
                  ? tPrompt("prompt.searchListPattern", uiLocale)
                  : mode === "normal" && line.trim() === ""
                    ? tPrompt("prompt.placeholder", uiLocale)
                    : undefined
          }
          value={navPromptValueControlled ? line : undefined}
          readOnly={!promptPaneFocused}
          onInput={onImeInput}
          onBeforeInput={onBeforeInput}
          onSelect={onImeSelect}
          onKeyDown={onKeyDown}
          onPaste={onPaste}
          onCompositionStart={onCompositionStart}
          onCompositionUpdate={onCompositionUpdate}
          onCompositionEnd={onCompositionEnd}
        />
        {promptPickerOpen ? (
          <div
            ref={subCmdPickerHostRef}
            className="bmxt-subcmd-picker-host bmxt-subcmd-picker-host--positioned"
            {...{ [CSP_DYNAMIC_SCOPE_ATTR]: promptPickerScopeId ?? subCmdPickerScopeId }}>
            {subCmdPicker ? (
              <TokenPickerPanel model={subCmdPicker} />
            ) : sessionListPickerHi !== null ? (
              <SessionListCandidatePanel
                rows={sessionListPickerRows}
                hi={sessionListPickerHi}
                variant={sessionPickerVariant ?? "list"}
              />
            ) : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
