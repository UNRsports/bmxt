/**
 * EN: Approval picker column (todo §38.L / §38.P / §38.Q). The whole column is one terminal like the
 *     main prompt: the held requests are printed as log lines (`hold-log-lines.ts`), the dialogue
 *     follows, and the `hold>` line sits at the bottom of the same scroll (`SubPromptPane` with the
 *     approval adapter `hold-subprompt-adapter.ts`). Only the Rust prompt step can approve or deny.
 *     Every sender-controlled string is React text.
 * JA: 承認 picker 列（todo §38.L / §38.P / §38.Q）。列全体をメインのプロンプトと同じ 1 つの端末にする。
 *     保留中の要求はログ行として出し（`hold-log-lines.ts`）、その下に対話、同じスクロールの最後に
 *     `hold>` の入力行が続く（サブプロンプト枠と承認のアダプタ）。承認 · 拒否を決めるのは Rust の
 *     プロンプト処理だけ。送信元由来の文字列はすべて React のテキスト。
 */

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type MutableRefObject
} from "react"
import { tSecurity } from "../../setting/i18n/ns/security"
import { useUiSettings } from "../../setting/use-ui-settings"
import { SubPromptPane } from "../../side-picker/subprompt/SubPromptPane"
import type { HeldRequestView } from "../hold/held-view.ts"
import { getHoldStore } from "../runtime.ts"
import { useApprovalActive } from "../ui/use-approval-active.ts"
import { holdRequestLogLines } from "./hold-log-lines.ts"
import type { HoldPickerState } from "./hold-picker-state.ts"
import { clipUtf8 } from "../../format/utf8-text.ts"
import { HOLD_PROMPT_MAX_LINE_BYTES } from "./hold-prompt.ts"
import { useHoldSubPromptAdapter } from "./hold-subprompt-adapter.ts"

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

  const requestLog = useMemo(
    () => holdRequestLogLines(holds, hi, nowMs, locale),
    [holds, hi, nowMs, locale]
  )

  const adapter = useHoldSubPromptAdapter({
    state,
    onStateChange,
    selectedHoldId: current === undefined ? null : current.holdId,
    holdCount: holds.length,
    requestLog,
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
      const clipped = clipUtf8(value.replace(/[\r\n]/g, ""), HOLD_PROMPT_MAX_LINE_BYTES)
      onStateChange((prev) => ({ ...prev, buffer: clipped }))
    },
    [onStateChange]
  )

  return (
    <div className="bmxt-tab-picker bmxt-side-picker">
      <div className="bmxt-tab-picker-head">
        {tSecurity("security.holdPicker.headline", locale, { count: String(holds.length) })}
      </div>
      <textarea
        ref={setInputEl}
        className="bmxt-tab-picker-filter-ime bmxt-picker-hidden-ime"
        rows={1}
        spellCheck={false}
        autoCapitalize="off"
        autoCorrect="off"
        autoComplete="off"
        wrap="off"
        aria-label={tSecurity("security.holdPicker.inputAria", locale)}
        value={state.buffer}
        onChange={(e) => onLineChange(e.target.value)}
      />
      <SubPromptPane
        adapter={adapter}
        line={state.buffer}
        onLineChange={onLineChange}
        inputRef={inputRef}
        keyboardActive={keyboardActive}
      />
    </div>
  )
}
