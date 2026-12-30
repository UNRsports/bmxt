import { useEffect, useState } from "react"
import { SNAPSHOT_WATCH_REVISION_KEY } from "../extension-storage/keys"
import { isSnapshotWatchEntryActive, loadSnapshotWatchStore } from "./snapshot-watch-store.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

export function useSnapshotWatchModes(): ReadonlyMap<string, string> {
  const [modes, setModes] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(() => {
    let cancelled = false
    const reload = async () => {
      const store = await loadSnapshotWatchStore()
      if (cancelled) {
        return
      }
      const next = new Map<string, string>()
      for (const entry of store.entries) {
        if (!isSnapshotWatchEntryActive(entry)) {
          continue
        }
        next.set(entry.url, entry.capture)
      }
      setModes(next)
    }
    void reload()
    const onChanged: Parameters<typeof chrome.storage.onChanged.addListener>[0] = (changes, area) => {
      if (area !== "local" || changes[SNAPSHOT_WATCH_REVISION_KEY] === undefined) {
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
  modes: ReadonlyMap<string, string>,
  url: string | undefined
): string | null {
  const key = normalizeSnapshotWatchUrl(url)
  if (!key) {
    return null
  }
  return modes.get(key) ?? null
}
