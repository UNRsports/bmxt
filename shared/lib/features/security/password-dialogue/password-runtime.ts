/**
 * EN: Wires the `password` dialogues to the vault host I/O and the i18n table (todo §37 / §38.K-3).
 * JA: `password` の対話を金庫のホスト入出力と i18n 表につなぐ（todo §37 / §38.K-3）。
 */

import { isBmxtCoreReady, wasmPasswordDialogueAccepts } from "../../bmxt-core/wasm-host.ts"
import type { DialogueFlow } from "../../prompt-dialogue/dialogue-types.ts"
import { isSecurityMessageKey, tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { rememberInvitePeer } from "../../sync/device/invite-peer.ts"
import { runPasswordDialogueStep } from "../vault/vault-io.ts"
import { createPasswordDialogue, type PasswordDialogueHost } from "./password-dialogue.ts"

function passwordHost(locale: UiLocale): PasswordDialogueHost {
  return {
    text: (key, params) => (isSecurityMessageKey(key) ? tSecurity(key, locale, params) : key),
    step: (stateJson, eventJson, secrets) =>
      runPasswordDialogueStep(stateJson, eventJson, secrets, { onJoinedPeer: rememberInvitePeer })
  }
}

/**
 * EN: Build the dialogue for a `password_op` UiAction; null when Rust refuses the op / minutes or
 *     the WASM core is not loaded yet.
 * JA: `password_op` の UiAction から対話を作る。Rust が op · 分を断るか、WASM が未読み込みなら null。
 */
export function passwordDialogueForOp(op: string, minutesRaw: string, locale: UiLocale): DialogueFlow | null {
  if (!isBmxtCoreReady() || !wasmPasswordDialogueAccepts(op, minutesRaw)) {
    return null
  }
  return createPasswordDialogue(op, minutesRaw, passwordHost(locale))
}
