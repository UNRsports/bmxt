import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode
} from "react"
import { UI_SETTINGS_KEY } from "../extension-storage/keys"
import type { UiAppearance } from "./appearance"
import { DEFAULT_HOST_UI_MODE, type HostUiMode } from "./host-ui-mode.ts"
import { DEFAULT_UI_LOCALE, type UiLocale } from "./locale"
import { DEFAULT_SEARCH_LEGEND_MODE } from "./search-legend-mode.ts"
import {
  DEFAULT_IME_CANDIDATE_HELP,
  DEFAULT_PROMPT_FIRE,
  loadUiSettings,
  type UiSettings
} from "./settings"
import {
  DEFAULT_CLI_DOOR_RETRY_MS,
  DEFAULT_SYNC_HOLD_INTERVAL_MS
} from "./sync-timing.ts"

type UiSettingsContextValue = {
  settings: UiSettings
  setLocale: (locale: UiLocale) => void
  setAppearance: (patch: Partial<UiAppearance>) => void
  setHostUiMode: (mode: HostUiMode) => void
  replaceSettings: (next: UiSettings) => void
  reloadSettings: () => Promise<void>
}

const UiSettingsContext = createContext<UiSettingsContextValue | null>(null)

const INITIAL: UiSettings = {
  locale: DEFAULT_UI_LOCALE,
  hostUiMode: DEFAULT_HOST_UI_MODE,
  imeCandidateHelp: DEFAULT_IME_CANDIDATE_HELP,
  promptFire: DEFAULT_PROMPT_FIRE,
  sync: true,
  syncAutoReconnect: true,
  searchLegendMode: DEFAULT_SEARCH_LEGEND_MODE,
  syncHoldIntervalMs: DEFAULT_SYNC_HOLD_INTERVAL_MS,
  cliDoorRetryMs: DEFAULT_CLI_DOOR_RETRY_MS,
  appearance: {
    fg: null,
    bgColor: null,
    fontSize: null,
    fontFamily: null,
    bgImageDataUrl: null,
    editPicker: false,
    searchHitHighlightBg: null,
    searchJumpHighlightBg: null,
    syncLinkBg: null,
    syncLinkFg: null,
    picker: {
      fg: null,
      bgColor: null,
      fontSize: null,
      fontFamily: null,
      bgImageDataUrl: null
    }
  }
}

export function UiSettingsProvider({ children }: { children: ReactNode }) {
  const [settings, setSettings] = useState<UiSettings>(INITIAL)

  const reloadSettings = useCallback(async () => {
    const loaded = await loadUiSettings()
    setSettings(loaded)
  }, [])

  useEffect(() => {
    const onChange: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local") {
        return
      }
      if (!(UI_SETTINGS_KEY in changes)) {
        return
      }
      void reloadSettings()
    }
    chrome.storage.onChanged.addListener(onChange)
    return () => chrome.storage.onChanged.removeListener(onChange)
  }, [reloadSettings])

  const setLocale = useCallback((locale: UiLocale) => {
    setSettings((prev) => ({ ...prev, locale }))
  }, [])

  const setAppearance = useCallback((patch: Partial<UiAppearance>) => {
    setSettings((prev) => ({
      ...prev,
      appearance: { ...prev.appearance, ...patch }
    }))
  }, [])

  const setHostUiMode = useCallback((mode: HostUiMode) => {
    setSettings((prev) => ({ ...prev, hostUiMode: mode }))
  }, [])

  const replaceSettings = useCallback((next: UiSettings) => {
    setSettings(next)
  }, [])

  const value = useMemo(
    () => ({
      settings,
      setLocale,
      setAppearance,
      setHostUiMode,
      replaceSettings,
      reloadSettings
    }),
    [settings, setLocale, setAppearance, setHostUiMode, replaceSettings, reloadSettings]
  )

  return <UiSettingsContext.Provider value={value}>{children}</UiSettingsContext.Provider>
}

export function useUiSettings(): UiSettingsContextValue {
  const ctx = useContext(UiSettingsContext)
  if (!ctx) {
    throw new Error("useUiSettings must be used within UiSettingsProvider")
  }
  return ctx
}

export function useUiLocale(): UiLocale {
  return useUiSettings().settings.locale
}
