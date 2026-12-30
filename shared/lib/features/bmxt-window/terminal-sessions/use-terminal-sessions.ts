import { useCallback, useEffect, useRef, useState } from "react"
import {
  encodeLogLines,
  type LogChannel
} from "../../command-line/command-output.ts"
import { applyPromptEchoSign, applyPromptEchoSignToFirst } from "../../command-line/prompt-echo.ts"
import { archiveLogLines } from "../../prompt-log/log-archive.ts"
import { deriveDefaultSessionName } from "../../session/session-summary"
import {
  applySessionPatch,
  applySessionPatches,
  type ApplySessionPatchContext,
  type SessionPatch
} from "./session-patches"
import {
  appendLinesToSessionState,
  createEmptyTerminalSessionsState,
  resolveExplicitOrSanitizedSessionName,
  setActiveSessionState,
  setSessionDisplayNameState
} from "./session-state-ops"
import {
  sessionClearAppliesToHost,
  type BmxtHostKind
} from "../bmxt-host-kind"
import { SESSION_CLEAR_MESSAGE, isSessionRuntimeOutboundMessage } from "./session-runtime-protocol"
import type { TerminalSessionsStateV1 } from "./types"

/** EN: Echo lines from RUN_CMD patches take the prompt sign of this window. */
function withPromptEchoSign(patch: SessionPatch): SessionPatch {
  if (patch.type === "appendLog") {
    return { ...patch, lines: applyPromptEchoSign(patch.lines) }
  }
  if (patch.type === "setLog") {
    return { ...patch, lines: applyPromptEchoSignToFirst(patch.lines) }
  }
  return patch
}

function archivePatch(patch: SessionPatch): void {
  if (patch.type === "appendLog") {
    const lines = patch.channel === undefined ? patch.lines : encodeLogLines(patch.lines, patch.channel)
    archiveLogLines(patch.sessionId, lines)
  } else if (patch.type === "setLog") {
    archiveLogLines(patch.sessionId, patch.lines)
  } else if (patch.type === "exitSession" && patch.appendExitLog === true) {
    archiveLogLines(patch.sessionId, applyPromptEchoSign(["> exit"]))
  }
}

export function useTerminalSessions(
  sessionContext?: ApplySessionPatchContext,
  hostKind: BmxtHostKind = "popup"
): {
  state: TerminalSessionsStateV1
  sessionsReady: boolean
  appendLogLines: (sessionId: string, lines: string[], channel?: LogChannel) => void
  setActiveSession: (sessionId: string) => void
  setSessionDisplayName: (sessionId: string, name: string) => void
  applyRunCmdPatches: (patches: readonly SessionPatch[]) => void
  /** EN: Appends to whichever session is active when the update applies. */
  appendLogLinesToActive: (lines: string[], channel?: LogChannel) => void
  /** EN: Archives under the active session without showing (todo §50). */
  archiveLogLinesForActive: (lines: string[], channel?: LogChannel) => void
  resetSessions: () => void
} {
  const [state, setState] = useState<TerminalSessionsStateV1>(() =>
    createEmptyTerminalSessionsState()
  )
  // EN: Popup is in-memory only — sessions are always ready immediately.
  // JA: ポップアップはインメモリのみ。セッションは常に即座に準備完了。
  const sessionsReady = true
  const stateRef = useRef(state)
  stateRef.current = state
  const sessionContextRef = useRef(sessionContext)
  sessionContextRef.current = sessionContext
  const hostKindRef = useRef(hostKind)
  hostKindRef.current = hostKind

  const commitState = useCallback((next: TerminalSessionsStateV1) => {
    stateRef.current = next
    setState(next)
  }, [])

  useEffect(() => {
    const onRuntimeMessage: Parameters<typeof chrome.runtime.onMessage.addListener>[0] = (
      message
    ) => {
      if (!isSessionRuntimeOutboundMessage(message)) {
        return
      }
      if (message.type === SESSION_CLEAR_MESSAGE) {
        if (!sessionClearAppliesToHost(message.host, hostKindRef.current)) {
          return
        }
        commitState(createEmptyTerminalSessionsState())
      }
    }
    chrome.runtime.onMessage.addListener(onRuntimeMessage)
    return () => chrome.runtime.onMessage.removeListener(onRuntimeMessage)
  }, [commitState])

  const appendLogLines = useCallback(
    (sessionId: string, lines: string[], channel: LogChannel = "stdout") => {
      if (lines.length === 0) {
        return
      }
      const encoded = encodeLogLines(applyPromptEchoSign(lines), channel)
      archiveLogLines(sessionId, encoded)
      setState((prev) => {
        const next = appendLinesToSessionState(prev, sessionId, encoded)
        stateRef.current = next
        return next
      })
    },
    []
  )

  const appendLogLinesToActive = useCallback((lines: string[], channel: LogChannel = "stdout") => {
    if (lines.length === 0) {
      return
    }
    const encoded = encodeLogLines(lines, channel)
    archiveLogLines(stateRef.current.activeId, encoded)
    setState((prev) => {
      const next = appendLinesToSessionState(prev, prev.activeId, encoded)
      stateRef.current = next
      return next
    })
  }, [])

  const archiveLogLinesForActive = useCallback((lines: string[], channel: LogChannel = "stdout") => {
    if (lines.length === 0) {
      return
    }
    archiveLogLines(stateRef.current.activeId, encodeLogLines(lines, channel))
  }, [])

  const setActiveSession = useCallback((sessionId: string) => {
    setState((prev) => {
      const next = setActiveSessionState(prev, sessionId)
      return next ?? prev
    })
  }, [])

  const setSessionDisplayName = useCallback((sessionId: string, name: string) => {
    setState((prev) => {
      const next = setSessionDisplayNameState(prev, sessionId, name)
      return next ?? prev
    })
  }, [])

  const applyRunCmdPatches = useCallback(
    (patches: readonly SessionPatch[]) => {
      if (patches.length === 0) {
        return
      }
      const signed = patches.map(withPromptEchoSign)
      for (const patch of signed) {
        archivePatch(patch)
      }
      setState((prev) => {
        const next = applySessionPatches(prev, signed, sessionContextRef.current)
        stateRef.current = next
        return next
      })
    },
    []
  )

  const resetSessions = useCallback(() => {
    commitState(createEmptyTerminalSessionsState())
  }, [commitState])

  return {
    state,
    sessionsReady,
    appendLogLines,
    setActiveSession,
    setSessionDisplayName,
    applyRunCmdPatches,
    appendLogLinesToActive,
    archiveLogLinesForActive,
    resetSessions
  }
}

export function buildDefaultNewSessionName(
  fromSessionId: string,
  explicitName: string | undefined,
  state: TerminalSessionsStateV1,
  pickers?: Parameters<typeof deriveDefaultSessionName>[0]["pickers"],
  navArmed?: boolean
): string {
  const sanitized = resolveExplicitOrSanitizedSessionName(explicitName)
  if (sanitized) {
    return sanitized
  }
  return deriveDefaultSessionName({
    pickers,
    navArmed: navArmed ?? false,
    logs: state.logsById[fromSessionId] ?? [],
    fallbackIndex: state.order.length + 1
  })
}

export { applySessionPatch, applySessionPatches }
