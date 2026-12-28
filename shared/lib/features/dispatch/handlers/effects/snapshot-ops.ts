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
    const outcome = await runLocalSnapshotOps(ctx, e)
    return outcome.lines
  }
  const result = await runRemoteSnapshotOps(e, ctx.uiLocale ?? getRunLocale())
  return remoteSnapshotLines(ctx, device, result)
}
