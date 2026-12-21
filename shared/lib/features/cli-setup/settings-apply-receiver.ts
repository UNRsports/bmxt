/**
 * EN: Receiver for `settings_apply` (todo §33.5). Runs where the Family bus lives (prompt window).
 *     Applies only while an unexpired CLI setup session exists and the sender is the device that
 *     granted it; backs up current settings first; the session is single-use.
 * JA: `settings_apply` の受信側（todo §33.5）。Family バスの宿主（プロンプト窓）で動く。
 *     有効な CLI セットアップセッションがあり、送信元がそれを許可した端末の場合のみ適用する。
 *     適用前に現在の設定を退避し、セッションは 1 回で消費する。
 */

import { UI_SETTINGS_PRE_SETUP_BACKUP_KEY } from "../extension-storage/keys"
import { parseSettingsExportJson } from "../setting/settings-export"
import { loadUiSettings, mirrorUiSettingsToInternalCache, normalizeUiSettings } from "../setting/settings"
import {
  activateInternalUiSettingsStorage,
  trySaveUiSettingsToExternal
} from "../setting/settings-external-storage"
import { loadUiSettingsStorageConfig } from "../setting/settings-storage-config"
import type { PreSetupBackup } from "./pre-setup-backup.ts"
import {
  parseSettingsTransferDocument,
  SettingsTransferAssembler,
  type SettingsTransferChunk
} from "./settings-transfer.ts"
import { clearCliSetupSession, loadActiveCliSetupSession } from "./setup-session-store.ts"

export type SettingsApplyOutcome = {
  ok: boolean
  applied: boolean
  detail: string | null
}

const assembler = new SettingsTransferAssembler()

export async function applyRemoteSettingsChunk(
  from: string,
  setupSessionId: string,
  chunk: SettingsTransferChunk
): Promise<SettingsApplyOutcome> {
  const session = await loadActiveCliSetupSession(Date.now())
  if (session === null) {
    assembler.reset()
    return { ok: false, applied: false, detail: "no_setup_session" }
  }
  if (session.setupSessionId !== setupSessionId || session.fromDeviceId !== from) {
    assembler.reset()
    return { ok: false, applied: false, detail: "setup_session_mismatch" }
  }
  const assembled = assembler.push(chunk)
  if (assembled.kind === "error") {
    return { ok: false, applied: false, detail: assembled.detail }
  }
  if (assembled.kind === "partial") {
    return { ok: true, applied: false, detail: null }
  }
  const document = parseSettingsTransferDocument(assembled.text)
  if (document === null) {
    return { ok: false, applied: false, detail: "invalid_document" }
  }
  let next
  try {
    next = await parseSettingsExportJson(document.settingsJson, document.files)
  } catch {
    return { ok: false, applied: false, detail: "invalid_settings" }
  }
  const current = await loadUiSettings()
  const storageConfig = await loadUiSettingsStorageConfig()
  const backup: PreSetupBackup = {
    savedAt: new Date().toISOString(),
    fromDeviceId: from,
    storageMode: storageConfig.mode,
    settings: current
  }
  await chrome.storage.local.set({ [UI_SETTINGS_PRE_SETUP_BACKUP_KEY]: backup })
  const normalized = normalizeUiSettings(next)
  // EN: External bundle first. Writing the internal cache fires a reload that prefers the external
  //     bundle, so a stale bundle would otherwise overwrite the pushed settings.
  // JA: 先に外部バンドルへ書く。内部キャッシュへの書き込みは外部優先の再読込を起こすため、
  //     古いバンドルが残ると送られた設定が上書きされてしまう。
  let switchedToInternal = false
  if (storageConfig.mode === "external") {
    try {
      await trySaveUiSettingsToExternal(normalized)
    } catch {
      await activateInternalUiSettingsStorage()
      switchedToInternal = true
    }
  }
  await mirrorUiSettingsToInternalCache(normalized)
  await clearCliSetupSession()
  return {
    ok: true,
    applied: true,
    detail: switchedToInternal ? "external_write_failed_switched_internal" : null
  }
}
