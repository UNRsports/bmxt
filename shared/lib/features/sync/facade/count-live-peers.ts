/**
 * EN: Count DataChannel peers that are currently connected (not roster size).
 * JA: いま connected の DataChannel peer 数（名簿件数ではない）。
 */

import type { SyncConnectionState, SyncDeviceId } from "../types.ts"

export function countLiveSyncPeers(
  connections: ReadonlyArray<{ deviceId: SyncDeviceId; state: SyncConnectionState }>
): number {
  let count = 0
  for (const row of connections) {
    if (row.state === "connected") {
      count += 1
    }
  }
  return count
}
