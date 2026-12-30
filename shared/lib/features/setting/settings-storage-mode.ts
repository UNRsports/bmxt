export type UiSettingsStorageMode = "internal" | "external" | "bridge"

export type UiSettingsStorageConfig = {
  mode: UiSettingsStorageMode
  /** EN: `FileSystemDirectoryHandle.name` when external mode is active. */
  directoryName: string | null
}

export const DEFAULT_UI_SETTINGS_STORAGE_CONFIG: UiSettingsStorageConfig = {
  mode: "internal",
  directoryName: null
}

function parseStorageMode(raw: unknown): UiSettingsStorageMode {
  if (raw === "external") {
    return "external"
  }
  if (raw === "bridge") {
    return "bridge"
  }
  return "internal"
}

export function normalizeUiSettingsStorageConfig(
  raw: Partial<UiSettingsStorageConfig> | null | undefined
): UiSettingsStorageConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_UI_SETTINGS_STORAGE_CONFIG }
  }
  const mode = parseStorageMode(raw.mode)
  return {
    mode,
    directoryName:
      mode === "external" && typeof raw.directoryName === "string" ? raw.directoryName : null
  }
}
