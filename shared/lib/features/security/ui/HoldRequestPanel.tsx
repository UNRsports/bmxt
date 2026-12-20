/**
 * EN: Approval prompt for held mutate requests. Only a trusted pointer click on these buttons
 *     approves — typed commands never do. Every sender-controlled string is rendered as React
 *     text (escaped); field values are JSON-escaped by `summarizeHeldCommand`.
 * JA: 保留中の書き換え要求の承認プロンプト。承認はボタンへの実クリックのみ（コマンド入力では不可）。
 *     送信元由来の文字列はすべて React のテキストとして描画する。
 */

import { useCallback, useEffect, useState, useSyncExternalStore } from "react"
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import type { HeldRequestView } from "../hold/hold-store.ts"
import { SECURITY_GRANT_DURATIONS, type SecurityGrantDuration } from "../policy/policy-glue.ts"
import { approveHeldRequest, denyHeldRequest, getHoldStore } from "../runtime.ts"
import { openVaultPage } from "../vault/open-vault-page.ts"
import { loadVaultStatus, subscribeVaultChanges } from "../vault/vault-store.ts"

/** EN: Ignore clicks right after a prompt appears (a click already in flight must not approve). */
export const HOLD_PROMPT_ARM_DELAY_MS = 800

export type HoldRequestPanelProps = {
  locale: UiLocale
}

function subscribe(listener: () => void): () => void {
  return getHoldStore().subscribe(listener)
}

function snapshot(): readonly HeldRequestView[] {
  return getHoldStore().list()
}

function grantLabelKey(
  duration: SecurityGrantDuration
): "security.hold.grant.min15" | "security.hold.grant.hour1" | "security.hold.grant.browser_session" {
  if (duration === "min15") {
    return "security.hold.grant.min15"
  }
  if (duration === "hour1") {
    return "security.hold.grant.hour1"
  }
  return "security.hold.grant.browser_session"
}

export function HoldRequestPanel(props: HoldRequestPanelProps) {
  const held = useSyncExternalStore(subscribe, snapshot, snapshot)
  const current = held.length > 0 ? held[0] : undefined
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [armedHoldId, setArmedHoldId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [sessionEnd, setSessionEnd] = useState<number | null>(null)

  const currentHoldId = current?.holdId ?? null

  // EN: sudo-style approval session (todo §36) — approve buttons work only while it is open.
  useEffect(() => {
    if (currentHoldId === null) {
      return
    }
    let cancelled = false
    const reload = () => {
      void loadVaultStatus().then((status) => {
        if (!cancelled) {
          setSessionEnd(status.kind === "unlocked" ? status.approvalExpiresAtMs : null)
        }
      })
    }
    reload()
    const off = subscribeVaultChanges(reload)
    return () => {
      cancelled = true
      off()
    }
  }, [currentHoldId])

  useEffect(() => {
    if (currentHoldId === null) {
      setArmedHoldId(null)
      return
    }
    setArmedHoldId(null)
    const timer = setTimeout(() => {
      setArmedHoldId(currentHoldId)
    }, HOLD_PROMPT_ARM_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [currentHoldId])

  useEffect(() => {
    if (currentHoldId === null) {
      return
    }
    const timer = setInterval(() => {
      setNowMs(Date.now())
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [currentHoldId])

  // EN: Keep prompt IME focus — buttons must not take focus (Enter at the prompt never approves).
  const onPointerDown = useCallback((e: React.PointerEvent) => {
    e.preventDefault()
  }, [])

  const run = useCallback(
    async (e: React.MouseEvent, action: () => Promise<boolean>) => {
      if (!e.nativeEvent.isTrusted || busy) {
        return
      }
      setBusy(true)
      try {
        await action()
      } finally {
        setBusy(false)
      }
    },
    [busy]
  )

  if (current === undefined) {
    return null
  }

  const sessionActive = sessionEnd !== null && sessionEnd > nowMs
  const armed = armedHoldId === current.holdId && !busy && sessionActive
  const sessionLeft = sessionEnd === null ? 0 : Math.max(0, Math.ceil((sessionEnd - nowMs) / 1000))
  const seconds = Math.max(0, Math.ceil((current.expiresAtMs - nowMs) / 1000))
  const kindLabel =
    current.senderKind === "browser"
      ? tSecurity("security.hold.senderKind.browser", props.locale)
      : tSecurity("security.hold.senderKind.other", props.locale)
  const requestLine =
    current.summary.opKind === null
      ? tSecurity("security.hold.requestLineNoOp", props.locale, {
          type: current.summary.requestType
        })
      : tSecurity("security.hold.requestLine", props.locale, {
          type: current.summary.requestType,
          op: current.summary.opKind
        })

  return (
    <section
      className="bmxt-security-hold"
      role="alertdialog"
      aria-live="assertive"
      aria-label={tSecurity("security.hold.panelLabel", props.locale)}>
      <div className="bmxt-security-hold-title">
        {tSecurity("security.hold.title", props.locale, { sender: current.senderLabel })}
        <span className="bmxt-security-hold-kind">{` [${kindLabel}]`}</span>
      </div>
      <div className="bmxt-security-hold-line">{requestLine}</div>
      <ul className="bmxt-security-hold-fields">
        {current.summary.fields.map((field, index) => (
          <li key={`${field.path}-${String(index)}`} className="bmxt-security-hold-field">
            <span className="bmxt-security-hold-path">{field.path}</span>
            <span className="bmxt-security-hold-value">{field.value}</span>
          </li>
        ))}
      </ul>
      {current.summary.hiddenFieldCount > 0 ? (
        <div className="bmxt-security-hold-line">
          {tSecurity("security.hold.hiddenFields", props.locale, {
            count: String(current.summary.hiddenFieldCount)
          })}
        </div>
      ) : null}
      <div className="bmxt-security-hold-line">
        {current.reason === null
          ? tSecurity("security.hold.noReason", props.locale)
          : tSecurity("security.hold.reason", props.locale, { reason: current.reason })}
      </div>
      <div className="bmxt-security-hold-line bmxt-security-hold-muted">
        {tSecurity("security.hold.expiresIn", props.locale, { seconds: String(seconds) })}
        {held.length > 1
          ? ` · ${tSecurity("security.hold.more", props.locale, { count: String(held.length - 1) })}`
          : ""}
      </div>
      <div className="bmxt-security-hold-line">
        {sessionActive
          ? tSecurity("security.hold.sessionActive", props.locale, {
              minutes: String(Math.floor(sessionLeft / 60)),
              seconds: String(sessionLeft % 60).padStart(2, "0")
            })
          : tSecurity("security.hold.sessionNeeded", props.locale)}
      </div>
      <div className="bmxt-security-hold-actions">
        {sessionActive ? null : (
          <button
            type="button"
            tabIndex={-1}
            className="bmxt-sync-handshake-btn"
            disabled={busy}
            onPointerDown={onPointerDown}
            onClick={(e) => {
              if (e.nativeEvent.isTrusted) {
                void openVaultPage()
              }
            }}>
            {tSecurity("security.vault.page.open", props.locale)}
          </button>
        )}
        <button
          type="button"
          tabIndex={-1}
          className="bmxt-sync-handshake-btn"
          disabled={!armed}
          onPointerDown={onPointerDown}
          onClick={(e) => void run(e, () => approveHeldRequest(current.holdId, null))}>
          {tSecurity("security.hold.approveOnce", props.locale)}
        </button>
        <button
          type="button"
          tabIndex={-1}
          className="bmxt-sync-handshake-btn"
          disabled={busy}
          onPointerDown={onPointerDown}
          onClick={(e) => void run(e, () => denyHeldRequest(current.holdId))}>
          {tSecurity("security.hold.deny", props.locale)}
        </button>
        {current.offersWindowGrant
          ? SECURITY_GRANT_DURATIONS.map((duration) => (
              <button
                key={duration}
                type="button"
                tabIndex={-1}
                className="bmxt-sync-handshake-btn"
                disabled={!armed}
                onPointerDown={onPointerDown}
                onClick={(e) => void run(e, () => approveHeldRequest(current.holdId, duration))}>
                {tSecurity(grantLabelKey(duration), props.locale)}
              </button>
            ))
          : null}
      </div>
      <div className="bmxt-security-hold-line bmxt-security-hold-muted">
        {current.offersWindowGrant
          ? tSecurity("security.hold.windowNote", props.locale)
          : tSecurity("security.hold.oneShotNote", props.locale)}
      </div>
    </section>
  )
}
