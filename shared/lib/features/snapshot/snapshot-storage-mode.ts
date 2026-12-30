export type SnapshotStorageDestination =
  | "bundled"
  | "vault"
  | "internal"
  | "external"
  | "bridge"

export type SnapshotStorageConfig = {
  /**
   * EN: `bundled` follows UI settings storage. Independent destinations keep their own disk
   *     mirror (`vault` / `external` / `bridge`) or stay internal-only (`internal`).
   * JA: `bundled` は UI 設定の保存先に追従。独立指定はそれぞれのディスクミラー、または内部のみ。
   */
  destination: SnapshotStorageDestination
  /** EN: Picked vault root `FileSystemDirectoryHandle.name` when destination is `vault`. */
  vaultDirectoryName: string | null
}

export const DEFAULT_SNAPSHOT_STORAGE_CONFIG: SnapshotStorageConfig = {
  destination: "bundled",
  vaultDirectoryName: null
}

function parseDestination(raw: unknown): SnapshotStorageDestination {
  if (raw === "vault") {
    return "vault"
  }
  if (raw === "internal") {
    return "internal"
  }
  if (raw === "external") {
    return "external"
  }
  if (raw === "bridge") {
    return "bridge"
  }
  return "bundled"
}

export function normalizeSnapshotStorageConfig(
  raw: Partial<SnapshotStorageConfig> | null | undefined
): SnapshotStorageConfig {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SNAPSHOT_STORAGE_CONFIG }
  }
  const destination = parseDestination(raw.destination)
  return {
    destination,
    vaultDirectoryName:
      destination === "vault" && typeof raw.vaultDirectoryName === "string"
        ? raw.vaultDirectoryName
        : null
  }
}
