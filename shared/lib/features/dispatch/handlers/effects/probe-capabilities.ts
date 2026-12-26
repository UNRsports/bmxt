import { runCapabilityReportLines } from "../../../capability/run-capability-report.ts"
import { ensureFirefoxHttpsHostGrant } from "../../../extension-permissions/ensure-firefox-https-host-grant.ts"
import type { HostEffect } from "../../effect-types"
import type { DispatchHostContext } from "../../dispatch-context"
import { effectT } from "../effect-i18n"

type E = Extract<HostEffect, { kind: "probe_capabilities" }>

/**
 * EN: Probe usable browser APIs and return terminal log lines (OK/NG markers).
 * JA: 使用可能なブラウザ API を検査しターミナルログ行（OK/NG）を返す。
 */
export async function applyProbeCapabilitiesEffect(
  ctx: DispatchHostContext,
  _e: E
): Promise<string[]> {
  // EN: The prompt Enter handler starts the Firefox host request before this effect runs.
  //     This wait only collects that result, then the report shows the restored state.
  // JA: プロンプト Enter のハンドラが、この effect より前に Firefox host 要求を始める。
  //     ここではその結果を待ち、戻った状態をレポートに出す。
  await ensureFirefoxHttpsHostGrant()
  const lines = await runCapabilityReportLines(ctx.uiLocale)
  return [...lines, effectT(ctx, "effect.probeCapabilities.done")]
}
