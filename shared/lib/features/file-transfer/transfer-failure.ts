/**
 * EN: Readable reasons for failed file transfers.
 * JA: ファイル転送の失敗理由を読める文言にする。
 */

import { clipUtf8WithEllipsis } from "../format/utf8-text.ts"
import { tCommon, type CommonMessageKey } from "../setting/i18n/ns/common.ts"
import type { UiLocale } from "../setting/locale.ts"

const REASONS: ReadonlyMap<string, CommonMessageKey> = new Map<string, CommonMessageKey>([
  ["update_cli", "common.transfer.reason.updateCli"],
  ["localhost CLI does not offer storage_bridge", "common.transfer.reason.updateCli"],
  ["not_connected", "common.transfer.reason.notConnected"],
  ["localhost CLI peer is not connected", "common.transfer.reason.notConnected"],
  ["BMXt prompt window is not open", "common.transfer.reason.promptClosed"],
  ["buffer_full", "common.transfer.reason.bufferFull"],
  ["too_large", "common.transfer.reason.tooLarge"],
  ["send_error", "common.transfer.reason.sendError"],
  ["timeout", "common.transfer.reason.timeout"],
  ["digest_mismatch", "common.transfer.reason.corrupt"],
  ["invalid_chunk", "common.transfer.reason.corrupt"],
  ["out_of_order", "common.transfer.reason.corrupt"],
  ["transfer_cancelled", "common.transfer.reason.cancelled"],
  ["aborted", "common.transfer.reason.cancelled"],
  ["unknown_spec_version", "common.transfer.reason.unknownVersion"],
  ["unknown_store_version", "common.transfer.reason.unknownVersion"],
  ["unknown_rule_version", "common.transfer.reason.unknownVersion"],
  ["path_rejected", "common.transfer.reason.rejected"],
  ["busy", "common.transfer.reason.busy"],
  ["write_failed", "common.transfer.reason.writeFailed"],
  ["read_failed", "common.transfer.reason.readFailed"]
])

export function transferFailureReason(message: string, locale: UiLocale): string {
  const key = REASONS.get(message)
  if (key !== undefined) {
    return tCommon(key, locale)
  }
  if (message.startsWith("snapshot file is too large")) {
    return tCommon("common.transfer.reason.tooLarge", locale)
  }
  if (message.startsWith("snapshot has an unknown spec version")) {
    return tCommon("common.transfer.reason.unknownVersion", locale)
  }
  return tCommon("common.transfer.reason.other", locale, {
    message: clipUtf8WithEllipsis(message, 600)
  })
}

export function errorMessageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}
