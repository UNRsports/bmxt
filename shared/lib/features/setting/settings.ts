import type { TransferScope } from "../file-transfer/transfer-scope.ts"
import { UI_SETTINGS_KEY } from "../extension-storage/keys"
import {
  DEFAULT_UI_APPEARANCE,
  normalizeUiAppearance,
  type UiAppearance
} from "./appearance"
import { formatUiSettingsSummaryLines } from "./i18n/resolvers"
import { DEFAULT_LOG_LEVEL, normalizeLogLevel, type LogLevel } from "./log-level.ts"
import {
  DEFAULT_UI_LOCALE,
  parseUiLocale,
  type UiLocale
} from "./locale"
import {
  DEFAULT_SEARCH_LEGEND_MODE,
  normalizeSearchLegendMode,
  type SearchLegendMode
} from "./search-legend-mode.ts"
import {
  activateInternalUiSettingsStorage,
  clearExternalUiSettingsStorage,
  trySaveUiSettingsToExternal
} from "./settings-external-storage"
import { loadUiSettingsStorageConfig } from "./settings-storage-config"
import { trySaveUiSettingsToBridge } from "./settings-bridge-storage"
import {
  DEFAULT_CLI_DOOR_RETRY_MS,
  DEFAULT_SYNC_HOLD_INTERVAL_MS,
  normalizeSyncTimingMs
} from "./sync-timing.ts"

/** EN: Default on — show usage help beside IME candidate tokens. */
export const DEFAULT_IME_CANDIDATE_HELP = true

/** EN: Default off — opt-in prompt typing fire particles. */
export const DEFAULT_PROMPT_FIRE = false

/** EN: Default on — Family sync commands and door reconnect are allowed. */
export const DEFAULT_SYNC = true

/** EN: Default on — background localhost door reconnect while the prompt lives. */
export const DEFAULT_SYNC_AUTO_RECONNECT = true

export type UiSettings = {
  locale: UiLocale
  appearance: UiAppearance
  /**
   * EN: When true, IME token picker shows usage help in a right-hand column.
   * JA: true のとき候補メニュー右に usage ヘルプ列を表示。
   */
  imeCandidateHelp: boolean
  /**
   * EN: When true, typed prompt chars get fire wrap; deleted chars glitter-shatter.
   * JA: true のとき入力は炎ラップ、削除はキラキラ砕け散り。
   */
  promptFire: boolean
  /**
   * EN: Master switch for Family `sync -*` work and background door reconnect.
   * JA: Family `sync -*` と背景 door 再接続のマスタスイッチ。
   */
  sync: boolean
  /**
   * EN: When true (and `sync` on), keep retrying localhost door while the prompt lives.
   * JA: true（かつ `sync` on）のとき、プロンプト生存中は localhost door を継続リトライ。
   */
  syncAutoReconnect: boolean
  /**
   * EN: Search picker / `search -list` scope legend style (text / emoji / both).
   * JA: 検索ピッカーおよび `search -list` のスコープ凡例表示（テキスト／絵文字／併用）。
   */
  searchLegendMode: SearchLegendMode
  /**
   * EN: Least severe activity log entry shown in the prompt (todo §50).
   * JA: プロンプトに出す活動ログの最も低い重要度（todo §50）。
   */
  logLevel: LogLevel
  /**
   * EN: Sync tunnel hold tick interval (ms) while the prompt window is open.
   * JA: プロンプト窓オープン中の Sync トンネル hold 間隔（ミリ秒）。
   */
  syncHoldIntervalMs: number
  /**
   * EN: CLI localhost door reconnect retry interval (ms).
   * JA: CLI localhost door 再接続リトライ間隔（ミリ秒）。
   */
  cliDoorRetryMs: number
}

function pickImeCandidateHelpFromPartial(raw: Record<string, unknown>): boolean {
  if (!("imeCandidateHelp" in raw)) {
    return DEFAULT_IME_CANDIDATE_HELP
  }
  return raw.imeCandidateHelp !== false
}

function pickPromptFireFromPartial(raw: Record<string, unknown>): boolean {
  if (!("promptFire" in raw)) {
    return DEFAULT_PROMPT_FIRE
  }
  return raw.promptFire === true
}

function pickSyncFromPartial(raw: Record<string, unknown>): boolean {
  if (!("sync" in raw)) {
    return DEFAULT_SYNC
  }
  return raw.sync !== false
}

function pickSyncAutoReconnectFromPartial(raw: Record<string, unknown>): boolean {
  if (!("syncAutoReconnect" in raw)) {
    return DEFAULT_SYNC_AUTO_RECONNECT
  }
  return raw.syncAutoReconnect !== false
}

function pickSearchLegendModeFromPartial(raw: Record<string, unknown>): SearchLegendMode {
  if (!("searchLegendMode" in raw)) {
    return DEFAULT_SEARCH_LEGEND_MODE
  }
  return normalizeSearchLegendMode(raw.searchLegendMode)
}

function pickSyncHoldIntervalMsFromPartial(raw: Record<string, unknown>): number {
  if (!("syncHoldIntervalMs" in raw)) {
    return DEFAULT_SYNC_HOLD_INTERVAL_MS
  }
  return normalizeSyncTimingMs(raw.syncHoldIntervalMs, DEFAULT_SYNC_HOLD_INTERVAL_MS)
}

function pickCliDoorRetryMsFromPartial(raw: Record<string, unknown>): number {
  if (!("cliDoorRetryMs" in raw)) {
    return DEFAULT_CLI_DOOR_RETRY_MS
  }
  return normalizeSyncTimingMs(raw.cliDoorRetryMs, DEFAULT_CLI_DOOR_RETRY_MS)
}

/** EN: Normalize partial storage / import objects (backward compatible). */
export function normalizeUiSettings(raw: Partial<UiSettings> | null | undefined): UiSettings {
  if (!raw || typeof raw !== "object") {
    return {
      locale: DEFAULT_UI_LOCALE,
      appearance: normalizeUiAppearance(null),
      imeCandidateHelp: DEFAULT_IME_CANDIDATE_HELP,
      promptFire: DEFAULT_PROMPT_FIRE,
      sync: DEFAULT_SYNC,
      syncAutoReconnect: DEFAULT_SYNC_AUTO_RECONNECT,
      searchLegendMode: DEFAULT_SEARCH_LEGEND_MODE,
      logLevel: DEFAULT_LOG_LEVEL,
      syncHoldIntervalMs: DEFAULT_SYNC_HOLD_INTERVAL_MS,
      cliDoorRetryMs: DEFAULT_CLI_DOOR_RETRY_MS
    }
  }
  const record = raw as Record<string, unknown>
  return {
    locale: parseUiLocale(raw.locale),
    appearance: normalizeUiAppearance(raw.appearance),
    imeCandidateHelp: pickImeCandidateHelpFromPartial(record),
    promptFire: pickPromptFireFromPartial(record),
    sync: pickSyncFromPartial(record),
    syncAutoReconnect: pickSyncAutoReconnectFromPartial(record),
    searchLegendMode: pickSearchLegendModeFromPartial(record),
    logLevel: normalizeLogLevel(record.logLevel),
    syncHoldIntervalMs: pickSyncHoldIntervalMsFromPartial(record),
    cliDoorRetryMs: pickCliDoorRetryMsFromPartial(record)
  }
}

async function loadUiSettingsFromChromeStorage(): Promise<UiSettings> {
  const r = await chrome.storage.local.get(UI_SETTINGS_KEY)
  const raw = r[UI_SETTINGS_KEY]
  if (!raw || typeof raw !== "object") {
    return normalizeUiSettings(null)
  }
  return normalizeUiSettings(raw as Partial<UiSettings>)
}

export async function loadUiSettingsInternalCache(): Promise<UiSettings> {
  return loadUiSettingsFromChromeStorage()
}

export async function resetUiSettingsToDefaultsAndInternal(): Promise<UiSettings> {
  const defaults = normalizeUiSettings({
    locale: DEFAULT_UI_LOCALE,
    appearance: DEFAULT_UI_APPEARANCE,
    imeCandidateHelp: DEFAULT_IME_CANDIDATE_HELP,
    promptFire: DEFAULT_PROMPT_FIRE,
    sync: DEFAULT_SYNC,
    syncAutoReconnect: DEFAULT_SYNC_AUTO_RECONNECT,
    searchLegendMode: DEFAULT_SEARCH_LEGEND_MODE,
    logLevel: DEFAULT_LOG_LEVEL
  })
  await saveUiSettingsToChromeStorage(defaults)
  await activateInternalUiSettingsStorage()
  await clearExternalUiSettingsStorage()
  return defaults
}

export async function mirrorUiSettingsToInternalCache(next: UiSettings): Promise<void> {
  await saveUiSettingsToChromeStorage(normalizeUiSettings(next))
}

export async function applyDefaultUiSettingsToInternalCache(): Promise<UiSettings> {
  const defaults = normalizeUiSettings({
    locale: DEFAULT_UI_LOCALE,
    appearance: DEFAULT_UI_APPEARANCE,
    imeCandidateHelp: DEFAULT_IME_CANDIDATE_HELP,
    promptFire: DEFAULT_PROMPT_FIRE,
    sync: DEFAULT_SYNC,
    syncAutoReconnect: DEFAULT_SYNC_AUTO_RECONNECT,
    searchLegendMode: DEFAULT_SEARCH_LEGEND_MODE,
    logLevel: DEFAULT_LOG_LEVEL
  })
  await saveUiSettingsToChromeStorage(defaults)
  return defaults
}

/** EN: Canonical load — always `chrome.storage.local`. Disk is read back only by `setting -reload`. */
export async function loadUiSettings(): Promise<UiSettings> {
  return loadUiSettingsFromChromeStorage()
}

async function saveUiSettingsToChromeStorage(next: UiSettings): Promise<void> {
  await chrome.storage.local.set({
    [UI_SETTINGS_KEY]: next satisfies UiSettings
  })
}

async function saveUiSettings(
  next: UiSettings,
  scope?: TransferScope
): Promise<{ externalWriteFailed: boolean }> {
  const normalized = normalizeUiSettings(next)
  await saveUiSettingsToChromeStorage(normalized)
  const config = await loadUiSettingsStorageConfig()
  try {
    if (config.mode === "external") {
      await trySaveUiSettingsToExternal(normalized)
    } else if (config.mode === "bridge") {
      await trySaveUiSettingsToBridge(normalized, scope)
    }
    return { externalWriteFailed: false }
  } catch {
    return { externalWriteFailed: true }
  }
}

export async function saveUiLocale(locale: UiLocale): Promise<void> {
  const current = await loadUiSettings()
  await saveUiSettings({ ...current, locale })
}

export async function saveUiAppearancePatch(patch: Partial<UiAppearance>): Promise<void> {
  const current = await loadUiSettings()
  const appearance = normalizeUiAppearance({ ...current.appearance, ...patch })
  await saveUiSettings({ ...current, appearance })
}

export async function resetUiAppearance(): Promise<void> {
  const current = await loadUiSettings()
  await saveUiSettings({
    ...current,
    appearance: normalizeUiAppearance(DEFAULT_UI_APPEARANCE)
  })
}

export async function saveUiBackgroundImage(dataUrl: string): Promise<void> {
  await saveUiAppearancePatch({ bgImageDataUrl: dataUrl })
}

export async function clearUiBackgroundImage(): Promise<void> {
  await saveUiAppearancePatch({ bgImageDataUrl: null })
}

export async function replaceUiSettings(
  next: UiSettings,
  scope?: TransferScope
): Promise<{ externalWriteFailed: boolean }> {
  return saveUiSettings(next, scope)
}

export function formatUiSettingsSummary(settings: UiSettings, locale: UiLocale): string[] {
  return formatUiSettingsSummaryLines(locale, settings)
}
