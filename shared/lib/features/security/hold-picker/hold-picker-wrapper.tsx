/**
 * EN: Approval picker column (todo §38.L). Lists every held request (CLI, MCP, other browsers),
 *     shows the highlighted one with its confirmation code, and has its own prompt line. Typed
 *     lines go to the Rust prompt step (`hold-prompt-runtime.ts`); only that step can approve or
 *     deny. Only trusted Enter key presses submit. Every sender-controlled string is React text.
 * JA: 承認 picker 列（todo §38.L）。保留中の要求（CLI · MCP · 他ブラウザ）をすべて並べ、選択中の要求と
 *     確認用の符号を示し、専用のプロンプト行を持つ。入力行は Rust のプロンプト処理へ渡し、承認 · 拒否を
 *     決めるのはそこだけ。送信は実際の Enter キーのみ。送信元由来の文字列はすべて React のテキスト。
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject
} from "react"
import { isSecurityMessageKey, tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { useUiSettings } from "../../setting/use-ui-settings"
import { PickerListShell } from "../../side-picker/chrome/picker-list-shell"
import { useWindowKeydownCapture } from "../../side-picker/hooks/use-window-keydown-capture"
import { pickerArrowLeft } from "../../side-picker/interaction/picker-key-event"
import { physicalArrowVerticalNavDirection } from "../../side-picker/interaction/picker-vertical-nav"
import type { HeldRequestView } from "../hold/held-view.ts"
import { getHoldStore } from "../runtime.ts"
import { useApprovalActive } from "../ui/use-approval-active.ts"
import {
  appendHoldTranscript,
  holdPromptIdle,
  HOLD_PROMPT_IDLE_ASK,
  type HoldPickerState
} from "./hold-picker-state.ts"
import { SecretPromptInput } from "../../bmxt-window/shell/SecretPromptInput"
import { APPROVAL_PROMPT_SIGN } from "../../command-line/prompt-echo.ts"
import { HOLD_PROMPT_MAX_LINE, type HoldPromptEvent, type HoldPromptLine } from "./hold-prompt.ts"
import { endHoldPromptDialogue, runHoldPromptStep } from "./hold-prompt-runtime.ts"

const ROW_ID_PREFIX = "bmxt-hold-row"

/** EN: Outcome lines also written to the terminal log. */
const LOGGED_KEYS: ReadonlySet<string> = new Set([
  "security.holdPrompt.approved",
  "security.holdPrompt.approveFailed",
  "security.holdPrompt.denied",
  "security.holdPrompt.denyFailed"
])

export type HoldPickerWrapperProps = {
  state: HoldPickerState
  onStateChange: (update: (prev: HoldPickerState) => HoldPickerState) => void
  onReturnToPrompt: () => void
  onExitToDetailBar?: () => void
  keyboardActive?: boolean
  pickerInputRef?: MutableRefObject<HTMLTextAreaElement | null>
  onAppendLog: (lines: string[]) => void | Promise<void>
}

function subscribeHolds(listener: () => void): () => void {
  return getHoldStore().subscribe(listener)
}

function holdsSnapshot(): readonly HeldRequestView[] {
  return getHoldStore().list()
}

function renderLine(line: HoldPromptLine, locale: UiLocale): string {
  if (!isSecurityMessageKey(line.key)) {
    return line.key
  }
  return tSecurity(line.key, locale, line.params)
}

function stopKey(e: KeyboardEvent): void {
  e.preventDefault()
  e.stopPropagation()
}

function isCtrlC(e: KeyboardEvent): boolean {
  return e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && (e.key === "c" || e.key === "C")
}

function requestLineOf(hold: HeldRequestView, locale: UiLocale): string {
  if (hold.summary.opKind === null) {
    return tSecurity("security.hold.requestLineNoOp", locale, { type: hold.summary.requestType })
  }
  return tSecurity("security.hold.requestLine", locale, {
    type: hold.summary.requestType,
    op: hold.summary.opKind
  })
}

function senderKindOf(hold: HeldRequestView, locale: UiLocale): string {
  if (hold.senderKind === "browser") {
    return tSecurity("security.hold.senderKind.browser", locale)
  }
  return tSecurity("security.hold.senderKind.other", locale)
}

function secondsLeft(hold: HeldRequestView, nowMs: number): number {
  return Math.max(0, Math.ceil((hold.expiresAtMs - nowMs) / 1000))
}

function rowTimeOf(hold: HeldRequestView, nowMs: number, locale: UiLocale): string {
  const seconds = String(secondsLeft(hold, nowMs))
  if (hold.paused) {
    return tSecurity("security.holdPicker.rowPaused", locale, { seconds })
  }
  return `${seconds}s`
}

function HoldDetail({
  hold,
  locale,
  nowMs
}: {
  hold: HeldRequestView
  locale: UiLocale
  nowMs: number
}) {
  return (
    <div className="bmxt-security-hold-detail">
      <div className="bmxt-security-hold-title">
        {tSecurity("security.hold.title", locale, { sender: hold.senderLabel })}
        <span className="bmxt-security-hold-kind">{` [${senderKindOf(hold, locale)}]`}</span>
      </div>
      <div className="bmxt-security-hold-line">{requestLineOf(hold, locale)}</div>
      <ul className="bmxt-security-hold-fields">
        {hold.summary.fields.map((field, index) => (
          <li key={`${field.path}-${String(index)}`} className="bmxt-security-hold-field">
            <span className="bmxt-security-hold-path">{field.path}</span>
            <span className="bmxt-security-hold-value">{field.value}</span>
          </li>
        ))}
      </ul>
      {hold.summary.hiddenFieldCount > 0 ? (
        <div className="bmxt-security-hold-line">
          {tSecurity("security.hold.hiddenFields", locale, {
            count: String(hold.summary.hiddenFieldCount)
          })}
        </div>
      ) : null}
      <div className="bmxt-security-hold-line">
        {hold.reason === null
          ? tSecurity("security.hold.noReason", locale)
          : tSecurity("security.hold.reason", locale, { reason: hold.reason })}
      </div>
      <div className="bmxt-security-hold-code">
        {tSecurity("security.holdPicker.confirmCode", locale)}{" "}
        <span className="bmxt-security-hold-code-value">{hold.confirmCode}</span>
      </div>
      <div className="bmxt-security-hold-line bmxt-security-hold-muted">
        {tSecurity(hold.paused ? "security.hold.pausedFor" : "security.hold.expiresIn", locale, {
          seconds: String(secondsLeft(hold, nowMs))
        })}
      </div>
      <div className="bmxt-security-hold-line bmxt-security-hold-muted">
        {hold.offersWindowGrant
          ? tSecurity("security.hold.windowNote", locale)
          : tSecurity("security.hold.oneShotNote", locale)}
      </div>
    </div>
  )
}

export function HoldPickerWrapper({
  state,
  onStateChange,
  onReturnToPrompt,
  onExitToDetailBar,
  keyboardActive = false,
  pickerInputRef,
  onAppendLog
}: HoldPickerWrapperProps) {
  const { settings } = useUiSettings()
  const locale = settings.locale
  const holds = useSyncExternalStore(subscribeHolds, holdsSnapshot, holdsSnapshot)
  const approvalActive = useApprovalActive()
  const [nowMs, setNowMs] = useState(() => Date.now())
  const inputRef = useRef<HTMLTextAreaElement | null>(null)
  const transcriptRef = useRef<HTMLDivElement | null>(null)
  const stateRef = useRef(state)
  stateRef.current = state
  const inFlightRef = useRef(false)
  const onStateChangeRef = useRef(onStateChange)
  onStateChangeRef.current = onStateChange

  // EN: Closing the column ends any dialogue: restart the clock it stopped and drop the question.
  useEffect(() => {
    return () => {
      void endHoldPromptDialogue()
      onStateChangeRef.current((prev) => ({
        ...prev,
        promptState: "",
        ask: HOLD_PROMPT_IDLE_ASK,
        secret: false,
        busy: false
      }))
    }
  }, [])

  const hi = holds.length === 0 ? 0 : Math.min(Math.max(0, state.hi), holds.length - 1)
  const current = holds[hi]
  const idle = holdPromptIdle(state)

  useEffect(() => {
    if (holds.length === 0) {
      return
    }
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [holds.length])

  const transcriptLength = state.transcript.length
  useLayoutEffect(() => {
    const el = transcriptRef.current
    if (el !== null) {
      el.scrollTop = el.scrollHeight
    }
  }, [transcriptLength, current?.holdId])

  useLayoutEffect(() => {
    if (keyboardActive) {
      inputRef.current?.focus({ preventScroll: true })
    } else {
      inputRef.current?.blur()
    }
  }, [keyboardActive])

  const setInputEl = useCallback(
    (el: HTMLTextAreaElement | null) => {
      inputRef.current = el
      if (pickerInputRef) {
        pickerInputRef.current = el
      }
    },
    [pickerInputRef]
  )

  const submit = useCallback(
    async (event: HoldPromptEvent, echo: HoldPromptLine | null, password: string | null = null) => {
      const snapshot = stateRef.current
      if (inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      const selectedHoldId = current === undefined ? null : current.holdId
      onStateChange((prev) => ({
        ...prev,
        busy: true,
        buffer: "",
        transcript: echo === null ? prev.transcript : appendHoldTranscript(prev.transcript, [echo])
      }))
      let outcome
      try {
        outcome = await runHoldPromptStep(
          snapshot.promptState,
          event,
          selectedHoldId,
          HOLD_PROMPT_IDLE_ASK,
          password
        )
      } finally {
        inFlightRef.current = false
      }
      onStateChange((prev) => ({
        ...prev,
        busy: false,
        promptState: outcome.state,
        ask: outcome.ask,
        secret: outcome.secret,
        transcript: appendHoldTranscript(prev.transcript, outcome.lines)
      }))
      const logged = outcome.lines
        .filter((line) => LOGGED_KEYS.has(line.key))
        .map((line) => renderLine(line, locale))
      if (logged.length > 0) {
        void onAppendLog(logged)
      }
    },
    [current, locale, onAppendLog, onStateChange]
  )

  const onWindowKeydownCapture = useCallback(
    (e: KeyboardEvent) => {
      if (!keyboardActive) {
        return
      }
      const ev = e as KeyboardEvent & { isComposing?: boolean }
      if (ev.isComposing) {
        return
      }
      const snapshot = stateRef.current
      // EN: The masked field handles its own keys (Enter / Esc / Ctrl+C); nothing else may read them.
      if (snapshot.secret) {
        return
      }
      if (e.key === "Enter" && !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey) {
        stopKey(e)
        if (!e.isTrusted) {
          return
        }
        const text = snapshot.buffer
        void submit(
          { kind: "line", text },
          { key: "security.holdPicker.echo", params: { text } }
        )
        return
      }
      if (e.key === "Escape" || isCtrlC(e)) {
        stopKey(e)
        if (!holdPromptIdle(snapshot)) {
          void submit({ kind: "cancel" }, null)
          return
        }
        if (snapshot.buffer.length > 0) {
          onStateChange((prev) => ({ ...prev, buffer: "" }))
          return
        }
        if (e.key === "Escape") {
          onReturnToPrompt()
        }
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return
      }
      const dir = physicalArrowVerticalNavDirection(e)
      if (dir !== null) {
        stopKey(e)
        if (!holdPromptIdle(snapshot) || holds.length === 0) {
          return
        }
        onStateChange((prev) => {
          const base = Math.min(Math.max(0, prev.hi), holds.length - 1)
          const next = dir === "down" ? Math.min(base + 1, holds.length - 1) : Math.max(base - 1, 0)
          return { ...prev, hi: next }
        })
        return
      }
      if (pickerArrowLeft(e) && snapshot.buffer.length === 0) {
        stopKey(e)
        if (onExitToDetailBar) {
          onExitToDetailBar()
        }
      }
    },
    [holds.length, keyboardActive, onExitToDetailBar, onReturnToPrompt, onStateChange, submit]
  )

  useWindowKeydownCapture(onWindowKeydownCapture)

  const onInputChange = useCallback(
    (value: string) => {
      const clipped = value.replace(/[\r\n]/g, "").slice(0, HOLD_PROMPT_MAX_LINE)
      onStateChange((prev) => ({ ...prev, buffer: clipped }))
    },
    [onStateChange]
  )

  const onInputKeyDown = useCallback((_e: React.KeyboardEvent<HTMLTextAreaElement>) => {}, [])

  const rows =
    holds.length === 0 ? (
      <div className="bmxt-tab-picker-empty">{tSecurity("security.holdPicker.empty", locale)}</div>
    ) : (
      holds.map((hold, index) => (
        <div
          key={hold.holdId}
          id={`${ROW_ID_PREFIX}-${String(index)}`}
          role="option"
          aria-selected={index === hi}
          className={`bmxt-tab-picker-row bmxt-tab-picker-row--tab${index === hi ? " bmxt-tab-picker-row--hi" : ""}`}>
          <div className="bmxt-tab-picker-tab-title">
            <span className="bmxt-tab-picker-tab-title-text">
              {`${hold.senderLabel} [${senderKindOf(hold, locale)}]`}
            </span>
          </div>
          <div className="bmxt-tab-picker-tab-url">
            {`${requestLineOf(hold, locale)} · ${rowTimeOf(hold, nowMs, locale)}`}
          </div>
        </div>
      ))
    )

  const listBody = (
    <>
      {rows}
      {current === undefined ? null : (
        <HoldDetail hold={current} locale={locale} nowMs={nowMs} />
      )}
    </>
  )

  const promptLabel = isSecurityMessageKey(state.ask)
    ? tSecurity(state.ask, locale)
    : tSecurity("security.holdPrompt.ask.command", locale)
  const promptSign = approvalActive ? APPROVAL_PROMPT_SIGN : ">"

  const onSecretSubmit = useCallback(
    (value: string) => {
      if (value.length === 0) {
        void submit({ kind: "cancel" }, null)
        return
      }
      void submit({ kind: "secret" }, null, value)
    },
    [submit]
  )

  const onSecretCancel = useCallback(() => {
    void submit({ kind: "cancel" }, null)
  }, [submit])

  const intro =
    current === undefined ? null : (
      <>
        <div className="bmxt-out-line bmxt-security-hold-intro">
          {tSecurity("security.holdPicker.intro", locale)}
        </div>
        <div className="bmxt-out-line">
          {approvalActive
            ? tSecurity("security.hold.sessionActive", locale)
            : tSecurity("security.hold.sessionNeeded", locale)}
        </div>
      </>
    )

  const promptLine = state.secret ? (
    <SecretPromptInput
      label={promptLabel}
      hint={tSecurity("security.holdPicker.hintSecret", locale)}
      promptPaneFocused={keyboardActive}
      approvalActive={approvalActive}
      onSubmit={onSecretSubmit}
      onCancel={onSecretCancel}
    />
  ) : (
    <div
      className={`bmxt-prompt-line${approvalActive ? " bmxt-prompt-line--approval" : ""}`}
      aria-busy={state.busy}>
      <span className="bmxt-prompt-glyph">{`${promptLabel}${promptSign}`}</span>
      <span className="bmxt-prompt-text">
        {state.buffer}
        <span
          className={`bmxt-cursor-cell bmxt-cursor-cell--eol${keyboardActive ? "" : " bmxt-cursor-cell--inactive"}`}
          aria-hidden>
          {" "}
        </span>
      </span>
    </div>
  )

  const commandFooter = (
    <div className="bmxt-security-hold-term">
      <div ref={transcriptRef} className="bmxt-security-hold-transcript" aria-live="polite">
        {intro}
        {state.transcript.map((line, index) => (
          <div key={`${String(index)}-${line.key}`} className="bmxt-out-line">
            {renderLine(line, locale)}
          </div>
        ))}
      </div>
      {promptLine}
      <div className="bmxt-security-hold-term-hint">
        {state.secret
          ? null
          : idle
            ? tSecurity("security.holdPicker.hintIdle", locale)
            : tSecurity("security.holdPicker.hintAsking", locale)}
      </div>
    </div>
  )

  return (
    <PickerListShell
      headline={tSecurity("security.holdPicker.headline", locale, { count: String(holds.length) })}
      keyboardActive={keyboardActive}
      searchMode={false}
      commandMode
      filterQuery=""
      commandBuffer={state.buffer}
      setInputEl={setInputEl}
      onInputKeyDown={onInputKeyDown}
      onInputChange={onInputChange}
      inputAriaLabel={tSecurity("security.holdPicker.inputAria", locale)}
      listAriaLabel={tSecurity("security.holdPicker.listAria", locale)}
      listActivedescendant={holds.length > 0 ? `${ROW_ID_PREFIX}-${String(hi)}` : undefined}
      listBody={listBody}
      commandFooter={commandFooter}
      inputRef={inputRef}
    />
  )
}
