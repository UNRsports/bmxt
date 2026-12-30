/**
 * EN: Lists active time-limited allows with remaining time and a revoke button.
 * JA: 有効な期限付き許可を残り時間と取り消しボタン付きで表示する。
 */

import { useCallback, useEffect, useState } from "react"
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { resolveSenderLabel } from "../gate/sender-info.ts"
import {
  loadWindowGrants,
  revokeWindowGrant,
  subscribeWindowGrants,
  type WindowGrantMap
} from "../window-grant/window-grant-store.ts"
import { revokeSessionGrant } from "../runtime.ts"
import { subscribeVaultChanges } from "../vault/vault-store.ts"
import { useSessionGrants } from "./use-granted-peers.ts"

export type WindowGrantBarProps = {
  locale: UiLocale
}

type Row = { deviceId: string; label: string; expiresAtMs: number | null }

export function WindowGrantBar(props: WindowGrantBarProps) {
  const sessions = useSessionGrants()
  const [rows, setRows] = useState<Row[]>([])
  const [nowMs, setNowMs] = useState(() => Date.now())

  const reload = useCallback(async () => {
    const now = Date.now()
    const grants: WindowGrantMap = await loadWindowGrants()
    const next: Row[] = []
    for (const [deviceId, grant] of Object.entries(grants)) {
      const label = await resolveSenderLabel(deviceId)
      next.push({ deviceId, label, expiresAtMs: grant.expiresAtMs })
    }
    setRows(next)
    setNowMs(now)
  }, [])

  useEffect(() => {
    void reload()
    const stopGrants = subscribeWindowGrants(() => {
      void reload()
    })
    const stopVault = subscribeVaultChanges(() => {
      void reload()
    })
    return () => {
      stopGrants()
      stopVault()
    }
  }, [reload])

  useEffect(() => {
    if (rows.length === 0) {
      return
    }
    const timer = setInterval(() => {
      const now = Date.now()
      setNowMs(now)
      if (rows.some((row) => row.expiresAtMs !== null && row.expiresAtMs <= now)) {
        void reload()
      }
    }, 30_000)
    return () => {
      clearInterval(timer)
    }
  }, [rows, reload])

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
  }, [])

  const visible = rows.filter((row) => row.expiresAtMs === null || row.expiresAtMs > nowMs)
  if (visible.length === 0 && sessions.grants.length === 0) {
    return null
  }

  return (
    <div
      className="bmxt-security-window-bar"
      role="status"
      aria-label={tSecurity("security.window.label", props.locale)}>
      <span className="bmxt-sync-handshake-bar-hint">
        {tSecurity("security.window.label", props.locale)}
      </span>
      {sessions.grants.map((grant) => (
        <span key={`session-${grant.deviceId}`} className="bmxt-security-window-entry">
          <span>
            {tSecurity("security.window.entry", props.locale, {
              sender: grant.label,
              remaining: tSecurity("security.window.untilPromptClose", props.locale)
            })}
          </span>
          <button
            type="button"
            tabIndex={-1}
            className="bmxt-sync-handshake-btn"
            onPointerDown={onPointerDown}
            onClick={() => void revokeSessionGrant(grant.deviceId)}>
            {tSecurity("security.window.revoke", props.locale)}
          </button>
        </span>
      ))}
      {visible.map((row) => {
        const remaining =
          row.expiresAtMs === null
            ? tSecurity("security.window.untilBrowserClose", props.locale)
            : tSecurity("security.window.minutesLeft", props.locale, {
                minutes: String(Math.max(1, Math.ceil((row.expiresAtMs - nowMs) / 60_000)))
              })
        return (
          <span key={row.deviceId} className="bmxt-security-window-entry">
            <span>
              {tSecurity("security.window.entry", props.locale, {
                sender: row.label,
                remaining
              })}
            </span>
            <button
              type="button"
              tabIndex={-1}
              className="bmxt-sync-handshake-btn"
              onPointerDown={onPointerDown}
              onClick={() => void revokeWindowGrant(row.deviceId)}>
              {tSecurity("security.window.revoke", props.locale)}
            </button>
          </span>
        )
      })}
    </div>
  )
}
