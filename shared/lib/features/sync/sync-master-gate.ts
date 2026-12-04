/**
 * EN: In-memory mirror of `setting sync` for peer teardown / mesh / door paths.
 * JA: peer 切断・メッシュ・door 経路向けの `setting sync` メモリミラー。
 */

let syncMasterOn = true

/** EN: Called when committed UiSettings.sync changes. */
export function setSyncMasterEnabled(enabled: boolean): void {
  syncMasterOn = enabled
}

/** EN: True when Family sync master allows live peer / mesh / door work. */
export function isSyncMasterEnabled(): boolean {
  return syncMasterOn
}
