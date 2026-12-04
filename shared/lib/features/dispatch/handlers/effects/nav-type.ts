import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { applyNavPathEffect } from "./nav-path-shared"

type E = Extract<HostEffect, { kind: "nav_type" }>

export async function applyNavTypeEffect(
  ctx: DispatchHostContext,
  e: E
): Promise<string[]> {
  return applyNavPathEffect(ctx, "type", {
    tab_id: e.tab_id,
    path: e.path,
    device_id: e.device_id,
    text: e.text
  })
}
