import { isTransferCancelledError } from "../../../file-transfer/transfer-scope.ts"
import { tCommon } from "../../../setting/i18n/ns/common.ts"
import { getRunLocale } from "../../../setting/i18n/run-locale"
import { runRemoteSnapshotOps, type RemoteSnapshotOutcome } from "../../../snapshot/snapshot-remote-client.ts"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"
import { runLocalSnapshotOps, type SnapshotOpsEffect } from "./snapshot-local"

export function remoteSnapshotLines(
  ctx: DispatchHostContext,
  device: string,
  result: RemoteSnapshotOutcome
): string[] {
  switch (result.kind) {
    case "outcome":
      return result.outcome.lines
    case "update_peer":
      return [effectT(ctx, "effect.snapshotRemote.updatePeer", { device })]
    case "rejected":
      return [effectT(ctx, "effect.snapshotRemote.rejected")]
    case "failed":
      return [effectT(ctx, "effect.snapshotRemote.failed", { device, reason: result.reason })]
  }
}

export async function applySnapshotOpsEffect(ctx: DispatchHostContext, e: SnapshotOpsEffect): Promise<string[]> {
  const device = e.device_id.trim()
  if (device.length === 0) {
    try {
      const outcome = await runLocalSnapshotOps(ctx, e)
      return outcome.lines
    } catch (error) {
      if (isTransferCancelledError(error)) {
        return [tCommon("common.transfer.cancelled", ctx.uiLocale ?? getRunLocale())]
      }
      throw error
    }
  }
  const result = await runRemoteSnapshotOps(e, ctx.uiLocale ?? getRunLocale())
  return remoteSnapshotLines(ctx, device, result)
}
