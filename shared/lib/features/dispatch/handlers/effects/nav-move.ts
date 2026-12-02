import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { applyNavPathEffect } from "./nav-path-shared"

type E = Extract<HostEffect, { kind: "nav_move" }>

export async function applyNavMoveEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  return applyNavPathEffect(ctx, "move", {
    tab_id: e.tab_id,
    path: e.path,
    device_id: e.device_id
  })
}
