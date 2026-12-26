import { loadUiSettingsStorageConfig, saveUiSettingsStorageConfig } from "./settings-storage-config"
import {
  buildUiSettingsStorageEntries,
  parseSettingsExportJson,
  SETTINGS_JSON_NAME
} from "./settings-export"
import { listKnownBundleImageFileNames } from "./settings-bundle-layout"
import type { UiSettings } from "./settings"
import {
  resolveStorageBridgePeer,
  storageBridgeGetFile,
  storageBridgeListFiles,
  storageBridgePutFile
} from "./storage-bridge-client.ts"

export async function activateBridgeUiSettingsStorage(): Promise<void> {
  await saveUiSettingsStorageConfig({ mode: "bridge", directoryName: null })
}

export async function probeStorageBridgeCli(): Promise<
  { ok: true } | { ok: false; message: string }
> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    return { ok: false, message: resolved.message }
  }
  return { ok: true }
}

export async function trySaveUiSettingsToBridge(settings: UiSettings): Promise<void> {
  const config = await loadUiSettingsStorageConfig()
  if (config.mode !== "bridge") {
    return
  }
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    throw new Error(resolved.message)
  }
  const entries = buildUiSettingsStorageEntries(settings)
  const current = new Set(entries.map((entry) => entry.name))
  for (const entry of entries) {
    await storageBridgePutFile(resolved.peer, entry.name, entry.data)
  }
  const listed = await storageBridgeListFiles(resolved.peer)
  for (const name of listKnownBundleImageFileNames()) {
    if (listed.includes(name) && !current.has(name)) {
      await storageBridgePutFile(resolved.peer, name, new Uint8Array())
    }
  }
}

export async function reloadUiSettingsFromBridge(): Promise<
  { ok: true; settings: UiSettings } | { ok: false; message: string }
> {
  const resolved = await resolveStorageBridgePeer()
  if (resolved.ok === false) {
    return { ok: false, message: resolved.message }
  }
  try {
    const jsonBytes = await storageBridgeGetFile(resolved.peer, SETTINGS_JSON_NAME)
    if (jsonBytes === null) {
      return { ok: false, message: "settings.json missing" }
    }
    const jsonText = new TextDecoder().decode(jsonBytes)
    const files = new Map<string, Uint8Array>()
    for (const name of listKnownBundleImageFileNames()) {
      const bytes = await storageBridgeGetFile(resolved.peer, name)
      if (bytes !== null && bytes.length > 0) {
        files.set(name, bytes)
      }
    }
    const settings = await parseSettingsExportJson(jsonText, files)
    return { ok: true, settings }
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : String(e) }
  }
}
