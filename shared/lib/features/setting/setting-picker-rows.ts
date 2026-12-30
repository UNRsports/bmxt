import {
  DEFAULT_TERMINAL_BG,
  DEFAULT_TERMINAL_FG,
  DEFAULT_TERMINAL_FONT_FAMILY,
  DEFAULT_TERMINAL_FONT_SIZE,
  resolvePickerAppearance,
  resolveSearchHighlightAppearance,
  resolveSyncLinkAppearance,
  resolveTerminalAppearance,
  type UiAppearance
} from "./appearance"
import { MAX_FONT_SIZE_PX, MIN_FONT_SIZE_PX, parseFontSizePx } from "./validate-size"
import { tSetting, type SettingMessageKey } from "./i18n/ns/setting"
import {
  listUiLocaleSettingTokens,
  settingTokenForUiLocale,
  type UiLocale
} from "./locale"
import { DEFAULT_LOG_LEVEL, LOG_LEVEL_TOKENS, type LogLevel } from "./log-level.ts"
import type { SettingListPickerView } from "./setting-list-picker-state"
import { isSettingDetailView, isSettingListSubView } from "./setting-picker-nav"
import {
  DEFAULT_SEARCH_LEGEND_MODE,
  type SearchLegendMode
} from "./search-legend-mode.ts"
import type { UiSettingsStorageConfig } from "./settings-storage-config"
import type { SnapshotStorageConfig } from "../snapshot/snapshot-storage-config"
import { resolveSnapshotDestination } from "../snapshot/snapshot-destination"
import { formatSnapshotVaultDisplayName } from "../snapshot/snapshot-vault-layout"
import type { SyncPickerSummary } from "../sync/facade/sync-picker-summary.ts"

export type SettingPickerRowId =
  | "language"
  | "edit-picker"
  | "edit-picker-on"
  | "edit-picker-off"
  | "ime-candidate-help"
  | "ime-candidate-help-on"
  | "ime-candidate-help-off"
  | "prompt-fire"
  | "prompt-fire-on"
  | "prompt-fire-off"
  | "sync-enabled"
  | "sync-enabled-on"
  | "sync-enabled-off"
  | "sync-auto-reconnect"
  | "sync-auto-reconnect-on"
  | "sync-auto-reconnect-off"
  | "search-legend"
  | "search-legend-text"
  | "search-legend-emoji"
  | "search-legend-text-emoji"
  | "log-level"
  | "log-level-warn"
  | "log-level-info"
  | "log-level-debug"
  | "log-level-trace"
  | "fg"
  | "fg-picker"
  | "bg-color"
  | "bg-color-picker"
  | "search-hit-highlight"
  | "search-jump-highlight"
  | "sync-link-bg"
  | "sync-link-fg"
  | "size"
  | "size-picker"
  | "font"
  | "font-picker"
  | "bg-image"
  | "bg-image-picker"
  | "bg-import"
  | "bg-clear"
  | "reset-default"
  | "storage"
  | "storage-mode-internal"
  | "storage-mode-external"
  | "storage-mode-bridge"
  | "storage-pick-dir"
  | "storage-reload"
  | "snapshot-storage"
  | "snapshot-storage-bundled"
  | "snapshot-storage-vault"
  | "snapshot-storage-internal"
  | "snapshot-storage-external"
  | "snapshot-storage-bridge"
  | "snapshot-vault-pick-dir"
  | "sync"
  | "sync-device-name"
  | "sync-setup-guide"
  | "export"
  | "import"
  | "locale-ja"
  | "locale-en"
  | "reset-yes"
  | "reset-no"

export type SettingPickerRow = {
  id: SettingPickerRowId
  line: string
}

function displayOrDefault(
  value: string | null,
  resolved: string,
  locale: UiLocale
): string {
  if (value === null) {
    return `${tSetting("setting.summary.default", locale)} (${resolved})`
  }
  return value
}

export function listFontSizePickerRows(locale: UiLocale): SettingPickerRow[] {
  const rows: SettingPickerRow[] = []
  for (let px = MIN_FONT_SIZE_PX; px <= MAX_FONT_SIZE_PX; px++) {
    const size = `${px}px`
    rows.push({
      id: "size",
      line: tSetting("setting.picker.fontSizeRow", locale, { size })
    })
  }
  return rows
}

export function fontSizeFromPickerIndex(index: number): string | null {
  const px = MIN_FONT_SIZE_PX + index
  if (px < MIN_FONT_SIZE_PX || px > MAX_FONT_SIZE_PX) {
    return null
  }
  return `${px}px`
}

export function fontSizePickerIndexForValue(fontSize: string): number {
  const normalized = parseFontSizePx(fontSize)
  if (normalized === null) {
    return 0
  }
  const px = Number.parseInt(normalized, 10)
  if (!Number.isFinite(px)) {
    return 0
  }
  const index = px - MIN_FONT_SIZE_PX
  if (index < 0) {
    return 0
  }
  const maxIndex = MAX_FONT_SIZE_PX - MIN_FONT_SIZE_PX
  if (index > maxIndex) {
    return maxIndex
  }
  return index
}

function searchLegendModeStateLabel(mode: SearchLegendMode, locale: UiLocale): string {
  if (mode === "emoji") {
    return tSetting("setting.picker.searchLegendStateEmoji", locale)
  }
  if (mode === "text_emoji") {
    return tSetting("setting.picker.searchLegendStateTextEmoji", locale)
  }
  return tSetting("setting.picker.searchLegendStateText", locale)
}

/** EN: Highlight index when entering a choice sub-list (current draft value). */
export function settingPickerInitialHi(
  view: SettingListPickerView,
  locale: UiLocale,
  appearance: UiAppearance,
  storageConfig?: UiSettingsStorageConfig,
  snapshotStorageConfig?: SnapshotStorageConfig,
  imeCandidateHelp = true,
  promptFire = false,
  syncEnabled = true,
  syncAutoReconnect = true,
  searchLegendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE,
  _syncSummary?: SyncPickerSummary,
  fsaAvailable = true,
  logLevel: LogLevel = DEFAULT_LOG_LEVEL
): number {
  if (view === "language") {
    return locale === "en" ? 1 : 0
  }
  if (view === "editPicker") {
    return appearance.editPicker ? 0 : 1
  }
  if (view === "imeCandidateHelp") {
    return imeCandidateHelp ? 0 : 1
  }
  if (view === "promptFire") {
    return promptFire ? 0 : 1
  }
  if (view === "syncEnabled") {
    return syncEnabled ? 0 : 1
  }
  if (view === "syncAutoReconnect") {
    return syncAutoReconnect ? 0 : 1
  }
  if (view === "searchLegend") {
    if (searchLegendMode === "emoji") {
      return 1
    }
    if (searchLegendMode === "text_emoji") {
      return 2
    }
    return 0
  }
  if (view === "logLevel") {
    return Math.max(0, LOG_LEVEL_TOKENS.indexOf(logLevel))
  }
  if (view === "storageMode") {
    if (storageConfig?.mode === "external" && fsaAvailable) {
      return 1
    }
    if (storageConfig?.mode === "bridge") {
      return fsaAvailable ? 2 : 1
    }
    return 0
  }
  if (view === "snapshotStorageMode") {
    const dest = snapshotStorageConfig?.destination ?? "bundled"
    if (fsaAvailable) {
      if (dest === "vault") {
        return 1
      }
      if (dest === "internal") {
        return 2
      }
      if (dest === "external") {
        return 3
      }
      if (dest === "bridge") {
        return 4
      }
      return 0
    }
    if (dest === "internal") {
      return 1
    }
    if (dest === "bridge") {
      return 2
    }
    return 0
  }
  const resolvedGlobal = resolveTerminalAppearance(appearance)
  const resolvedPicker = resolvePickerAppearance(appearance)
  if (view === "fontSize") {
    const size = appearance.fontSize ?? resolvedGlobal.fontSize
    return fontSizePickerIndexForValue(size)
  }
  if (view === "pickerFontSize") {
    const size = appearance.picker.fontSize ?? resolvedPicker.fontSize
    return fontSizePickerIndexForValue(size)
  }
  if (view === "bgImage") {
    return appearance.bgImageDataUrl ? 1 : 0
  }
  if (view === "pickerBgImage") {
    return appearance.picker.bgImageDataUrl ? 1 : 0
  }
  if (view === "resetConfirm") {
    return 1
  }
  return 0
}

function buildGlobalDetailRows(
  view: "fg" | "bgColor" | "font",
  locale: UiLocale,
  appearance: UiAppearance
): SettingPickerRow[] {
  const resolved = resolveTerminalAppearance(appearance)
  if (view === "fg") {
    return [
      {
        id: "fg",
        line: tSetting("setting.picker.detail.fg", locale, {
          value: displayOrDefault(appearance.fg, resolved.fg, locale)
        })
      }
    ]
  }
  if (view === "bgColor") {
    return [
      {
        id: "bg-color",
        line: tSetting("setting.picker.detail.bgColor", locale, {
          value: displayOrDefault(appearance.bgColor, resolved.bgColor, locale)
        })
      }
    ]
  }
  return [
    {
      id: "font",
      line: tSetting("setting.picker.detail.font", locale, {
        value: displayOrDefault(appearance.fontFamily, resolved.fontFamily, locale)
      })
    }
  ]
}

function buildSearchHighlightDetailRows(
  view: "searchHitHighlight" | "searchJumpHighlight",
  locale: UiLocale,
  appearance: UiAppearance
): SettingPickerRow[] {
  const resolved = resolveSearchHighlightAppearance(appearance)
  if (view === "searchHitHighlight") {
    return [
      {
        id: "search-hit-highlight",
        line: tSetting("setting.picker.detail.searchHitHighlight", locale, {
          value: displayOrDefault(appearance.searchHitHighlightBg, resolved.hitBg, locale)
        })
      }
    ]
  }
  return [
    {
      id: "search-jump-highlight",
      line: tSetting("setting.picker.detail.searchJumpHighlight", locale, {
        value: displayOrDefault(appearance.searchJumpHighlightBg, resolved.jumpBg, locale)
      })
    }
  ]
}

function buildSyncLinkDetailRows(
  view: "syncLinkBg" | "syncLinkFg",
  locale: UiLocale,
  appearance: UiAppearance
): SettingPickerRow[] {
  const resolved = resolveSyncLinkAppearance(appearance)
  if (view === "syncLinkBg") {
    return [
      {
        id: "sync-link-bg",
        line: tSetting("setting.picker.detail.syncLinkBg", locale, {
          value: displayOrDefault(appearance.syncLinkBg, resolved.bg, locale)
        })
      }
    ]
  }
  return [
    {
      id: "sync-link-fg",
      line: tSetting("setting.picker.detail.syncLinkFg", locale, {
        value: displayOrDefault(appearance.syncLinkFg, resolved.fg, locale)
      })
    }
  ]
}

function buildPickerDetailRows(
  view: "fgPicker" | "bgColorPicker" | "fontPicker",
  locale: UiLocale,
  appearance: UiAppearance
): SettingPickerRow[] {
  const resolved = resolvePickerAppearance(appearance)
  const layer = appearance.picker
  if (view === "fgPicker") {
    return [
      {
        id: "fg-picker",
        line: tSetting("setting.picker.detail.fgPicker", locale, {
          value: displayOrDefault(layer.fg, resolved.fg, locale)
        })
      }
    ]
  }
  if (view === "bgColorPicker") {
    return [
      {
        id: "bg-color-picker",
        line: tSetting("setting.picker.detail.bgColorPicker", locale, {
          value: displayOrDefault(layer.bgColor, resolved.bgColor, locale)
        })
      }
    ]
  }
  return [
    {
      id: "font-picker",
      line: tSetting("setting.picker.detail.fontPicker", locale, {
        value: displayOrDefault(layer.fontFamily, resolved.fontFamily, locale)
      })
    }
  ]
}

function storageModeSummaryLabel(
  storageConfig: UiSettingsStorageConfig | undefined,
  locale: UiLocale
): string {
  if (storageConfig?.mode === "external") {
    const dir = storageConfig.directoryName
    if (dir) {
      return tSetting("setting.picker.storageModeExternalNamed", locale, { directory: dir })
    }
    return tSetting("setting.picker.storageModeExternal", locale)
  }
  if (storageConfig?.mode === "bridge") {
    return tSetting("setting.picker.storageModeBridge", locale)
  }
  return tSetting("setting.picker.storageModeInternal", locale)
}

function snapshotStorageSummaryLabel(
  snapshotStorageConfig: SnapshotStorageConfig | undefined,
  locale: UiLocale
): string {
  if (snapshotStorageConfig?.destination === "vault") {
    const dir = snapshotStorageConfig.vaultDirectoryName
    if (dir) {
      return tSetting("setting.picker.snapshotStorageVaultNamed", locale, {
        directory: formatSnapshotVaultDisplayName(dir)
      })
    }
    return tSetting("setting.picker.snapshotStorageVault", locale)
  }
  if (snapshotStorageConfig?.destination === "internal") {
    return tSetting("setting.picker.snapshotStorageInternal", locale)
  }
  if (snapshotStorageConfig?.destination === "external") {
    return tSetting("setting.picker.snapshotStorageExternal", locale)
  }
  if (snapshotStorageConfig?.destination === "bridge") {
    return tSetting("setting.picker.snapshotStorageBridge", locale)
  }
  return tSetting("setting.picker.snapshotStorageBundled", locale)
}

function syncSummaryLabel(syncSummary: SyncPickerSummary | undefined, locale: UiLocale): string {
  if (!syncSummary || syncSummary.deviceId.length === 0) {
    return tSetting("setting.picker.syncStateLoading", locale)
  }
  return tSetting("setting.picker.syncSummaryRtc", locale, {
    name: syncSummary.displayName,
    connections: String(syncSummary.connectionCount)
  })
}

export function buildSettingPickerRows(
  view: SettingListPickerView,
  locale: UiLocale,
  appearance: UiAppearance,
  storageConfig?: UiSettingsStorageConfig,
  snapshotStorageConfig?: SnapshotStorageConfig,
  imeCandidateHelp = true,
  promptFire = false,
  syncEnabled = true,
  syncAutoReconnect = true,
  searchLegendMode: SearchLegendMode = DEFAULT_SEARCH_LEGEND_MODE,
  syncSummary?: SyncPickerSummary,
  fsaAvailable = true,
  logLevel: LogLevel = DEFAULT_LOG_LEVEL
): SettingPickerRow[] {
  const resolvedGlobal = resolveTerminalAppearance(appearance)
  const resolvedPicker = resolvePickerAppearance(appearance)
  const resolvedSearchHl = resolveSearchHighlightAppearance(appearance)
  const resolvedSyncLink = resolveSyncLinkAppearance(appearance)

  if (view === "language") {
    return listUiLocaleSettingTokens().map((token) => ({
      id: token === "--japanese" ? "locale-ja" : "locale-en",
      line: tSetting("setting.picker.languageRow", locale, { token })
    }))
  }

  if (view === "editPicker") {
    return [
      { id: "edit-picker-on", line: tSetting("setting.picker.editPickerOn", locale) },
      { id: "edit-picker-off", line: tSetting("setting.picker.editPickerOff", locale) }
    ]
  }

  if (view === "imeCandidateHelp") {
    return [
      {
        id: "ime-candidate-help-on",
        line: tSetting("setting.picker.imeCandidateHelpOn", locale)
      },
      {
        id: "ime-candidate-help-off",
        line: tSetting("setting.picker.imeCandidateHelpOff", locale)
      }
    ]
  }

  if (view === "promptFire") {
    return [
      {
        id: "prompt-fire-on",
        line: tSetting("setting.picker.promptFireOn", locale)
      },
      {
        id: "prompt-fire-off",
        line: tSetting("setting.picker.promptFireOff", locale)
      }
    ]
  }

  if (view === "syncEnabled") {
    return [
      {
        id: "sync-enabled-on",
        line: tSetting("setting.picker.syncEnabledOn", locale)
      },
      {
        id: "sync-enabled-off",
        line: tSetting("setting.picker.syncEnabledOff", locale)
      }
    ]
  }

  if (view === "syncAutoReconnect") {
    return [
      {
        id: "sync-auto-reconnect-on",
        line: tSetting("setting.picker.syncAutoReconnectOn", locale)
      },
      {
        id: "sync-auto-reconnect-off",
        line: tSetting("setting.picker.syncAutoReconnectOff", locale)
      }
    ]
  }

  if (view === "searchLegend") {
    return [
      {
        id: "search-legend-text",
        line: tSetting("setting.picker.searchLegendText", locale)
      },
      {
        id: "search-legend-emoji",
        line: tSetting("setting.picker.searchLegendEmoji", locale)
      },
      {
        id: "search-legend-text-emoji",
        line: tSetting("setting.picker.searchLegendTextEmoji", locale)
      }
    ]
  }

  if (view === "logLevel") {
    return [
      {
        id: "log-level-warn",
        line: tSetting("setting.picker.logLevelWarn", locale)
      },
      {
        id: "log-level-info",
        line: tSetting("setting.picker.logLevelInfo", locale)
      },
      {
        id: "log-level-debug",
        line: tSetting("setting.picker.logLevelDebug", locale)
      },
      {
        id: "log-level-trace",
        line: tSetting("setting.picker.logLevelTrace", locale)
      }
    ]
  }

  if (view === "storageMode") {
    // EN: GUI constraint — FSA picker rows are hidden when the File System Access API is absent.
    // JA: GUI 上の制約。FSA が無い環境では外部フォルダ行を出さない。
    const rows: SettingPickerRow[] = [
      {
        id: "storage-mode-internal",
        line: tSetting("setting.picker.storageModeInternalRow", locale)
      }
    ]
    if (fsaAvailable) {
      rows.push({
        id: "storage-mode-external",
        line: tSetting("setting.picker.storageModeExternalRow", locale)
      })
    }
    rows.push({
      id: "storage-mode-bridge",
      line: tSetting("setting.picker.storageModeBridgeRow", locale)
    })
    return rows
  }

  if (view === "snapshotStorageMode") {
    const rows: SettingPickerRow[] = [
      {
        id: "snapshot-storage-bundled",
        line: tSetting("setting.picker.snapshotStorageBundledRow", locale)
      }
    ]
    if (fsaAvailable) {
      rows.push({
        id: "snapshot-storage-vault",
        line: tSetting("setting.picker.snapshotStorageVaultRow", locale)
      })
    }
    rows.push({
      id: "snapshot-storage-internal",
      line: tSetting("setting.picker.snapshotStorageInternalRow", locale)
    })
    if (fsaAvailable) {
      rows.push({
        id: "snapshot-storage-external",
        line: tSetting("setting.picker.snapshotStorageExternalRow", locale)
      })
    }
    rows.push({
      id: "snapshot-storage-bridge",
      line: tSetting("setting.picker.snapshotStorageBridgeRow", locale)
    })
    return rows
  }

  if (view === "syncPanel") {
    return [
      {
        id: "sync-device-name",
        line: tSetting("setting.picker.syncDeviceNameRow", locale, {
          name: syncSummary?.displayName || "-"
        })
      },
      {
        id: "sync-setup-guide",
        line: tSetting("setting.picker.syncSetupGuideRow", locale)
      }
    ]
  }

  if (view === "syncDeviceName") {
    return [
      {
        id: "sync-device-name",
        line: tSetting("setting.picker.detail.syncDeviceName", locale, {
          value: syncSummary?.displayName || "-"
        })
      }
    ]
  }

  if (view === "fontSize" || view === "pickerFontSize") {
    return listFontSizePickerRows(locale)
  }

  if (view === "bgImage" || view === "pickerBgImage") {
    return [
      { id: "bg-import", line: tSetting("setting.picker.bgImport", locale) },
      { id: "bg-clear", line: tSetting("setting.picker.bgClear", locale) }
    ]
  }

  if (view === "fg" || view === "bgColor" || view === "font") {
    return buildGlobalDetailRows(view, locale, appearance)
  }

  if (view === "searchHitHighlight" || view === "searchJumpHighlight") {
    return buildSearchHighlightDetailRows(view, locale, appearance)
  }

  if (view === "syncLinkBg" || view === "syncLinkFg") {
    return buildSyncLinkDetailRows(view, locale, appearance)
  }

  if (view === "fgPicker" || view === "bgColorPicker" || view === "fontPicker") {
    return buildPickerDetailRows(view, locale, appearance)
  }

  if (view === "resetConfirm") {
    return [
      { id: "reset-yes", line: tSetting("setting.picker.resetYes", locale) },
      { id: "reset-no", line: tSetting("setting.picker.resetNo", locale) }
    ]
  }

  const bgImageLabel = appearance.bgImageDataUrl
    ? tSetting("setting.summary.set", locale)
    : tSetting("setting.summary.none", locale)
  const pickerBgImageLabel = appearance.picker.bgImageDataUrl
    ? tSetting("setting.summary.set", locale)
    : tSetting("setting.summary.none", locale)

  const rows: SettingPickerRow[] = [
    {
      id: "language",
      line: tSetting("setting.picker.main.language", locale, {
        token: settingTokenForUiLocale(locale)
      })
    },
    {
      id: "edit-picker",
      line: tSetting("setting.picker.main.editPicker", locale, {
        value: appearance.editPicker
          ? tSetting("setting.picker.editPickerStateOn", locale)
          : tSetting("setting.picker.editPickerStateOff", locale)
      })
    },
    {
      id: "ime-candidate-help",
      line: tSetting("setting.picker.main.imeCandidateHelp", locale, {
        value: imeCandidateHelp
          ? tSetting("setting.picker.imeCandidateHelpStateOn", locale)
          : tSetting("setting.picker.imeCandidateHelpStateOff", locale)
      })
    },
    {
      id: "prompt-fire",
      line: tSetting("setting.picker.main.promptFire", locale, {
        value: promptFire
          ? tSetting("setting.picker.promptFireStateOn", locale)
          : tSetting("setting.picker.promptFireStateOff", locale)
      })
    },
    {
      id: "sync-enabled",
      line: tSetting("setting.picker.main.syncEnabled", locale, {
        value: syncEnabled
          ? tSetting("setting.picker.syncEnabledStateOn", locale)
          : tSetting("setting.picker.syncEnabledStateOff", locale)
      })
    },
    {
      id: "sync-auto-reconnect",
      line: tSetting("setting.picker.main.syncAutoReconnect", locale, {
        value: syncAutoReconnect
          ? tSetting("setting.picker.syncAutoReconnectStateOn", locale)
          : tSetting("setting.picker.syncAutoReconnectStateOff", locale)
      })
    },
    {
      id: "search-legend",
      line: tSetting("setting.picker.main.searchLegend", locale, {
        value: searchLegendModeStateLabel(searchLegendMode, locale)
      })
    },
    {
      id: "log-level",
      line: tSetting("setting.picker.main.logLevel", locale, { value: logLevel })
    },
    {
      id: "fg",
      line: tSetting("setting.picker.main.fg", locale, {
        value: displayOrDefault(appearance.fg, resolvedGlobal.fg, locale)
      })
    }
  ]

  if (appearance.editPicker) {
    rows.push({
      id: "fg-picker",
      line: tSetting("setting.picker.main.fgPicker", locale, {
        value: displayOrDefault(appearance.picker.fg, resolvedPicker.fg, locale)
      })
    })
  }

  rows.push({
    id: "bg-color",
    line: tSetting("setting.picker.main.bgColor", locale, {
      value: displayOrDefault(appearance.bgColor, resolvedGlobal.bgColor, locale)
    })
  })

  rows.push({
    id: "search-hit-highlight",
    line: tSetting("setting.picker.main.searchHitHighlight", locale, {
      value: displayOrDefault(appearance.searchHitHighlightBg, resolvedSearchHl.hitBg, locale)
    })
  })

  rows.push({
    id: "search-jump-highlight",
    line: tSetting("setting.picker.main.searchJumpHighlight", locale, {
      value: displayOrDefault(appearance.searchJumpHighlightBg, resolvedSearchHl.jumpBg, locale)
    })
  })

  rows.push({
    id: "sync-link-bg",
    line: tSetting("setting.picker.main.syncLinkBg", locale, {
      value: displayOrDefault(appearance.syncLinkBg, resolvedSyncLink.bg, locale)
    })
  })

  rows.push({
    id: "sync-link-fg",
    line: tSetting("setting.picker.main.syncLinkFg", locale, {
      value: displayOrDefault(appearance.syncLinkFg, resolvedSyncLink.fg, locale)
    })
  })

  if (appearance.editPicker) {
    rows.push({
      id: "bg-color-picker",
      line: tSetting("setting.picker.main.bgColorPicker", locale, {
        value: displayOrDefault(appearance.picker.bgColor, resolvedPicker.bgColor, locale)
      })
    })
  }

  rows.push({
    id: "size",
    line: tSetting("setting.picker.main.size", locale, {
      value: displayOrDefault(appearance.fontSize, resolvedGlobal.fontSize, locale)
    })
  })

  if (appearance.editPicker) {
    rows.push({
      id: "size-picker",
      line: tSetting("setting.picker.main.sizePicker", locale, {
        value: displayOrDefault(appearance.picker.fontSize, resolvedPicker.fontSize, locale)
      })
    })
  }

  rows.push({
    id: "font",
    line: tSetting("setting.picker.main.font", locale, {
      value: displayOrDefault(appearance.fontFamily, resolvedGlobal.fontFamily, locale)
    })
  })

  if (appearance.editPicker) {
    rows.push({
      id: "font-picker",
      line: tSetting("setting.picker.main.fontPicker", locale, {
        value: displayOrDefault(appearance.picker.fontFamily, resolvedPicker.fontFamily, locale)
      })
    })
  }

  rows.push({
    id: "bg-image",
    line: tSetting("setting.picker.main.bgImage", locale, { value: bgImageLabel })
  })

  if (appearance.editPicker) {
    rows.push({
      id: "bg-image-picker",
      line: tSetting("setting.picker.main.bgImagePicker", locale, { value: pickerBgImageLabel })
    })
  }

  rows.push({
    id: "storage",
    line: tSetting("setting.picker.main.storage", locale, {
      value: storageModeSummaryLabel(storageConfig, locale)
    })
  })

  if (storageConfig?.mode === "external") {
    rows.push({
      id: "storage-pick-dir",
      line: tSetting("setting.picker.main.storagePickDir", locale)
    })
  }

  const snapshotDest =
    snapshotStorageConfig !== undefined && storageConfig !== undefined
      ? resolveSnapshotDestination(snapshotStorageConfig, storageConfig)
      : "internal"
  if (
    storageConfig?.mode === "external" ||
    storageConfig?.mode === "bridge" ||
    snapshotDest === "vault" ||
    snapshotDest === "external" ||
    snapshotDest === "bridge"
  ) {
    rows.push({
      id: "storage-reload",
      line: tSetting("setting.picker.main.storageReload", locale)
    })
  }

  rows.push({
    id: "snapshot-storage",
    line: tSetting("setting.picker.main.snapshotStorage", locale, {
      value: snapshotStorageSummaryLabel(snapshotStorageConfig, locale)
    })
  })

  if (snapshotStorageConfig?.destination === "vault") {
    rows.push({
      id: "snapshot-vault-pick-dir",
      line: tSetting("setting.picker.main.snapshotVaultPickDir", locale)
    })
  }

  rows.push({
    id: "sync",
    line: tSetting("setting.picker.main.sync", locale, {
      value: syncSummaryLabel(syncSummary, locale)
    })
  })

  rows.push(
    {
      id: "reset-default",
      line: tSetting("setting.picker.main.reset", locale)
    },
    {
      id: "export",
      line: tSetting("setting.picker.main.export", locale)
    },
    {
      id: "import",
      line: tSetting("setting.picker.main.import", locale)
    }
  )

  return rows
}

export function settingPickerHeadline(
  view: SettingListPickerView,
  locale: UiLocale,
  editing: boolean
): string {
  if (editing && isSettingDetailView(view)) {
    return tSetting("setting.picker.headline.editing", locale)
  }
  const byView: Partial<Record<SettingListPickerView, SettingMessageKey>> = {
    main: "setting.picker.headline.main",
    language: "setting.picker.headline.language",
    editPicker: "setting.picker.headline.editPicker",
    imeCandidateHelp: "setting.picker.headline.imeCandidateHelp",
    promptFire: "setting.picker.headline.promptFire",
    syncEnabled: "setting.picker.headline.syncEnabled",
    syncAutoReconnect: "setting.picker.headline.syncAutoReconnect",
    searchLegend: "setting.picker.headline.searchLegend",
    logLevel: "setting.picker.headline.logLevel",
    storageMode: "setting.picker.headline.storageMode",
    snapshotStorageMode: "setting.picker.headline.snapshotStorageMode",
    syncPanel: "setting.picker.headline.syncPanel",
    syncDeviceName: "setting.picker.headline.syncDeviceName",
    fontSize: "setting.picker.headline.fontSize",
    pickerFontSize: "setting.picker.headline.pickerFontSize",
    bgImage: "setting.picker.headline.bgImage",
    pickerBgImage: "setting.picker.headline.pickerBgImage",
    fg: "setting.picker.headline.fg",
    bgColor: "setting.picker.headline.bgColor",
    searchHitHighlight: "setting.picker.headline.searchHitHighlight",
    searchJumpHighlight: "setting.picker.headline.searchJumpHighlight",
    syncLinkBg: "setting.picker.headline.syncLinkBg",
    syncLinkFg: "setting.picker.headline.syncLinkFg",
    font: "setting.picker.headline.font",
    fgPicker: "setting.picker.headline.fgPicker",
    bgColorPicker: "setting.picker.headline.bgColorPicker",
    fontPicker: "setting.picker.headline.fontPicker",
    resetConfirm: "setting.picker.headline.resetConfirm"
  }
  const key = byView[view] ?? "setting.picker.headline.main"
  return tSetting(key, locale)
}

export function settingPickerEditAriaLabel(
  view: SettingListPickerView,
  locale: UiLocale
): string {
  if (view === "fg" || view === "fgPicker") {
    return tSetting(view === "fgPicker" ? "setting.picker.editAria.fgPicker" : "setting.picker.editAria.fg", locale)
  }
  if (view === "bgColor" || view === "bgColorPicker") {
    return tSetting(
      view === "bgColorPicker" ? "setting.picker.editAria.bgColorPicker" : "setting.picker.editAria.bgColor",
      locale
    )
  }
  if (view === "searchHitHighlight") {
    return tSetting("setting.picker.editAria.searchHitHighlight", locale)
  }
  if (view === "searchJumpHighlight") {
    return tSetting("setting.picker.editAria.searchJumpHighlight", locale)
  }
  if (view === "syncLinkBg") {
    return tSetting("setting.picker.editAria.syncLinkBg", locale)
  }
  if (view === "syncLinkFg") {
    return tSetting("setting.picker.editAria.syncLinkFg", locale)
  }
  if (view === "font" || view === "fontPicker") {
    return tSetting(
      view === "fontPicker" ? "setting.picker.editAria.fontPicker" : "setting.picker.editAria.font",
      locale
    )
  }
  if (view === "syncDeviceName") {
    return tSetting("setting.picker.editAria.syncDeviceName", locale)
  }
  return tSetting("setting.picker.editAria.generic", locale)
}

export function settingPickerAllowsVerticalNav(view: SettingListPickerView): boolean {
  return view === "main" || isSettingListSubView(view)
}

export function resolvedDefaultFg(): string {
  return DEFAULT_TERMINAL_FG
}

export function resolvedDefaultBg(): string {
  return DEFAULT_TERMINAL_BG
}

export function resolvedDefaultFontSize(): string {
  return DEFAULT_TERMINAL_FONT_SIZE
}

export function resolvedDefaultFontFamily(): string {
  return DEFAULT_TERMINAL_FONT_FAMILY
}
