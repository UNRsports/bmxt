/**
 * EN: Wires the `sync -setup` / `sync -connect` dialogues to the real sync service, vault,
 *     clipboard and ticket files (todo §37).
 * JA: `sync -setup` / `sync -connect` の対話を実際の同期サービス · 金庫 · クリップボード ·
 *     チケットファイルにつなぐ（todo §37）。
 */

import type { DialogueFlow } from "../../prompt-dialogue/dialogue-types.ts"
import { pickTextFile } from "../../prompt-dialogue/pick-text-file.ts"
import { passwordDialogueForOp } from "../../security/password-dialogue/password-runtime.ts"
import { loadVaultStatus } from "../../security/vault/vault-store.ts"
import { tCmd } from "../../setting/i18n/ns/cmd"
import { tSecurity } from "../../setting/i18n/ns/security"
import type { UiLocale } from "../../setting/locale"
import { expandSyncLogLines } from "../facade/expand-sync-log.ts"
import { loadSyncPickerSummary } from "../facade/sync-picker-summary.ts"
import { getSyncService } from "../facade/sync-service.ts"
import { copySyncHandshakeCode } from "../handshake/clipboard/sync-handshake-actions.ts"
import { parseSyncSetupRtcPaste } from "../handshake/clipboard/rtc-paste.ts"
import {
  clearSyncConnectPending,
  getSyncConnectPending
} from "../handshake/common/sync-connect-pending.ts"
import { downloadFamilyInviteFile, parseFamilyInviteFileText } from "../handshake/file/invite-file.ts"
import { downloadRtcHandshakeFile, parseRtcHandshakeFileText } from "../handshake/file/rtc-handshake-file.ts"
import { waitForSyncLinkConnected } from "../link/sync-link-bridge.ts"
import { parseSyncSetupInvitePaste } from "../setup/sync-setup-pending.ts"
import { setSyncDialogueActive } from "./sync-dialogue-active.ts"
import {
  createSyncDialogue,
  type SyncCodeRead,
  type SyncDialogueMode,
  type SyncDialogueServices,
  type SyncOutboundFileKind,
  type SyncRtcFileRead,
  type SyncStepResult
} from "./sync-dialogue.ts"

function saveOutboundFile(kind: SyncOutboundFileKind, locale: UiLocale): SyncStepResult {
  const failed: SyncStepResult = { ok: false, lines: [tCmd("cmd.sync.wizard.saveFileFailed", locale)] }
  const pending = getSyncConnectPending()
  if (pending === null || pending.outboundCode === null) {
    return failed
  }
  let filename: string | null = null
  if (kind === "invite") {
    if (pending.kind !== "invite") {
      return failed
    }
    filename = downloadFamilyInviteFile({ code: pending.outboundCode })
  } else {
    if (pending.kind !== "handshake") {
      return failed
    }
    filename = downloadRtcHandshakeFile({ role: kind, code: pending.outboundCode })
  }
  if (filename === null) {
    return failed
  }
  return { ok: true, lines: [tCmd("cmd.sync.wizard.savedFile", locale, { name: filename })] }
}

function readInvitePaste(raw: string): SyncCodeRead {
  const parsed = parseSyncSetupInvitePaste(raw)
  if (parsed.kind === "value") {
    return { kind: "value", code: parsed.value }
  }
  return parsed
}

function readInviteFile(text: string): SyncCodeRead {
  const parsed = parseFamilyInviteFileText(text)
  if (parsed.ok === false) {
    return parsed.reason === "legacyCode" ? { kind: "legacy" } : { kind: "invalid" }
  }
  return { kind: "value", code: parsed.code }
}

function readRtcPaste(raw: string): SyncCodeRead {
  const parsed = parseSyncSetupRtcPaste(raw)
  if (parsed.kind === "value") {
    return { kind: "value", code: parsed.value }
  }
  return parsed
}

function readRtcFile(text: string, expected: "offer" | "answer"): SyncRtcFileRead {
  const parsed = parseRtcHandshakeFileText(text)
  if (parsed.ok === false) {
    return { kind: "invalid" }
  }
  if (parsed.role !== null && parsed.role !== expected) {
    return { kind: "wrongRole", actual: parsed.role }
  }
  return { kind: "value", code: parsed.code }
}

function syncServices(locale: UiLocale): SyncDialogueServices {
  const expand = (lines: string[]): string[] => expandSyncLogLines(lines, locale)
  return {
    loadVaultStatus,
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
    saveOutboundFile: (kind) => saveOutboundFile(kind, locale),
    pickTextFile,
    readInvitePaste,
    readInviteFile,
    readRtcPaste,
    readRtcFile,
    passwordFlow: (op) => passwordDialogueForOp(op, "", locale),
    setActive: setSyncDialogueActive
  }
}

/**
 * EN: Build the dialogue for `sync -setup` (no device id) or `sync -connect <id>`.
 * JA: `sync -setup`（端末 ID なし）または `sync -connect <id>` の対話を作る。
 */
export function syncDialogueFor(mode: SyncDialogueMode, locale: UiLocale): DialogueFlow {
  return createSyncDialogue(mode, syncServices(locale), {
    cmd: (key, params) => tCmd(key, locale, params),
    security: (key, params) => tSecurity(key, locale, params)
  })
}
