import type { UiSettingsStorageConfig } from "../setting/settings-storage-mode"
import type { SnapshotStorageConfig } from "./snapshot-storage-mode"

/** EN: Resolved disk/internal destination after applying `bundled` follow-settings. */
export type ResolvedSnapshotDestination = "internal" | "external" | "bridge" | "vault"

export function resolveSnapshotDestination(
  snapshot: SnapshotStorageConfig,
  settings: UiSettingsStorageConfig
): ResolvedSnapshotDestination {
  if (snapshot.destination === "bundled") {
    if (settings.mode === "external") {
      return "external"
    }
    if (settings.mode === "bridge") {
      return "bridge"
    }
    return "internal"
  }
  return snapshot.destination
}
