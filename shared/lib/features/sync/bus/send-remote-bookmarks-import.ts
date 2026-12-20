/**
 * EN: Send a bookmarks_import request to a remote device via the sync command bus.
 *     Kept apart from the receive handler so receive code never imports a send path (§35.S2).
 * JA: sync コマンドバス経由でリモートデバイスへ bookmarks_import を送る。
 *     受信処理が送信経路を import しないよう受信側と分離（§35.S2）。
 */

import { getSyncService } from "../facade/sync-service.ts"

export async function importRemoteBookmarks(
  deviceId: string,
  parentId: string | null,
  items: Array<{ url: string; title: string }>
): Promise<{ ok: boolean; lines: string[]; created: number }> {
  const service = getSyncService()
  return service.importBookmarks(deviceId, parentId, items)
}
