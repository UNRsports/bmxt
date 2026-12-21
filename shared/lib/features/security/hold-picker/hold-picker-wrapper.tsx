/**
 * EN: Approval picker column (todo §38.L / §38.P). Lists every held request (CLI, MCP, other
 *     browsers), shows the highlighted one with its confirmation code, and hosts its own prompt
 *     through the sub-prompt frame (`SubPromptPane`) with the approval adapter
 *     (`hold-subprompt-adapter.ts`). Only the Rust prompt step can approve or deny. Every
 *     sender-controlled string is React text.
 * JA: 承認 picker 列（todo §38.L / §38.P）。保留中の要求（CLI · MCP · 他ブラウザ）をすべて並べ、選択中の
 *     要求と確認用の符号を示し、サブプロンプト枠と承認のアダプタで専用のプロンプトを持つ。承認 · 拒否を
 *     決めるのは Rust のプロンプト処理だけ。送信元由来の文字列はすべて React のテキスト。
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
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { useUiSettings } from "../../setting/use-ui-settings"
import { PickerListShell } from "../../side-picker/chrome/picker-list-shell"
import { SubPromptPane } from "../../side-picker/subprompt/SubPromptPane"
import type { HeldRequestView } from "../hold/held-view.ts"
import { getHoldStore } from "../runtime.ts"
import { useApprovalActive } from "../ui/use-approval-active.ts"
import type { HoldPickerState } from "./hold-picker-state.ts"
import { HOLD_PROMPT_MAX_LINE } from "./hold-prompt.ts"
import { useHoldSubPromptAdapter } from "./hold-subprompt-adapter.ts"

const ROW_ID_PREFIX = "bmxt-hold-row"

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

  const hi = holds.length === 0 ? 0 : Math.min(Math.max(0, state.hi), holds.length - 1)
  const current = holds[hi]

  const adapter = useHoldSubPromptAdapter({
    state,
    onStateChange,
    selectedHoldId: current === undefined ? null : current.holdId,
    holdCount: holds.length,
    locale,
    approvalActive,
    onReturnToPrompt,
    onExitToDetailBar,
    onAppendLog
  })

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

  const onLineChange = useCallback(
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
      {current === undefined ? null : <HoldDetail hold={current} locale={locale} nowMs={nowMs} />}
    </>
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
      onInputChange={onLineChange}
      inputAriaLabel={tSecurity("security.holdPicker.inputAria", locale)}
      listAriaLabel={tSecurity("security.holdPicker.listAria", locale)}
      listActivedescendant={holds.length > 0 ? `${ROW_ID_PREFIX}-${String(hi)}` : undefined}
      listBody={listBody}
      commandFooter={
        <SubPromptPane
          adapter={adapter}
          line={state.buffer}
          onLineChange={onLineChange}
          inputRef={inputRef}
          keyboardActive={keyboardActive}
          approvalActive={approvalActive}
        />
      }
      inputRef={inputRef}
    />
  )
}
