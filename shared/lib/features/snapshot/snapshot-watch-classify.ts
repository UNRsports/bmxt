import { ensureBmxtCore, isBmxtCoreReady, wasmSnapshotWatchClassify } from "../bmxt-core/wasm-host.ts"
import {
  isSnapshotWatchCaptureMode,
  type SnapshotWatchCaptureMode
} from "./snapshot-watch-title-mark.ts"
import type { SnapshotWatchPageFacts } from "./snapshot-watch-in-page.ts"

export async function classifySnapshotWatchCapture(input: {
  facts: SnapshotWatchPageFacts
  previousMode?: SnapshotWatchCaptureMode
  linesDisappeared?: boolean
  restoreFullReady?: boolean
}): Promise<SnapshotWatchCaptureMode> {
  if (!isBmxtCoreReady()) {
    await ensureBmxtCore()
  }
  const payload = {
    probe_ok: input.facts.probeOk,
    full_text_bytes: input.facts.fullTextBytes,
    viewport_text_bytes: input.facts.viewportTextBytes,
    scroll_height: Math.max(0, Math.floor(input.facts.scrollHeight)),
    client_height: Math.max(0, Math.floor(input.facts.clientHeight)),
    inner_scroller: input.facts.innerScroller,
    virtualized_hint: input.facts.virtualizedHint,
    full_contains_viewport: input.facts.fullContainsViewport,
    previous_mode: input.previousMode ?? "",
    lines_disappeared: input.linesDisappeared === true,
    restore_full_ready: input.restoreFullReady === true
  }
  try {
    const raw = wasmSnapshotWatchClassify(JSON.stringify(payload))
    const parsed: unknown = JSON.parse(raw)
    if (parsed && typeof parsed === "object" && "mode" in parsed) {
      const mode = (parsed as { mode: unknown }).mode
      if (typeof mode === "string" && isSnapshotWatchCaptureMode(mode)) {
        return mode
      }
    }
  } catch {
    /* fall through */
  }
  return "viewport-stitch"
}
