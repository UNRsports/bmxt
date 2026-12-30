import { SETTINGS_JSON_NAME } from "./settings-bundle-layout"
import type { UiLocale } from "./locale"
import { tSetting } from "./i18n/ns/setting"
import { loadUiSettingsInternalCache, type UiSettings } from "./settings"
import {
  inspectExternalSettingsBundle,
  type ExternalBundleMissingItem
} from "./settings-external-storage"
import { loadUiSettingsStorageConfig } from "./settings-storage-config"

export type UiSettingsBootstrapResult =
  | { kind: "internal"; settings: UiSettings }
  | { kind: "synced"; settings: UiSettings }
  | {
      kind: "needs_recovery"
      settings: UiSettings
      directoryName: string | null
      missing: ExternalBundleMissingItem[]
    }
  | {
      kind: "load_error"
      settings: UiSettings
      directoryName: string | null
      fileName: string
    }

function isJsonLoadErrorOnly(missing: readonly ExternalBundleMissingItem[]): boolean {
  return missing.length > 0 && missing.every((item) => item.kind === "settings_json_invalid")
}

/**
 * EN: Each BMXt window launch — internal `chrome.storage.local` is canonical.
 *     External bundle recovery is reported, but the disk is not read back here.
 * JA: BMXt 窓の起動時は内部 `chrome.storage.local` が正本。外部バンドルの欠落は報告するが、
 *     ここではディスクを読み戻さない。
 */
export async function bootstrapUiSettingsOnWindowLaunch(): Promise<UiSettingsBootstrapResult> {
  const settings = await loadUiSettingsInternalCache()
  const config = await loadUiSettingsStorageConfig()
  if (config.mode !== "external") {
    return { kind: "internal", settings }
  }

  const inspection = await inspectExternalSettingsBundle()
  if (inspection.status === "not_external") {
    return { kind: "internal", settings }
  }

  if (inspection.status === "incomplete") {
    if (isJsonLoadErrorOnly(inspection.missing)) {
      const fileName = inspection.missing[0]?.fileName ?? SETTINGS_JSON_NAME
      return {
        kind: "load_error",
        settings,
        directoryName: inspection.directoryName,
        fileName
      }
    }
    return {
      kind: "needs_recovery",
      settings,
      directoryName: inspection.directoryName,
      missing: inspection.missing
    }
  }

  return { kind: "internal", settings }
}

export function externalSettingsLoadErrorLogLines(
  locale: UiLocale,
  directoryName: string | null,
  fileName: string
): string[] {
  const location =
    directoryName ?? tSetting("setting.storage.recovery.locationUnknown", locale)
  return [
    tSetting("setting.storage.loadError.warning", locale, { location, file: fileName }),
    tSetting("setting.storage.loadError.defaults", locale)
  ]
}
