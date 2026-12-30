/**
 * EN: UI settings saved right before a `bmxt setup` push overwrote them (todo §33.5).
 *     Restored by `setting -restore-setup`.
 * JA: `bmxt setup` の設定送信で上書きされる直前の UI 設定（todo §33.5）。
 *     `setting -restore-setup` で復元する。
 */

import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import type { UiSettings } from "../setting/settings"

export type PreSetupBackup = {
  savedAt: string
  fromDeviceId: string
  storageMode: "internal" | "external" | "bridge"
  settings: UiSettings
}

const MAX_SHORT_FIELD_BYTES = 128

/**
 * EN: Validate a stored backup record. `settings` is only shape-checked here; callers normalize it.
 *     Records written before `storageMode` existed are read as `internal`.
 * JA: 保存済みの退避レコードを検証する。`settings` は形だけ確認し、正規化は呼び出し側で行う。
 *     `storageMode` 導入前のレコードは `internal` として読む。
 */
export function parsePreSetupBackup(raw: unknown): PreSetupBackup | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const record = raw as Record<string, unknown>
  const savedAt = record.savedAt
  if (typeof savedAt !== "string" || savedAt.length === 0 || exceedsUtf8Bytes(savedAt, MAX_SHORT_FIELD_BYTES)) {
    return null
  }
  if (Number.isNaN(Date.parse(savedAt))) {
    return null
  }
  const fromDeviceId = record.fromDeviceId
  if (typeof fromDeviceId !== "string" || exceedsUtf8Bytes(fromDeviceId, MAX_SHORT_FIELD_BYTES)) {
    return null
  }
  const settings = record.settings
  if (settings === null || typeof settings !== "object" || Array.isArray(settings)) {
    return null
  }
  let storageMode: "internal" | "external" | "bridge" = "internal"
  if (record.storageMode === "external") {
    storageMode = "external"
  } else if (record.storageMode === "bridge") {
    storageMode = "bridge"
  }
  return {
    savedAt,
    fromDeviceId,
    storageMode,
    settings: settings as UiSettings
  }
}
