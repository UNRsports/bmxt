import { getRunLocale } from "../../../setting/i18n/run-locale"
import { runRemoteSnapshotQuery } from "../../../snapshot/snapshot-remote-client.ts"
import type { DispatchHostContext } from "../../dispatch-context"
import { runLocalSnapshotQuery, type SnapshotQueryEffect } from "./snapshot-local"
import { remoteSnapshotLines } from "./snapshot-ops"

export async function applySnapshotQueryEffect(ctx: DispatchHostContext, e: SnapshotQueryEffect): Promise<string[]> {
  const device = e.device_id.trim()
  if (device.length === 0) {
    const outcome = await runLocalSnapshotQuery(ctx, e)
    return outcome.lines
  }
  const result = await runRemoteSnapshotQuery(e, ctx.uiLocale ?? getRunLocale())
  return remoteSnapshotLines(ctx, device, result)
}
