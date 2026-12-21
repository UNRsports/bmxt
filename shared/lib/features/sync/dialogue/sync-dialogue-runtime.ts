/**
 * EN: Wires the `sync -setup` / `sync -connect` dialogues to the Rust step (WASM), the real sync
 *     service, vault storage, clipboard and ticket files (todo §37 / §38.K-4).
 * JA: `sync -setup` / `sync -connect` の対話を Rust の手（WASM）· 実際の同期サービス · 金庫の保存値 ·
 *     クリップボード · チケットファイルにつなぐ（todo §37 / §38.K-4）。
 */

import { wasmSyncDialogueStep } from "../../bmxt-core/wasm-host.ts"
import type { DialogueFlow } from "../../prompt-dialogue/dialogue-types.ts"
import { pickTextFile } from "../../prompt-dialogue/pick-text-file.ts"
import { passwordDialogueForOp } from "../../security/password-dialogue/password-runtime.ts"
import { readVaultStorage } from "../../security/vault/vault-io.ts"
import { isCmdMessageKey, tCmd } from "../../setting/i18n/ns/cmd"
import { isSecurityMessageKey, tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { expandSyncLogLines } from "../facade/expand-sync-log.ts"
import { loadSyncPickerSummary } from "../facade/sync-picker-summary.ts"
import { getSyncService } from "../facade/sync-service.ts"
import { copySyncHandshakeCode } from "../handshake/clipboard/sync-handshake-actions.ts"
import {
  clearSyncConnectPending,
  getSyncConnectPending
} from "../handshake/common/sync-connect-pending.ts"
import { downloadFamilyInviteFile } from "../handshake/file/invite-file.ts"
import { downloadRtcHandshakeFile } from "../handshake/file/rtc-handshake-file.ts"
import { waitForSyncLinkConnected } from "../link/sync-link-bridge.ts"
import { setSyncDialogueActive } from "./sync-dialogue-active.ts"
import {
  createSyncDialogue,
  type SyncDialogueMode,
  type SyncDialogueServices,
  type SyncDialogueText,
  type SyncOutboundFileKind,
  type SyncSaveResult
} from "./sync-dialogue.ts"

function saveOutboundFile(kind: SyncOutboundFileKind): SyncSaveResult {
  const pending = getSyncConnectPending()
  if (pending === null || pending.outboundCode === null) {
    return { savedName: null }
  }
  if (kind === "invite") {
    if (pending.kind !== "invite") {
      return { savedName: null }
    }
    return { savedName: downloadFamilyInviteFile({ code: pending.outboundCode }) }
  }
  if (pending.kind !== "handshake") {
    return { savedName: null }
  }
  return { savedName: downloadRtcHandshakeFile({ role: kind, code: pending.outboundCode }) }
}

function syncServices(locale: UiLocale): SyncDialogueServices {
  const expand = (lines: string[]): string[] => expandSyncLogLines(lines, locale)
  return {
    step: async (stateJson, eventJson) => {
      const storage = await readVaultStorage()
      return wasmSyncDialogueStep(stateJson, eventJson, JSON.stringify(storage))
    },
    hasFamily: async () => (await loadSyncPickerSummary()).familyId !== null,
    createInvite: async () => {
      const result = await getSyncService().pair("")
      return { ok: result.ok, lines: expand(result.lines) }
    },
    stageInvite: async (code) => {
      const result = await getSyncService().pair(code)
      return { ok: result.ok, lines: expand(result.lines), pendingPassword: result.pendingPassword === true }
    },
    createOffer: async () => {
      const result = await getSyncService().offer()
      return { ok: result.ok, lines: expand(result.lines) }
    },
    createAnswer: async (offer) => {
      const result = await getSyncService().answer(offer)
      const pending = getSyncConnectPending()
      const peer = pending !== null && pending.peerDeviceId !== "*" ? pending.peerDeviceId : null
      return { ok: result.ok, lines: expand(result.lines), peerDeviceId: peer }
    },
    acceptAnswer: async (answer) => {
      const result = await getSyncService().accept(answer)
      return {
        ok: result.ok,
        lines: expand(result.lines),
        spent: result.lines.includes("sync.rtc.acceptFailed")
      }
    },
    connect: async (deviceId) => {
      const result = await getSyncService().connect(deviceId)
      const session = result.session ?? null
      return {
        ok: result.ok,
        lines: expand(result.lines),
        alreadyConnected: result.alreadyConnected === true,
        session:
          session === null
            ? null
            : {
                role: session.role,
                peerDeviceId: session.peerDeviceId === "*" ? null : session.peerDeviceId,
                peerDisplayName: session.peerDisplayName
              }
      }
    },
    waitConnected: waitForSyncLinkConnected,
    clearPending: clearSyncConnectPending,
    copyOutbound: async () => {
      const result = await copySyncHandshakeCode()
      return { ok: result.ok, lines: expand(result.lines) }
    },
    saveOutboundFile,
    pickTextFile,
    passwordFlow: (op) => passwordDialogueForOp(op, "", locale),
    setActive: setSyncDialogueActive
  }
}

function syncText(locale: UiLocale): SyncDialogueText {
  return (ns, key, params) => {
    if (ns === "cmd" && isCmdMessageKey(key)) {
      return tCmd(key, locale, params)
    }
    if (ns === "security" && isSecurityMessageKey(key)) {
      return tSecurity(key, locale, params)
    }
    return key
  }
}

/**
 * EN: Build the dialogue for `sync -setup` (no device id) or `sync -connect <id>`.
 * JA: `sync -setup`（端末 ID なし）または `sync -connect <id>` の対話を作る。
 */
export function syncDialogueFor(mode: SyncDialogueMode, locale: UiLocale): DialogueFlow {
  return createSyncDialogue(mode, syncServices(locale), syncText(locale))
}
