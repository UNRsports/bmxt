/**
 * EN: Closed types for Family local sync (6a/6b/6c). No host imports.
 * JA: Family ローカル同期の閉じた型。ホスト依存なし。
 */

import type { TabsChangedReason } from "./wire/wire.gen.ts"

export type SyncDeviceId = string

export type SyncFamilyId = string

export type SyncBrowserKind = "chrome" | "brave" | "firefox" | "unknown"

export type SyncDeviceIdentity = {
  deviceId: SyncDeviceId
  displayName: string
  browser: SyncBrowserKind
  createdAt: string
  updatedAt: string
}

export type SyncFamilyMembership = {
  familyId: SyncFamilyId
  /** EN: Base64url of 32-byte Family seed (zero custody — never uploaded). */
  seedB64: string
  createdAt: string
  joinedAt: string
}

export type SyncRosterMember = {
  deviceId: SyncDeviceId
  displayName: string
  browser: SyncBrowserKind
  familyId: SyncFamilyId
  updatedAt: string
  /** EN: Optional LAN hint (manual/QR); never a custody endpoint. */
  endpointHint: string | null
}

export type SyncRosterDocument = {
  version: 1
  familyId: SyncFamilyId
  members: SyncRosterMember[]
  updatedAt: string
}

export type SyncLwwMeta = {
  updatedAt: string
  deviceId: SyncDeviceId
}

export type SyncPrefEntry = {
  key: string
  value: unknown
  meta: SyncLwwMeta
}

export type SyncPrefsDocument = {
  version: 1
  familyId: SyncFamilyId
  entries: SyncPrefEntry[]
  meta: SyncLwwMeta
}

export type SyncSnapshotIndexEntry = {
  id: string
  title: string
  updatedAt: string
  deviceId: SyncDeviceId
  bodyChars: number
}

export type SyncSnapshotIndexDocument = {
  version: 1
  familyId: SyncFamilyId
  files: SyncSnapshotIndexEntry[]
  meta: SyncLwwMeta
}

export type SyncConnectionState =
  | "idle"
  | "signaling"
  | "connected"
  | "disconnected"
  | "queued"

export type SyncStatusSnapshot = {
  device: SyncDeviceIdentity
  family: SyncFamilyMembership | null
  members: SyncRosterMember[]
  connections: Array<{ deviceId: SyncDeviceId; state: SyncConnectionState }>
  invite: string | null
  /** EN: `security.vault:<code>` log token when the password vault blocks sync (todo §36). */
  vaultGuidance?: string | null
}

/** EN: Wire envelope for Family-authenticated connection / invite payloads. */
/**
 * EN: Sealed envelope v2 — header fields are AES-GCM AAD (see `envelopeAad`); v1 is rejected.
 * JA: sealed envelope v2。ヘッダーは AES-GCM の AAD（`envelopeAad`）。v1 は拒否する。
 */
export type SyncSealedEnvelope = {
  version: 2
  /**
   * EN: Family key generation (§36). Absent on pre-§36 envelopes (= generation 1, rejected).
   * JA: Family 鍵の世代（§36）。§36 以前の封筒には無い（= 世代 1、拒否）。
   */
  keyGen: number
  /** EN: Random 16-byte id (base64url) for receiver-side replay rejection. */
  envelopeId: string
  familyId: SyncFamilyId
  fromDeviceId: SyncDeviceId
  toDeviceId: SyncDeviceId | "*"
  kind: "signal" | "command"
  createdAt: string
  expiresAt: string
  /** EN: Base64url ciphertext (AES-GCM) of JSON payload. */
  ciphertextB64: string
  /** EN: Base64url IV. */
  ivB64: string
}

export type SyncSignalPayload =
  | {
      type: "offer"
      sessionId: string
      sdp: string
    }
  | {
      type: "answer"
      sessionId: string
      sdp: string
    }
  | {
      type: "ice"
      sessionId: string
      candidate: string
    }

/**
 * EN: BMXT-WIRE/2 bus types are generated from `shared/manifest/bmxt-sync-wire.json`.
 * JA: BMXT-WIRE/2 のバス型は `shared/manifest/bmxt-sync-wire.json` から生成する。
 */
export type {
  BookmarkImportItem,
  MeshPeerEntry,
  SyncBookmarksOp,
  SyncBusCommand,
  SyncBusCommandType,
  SyncNavControlOp,
  SyncRemoteSearchHit,
  SyncRemoteTabRow,
  SyncSnapshotOp,
  SyncSnapshotQueryOp,
  SyncTabsOp,
  TabsChangedReason
} from "./wire/wire.gen.ts"

/**
 * EN: Payload delivered to local subscribers of tabs_changed (after wire normalize).
 * JA: tabs_changed のローカル購読者へ渡すペイロード（ワイヤ正規化後）。
 */
export type TabsChangedSignal = {
  reason: TabsChangedReason
  /** EN: First-command selection code (e.g. `"tab"`). */
  first: string
}

export type SyncDiscoveryRecord = {
  deviceId: SyncDeviceId
  displayName: string
  familyId: SyncFamilyId
  endpointHint: string | null
  discoveredAt: string
  source: "manual" | "qr" | "roster"
}
