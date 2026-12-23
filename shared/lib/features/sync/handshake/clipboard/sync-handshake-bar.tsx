import { useCallback, useEffect, useState } from "react"
import { tCmd } from "../../../setting/i18n/ns/cmd"
import type { UiLocale } from "../../../setting/locale"
import { expandSyncLogLines } from "../../facade/expand-sync-log"
import { isSyncDialogueActive, subscribeSyncDialogueActive } from "../../dialogue/sync-dialogue-active.ts"
import { copySyncHandshakeCode } from "./sync-handshake-actions.ts"
import {
  getSyncConnectPending,
  subscribeSyncConnectPending,
  type SyncConnectPending
} from "../common/sync-connect-pending.ts"

export type SyncHandshakeBarProps = {
  locale: UiLocale
  appendLogLines: (lines: string[]) => void | Promise<void>
  focusPrompt: () => void
}

function hintForPending(pending: SyncConnectPending, locale: UiLocale): string {
  if (pending.outboundCode !== null) {
    if (pending.kind === "invite") {
      return tCmd("cmd.sync.connect.barHintCopyInvite", locale)
    }
    return tCmd("cmd.sync.connect.barHintCopy", locale, {
      name: pending.peerDisplayName,
      role: pending.role ?? "handshake"
    })
  }
  if (pending.kind === "invite") {
    return tCmd("cmd.sync.connect.barHintPasteInvite", locale)
  }
  return tCmd("cmd.sync.connect.barHintPastePrompt", locale, {
    name: pending.peerDisplayName,
    role: pending.role ?? "handshake"
  })
}

export function SyncHandshakeBar(props: SyncHandshakeBarProps) {
  const [pending, setPending] = useState<SyncConnectPending | null>(() =>
    getSyncConnectPending()
  )
  const [dialogueActive, setDialogueActive] = useState(() => isSyncDialogueActive())

  useEffect(() => {
    return subscribeSyncConnectPending(() => {
      setPending(getSyncConnectPending())
    })
  }, [])

  useEffect(() => {
    return subscribeSyncDialogueActive(() => {
      setDialogueActive(isSyncDialogueActive())
    })
  }, [])

  const runCopy = useCallback(async () => {
    const result = await copySyncHandshakeCode()
    const expanded = expandSyncLogLines(result.lines, props.locale)
    await props.appendLogLines(expanded)
    props.focusPrompt()
  }, [props])

  // EN: Keep focus on the prompt IME — must be declared before any early return (Rules of Hooks).
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
  }, [])

  if (dialogueActive || pending === null) {
    return null
  }

  const canCopy = pending.outboundCode !== null

  return (
    <div
      className="bmxt-sync-handshake-bar"
      role="toolbar"
      aria-label={tCmd("cmd.sync.connect.barLabel", props.locale)}>
      <span className="bmxt-sync-handshake-bar-hint">
        {hintForPending(pending, props.locale)}
      </span>
      <button
        type="button"
        className="bmxt-sync-handshake-btn"
        disabled={!canCopy}
        aria-label={tCmd("cmd.sync.connect.copyButton", props.locale)}
        onPointerDown={onPointerDown}
        onClick={() => void runCopy()}>
        {tCmd("cmd.sync.connect.copyButton", props.locale)}
      </button>
    </div>
  )
}
