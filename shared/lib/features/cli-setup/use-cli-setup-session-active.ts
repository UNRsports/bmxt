/**
 * EN: True while a `bmxt setup` session is open in this browser. The prompt window treats sync and
 *     auto-reconnect as on during that window so the settings push can arrive even when the
 *     committed settings (for example an external FSA bundle) still say off.
 * JA: このブラウザで `bmxt setup` セッションが有効な間 true。その間プロンプト窓は sync と
 *     自動再接続をオンとして扱い、確定済み設定（外部 FSA バンドルなど）がオフでも設定送信を受け取れる。
 */

import { useEffect, useState } from "react"
import { CLI_SETUP_SESSION_KEY, loadActiveCliSetupSession } from "./setup-session-store.ts"

export function useCliSetupSessionActive(): boolean {
  const [active, setActive] = useState(false)

  useEffect(() => {
    let cancelled = false
    let expiryTimer: ReturnType<typeof setTimeout> | null = null

    const clearExpiryTimer = (): void => {
      if (expiryTimer !== null) {
        clearTimeout(expiryTimer)
        expiryTimer = null
      }
    }

    const refresh = async (): Promise<void> => {
      const session = await loadActiveCliSetupSession(Date.now())
      if (cancelled) {
        return
      }
      clearExpiryTimer()
      if (session === null) {
        setActive(false)
        return
      }
      setActive(true)
      const remainingMs = Math.max(0, session.expiresAtMs - Date.now())
      expiryTimer = setTimeout(() => {
        void refresh()
      }, remainingMs + 50)
    }

    const onChange: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "session") {
        return
      }
      if (!(CLI_SETUP_SESSION_KEY in changes)) {
        return
      }
      void refresh()
    }

    void refresh()
    chrome.storage.onChanged.addListener(onChange)
    return () => {
      cancelled = true
      clearExpiryTimer()
      chrome.storage.onChanged.removeListener(onChange)
    }
  }, [])

  return active
}
