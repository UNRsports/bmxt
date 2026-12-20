/**
 * EN: Prompt renderer for dialogue flows (todo §37). Owns the active flow of one shell pane, prints
 *     its questions to the log, routes answers (text on the prompt line, secrets through
 *     `SecretPromptInput`) and disposes the flow on every end. Answers never reach the command
 *     history, the candidate MRU or `runDispatch`.
 * JA: 対話手順のプロンプト用の描画（todo §37）。ペインごとに進行中の手順を持ち、質問をログに出し、回答
 *     （文字はプロンプト行、秘密は `SecretPromptInput`）を渡し、終わるたびに手順を破棄する。回答は
 *     コマンド履歴 · 候補 MRU · `runDispatch` に渡さない。
 */

import { useCallback, useEffect, useRef, useState } from "react"
import {
  classifyDialogueText,
  isDialogueTextTooLong,
  matchDialogueChoice,
  summarizeDialogueCode
} from "../../prompt-dialogue/dialogue-answer.ts"
import type {
  DialogueAsk,
  DialogueFlow,
  DialogueInput,
  DialogueTurn
} from "../../prompt-dialogue/dialogue-types.ts"
import { tPrompt } from "../../setting/i18n/ns/prompt"
import type { UiLocale } from "../../setting/locale"
import type { CommandBusyToken } from "./command-busy/command-busy"

export type DialogueHostOptions = {
  locale: UiLocale
  appendLogLines: (lines: string[]) => void | Promise<void>
  focusPrompt: () => void
  beginCommandBusy: (message: string) => CommandBusyToken
  endCommandBusy: (token?: CommandBusyToken) => void
  isNavTyping: () => boolean
  /** EN: Owned by the shell so earlier hooks (pickers) can read it; true while a question is open. */
  dialogueActiveRef: React.MutableRefObject<boolean>
}

export type DialogueHost = {
  dialogueAsk: DialogueAsk | null
  dialogueActiveRef: React.MutableRefObject<boolean>
  startDialogue: (flow: DialogueFlow) => void
  /** EN: Prompt-line Enter while a text question is open. */
  answerDialogueText: (raw: string) => void
  submitDialogueSecret: (value: string) => void
  cancelDialogue: () => void
}

function askLines(ask: DialogueAsk, locale: UiLocale): string[] {
  if (ask.kind === "secret") {
    return []
  }
  const lines: string[] = []
  for (const choice of ask.choices) {
    lines.push(tPrompt("prompt.dialogue.choice", locale, { key: choice.key, label: choice.label }))
  }
  lines.push(
    ask.canGoBack
      ? tPrompt("prompt.dialogue.hintBack", locale)
      : tPrompt("prompt.dialogue.hintCancel", locale)
  )
  return lines
}

function echoLine(ask: DialogueAsk, raw: string, locale: UiLocale): string | null {
  if (ask.kind === "secret") {
    return tPrompt("prompt.dialogue.secretEntered", locale, { label: ask.label })
  }
  if (ask.echo === "none") {
    return null
  }
  if (ask.echo === "code" && matchDialogueChoice(raw, ask.choices) === null) {
    const summary = summarizeDialogueCode(raw)
    return tPrompt("prompt.dialogue.echoCode", locale, {
      prefix: summary.prefix,
      length: String(summary.length)
    })
  }
  return `> ${raw.trim()}`
}

export function useDialogueHost(options: DialogueHostOptions): DialogueHost {
  const [dialogueAsk, setDialogueAsk] = useState<DialogueAsk | null>(null)
  const flowRef = useRef<DialogueFlow | null>(null)
  const askRef = useRef<DialogueAsk | null>(null)
  const busyRef = useRef(false)
  const dialogueActiveRef = options.dialogueActiveRef
  const optionsRef = useRef(options)
  optionsRef.current = options

  const setAsk = useCallback((ask: DialogueAsk | null) => {
    askRef.current = ask
    dialogueActiveRef.current = ask !== null
    setDialogueAsk(ask)
  }, [dialogueActiveRef])

  const endFlow = useCallback(() => {
    const flow = flowRef.current
    flowRef.current = null
    setAsk(null)
    if (flow !== null) {
      flow.setNotifier?.(null)
      flow.dispose()
    }
  }, [setAsk])

  const applyTurn = useCallback(
    (flow: DialogueFlow, turn: DialogueTurn) => {
      if (flowRef.current !== flow) {
        flow.setNotifier?.(null)
        flow.dispose()
        return
      }
      const { locale, appendLogLines, focusPrompt } = optionsRef.current
      const lines = [...turn.lines]
      if (turn.ask !== null) {
        lines.push(...askLines(turn.ask, locale))
      }
      if (lines.length > 0) {
        void appendLogLines(lines)
      }
      if (turn.ask === null) {
        endFlow()
      } else {
        setAsk(turn.ask)
      }
      focusPrompt()
    },
    [endFlow, setAsk]
  )

  const runStep = useCallback(
    async (flow: DialogueFlow, step: () => Promise<DialogueTurn>) => {
      const { locale, beginCommandBusy, endCommandBusy } = optionsRef.current
      busyRef.current = true
      const token = beginCommandBusy(tPrompt("prompt.dialogue.working", locale))
      let turn: DialogueTurn
      try {
        turn = await step()
      } catch (e) {
        const message = e instanceof Error ? e.message : String(e)
        turn = {
          lines: [tPrompt("prompt.dialogue.failed", locale, { message })],
          ask: null,
          ok: false
        }
      } finally {
        endCommandBusy(token)
        busyRef.current = false
      }
      applyTurn(flow, turn)
    },
    [applyTurn]
  )

  const sendInput = useCallback(
    (input: DialogueInput) => {
      const flow = flowRef.current
      if (flow === null || busyRef.current) {
        return
      }
      void runStep(flow, () => flow.reply(input))
    },
    [runStep]
  )

  const startDialogue = useCallback(
    (flow: DialogueFlow) => {
      const { locale, appendLogLines, isNavTyping } = optionsRef.current
      if (isNavTyping()) {
        flow.dispose()
        void appendLogLines([tPrompt("prompt.dialogue.navTypingBlocked", locale)])
        return
      }
      if (busyRef.current) {
        flow.dispose()
        return
      }
      if (flowRef.current !== null) {
        endFlow()
        void appendLogLines([tPrompt("prompt.dialogue.replaced", locale)])
      }
      flowRef.current = flow
      flow.setNotifier?.((turn) => {
        if (flowRef.current !== flow || busyRef.current) {
          return
        }
        applyTurn(flow, turn)
      })
      void runStep(flow, () => flow.start())
    },
    [applyTurn, endFlow, runStep]
  )

  const answerDialogueText = useCallback(
    (raw: string) => {
      const ask = askRef.current
      if (ask === null || ask.kind !== "text" || busyRef.current) {
        return
      }
      const { locale, appendLogLines } = optionsRef.current
      if (isDialogueTextTooLong(raw)) {
        void appendLogLines([tPrompt("prompt.dialogue.tooLong", locale)])
        return
      }
      const input = classifyDialogueText(raw, ask.canGoBack)
      const echo = input.kind === "answer" ? echoLine(ask, raw, locale) : `> ${raw.trim()}`
      if (echo !== null) {
        void appendLogLines([echo])
      }
      sendInput(input)
    },
    [sendInput]
  )

  const submitDialogueSecret = useCallback(
    (value: string) => {
      const ask = askRef.current
      if (ask === null || ask.kind !== "secret" || busyRef.current) {
        return
      }
      const { locale, appendLogLines } = optionsRef.current
      const echo = echoLine(ask, "", locale)
      if (echo !== null) {
        void appendLogLines([echo])
      }
      sendInput({ kind: "answer", value })
    },
    [sendInput]
  )

  const cancelDialogue = useCallback(() => {
    if (flowRef.current === null || busyRef.current) {
      return
    }
    sendInput({ kind: "cancel" })
  }, [sendInput])

  useEffect(() => {
    return () => {
      const flow = flowRef.current
      flowRef.current = null
      if (flow !== null) {
        flow.setNotifier?.(null)
        flow.dispose()
      }
    }
  }, [])

  return {
    dialogueAsk,
    dialogueActiveRef,
    startDialogue,
    answerDialogueText,
    submitDialogueSecret,
    cancelDialogue
  }
}
