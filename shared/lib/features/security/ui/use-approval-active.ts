/**
 * EN: True while approval (sudo, `password -session 5|15`) is active, for the prompt glyph `#`.
 *     Follows vault changes in any context and flips back to false when the session expires.
 * JA: 承認（sudo · `password -session 5|15`）が有効な間 true（プロンプト記号 `#` 用）。
 *     どのコンテキストでの金庫の変更にも追従し、期限が来たら false に戻る。
 */

import { useEffect, useState } from "react"
import { loadVaultStatus, subscribeVaultChanges } from "../vault/vault-store.ts"

async function loadApprovalExpiry(): Promise<number | null> {
  const status = await loadVaultStatus()
  if (status.kind !== "unlocked") {
    return null
  }
  return status.approvalExpiresAtMs
}

export function useApprovalActive(): boolean {
  const [expiresAtMs, setExpiresAtMs] = useState<number | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())

  useEffect(() => {
    let disposed = false
    const reload = async (): Promise<void> => {
      const next = await loadApprovalExpiry()
      if (disposed) {
        return
      }
      setExpiresAtMs(next)
      setNowMs(Date.now())
    }
    void reload()
    const off = subscribeVaultChanges(() => {
      void reload()
    })
    return () => {
      disposed = true
      off()
    }
  }, [])

  useEffect(() => {
    if (expiresAtMs === null) {
      return
    }
    const remaining = expiresAtMs - Date.now()
    if (remaining <= 0) {
      setNowMs(Date.now())
      return
    }
    const timer = setTimeout(() => {
      setNowMs(Date.now())
    }, remaining + 50)
    return () => {
      clearTimeout(timer)
    }
  }, [expiresAtMs])

  return expiresAtMs !== null && expiresAtMs > nowMs
}
