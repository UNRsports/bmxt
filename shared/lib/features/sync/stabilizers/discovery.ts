import type { SyncDeviceId, SyncDiscoveryRecord } from "../types"

/**
 * EN: Stabilizer — Family member discovery (6b: manual / QR / roster hub). Invite tokens are
 *     handled by `discovery/invite-codec.ts` + the WASM vault (todo §36).
 * JA: メンバー発見スタビライザー（6b: 手入力 / QR / 名簿ハブ）。招待トークンは
 *     `discovery/invite-codec.ts` と WASM の金庫が扱う（todo §36）。
 */
export type DiscoveryStabilizer = {
  rememberManual(record: SyncDiscoveryRecord): Promise<void>
  listKnown(): Promise<SyncDiscoveryRecord[]>
  findByDeviceId(deviceId: SyncDeviceId): Promise<SyncDiscoveryRecord | null>
  clear(): Promise<void>
}
