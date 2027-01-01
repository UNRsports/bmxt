/**
 * EN: Approval column adapter for the sub-prompt frame (todo §38.P; spec `subprompt-adapter.ts`,
 *     template `shared/manifest/templates/picker-subprompt-adapter.steps.md`). Lines go to the
 *     Rust prompt step (`hold-prompt-runtime.ts`), which alone decides what they mean, the next
 *     question, the candidate menu and whether to approve or deny. This file only maps that onto
 *     the frame: log, label, candidates (help texts localized), and the column's state.
 * JA: サブプロンプト枠に載せる承認の列のアダプタ（todo §38.P）。入力行は Rust のプロンプト処理へ渡し、
 *     意味 · 次の問い · 候補 · 承認か拒否かはそこだけが決める。ここは結果を枠（ログ · ラベル · 候補 ·
 *     列の状態）へ写すだけ。
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { isSecurityMessageKey, tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import type { SubPromptAdapter } from "../../side-picker/subprompt/subprompt-adapter.ts"
import type { SubPromptCandidate, SubPromptLogLine } from "../../side-picker/subprompt/subprompt-model.ts"
import {
  appendHoldTranscript,
  holdPromptIdle,
  HOLD_PROMPT_IDLE_ASK,
  type HoldPickerState
} from "./hold-picker-state.ts"
import type { HoldPromptCandidate, HoldPromptEvent, HoldPromptLine } from "./hold-prompt.ts"
import { endHoldPromptDialogue, loadHoldPromptCandidates, runHoldPromptStep } from "./hold-prompt-runtime.ts"

const ECHO_KEY = "security.holdPicker.echo"
const CODE_ASK_KEY = "security.holdPrompt.ask.code"

/** EN: Outcome lines also written to the terminal log. */
const LOGGED_KEYS: ReadonlySet<string> = new Set([
  "security.holdPrompt.approved",
  "security.holdPrompt.approveFailed",
  "security.holdPrompt.denied",
  "security.holdPrompt.denyFailed"
])

export type HoldSubPromptInput = {
  state: HoldPickerState
  onStateChange: (update: (prev: HoldPickerState) => HoldPickerState) => void
  /** EN: The highlighted request, or `null` when none is waiting. */
  selectedHoldId: string | null
  holdCount: number
  /** EN: The held requests as log lines (`hold-log-lines.ts`), printed above the dialogue. */
  requestLog: readonly SubPromptLogLine[]
  locale: UiLocale
  approvalActive: boolean
  onReturnToPrompt: () => void
  onExitToDetailBar?: () => void
  onAppendLog: (lines: string[]) => void | Promise<void>
}

function renderLine(line: HoldPromptLine, locale: UiLocale): string {
  if (!isSecurityMessageKey(line.key)) {
    return line.key
  }
  return tSecurity(line.key, locale, line.params)
}

function localizeCandidates(
  raw: readonly HoldPromptCandidate[],
  locale: UiLocale
): SubPromptCandidate[] {
  const out: SubPromptCandidate[] = []
  for (const candidate of raw) {
    if (!isSecurityMessageKey(candidate.help)) {
      continue
    }
    out.push({ token: candidate.token, help: tSecurity(candidate.help, locale) })
  }
  return out
}

export function useHoldSubPromptAdapter(input: HoldSubPromptInput): SubPromptAdapter {
  const {
    state,
    onStateChange,
    selectedHoldId,
    holdCount,
    requestLog,
    locale,
    approvalActive,
    onReturnToPrompt,
    onExitToDetailBar,
    onAppendLog
  } = input
  const stateRef = useRef(state)
  stateRef.current = state
  const inFlightRef = useRef(false)
  const onStateChangeRef = useRef(onStateChange)
  onStateChangeRef.current = onStateChange
  const [rawCandidates, setRawCandidates] = useState<readonly HoldPromptCandidate[]>([])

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

  const promptState = state.promptState
  useEffect(() => {
    let live = true
    // EN: Drop the previous step's words at once. A slow WASM reply must not leave them on the
    //     new question, or Enter would fill / submit against the wrong menu.
    setRawCandidates([])
    void loadHoldPromptCandidates(promptState).then((next) => {
      if (live) {
        setRawCandidates(next)
      }
    })
    return () => {
      live = false
    }
  }, [promptState])

  const candidates = useMemo(() => localizeCandidates(rawCandidates, locale), [rawCandidates, locale])

  const submit = useCallback(
    async (event: HoldPromptEvent, echo: HoldPromptLine | null, password: string | null = null) => {
      if (inFlightRef.current) {
        return
      }
      inFlightRef.current = true
      const snapshot = stateRef.current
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
    [selectedHoldId, locale, onAppendLog, onStateChange]
  )

  const log = useMemo(() => {
    const out: SubPromptLogLine[] = [...requestLog]
    if (selectedHoldId !== null) {
      out.push({ text: tSecurity("security.holdPicker.intro", locale), tone: "intro" })
      out.push({
        text: approvalActive
          ? tSecurity("security.hold.sessionActive", locale)
          : tSecurity("security.hold.sessionNeeded", locale),
        tone: "normal"
      })
    }
    for (const line of state.transcript) {
      out.push({ text: renderLine(line, locale), tone: line.key === ECHO_KEY ? "echo" : "normal" })
    }
    return out
  }, [requestLog, selectedHoldId, approvalActive, state.transcript, locale])

  const idle = holdPromptIdle(state)
  const label = isSecurityMessageKey(state.ask)
    ? tSecurity(state.ask, locale)
    : tSecurity("security.holdPrompt.ask.command", locale)

  const arrow = useCallback(
    (direction: "up" | "down") => {
      if (holdCount === 0) {
        return
      }
      onStateChange((prev) => {
        const base = Math.min(Math.max(0, prev.hi), holdCount - 1)
        const next = direction === "down" ? Math.min(base + 1, holdCount - 1) : Math.max(base - 1, 0)
        return { ...prev, hi: next }
      })
    },
    [holdCount, onStateChange]
  )

  return useMemo<SubPromptAdapter>(
    () => ({
      label,
      sign: ">",
      log,
      logLabel: tSecurity("security.holdPicker.listAria", locale),
      candidates,
      idle,
      busy: state.busy,
      secret: state.secret,
      emphasizeInput: state.ask === CODE_ASK_KEY,
      hint: idle
        ? tSecurity("security.holdPicker.hintIdle", locale)
        : tSecurity("security.holdPicker.hintAsking", locale),
      secretHint: tSecurity("security.holdPicker.hintSecret", locale),
      menuLabel: tSecurity("security.holdPicker.menuAria", locale),
      submitLine: (text: string) => {
        void submit({ kind: "line", text }, { key: ECHO_KEY, params: { text } })
      },
      submitSecret: (value: string) => {
        void submit({ kind: "secret" }, null, value)
      },
      cancel: () => {
        void submit({ kind: "cancel" }, null)
      },
      leave: onReturnToPrompt,
      arrow,
      exitLeft: onExitToDetailBar
    }),
    [
      label,
      log,
      candidates,
      idle,
      state.busy,
      state.secret,
      state.ask,
      locale,
      submit,
      onReturnToPrompt,
      arrow,
      onExitToDetailBar
    ]
  )
}
