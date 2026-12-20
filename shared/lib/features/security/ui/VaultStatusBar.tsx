/**
 * EN: One-line vault status in the prompt window (todo §36): legacy / no password / locked /
 *     invite waiting, the approval session countdown, and buttons for the dedicated password panel
 *     and Lock. No password field here — the prompt window's key handlers must never see it.
 * JA: プロンプト窓の金庫の状態表示（todo §36）。旧データ · 未設定 · ロック中 · 招待の参加待ち · 承認セッションの
 *     残り時間と、専用パスワードパネル · ロックのボタン。ここにパスワード欄は置かない（プロンプト窓のキー処理に
 *     渡さないため）。
 */

import { useCallback, useEffect, useState, type MouseEvent, type PointerEvent } from "react"
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import {
  clearGrantAlert,
  loadGrantAlert,
  subscribeGrantAlert,
  type GrantAlert
} from "../grant-mac/grant-mac.ts"
import { openVaultPage } from "../vault/open-vault-page.ts"
import { loadPendingJoin, subscribePendingJoin } from "../vault/pending-join.ts"
import { lockVault } from "../vault/vault-actions.ts"
import { loadVaultStatus, subscribeVaultChanges } from "../vault/vault-store.ts"
import type { VaultStatus } from "../vault/vault-types.ts"

export type VaultStatusBarProps = {
  locale: UiLocale
}

export function VaultStatusBar(props: VaultStatusBarProps) {
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [pendingJoin, setPendingJoin] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [grantAlert, setGrantAlert] = useState<GrantAlert | null>(null)

  const reload = useCallback(async () => {
    const [nextStatus, nextPending, nextAlert] = await Promise.all([
      loadVaultStatus(),
      loadPendingJoin(Date.now()),
      loadGrantAlert()
    ])
    setStatus(nextStatus)
    setPendingJoin(nextPending !== null)
    setGrantAlert(nextAlert)
    setNowMs(Date.now())
  }, [])

  useEffect(() => {
    void reload()
    const offVault = subscribeVaultChanges(() => {
      void reload()
    })
    const offJoin = subscribePendingJoin(() => {
      void reload()
    })
    const offAlert = subscribeGrantAlert(() => {
      void reload()
    })
    return () => {
      offVault()
      offJoin()
      offAlert()
    }
  }, [reload])

  const sessionEnd = status?.kind === "unlocked" ? status.approvalExpiresAtMs : null
  useEffect(() => {
    if (sessionEnd === null) {
      return
    }
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [sessionEnd])

  // EN: Keep prompt IME focus — the bar buttons must not take focus.
  const onPointerDown = useCallback((e: PointerEvent) => {
    e.preventDefault()
  }, [])

  const onOpen = useCallback((e: MouseEvent) => {
    if (!e.nativeEvent.isTrusted) {
      return
    }
    void openVaultPage()
  }, [])

  const onLock = useCallback((e: MouseEvent) => {
    if (!e.nativeEvent.isTrusted) {
      return
    }
    void lockVault()
  }, [])

  const onDismissAlert = useCallback((e: MouseEvent) => {
    if (!e.nativeEvent.isTrusted) {
      return
    }
    void clearGrantAlert()
  }, [])

  if (status === null) {
    return null
  }

  const sessionActive = sessionEnd !== null && sessionEnd > nowMs
  let text: string
  if (pendingJoin && status.kind !== "legacy" && status.kind !== "newer") {
    text = tSecurity("security.vault.bar.pendingJoin", props.locale)
  } else if (status.kind === "unlocked") {
    if (sessionActive && sessionEnd !== null) {
      const total = Math.max(0, Math.ceil((sessionEnd - nowMs) / 1000))
      text = tSecurity("security.vault.bar.session", props.locale, {
        minutes: String(Math.floor(total / 60)),
        seconds: String(total % 60).padStart(2, "0")
      })
    } else {
      text = tSecurity("security.vault.bar.unlocked", props.locale)
    }
  } else {
    text = tSecurity(`security.vault.bar.${status.kind}`, props.locale)
  }
  const warn = status.kind !== "unlocked" || pendingJoin
  const alertScopes =
    grantAlert === null
      ? ""
      : grantAlert.scopes
          .map((scope) => tSecurity(`security.vault.bar.grantScope.${scope}`, props.locale))
          .join(", ")

  return (
    <>
      {grantAlert !== null ? (
        <div className="bmxt-security-window-bar bmxt-vault-bar--warn" role="alert">
          <span>{tSecurity("security.vault.bar.grantTampered", props.locale, { scopes: alertScopes })}</span>
          <button
            type="button"
            tabIndex={-1}
            className="bmxt-sync-handshake-btn"
            onPointerDown={onPointerDown}
            onClick={onDismissAlert}>
            {tSecurity("security.vault.bar.dismiss", props.locale)}
          </button>
        </div>
      ) : null}
      <div
        className={`bmxt-security-window-bar${warn ? " bmxt-vault-bar--warn" : ""}`}
        role="status"
        aria-label={tSecurity("security.vault.bar.label", props.locale)}>
        <span className="bmxt-sync-handshake-bar-hint">{tSecurity("security.vault.bar.label", props.locale)}</span>
        <span>{text}</span>
        <button
          type="button"
          tabIndex={-1}
          className="bmxt-sync-handshake-btn"
          onPointerDown={onPointerDown}
          onClick={onOpen}>
          {tSecurity("security.vault.page.open", props.locale)}
        </button>
        {status.kind === "unlocked" ? (
          <button
            type="button"
            tabIndex={-1}
            className="bmxt-sync-handshake-btn"
            onPointerDown={onPointerDown}
            onClick={onLock}>
            {tSecurity("security.vault.page.lockButton", props.locale)}
          </button>
        ) : null}
      </div>
    </>
  )
}
