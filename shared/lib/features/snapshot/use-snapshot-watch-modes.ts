import { useEffect, useState } from "react"
import { SNAPSHOT_WATCH_STORAGE_KEY } from "../extension-storage/keys"
import { loadSnapshotWatchStore } from "./snapshot-watch-store.ts"
import type { SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

export function useSnapshotWatchModes(): ReadonlyMap<string, SnapshotWatchCaptureMode> {
  const [modes, setModes] = useState<ReadonlyMap<string, SnapshotWatchCaptureMode>>(new Map())

  useEffect(() => {
    let cancelled = false
    const reload = async () => {
      const store = await loadSnapshotWatchStore()
      if (cancelled) {
        return
      }
      const next = new Map<string, SnapshotWatchCaptureMode>()
      for (const entry of store.entries) {
        next.set(entry.url, entry.capture)
      }
      setModes(next)
    }
    void reload()
    const onChanged: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local" || changes[SNAPSHOT_WATCH_STORAGE_KEY] === undefined) {
        return
      }
      void reload()
    }
    chrome.storage.onChanged.addListener(onChanged)
    return () => {
      cancelled = true
      chrome.storage.onChanged.removeListener(onChanged)
    }
  }, [])

  return modes
}

export function snapshotWatchModeForUrl(
  modes: ReadonlyMap<string, SnapshotWatchCaptureMode>,
  url: string | undefined
): SnapshotWatchCaptureMode | null {
  const key = normalizeSnapshotWatchUrl(url)
  if (!key) {
    return null
  }
  return modes.get(key) ?? null
}
