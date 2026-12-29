import type { TransferScope } from "../file-transfer/transfer-scope.ts"
import { transferFailureReason } from "../file-transfer/transfer-failure.ts"
/**
 * EN: One-shot setting operations (export / import / FSA / bg / reset) for UiAction host.
 * JA: UiAction ホスト向け setting ワンショット操作（export / import / FSA / bg / reset）。
 */

import { importBackgroundImageFromFilePicker } from "./bg-image-import.ts"
import { bgImportErrorLine } from "./i18n/resolvers.ts"
import { tError } from "./i18n/ns/error.ts"
import { tSetting } from "./i18n/ns/setting.ts"
import { storageFsaUnavailableLine } from "./fsa-unavailable-message.ts"
import type { UiLocale } from "./locale.ts"
import {
  activateExternalUiSettingsStorage,
  activateInternalUiSettingsStorage,
  isFileSystemAccessAvailable,
  pickUiSettingsDirectory,
  reloadUiSettingsFromExternalDirectory,
  repickUiSettingsDirectory
} from "./settings-external-storage.ts"
import { exportUiSettingsZip, importUiSettingsZipFromFilePicker } from "./settings-export.ts"
import {
  applySettingDraftPatchToSettings,
  settingPickerGoToView,
  type SettingDraftPatch,
  type SettingListPickerState
} from "./setting-list-picker-state.ts"
import { commitUiSettings } from "./setting-cui-apply.ts"
import { type UiSettings, normalizeUiSettings, loadUiSettingsInternalCache } from "./settings.ts"
import { loadUiSettingsStorageConfig } from "./settings-storage-config.ts"
import {
  activateBridgeUiSettingsStorage,
  probeStorageBridgeCli,
  reloadUiSettingsFromBridge
} from "./settings-bridge-storage.ts"
import { UI_SETTINGS_PRE_SETUP_BACKUP_KEY } from "../extension-storage/keys.ts"
import { parsePreSetupBackup } from "../cli-setup/pre-setup-backup.ts"
import { loadSnapshotStorageConfig, saveSnapshotStorageConfig } from "../snapshot/snapshot-storage-config.ts"
import { migrateSnapshotsToExternalBundleWithLog } from "../snapshot/snapshot-external-migration.ts"
import { migrateSnapshotsToVaultWithLog } from "../snapshot/snapshot-vault-migration.ts"
import { migrateSnapshotsInternalToBridge } from "../snapshot/snapshot-storage.ts"
import { reloadSnapshotsFromResolvedDestination } from "../snapshot/snapshot-storage.ts"
import { resolveSnapshotDestination } from "../snapshot/snapshot-destination.ts"
import { expandDispatchMsgs } from "../bmxt-core/expand-msgs.ts"
import {
  activateBundledSnapshotStorage,
  activateSnapshotVaultStorage,
  pickSnapshotVaultDirectory,
  repickSnapshotVaultDirectory
} from "../snapshot/snapshot-vault-persistence.ts"
import { formatSnapshotVaultDisplayName } from "../snapshot/snapshot-vault-layout.ts"
import {
  loadUiSettingsDirectoryHandle,
  saveUiSettingsDirectoryHandle
} from "./settings-handle-db.ts"
import type { SnapshotStorageDestination } from "../snapshot/snapshot-storage-mode.ts"
import type { UiSettingsStorageMode } from "./settings-storage-mode.ts"

export type SettingCuiOpResult = {
  lines: string[]
  nextDraft?: SettingListPickerState
  settings?: UiSettings
}

function mirrorAfterCommit(
  current: SettingListPickerState | null,
  settings: UiSettings
): SettingListPickerState | undefined {
  if (current === null) {
    return undefined
  }
  return settingPickerGoToView("main", { ...current, draft: settings })
}

const APPEARANCE_RESET_PATCH: SettingDraftPatch = {
  editPicker: false,
  imeCandidateHelp: true,
  promptFire: false,
  searchLegendMode: "text",
  // EN: Appearance reset does not flip Family sync master / auto-reconnect gates.
  appearance: {
    fg: null,
    bgColor: null,
    fontSize: null,
    fontFamily: null,
    bgImageDataUrl: null,
    searchHitHighlightBg: null,
    searchJumpHighlightBg: null,
    syncLinkBg: null,
    syncLinkFg: null
  },
  picker: {
    fg: null,
    bgColor: null,
    fontSize: null,
    fontFamily: null,
    bgImageDataUrl: null
  }
}

export async function runSettingExportCui(
  settings: UiSettings,
  locale: UiLocale
): Promise<SettingCuiOpResult> {
  try {
    const { filename } = await exportUiSettingsZip(settings)
    return {
      lines: [tSetting("setting.export.done", locale, { filename })]
    }
  } catch (e) {
    return {
      lines: [
        tError("error.generic", locale, {
          message: e instanceof Error ? e.message : String(e)
        })
      ]
    }
  }
}

export async function runSettingImportCui(
  current: SettingListPickerState | null,
  replaceUiSettingsState: (settings: UiSettings) => void,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  const result = await importUiSettingsZipFromFilePicker()
  if (result.ok === false) {
    if ("cancelled" in result && result.cancelled) {
      return { lines: [tSetting("setting.import.cancelled", locale)] }
    }
    return {
      lines: [
        tSetting("setting.import.failed", locale, {
          message: "error" in result ? result.error : tError("error.unknown", locale)
        })
      ]
    }
  }
  const { settings, externalWriteFailed } = await commitUiSettings(
    result.settings,
    replaceUiSettingsState,
    scope
  )
  const lines = [tSetting("setting.import.done", locale)]
  if (externalWriteFailed) {
    lines.push(tSetting("setting.storage.externalWriteFailed", locale))
  }
  return {
    lines,
    settings,
    nextDraft: mirrorAfterCommit(current, settings)
  }
}

export async function runSettingBgImportCui(
  current: SettingListPickerState | null,
  committed: UiSettings,
  layer: string,
  replaceUiSettingsState: (settings: UiSettings) => void,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  const result = await importBackgroundImageFromFilePicker()
  if (result.ok === false) {
    if (result.cancelled) {
      return { lines: [tSetting("setting.bgImport.cancelled", locale)] }
    }
    return { lines: [bgImportErrorLine(locale, result)] }
  }
  const usePicker = layer.trim().toLowerCase() === "picker"
  const patch: SettingDraftPatch = usePicker
    ? { picker: { bgImageDataUrl: result.dataUrl } }
    : { appearance: { bgImageDataUrl: result.dataUrl } }
  const base = current !== null ? current.draft : committed
  const nextSettings = applySettingDraftPatchToSettings(base, patch)
  const { settings, externalWriteFailed } = await commitUiSettings(
    nextSettings,
    replaceUiSettingsState,
    scope
  )
  const lines = [
    tSetting("setting.bgImage.imported", locale, {
      mimeType: result.mimeType,
      byteLength: String(result.byteLength)
    })
  ]
  if (externalWriteFailed) {
    lines.push(tSetting("setting.storage.externalWriteFailed", locale))
  }
  return {
    lines,
    settings,
    nextDraft: mirrorAfterCommit(current, settings)
  }
}

export async function runSettingResetDefaultCui(
  current: SettingListPickerState | null,
  committed: UiSettings,
  replaceUiSettingsState: (settings: UiSettings) => void,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  const base = current !== null ? current.draft : committed
  const nextSettings = applySettingDraftPatchToSettings(base, APPEARANCE_RESET_PATCH)
  const { settings, externalWriteFailed } = await commitUiSettings(
    nextSettings,
    replaceUiSettingsState,
    scope
  )
  const lines = [tSetting("setting.appearance.reset", locale)]
  if (externalWriteFailed) {
    lines.push(tSetting("setting.storage.externalWriteFailed", locale))
  }
  return {
    lines,
    settings,
    nextDraft: mirrorAfterCommit(current, settings)
  }
}

/**
 * EN: Restore the UI settings saved before the last `bmxt setup` push, then drop the backup.
 * JA: 直近の `bmxt setup` 送信前に退避した UI 設定を復元し、退避を削除する。
 */
export async function runSettingRestoreSetupCui(
  current: SettingListPickerState | null,
  replaceUiSettingsState: (settings: UiSettings) => void,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  const stored = await chrome.storage.local.get(UI_SETTINGS_PRE_SETUP_BACKUP_KEY)
  const raw: unknown = stored[UI_SETTINGS_PRE_SETUP_BACKUP_KEY]
  if (raw === undefined) {
    return { lines: [tSetting("setting.restoreSetup.none", locale)] }
  }
  const backup = parsePreSetupBackup(raw)
  if (backup === null) {
    return { lines: [tSetting("setting.restoreSetup.invalid", locale)] }
  }
  const restored = normalizeUiSettings(backup.settings)
  const { settings, externalWriteFailed } = await commitUiSettings(restored, replaceUiSettingsState, scope)
  await chrome.storage.local.remove(UI_SETTINGS_PRE_SETUP_BACKUP_KEY)
  const lines = [tSetting("setting.restoreSetup.done", locale, { savedAt: backup.savedAt })]
  if (externalWriteFailed) {
    lines.push(tSetting("setting.storage.externalWriteFailed", locale))
  }
  const storageConfig = await loadUiSettingsStorageConfig()
  if (backup.storageMode === "external" && storageConfig.mode === "internal") {
    lines.push(tSetting("setting.restoreSetup.externalHint", locale))
  }
  return {
    lines,
    settings,
    nextDraft: mirrorAfterCommit(current, settings)
  }
}

export async function runSettingStorageCui(
  current: SettingListPickerState | null,
  mode: UiSettingsStorageMode,
  replaceUiSettingsState: (settings: UiSettings) => void,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  if (mode === "internal") {
    await activateInternalUiSettingsStorage()
    return {
      lines: [tSetting("setting.storage.internalActivated", locale)],
      nextDraft: current !== null ? settingPickerGoToView("main", current) : undefined
    }
  }
  if (mode === "bridge") {
    const probed = await probeStorageBridgeCli()
    if (probed.ok === false) {
      return { lines: [tSetting("setting.storage.bridgeUnavailable", locale, { message: transferFailureReason(probed.message, locale) })] }
    }
    await activateBridgeUiSettingsStorage()
    const settings = await loadUiSettingsInternalCache()
    const { externalWriteFailed } = await commitUiSettings(settings, replaceUiSettingsState, scope)
    const snapshotConfig = await loadSnapshotStorageConfig()
    const settingsConfig = await loadUiSettingsStorageConfig()
    const migrateLines =
      resolveSnapshotDestination(snapshotConfig, settingsConfig) === "bridge"
        ? await migrateSnapshotsToBridgeWithLog(locale, scope)
        : []
    const lines = [tSetting("setting.storage.bridgeActivated", locale), ...migrateLines]
    if (externalWriteFailed) {
      lines.push(tSetting("setting.storage.externalWriteFailed", locale))
    }
    return {
      lines,
      settings,
      nextDraft: mirrorAfterCommit(current, settings)
    }
  }
  if (!isFileSystemAccessAvailable()) {
    return { lines: [storageFsaUnavailableLine(locale)] }
  }
  const picked = await pickUiSettingsDirectory()
  if (!picked.ok) {
    if ("cancelled" in picked && picked.cancelled) {
      return { lines: [tSetting("setting.storage.pickCancelled", locale)] }
    }
    return {
      lines: [
        tSetting("setting.storage.pickFailed", locale, {
          message: "message" in picked ? picked.message : tError("error.unknown", locale)
        })
      ]
    }
  }
  await activateExternalUiSettingsStorage(picked.handle, picked.directoryName)
  const settings = await loadUiSettingsInternalCache()
  const { externalWriteFailed } = await commitUiSettings(settings, replaceUiSettingsState, scope)
  const snapshotConfig = await loadSnapshotStorageConfig()
  const settingsConfig = await loadUiSettingsStorageConfig()
  const migrateLines =
    resolveSnapshotDestination(snapshotConfig, settingsConfig) === "external"
      ? await migrateSnapshotsToExternalBundleWithLog(picked.handle, locale)
      : []
  const lines = [
    tSetting("setting.storage.externalActivated", locale, {
      directory: picked.directoryName
    }),
    ...migrateLines
  ]
  if (externalWriteFailed) {
    lines.push(tSetting("setting.storage.externalWriteFailed", locale))
  }
  return {
    lines,
    settings,
    nextDraft: mirrorAfterCommit(current, settings)
  }
}

async function migrateSnapshotsToBridgeWithLog(locale: UiLocale, scope?: TransferScope): Promise<string[]> {
  const result = await migrateSnapshotsInternalToBridge(scope)
  if (result.ok === false) {
    return expandDispatchMsgs(
      [{ key: "cmd.snapshot.migrate.failed", params: { message: transferFailureReason(result.error, locale) } }],
      locale
    )
  }
  if (result.migrated > 0) {
    return expandDispatchMsgs(
      [
        {
          key: "cmd.snapshot.migrate.done",
          params: { count: String(result.migrated) }
        }
      ],
      locale
    )
  }
  return []
}

export async function runSettingPickDirCui(locale: UiLocale): Promise<SettingCuiOpResult> {
  if (!isFileSystemAccessAvailable()) {
    return { lines: [storageFsaUnavailableLine(locale)] }
  }
  const picked = await repickUiSettingsDirectory()
  if (!picked.ok) {
    if ("cancelled" in picked && picked.cancelled) {
      return { lines: [tSetting("setting.storage.pickCancelled", locale)] }
    }
    return {
      lines: [
        tSetting("setting.storage.pickFailed", locale, {
          message: "message" in picked ? picked.message : tError("error.unknown", locale)
        })
      ]
    }
  }
  return {
    lines: [
      tSetting("setting.storage.directoryUpdated", locale, {
        directory: picked.directoryName
      })
    ]
  }
}

export async function runSettingReloadCui(
  current: SettingListPickerState | null,
  replaceUiSettingsState: (settings: UiSettings) => void,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  const settingsConfig = await loadUiSettingsStorageConfig()
  const snapshotConfig = await loadSnapshotStorageConfig()
  const snapshotDest = resolveSnapshotDestination(snapshotConfig, settingsConfig)
  const lines: string[] = []
  let settings: UiSettings | undefined
  let externalWriteFailed = false

  if (settingsConfig.mode === "external") {
    const reloaded = await reloadUiSettingsFromExternalDirectory()
    if (reloaded.ok === false) {
      return {
        lines: [
          tSetting("setting.storage.reloadFailed", locale, {
            message: reloaded.message
          })
        ]
      }
    }
    const committed = await commitUiSettings(reloaded.settings, replaceUiSettingsState, scope)
    settings = committed.settings
    externalWriteFailed = committed.externalWriteFailed
    lines.push(tSetting("setting.storage.reloadCommitted", locale))
  } else if (settingsConfig.mode === "bridge") {
    const reloaded = await reloadUiSettingsFromBridge(scope)
    if (reloaded.ok === false) {
      return {
        lines: [
          tSetting("setting.storage.reloadFailed", locale, {
            message: transferFailureReason(reloaded.message, locale)
          })
        ]
      }
    }
    const committed = await commitUiSettings(reloaded.settings, replaceUiSettingsState, scope)
    settings = committed.settings
    externalWriteFailed = committed.externalWriteFailed
    lines.push(tSetting("setting.storage.reloadCommitted", locale))
  }

  if (snapshotDest !== "internal") {
    const snap = await reloadSnapshotsFromResolvedDestination(scope)
    if (snap.ok === false) {
      lines.push(
        tSetting("setting.storage.snapshotReloadFailed", locale, { message: transferFailureReason(snap.message, locale) })
      )
    } else {
      lines.push(
        tSetting("setting.storage.snapshotReloadCommitted", locale, {
          count: String(snap.count)
        })
      )
    }
  }

  if (lines.length === 0) {
    return { lines: [tSetting("setting.storage.reloadNoDisk", locale)] }
  }
  if (externalWriteFailed) {
    lines.push(tSetting("setting.storage.externalWriteFailed", locale))
  }
  return {
    lines,
    settings,
    nextDraft: settings !== undefined ? mirrorAfterCommit(current, settings) : current !== null ? settingPickerGoToView("main", current) : undefined
  }
}

export async function runSettingSnapshotStorageCui(
  current: SettingListPickerState | null,
  mode: SnapshotStorageDestination,
  locale: UiLocale,
  scope?: TransferScope
): Promise<SettingCuiOpResult> {
  if (mode === "bundled") {
    await activateBundledSnapshotStorage()
    return {
      lines: [tSetting("setting.snapshotStorage.bundledActivated", locale)],
      nextDraft: current !== null ? settingPickerGoToView("main", current) : undefined
    }
  }
  if (mode === "internal") {
    await saveSnapshotStorageConfig({ destination: "internal", vaultDirectoryName: null })
    return {
      lines: [tSetting("setting.snapshotStorage.internalActivated", locale)],
      nextDraft: current !== null ? settingPickerGoToView("main", current) : undefined
    }
  }
  if (mode === "bridge") {
    const probed = await probeStorageBridgeCli()
    if (probed.ok === false) {
      return { lines: [tSetting("setting.storage.bridgeUnavailable", locale, { message: transferFailureReason(probed.message, locale) })] }
    }
    await saveSnapshotStorageConfig({ destination: "bridge", vaultDirectoryName: null })
    const migrateLines = await migrateSnapshotsToBridgeWithLog(locale, scope)
    return {
      lines: [tSetting("setting.snapshotStorage.bridgeActivated", locale), ...migrateLines],
      nextDraft: current !== null ? settingPickerGoToView("main", current) : undefined
    }
  }
  if (mode === "external") {
    if (!isFileSystemAccessAvailable()) {
      return { lines: [storageFsaUnavailableLine(locale)] }
    }
    let handle = await loadUiSettingsDirectoryHandle()
    if (handle === null) {
      const picked = await pickUiSettingsDirectory()
      if (!picked.ok) {
        if ("cancelled" in picked && picked.cancelled) {
          return { lines: [tSetting("setting.storage.pickCancelled", locale)] }
        }
        return {
          lines: [
            tSetting("setting.storage.pickFailed", locale, {
              message: "message" in picked ? picked.message : tError("error.unknown", locale)
            })
          ]
        }
      }
      handle = picked.handle
      await saveUiSettingsDirectoryHandle(picked.handle)
    }
    await saveSnapshotStorageConfig({ destination: "external", vaultDirectoryName: null })
    const migrateLines = await migrateSnapshotsToExternalBundleWithLog(handle, locale)
    return {
      lines: [tSetting("setting.snapshotStorage.externalActivated", locale), ...migrateLines],
      nextDraft: current !== null ? settingPickerGoToView("main", current) : undefined
    }
  }
  if (!isFileSystemAccessAvailable()) {
    return { lines: [storageFsaUnavailableLine(locale)] }
  }
  const picked = await pickSnapshotVaultDirectory()
  if (!picked.ok) {
    if ("cancelled" in picked && picked.cancelled) {
      return { lines: [tSetting("setting.storage.pickCancelled", locale)] }
    }
    return {
      lines: [
        tSetting("setting.storage.pickFailed", locale, {
          message: "message" in picked ? picked.message : tError("error.unknown", locale)
        })
      ]
    }
  }
  await activateSnapshotVaultStorage(picked.handle, picked.directoryName)
  const migrateLines = await migrateSnapshotsToVaultWithLog(picked.handle, locale)
  return {
    lines: [
      tSetting("setting.snapshotStorage.vaultActivated", locale, {
        directory: formatSnapshotVaultDisplayName(picked.directoryName)
      }),
      ...migrateLines
    ],
    nextDraft: current !== null ? settingPickerGoToView("main", current) : undefined
  }
}

export async function runSettingSnapshotPickDirCui(
  locale: UiLocale
): Promise<SettingCuiOpResult> {
  if (!isFileSystemAccessAvailable()) {
    return { lines: [storageFsaUnavailableLine(locale)] }
  }
  const picked = await repickSnapshotVaultDirectory()
  if (!picked.ok) {
    if ("cancelled" in picked && picked.cancelled) {
      return { lines: [tSetting("setting.storage.pickCancelled", locale)] }
    }
    return {
      lines: [
        tSetting("setting.storage.pickFailed", locale, {
          message: "message" in picked ? picked.message : tError("error.unknown", locale)
        })
      ]
    }
  }
  return {
    lines: [
      tSetting("setting.snapshotStorage.vaultDirectoryUpdated", locale, {
        directory: formatSnapshotVaultDisplayName(picked.directoryName)
      })
    ]
  }
}
