/**
 * EN: Secret input mode (todo §37). Replaces the prompt textarea while a dialogue asks for a
 *     password: a real `type=password` field whose value stays in the DOM node only (no React
 *     state, no mirror, no pickers, no history). Enter submits, Esc / Ctrl+C cancels; untrusted
 *     (synthetic) key events are ignored. The value is wiped when the pane loses focus or unmounts.
 * JA: 秘密入力モード（todo §37）。対話がパスワードを求める間、プロンプトの textarea の代わりに本物の
 *     `type=password` 欄を出す。値は DOM のノードにだけ置く（React の state · mirror · 候補 · 履歴に渡さない）。
 *     Enter で確定、Esc / Ctrl+C で中止。人以外（合成）のキー入力は無視する。ペインのフォーカスを失うか
 *     外れたときに値を消す。
 */

import React, { useCallback, useEffect, useId, useRef } from "react"
import { beginSecretInput } from "../../prompt-dialogue/secret-guard.ts"
import { VAULT_PASSWORD_MAX_BYTES } from "../../security/vault/vault-wasm.ts"
import { APPROVAL_PROMPT_SIGN } from "../../command-line/prompt-echo.ts"

export type SecretPromptInputProps = {
  label: string
  hint: string
  promptPaneFocused: boolean
  /** EN: Approval active — prompt sign `!!!>` instead of `>`. */
  approvalActive: boolean
  onSubmit: (value: string) => void
  onCancel: () => void
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false
  }
  const tag = target.tagName
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return true
  }
  return target.isContentEditable
}

function isCtrlC(e: React.KeyboardEvent<HTMLInputElement>): boolean {
  return e.ctrlKey && !e.metaKey && !e.altKey && (e.key === "c" || e.key === "C")
}

export function SecretPromptInput(props: SecretPromptInputProps) {
  const { label, hint, promptPaneFocused, approvalActive, onSubmit, onCancel } = props
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()

  const wipe = useCallback(() => {
    const input = inputRef.current
    if (input !== null) {
      input.value = ""
    }
  }, [])

  useEffect(() => {
    const release = beginSecretInput()
    return () => {
      wipe()
      release()
    }
  }, [wipe])

  useEffect(() => {
    if (!promptPaneFocused) {
      wipe()
      return
    }
    inputRef.current?.focus({ preventScroll: true })
  }, [promptPaneFocused, wipe])

  // EN: Typing while focus sits on the log (selection / scroll) returns to the field; the key then
  //     lands in the password field, never on the prompt line.
  useEffect(() => {
    if (!promptPaneFocused) {
      return
    }
    const onWindowKeyDown = (e: KeyboardEvent) => {
      const input = inputRef.current
      if (input === null || document.activeElement === input) {
        return
      }
      if (isEditableTarget(e.target)) {
        return
      }
      if (e.ctrlKey || e.metaKey || e.altKey) {
        return
      }
      if (e.key.length === 1 || e.key === "Backspace" || e.key === "Enter" || e.key === "Escape") {
        input.focus({ preventScroll: true })
      }
    }
    window.addEventListener("keydown", onWindowKeyDown, true)
    return () => {
      window.removeEventListener("keydown", onWindowKeyDown, true)
    }
  }, [promptPaneFocused])

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLInputElement>) => {
      if (!e.nativeEvent.isTrusted) {
        e.preventDefault()
        return
      }
      const input = inputRef.current
      if (input === null) {
        return
      }
      if (e.key === "Enter" && !e.nativeEvent.isComposing) {
        e.preventDefault()
        const value = input.value
        input.value = ""
        onSubmit(value)
        return
      }
      if (e.key === "Escape" || isCtrlC(e)) {
        e.preventDefault()
        input.value = ""
        onCancel()
        return
      }
      if (e.key === "Tab") {
        e.preventDefault()
      }
    },
    [onCancel, onSubmit]
  )

  const blockDrop = useCallback((e: React.DragEvent<HTMLInputElement>) => {
    e.preventDefault()
  }, [])

  return (
    <div className="bmxt-prompt-line bmxt-prompt-line--secret">
      <span className="bmxt-prompt-glyph" aria-hidden>
        {approvalActive ? APPROVAL_PROMPT_SIGN : ">"}
      </span>
      <label className="bmxt-prompt-secret-label" htmlFor={inputId}>
        {label}
      </label>
      <input
        ref={inputRef}
        id={inputId}
        className="bmxt-prompt-secret-input"
        type="password"
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={VAULT_PASSWORD_MAX_BYTES}
        placeholder={hint}
        tabIndex={promptPaneFocused ? 0 : -1}
        onKeyDown={onKeyDown}
        onDrop={blockDrop}
      />
    </div>
  )
}
