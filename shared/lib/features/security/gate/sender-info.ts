/**
 * EN: Sender labels for display. Whether a sender counts as a browser (and so may get a window
 *     grant) is decided by Rust from the sealed roster (todo §38.E/F); this file only formats the
 *     self-declared name, which never affects a decision.
 * JA: 送信元の表示ラベル。ブラウザ扱い（ウィンドウ単位の許可の可否）は Rust が封印済み名簿から決める
 *     （todo §38.E/F）。ここは自己申告の名前を整形するだけで、判断には使わない。
 */

import { loadLocalRoster } from "../../sync/adapters/local-roster-store.ts"
import { senderLabelOf } from "./sender-label.ts"

export { senderLabelOf }

export async function resolveSenderLabel(deviceId: string): Promise<string> {
  let displayName: string | null = null
  try {
    const roster = await loadLocalRoster()
    const member = roster?.members.find((m) => m.deviceId === deviceId)
    if (member !== undefined) {
      displayName = member.displayName
    }
  } catch {
    displayName = null
  }
  return senderLabelOf(displayName, deviceId)
}
