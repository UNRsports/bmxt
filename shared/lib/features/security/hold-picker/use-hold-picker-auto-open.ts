/**
 * EN: Opens the approval column (and its detail bar) in the focused session when a request is
 *     held, without moving focus, and closes it when nothing is waiting (todo §38.L).
 * JA: 要求が保留されたら、フォーカス中のセッションに承認の列（と詳細バー）を開く。フォーカスは動かさない。
 *     待機中の要求がなくなったら閉じる（todo §38.L）。
 */

import { useEffect, useRef, type SetStateAction } from "react"
import {
  activateModeToolbar,
  deactivateModeToolbar,
  type ModeToolbarId
} from "../../bmxt-window/mode-toolbar-order"
import { getHoldStore } from "../runtime.ts"
import { initialHoldPickerState, type HoldPickerState } from "./hold-picker-state.ts"

export type UseHoldPickerAutoOpenOptions = {
  sessionId: string
  isFocusedPane: boolean
  holdPicker: HoldPickerState | null
  setHoldPicker: (sessionId: string, value: HoldPickerState | null) => void
  onModeToolbarOrderChange: (update: SetStateAction<ModeToolbarId[]>) => void
}

export function useHoldPickerAutoOpen(options: UseHoldPickerAutoOpenOptions): void {
  const { sessionId, isFocusedPane, setHoldPicker, onModeToolbarOrderChange } = options
  const openRef = useRef(options.holdPicker !== null)
  openRef.current = options.holdPicker !== null

  useEffect(() => {
    const sync = (): void => {
      const waiting = getHoldStore().list().length > 0
      if (waiting) {
        if (!isFocusedPane || openRef.current) {
          return
        }
        openRef.current = true
        setHoldPicker(sessionId, initialHoldPickerState())
        onModeToolbarOrderChange((prev) =>
          prev.includes("hold") ? prev : activateModeToolbar(prev, "hold")
        )
        return
      }
      if (!openRef.current) {
        return
      }
      openRef.current = false
      setHoldPicker(sessionId, null)
      onModeToolbarOrderChange((prev) => deactivateModeToolbar(prev, "hold"))
    }
    sync()
    return getHoldStore().subscribe(sync)
  }, [isFocusedPane, onModeToolbarOrderChange, sessionId, setHoldPicker])
}
