import { transferFailureReason } from "../file-transfer/transfer-failure.ts"
import { tCommon } from "../setting/i18n/ns/common.ts"
import { expandDispatchMsgs } from "../bmxt-core/expand-msgs.ts"
import type { UiLocale } from "../setting/locale"
import type { SnapshotSaveFromTabResult } from "./snapshot-save-tab"

/** EN: Terminal log lines for one `snapshot -save` attempt (Chrome outcome → msgs expand). */
export function snapshotSaveLogLinesForResult(
  locale: UiLocale,
  result: SnapshotSaveFromTabResult
): string[] {
  if (result.ok === true) {
    const msgs = [
      {
        key: "cmd.snapshot.save.done",
        params: { path: result.result.path, title: result.result.title }
      }
    ]
    if (result.result.mirrorWriteFailed === true) {
      const reason = result.result.mirrorFailureReason
      const mirror =
        reason === undefined
          ? { key: "cmd.snapshot.save.mirrorFailed" }
          : {
              key: "cmd.snapshot.save.mirrorFailedReason",
              params: { reason: transferFailureReason(reason, locale) }
            }
      return expandDispatchMsgs([...msgs, mirror], locale)
    }
    return expandDispatchMsgs(msgs, locale)
  }
  if (result.code === "not_scriptable") {
    return expandDispatchMsgs(
      [
        {
          key: "cmd.snapshot.save.notHttp",
          params: { url: result.url ?? "(no url)" }
        }
      ],
      locale
    )
  }
  const ruleKeys = {
    rule_not_found: "cmd.snapshot.rule.notFound",
    rule_out_of_scope: "cmd.snapshot.rule.outOfScope",
    rule_missing: "cmd.snapshot.rule.missing"
  } as const
  if (result.code === "rule_not_found" || result.code === "rule_out_of_scope" || result.code === "rule_missing") {
    return expandDispatchMsgs(
      [{ key: ruleKeys[result.code], params: { id: result.rule ?? "" } }],
      locale
    )
  }
  if (result.code === "cancelled") {
    return [tCommon("common.transfer.cancelled", locale)]
  }
  let message = transferFailureReason(result.message, locale)
  if (result.code === "capture_timeout") {
    message = expandDispatchMsgs([{ key: "cmd.snapshot.save.captureTimeout" }], locale).join("")
  }
  const msgs = [{ key: "cmd.snapshot.save.failed", params: { message } }]
  if (result.code === "empty_body") {
    return expandDispatchMsgs(
      [...msgs, { key: "cmd.snapshot.save.reloadAdvice" }],
      locale
    )
  }
  return expandDispatchMsgs(msgs, locale)
}
