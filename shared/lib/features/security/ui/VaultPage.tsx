/**
 * EN: Dedicated password panel (todo §36): old-data discard, set / unlock / change / lock, invite
 *     join and the sudo-style approval session. Only trusted (human) events act; passwords live in
 *     component state just long enough to call the vault and are cleared afterwards. Every dynamic
 *     string is rendered as React text (escaped).
 * JA: 専用のパスワードパネル（todo §36）。旧データの破棄 · 設定 · 解錠 · 変更 · ロック · 招待での参加 ·
 *     sudo 式承認セッション。人の操作（isTrusted）だけで動き、パスワードは金庫の呼び出しの間だけ state に置き
 *     直後に消す。動的な文字列はすべて React のテキストとして描画する。
 */

import { useCallback, useEffect, useState, type FormEvent, type MouseEvent, type ReactNode } from "react"
import { tSecurity, type SecurityMessageKey } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { isLegacyPurgePending, LEGACY_PURGE_KEPT, LEGACY_PURGE_TARGETS, purgeLegacyData } from "../legacy-purge/legacy-purge.ts"
import {
  cancelPendingJoin,
  completePendingJoin,
  loadPendingJoin,
  subscribePendingJoin,
  type PendingJoin
} from "../vault/pending-join.ts"
import {
  changeVaultPassword,
  closeApprovalSession,
  createVault,
  lockVault,
  openApprovalSession,
  unlockVault,
  type ApprovalSessionMinutes,
  type VaultActionError
} from "../vault/vault-actions.ts"
import { loadVaultStatus, subscribeVaultChanges } from "../vault/vault-store.ts"
import { VAULT_KEY_GENERATION, type VaultStatus } from "../vault/vault-types.ts"
import { VAULT_PASSWORD_MAX_CHARS, type InvitePlain } from "../vault/vault-wasm.ts"

/** EN: Ignore clicks right after the discard button appears (a click in flight must not confirm). */
const PURGE_ARM_DELAY_MS = 800

export type VaultPageProps = {
  locale: UiLocale
  onInviteJoined: (plain: InvitePlain) => Promise<void>
}

type Notice = { tone: "ok" | "error"; text: string } | null

function isTrusted(e: MouseEvent | FormEvent): boolean {
  return e.nativeEvent.isTrusted === true
}

const PASSWORD_ERROR_KEYS: Partial<Record<VaultActionError | "no_pending", SecurityMessageKey>> = {
  crypto: "security.vault.wrongPassword",
  legacy_invite: "security.vault.inviteLegacy",
  invalid_invite: "security.vault.inviteInvalid",
  invalid_document: "security.vault.invalidDocument",
  password_too_short: "security.vault.password.password_too_short",
  password_too_long: "security.vault.password.password_too_long",
  password_too_long_input: "security.vault.password.password_too_long",
  password_control_char: "security.vault.password.password_control_char",
  legacy_pending: "security.vault.error.legacy_pending",
  no_vault: "security.vault.error.no_vault",
  vault_exists: "security.vault.error.vault_exists",
  locked: "security.vault.error.locked",
  session_unavailable: "security.vault.error.session_unavailable",
  no_pending: "security.vault.error.no_pending",
  newer_vault: "security.vault.guidance.newer",
  newer_generation: "security.vault.guidance.newerInvite"
}

export function vaultErrorText(
  error: VaultActionError | "no_pending",
  locale: UiLocale,
  keyGen?: number
): string {
  if (error === "older_generation") {
    return tSecurity("security.vault.olderGeneration", locale, { found: String(keyGen ?? 1) })
  }
  const key = PASSWORD_ERROR_KEYS[error]
  if (key !== undefined) {
    return tSecurity(key, locale)
  }
  return tSecurity("security.vault.error.generic", locale, { code: error })
}

function PasswordField(props: {
  id: string
  label: string
  value: string
  onChange: (next: string) => void
  autoComplete: "current-password" | "new-password"
  disabled: boolean
}) {
  return (
    <label className="bmxt-vault-field" htmlFor={props.id}>
      <span className="bmxt-vault-field-label">{props.label}</span>
      <input
        id={props.id}
        className="bmxt-vault-input"
        type="password"
        autoComplete={props.autoComplete}
        spellCheck={false}
        maxLength={VAULT_PASSWORD_MAX_CHARS}
        value={props.value}
        disabled={props.disabled}
        onChange={(e) => {
          props.onChange(e.target.value)
        }}
      />
    </label>
  )
}

function Section(props: { title: string; children: ReactNode }) {
  return (
    <section className="bmxt-vault-section">
      <h2 className="bmxt-vault-section-title">{props.title}</h2>
      {props.children}
    </section>
  )
}

function remainingParts(expiresAtMs: number, nowMs: number): { minutes: string; seconds: string } {
  const total = Math.max(0, Math.ceil((expiresAtMs - nowMs) / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return { minutes: String(minutes), seconds: String(seconds).padStart(2, "0") }
}

export function VaultPage(props: VaultPageProps) {
  const { locale, onInviteJoined } = props
  const [status, setStatus] = useState<VaultStatus | null>(null)
  const [pending, setPending] = useState<PendingJoin | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState<Notice>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [purgeArmed, setPurgeArmed] = useState(false)

  const [password, setPassword] = useState("")
  const [newPassword, setNewPassword] = useState("")
  const [repeatPassword, setRepeatPassword] = useState("")
  const [joinPassword, setJoinPassword] = useState("")
  const [sessionPassword, setSessionPassword] = useState("")

  const clearPasswords = useCallback(() => {
    setPassword("")
    setNewPassword("")
    setRepeatPassword("")
    setJoinPassword("")
    setSessionPassword("")
  }, [])

  const reload = useCallback(async () => {
    const [nextStatus, nextPending] = await Promise.all([loadVaultStatus(), loadPendingJoin(Date.now())])
    setStatus(nextStatus)
    setPending(nextPending)
  }, [])

  useEffect(() => {
    void reload()
    const offVault = subscribeVaultChanges(() => {
      void reload()
    })
    const offJoin = subscribePendingJoin(() => {
      void reload()
    })
    return () => {
      offVault()
      offJoin()
    }
  }, [reload])

  const statusKind = status?.kind ?? null
  useEffect(() => {
    if (statusKind !== "legacy") {
      setPurgeArmed(false)
      return
    }
    const timer = setTimeout(() => {
      setPurgeArmed(true)
    }, PURGE_ARM_DELAY_MS)
    return () => {
      clearTimeout(timer)
    }
  }, [statusKind])

  const sessionEnd = status?.kind === "unlocked" ? status.approvalExpiresAtMs : null
  useEffect(() => {
    if (sessionEnd === null) {
      return
    }
    const timer = setInterval(() => {
      const now = Date.now()
      setNowMs(now)
      if (now >= sessionEnd) {
        void reload()
      }
    }, 1000)
    return () => {
      clearInterval(timer)
    }
  }, [sessionEnd, reload])

  const run = useCallback(
    async (action: () => Promise<Notice>) => {
      if (busy) {
        return
      }
      setBusy(true)
      setNotice(null)
      try {
        const next = await action()
        setNotice(next)
      } catch {
        setNotice({ tone: "error", text: tSecurity("security.vault.error.generic", locale, { code: "exception" }) })
      } finally {
        clearPasswords()
        setBusy(false)
        await reload()
      }
    },
    [busy, clearPasswords, locale, reload]
  )

  const failure = useCallback(
    (error: VaultActionError | "no_pending", keyGen?: number): Notice => ({
      tone: "error",
      text: vaultErrorText(error, locale, keyGen)
    }),
    [locale]
  )

  const onPurge = (e: MouseEvent) => {
    if (!isTrusted(e) || !purgeArmed) {
      return
    }
    void run(async () => {
      if (!(await isLegacyPurgePending())) {
        return null
      }
      const purged = await purgeLegacyData()
      return purged ? { tone: "ok", text: tSecurity("security.legacy.done", locale) } : null
    })
  }

  const onCreate = (e: FormEvent) => {
    e.preventDefault()
    if (!isTrusted(e)) {
      return
    }
    const first = newPassword
    const second = repeatPassword
    void run(async () => {
      if (first !== second) {
        return { tone: "error", text: tSecurity("security.vault.page.mismatch", locale) }
      }
      const result = await createVault(first)
      if (result.ok === false) {
        return failure(result.error, result.keyGen)
      }
      return { tone: "ok", text: tSecurity("security.vault.page.created", locale) }
    })
  }

  const onUnlock = (e: FormEvent) => {
    e.preventDefault()
    if (!isTrusted(e)) {
      return
    }
    const typed = password
    void run(async () => {
      const result = await unlockVault(typed)
      if (result.ok === false) {
        return failure(result.error, result.keyGen)
      }
      return { tone: "ok", text: tSecurity("security.vault.page.unlocked", locale) }
    })
  }

  const onLock = (e: MouseEvent) => {
    if (!isTrusted(e)) {
      return
    }
    void run(async () => {
      await lockVault()
      return { tone: "ok", text: tSecurity("security.vault.page.locked", locale) }
    })
  }

  const onChange = (e: FormEvent) => {
    e.preventDefault()
    if (!isTrusted(e)) {
      return
    }
    const current = password
    const first = newPassword
    const second = repeatPassword
    void run(async () => {
      if (first !== second) {
        return { tone: "error", text: tSecurity("security.vault.page.mismatch", locale) }
      }
      const result = await changeVaultPassword(current, first)
      if (result.ok === false) {
        return failure(result.error, result.keyGen)
      }
      return { tone: "ok", text: tSecurity("security.vault.page.changed", locale) }
    })
  }

  const onJoin = (e: FormEvent) => {
    e.preventDefault()
    if (!isTrusted(e)) {
      return
    }
    const typed = joinPassword
    void run(async () => {
      const result = await completePendingJoin(typed, onInviteJoined)
      if (result.ok === false) {
        return failure(result.error)
      }
      return {
        tone: "ok",
        text: tSecurity("security.vault.page.joined", locale, {
          familyId: result.plain.familyId,
          name: result.plain.fromDisplayName
        })
      }
    })
  }

  const onCancelJoin = (e: MouseEvent) => {
    if (!isTrusted(e)) {
      return
    }
    void run(async () => {
      await cancelPendingJoin()
      return null
    })
  }

  const onOpenSession = (e: MouseEvent, minutes: ApprovalSessionMinutes) => {
    if (!isTrusted(e)) {
      return
    }
    const typed = sessionPassword
    void run(async () => {
      const result = await openApprovalSession(typed, minutes)
      if (result.ok === false) {
        return failure(result.error, result.keyGen)
      }
      return { tone: "ok", text: tSecurity("security.vault.page.sessionOpened", locale) }
    })
  }

  const onCloseSession = (e: MouseEvent) => {
    if (!isTrusted(e)) {
      return
    }
    void run(async () => {
      await closeApprovalSession()
      return { tone: "ok", text: tSecurity("security.vault.page.sessionClosed", locale) }
    })
  }

  const statusText = (() => {
    if (status === null) {
      return ""
    }
    if (status.kind === "newer") {
      return tSecurity("security.vault.page.status.newer", locale, { keyGen: String(status.keyGen) })
    }
    return tSecurity(`security.vault.page.status.${status.kind}`, locale)
  })()

  const familyId = status !== null && (status.kind === "locked" || status.kind === "unlocked") ? status.familyId : null
  const sessionActive = sessionEnd !== null && sessionEnd > nowMs
  const sessionParts = sessionEnd !== null ? remainingParts(sessionEnd, nowMs) : null

  return (
    <main className="bmxt-vault-page">
      <h1 className="bmxt-vault-title">{tSecurity("security.vault.page.title", locale)}</h1>
      <p className="bmxt-vault-warning" role="note">
        {tSecurity("security.vault.agentWarning", locale)}
      </p>
      <p className="bmxt-vault-line">
        {`${tSecurity("security.vault.page.statusLabel", locale)}: ${statusText}`}
      </p>
      {status !== null && (status.kind === "locked" || status.kind === "unlocked") ? (
        <p className="bmxt-vault-line bmxt-vault-muted">
          {familyId === null
            ? tSecurity("security.vault.page.noFamily", locale)
            : tSecurity("security.vault.page.family", locale, { familyId })}
        </p>
      ) : null}
      {busy ? (
        <p className="bmxt-vault-line bmxt-vault-muted" aria-live="polite">
          {tSecurity("security.vault.page.busy", locale)}
        </p>
      ) : null}
      {notice !== null ? (
        <p className={`bmxt-vault-notice bmxt-vault-notice--${notice.tone}`} role="status">
          {notice.text}
        </p>
      ) : null}

      {status?.kind === "legacy" ? (
        <Section title={tSecurity("security.legacy.title", locale)}>
          <p className="bmxt-vault-line">{tSecurity("security.legacy.reason", locale)}</p>
          <p className="bmxt-vault-line">{tSecurity("security.legacy.targetsTitle", locale)}</p>
          <ul className="bmxt-vault-list">
            {LEGACY_PURGE_TARGETS.map((target) => (
              <li key={target}>{tSecurity(`security.legacy.target.${target}`, locale)}</li>
            ))}
          </ul>
          <p className="bmxt-vault-line">{tSecurity("security.legacy.keptTitle", locale)}</p>
          <ul className="bmxt-vault-list">
            {LEGACY_PURGE_KEPT.map((kept) => (
              <li key={kept}>{tSecurity(`security.legacy.kept.${kept}`, locale)}</li>
            ))}
          </ul>
          <p className="bmxt-vault-line">{tSecurity("security.legacy.backup", locale)}</p>
          <p className="bmxt-vault-line">{tSecurity("security.legacy.after", locale)}</p>
          <div className="bmxt-vault-actions">
            <button type="button" className="bmxt-vault-btn bmxt-vault-btn--danger" disabled={busy || !purgeArmed} onClick={onPurge}>
              {tSecurity("security.legacy.confirmButton", locale)}
            </button>
          </div>
        </Section>
      ) : null}

      {status?.kind === "newer" ? (
        <Section title={tSecurity("security.vault.page.status.newer", locale, { keyGen: String(status.keyGen) })}>
          <p className="bmxt-vault-line">
            {tSecurity("security.vault.page.newerLead", locale, { current: String(VAULT_KEY_GENERATION) })}
          </p>
        </Section>
      ) : null}

      {pending !== null && status !== null && status.kind !== "legacy" && status.kind !== "newer" ? (
        <Section title={tSecurity("security.vault.page.joinTitle", locale)}>
          <p className="bmxt-vault-line">{tSecurity("security.vault.page.joinLead", locale)}</p>
          <form className="bmxt-vault-form" onSubmit={onJoin}>
            <PasswordField
              id="bmxt-vault-join"
              label={tSecurity("security.vault.page.passwordLabel", locale)}
              value={joinPassword}
              onChange={setJoinPassword}
              autoComplete="current-password"
              disabled={busy}
            />
            <div className="bmxt-vault-actions">
              <button type="submit" className="bmxt-vault-btn" disabled={busy || joinPassword.length === 0}>
                {tSecurity("security.vault.page.joinButton", locale)}
              </button>
              <button type="button" className="bmxt-vault-btn" disabled={busy} onClick={onCancelJoin}>
                {tSecurity("security.vault.page.joinCancel", locale)}
              </button>
            </div>
          </form>
        </Section>
      ) : null}

      {status?.kind === "none" ? (
        <Section title={tSecurity("security.vault.page.setTitle", locale)}>
          <p className="bmxt-vault-line">{tSecurity("security.vault.page.setLead", locale)}</p>
          <form className="bmxt-vault-form" onSubmit={onCreate}>
            <PasswordField
              id="bmxt-vault-new"
              label={tSecurity("security.vault.page.newPasswordLabel", locale)}
              value={newPassword}
              onChange={setNewPassword}
              autoComplete="new-password"
              disabled={busy}
            />
            <PasswordField
              id="bmxt-vault-repeat"
              label={tSecurity("security.vault.page.repeatLabel", locale)}
              value={repeatPassword}
              onChange={setRepeatPassword}
              autoComplete="new-password"
              disabled={busy}
            />
            <div className="bmxt-vault-actions">
              <button type="submit" className="bmxt-vault-btn" disabled={busy || newPassword.length === 0}>
                {tSecurity("security.vault.page.setButton", locale)}
              </button>
            </div>
          </form>
        </Section>
      ) : null}

      {status?.kind === "locked" ? (
        <Section title={tSecurity("security.vault.page.unlockTitle", locale)}>
          <form className="bmxt-vault-form" onSubmit={onUnlock}>
            <PasswordField
              id="bmxt-vault-unlock"
              label={tSecurity("security.vault.page.passwordLabel", locale)}
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
              disabled={busy}
            />
            <div className="bmxt-vault-actions">
              <button type="submit" className="bmxt-vault-btn" disabled={busy || password.length === 0}>
                {tSecurity("security.vault.page.unlockButton", locale)}
              </button>
            </div>
          </form>
        </Section>
      ) : null}

      {status?.kind === "unlocked" ? (
        <>
          <Section title={tSecurity("security.vault.page.sessionTitle", locale)}>
            <p className="bmxt-vault-line">{tSecurity("security.vault.page.sessionLead", locale)}</p>
            <p className="bmxt-vault-line" aria-live="polite">
              {sessionActive && sessionParts !== null
                ? tSecurity("security.vault.page.sessionActive", locale, sessionParts)
                : tSecurity("security.vault.page.sessionInactive", locale)}
            </p>
            <div className="bmxt-vault-form">
              <PasswordField
                id="bmxt-vault-session"
                label={tSecurity("security.vault.page.passwordLabel", locale)}
                value={sessionPassword}
                onChange={setSessionPassword}
                autoComplete="current-password"
                disabled={busy}
              />
              <div className="bmxt-vault-actions">
                <button
                  type="button"
                  className="bmxt-vault-btn"
                  disabled={busy || sessionPassword.length === 0}
                  onClick={(e) => {
                    onOpenSession(e, 5)
                  }}>
                  {tSecurity("security.vault.page.sessionOpen5", locale)}
                </button>
                <button
                  type="button"
                  className="bmxt-vault-btn"
                  disabled={busy || sessionPassword.length === 0}
                  onClick={(e) => {
                    onOpenSession(e, 15)
                  }}>
                  {tSecurity("security.vault.page.sessionOpen15", locale)}
                </button>
                {sessionActive ? (
                  <button type="button" className="bmxt-vault-btn" disabled={busy} onClick={onCloseSession}>
                    {tSecurity("security.vault.page.sessionClose", locale)}
                  </button>
                ) : null}
              </div>
            </div>
          </Section>

          <Section title={tSecurity("security.vault.page.lockButton", locale)}>
            <div className="bmxt-vault-actions">
              <button type="button" className="bmxt-vault-btn" disabled={busy} onClick={onLock}>
                {tSecurity("security.vault.page.lockButton", locale)}
              </button>
            </div>
          </Section>

          <Section title={tSecurity("security.vault.page.changeTitle", locale)}>
            <p className="bmxt-vault-line">{tSecurity("security.vault.page.changeLead", locale)}</p>
            <form className="bmxt-vault-form" onSubmit={onChange}>
              <PasswordField
                id="bmxt-vault-current"
                label={tSecurity("security.vault.page.currentPasswordLabel", locale)}
                value={password}
                onChange={setPassword}
                autoComplete="current-password"
                disabled={busy}
              />
              <PasswordField
                id="bmxt-vault-change-new"
                label={tSecurity("security.vault.page.newPasswordLabel", locale)}
                value={newPassword}
                onChange={setNewPassword}
                autoComplete="new-password"
                disabled={busy}
              />
              <PasswordField
                id="bmxt-vault-change-repeat"
                label={tSecurity("security.vault.page.repeatLabel", locale)}
                value={repeatPassword}
                onChange={setRepeatPassword}
                autoComplete="new-password"
                disabled={busy}
              />
              <div className="bmxt-vault-actions">
                <button
                  type="submit"
                  className="bmxt-vault-btn"
                  disabled={busy || password.length === 0 || newPassword.length === 0}>
                  {tSecurity("security.vault.page.changeButton", locale)}
                </button>
              </div>
            </form>
          </Section>
        </>
      ) : null}

      <p className="bmxt-vault-line bmxt-vault-muted">{tSecurity("security.vault.page.forgotHint", locale)}</p>
    </main>
  )
}
