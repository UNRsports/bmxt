/**
 * EN: Wires the `password` dialogues to the real vault, pending join and purge functions (todo §37).
 * JA: `password` の対話を実際の金庫 · 参加待ち · 破棄の関数につなぐ（todo §37）。
 */

import type { DialogueFlow } from "../../prompt-dialogue/dialogue-types.ts"
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { rememberInvitePeer } from "../../sync/device/invite-peer.ts"
import {
  LEGACY_PURGE_KEPT,
  LEGACY_PURGE_TARGETS,
  purgeLegacyData,
  resetSecurityData,
  SECURITY_RESET_TARGETS
} from "../legacy-purge/legacy-purge.ts"
import { completePendingJoin, loadPendingJoin } from "../vault/pending-join.ts"
import {
  changeVaultPassword,
  createVault,
  lockVault,
  openApprovalSession,
  unlockVault,
  type ApprovalSessionMinutes
} from "../vault/vault-actions.ts"
import { loadVaultStatus } from "../vault/vault-store.ts"
import {
  createPasswordDialogue,
  isPasswordOpName,
  type PasswordServices
} from "./password-dialogue.ts"

function passwordServices(): PasswordServices {
  return {
    loadStatus: loadVaultStatus,
    loadPendingJoin: () => loadPendingJoin(Date.now()),
    createVault,
    unlockVault,
    lockVault,
    changeVaultPassword,
    openApprovalSession,
    completePendingJoin: (password) => completePendingJoin(password, rememberInvitePeer),
    purgeLegacyData,
    resetSecurityData,
    nowMs: () => Date.now(),
    legacyTargets: LEGACY_PURGE_TARGETS,
    legacyKept: LEGACY_PURGE_KEPT,
    resetTargets: SECURITY_RESET_TARGETS
  }
}

function parseMinutes(raw: string): ApprovalSessionMinutes | null {
  if (raw === "5") {
    return 5
  }
  if (raw === "15") {
    return 15
  }
  return null
}

/**
 * EN: Build the dialogue for a `password_op` UiAction; null when the op / minutes are invalid.
 * JA: `password_op` の UiAction から対話を作る。op · 分が不正なら null。
 */
export function passwordDialogueForOp(op: string, minutesRaw: string, locale: UiLocale): DialogueFlow | null {
  if (!isPasswordOpName(op)) {
    return null
  }
  const minutes = parseMinutes(minutesRaw)
  if (op === "session" && minutes === null) {
    return null
  }
  return createPasswordDialogue(op, minutes, passwordServices(), (key, params) =>
    tSecurity(key, locale, params)
  )
}
