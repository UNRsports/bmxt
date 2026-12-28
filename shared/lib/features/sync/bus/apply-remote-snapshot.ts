/**
 * EN: Handle peer `snapshot_query` / `snapshot_ops`. Rust revalidates the op and returns the
 *     local effect; this file only runs it on this browser.
 * JA: peer `snapshot_query` / `snapshot_ops`。Rust が op を再検証してローカルの effect を返し、
 *     ここはそれをこのブラウザで実行するだけ。
 */

import { ensureBmxtCore, wasmSnapshotRemote } from "../../bmxt-core/wasm-host.ts"
import type { DispatchHostContext } from "../../dispatch/dispatch-context.ts"
import type { HostEffect } from "../../dispatch/effect-types.ts"
import {
  runLocalSnapshotOps,
  runLocalSnapshotQuery
} from "../../dispatch/handlers/effects/snapshot-local.ts"
import { clipUtf8, toWellFormedText } from "../../format/utf8-text.ts"
import { getRunLocale } from "../../setting/i18n/run-locale.ts"
import type { UiLocale } from "../../setting/locale.ts"
import type { SnapshotOutcome } from "../../snapshot/snapshot-outcome.ts"
import { snapshotWireText } from "../../snapshot/snapshot-remote-wire.ts"
import type { SyncSnapshotOp, SyncSnapshotQueryOp } from "../types.ts"
import {
  SNAPSHOT_OPS_RESULT_MAX_BYTES,
  SNAPSHOT_QUERY_CHUNK_BYTES,
  SNAPSHOT_QUERY_MAX_BYTES
} from "../wire/wire.gen.ts"

export type RemoteSnapshotResult = { ok: boolean; detail: string | null; text: string }

function localeFromWire(raw: string): UiLocale {
  if (raw === "ja" || raw === "en") {
    return raw
  }
  return getRunLocale()
}

function peerContext(locale: UiLocale): DispatchHostContext {
  return {
    enqueueSessionPatch: () => {},
    clearLog: async () => {},
    exitPane: async () => [],
    listWindows: async () => [],
    focusInfo: async () => [],
    resolveTabArg: async () => undefined,
    commandSessionId: "sync-peer-snapshot",
    uiLocale: locale
  }
}

async function localEffect(type: "snapshot_query" | "snapshot_ops", op: SyncSnapshotQueryOp | SyncSnapshotOp): Promise<HostEffect | null> {
  await ensureBmxtCore()
  const parsed = JSON.parse(wasmSnapshotRemote(JSON.stringify({ type, op }))) as { ok: boolean; effect?: HostEffect }
  if (parsed.ok !== true || !parsed.effect) {
    return null
  }
  return parsed.effect
}

function reply(outcome: SnapshotOutcome, maxBytes: number): RemoteSnapshotResult {
  // EN: A failure always fits in one reply frame; chunked streams carry only successes.
  const limit = outcome.ok ? maxBytes : Math.min(maxBytes, SNAPSHOT_QUERY_CHUNK_BYTES)
  return {
    ok: outcome.ok,
    detail: outcome.ok ? null : "snapshot_failed",
    text: snapshotWireText(outcome.lines.join("\n"), limit)
  }
}

function failure(err: unknown): RemoteSnapshotResult {
  const message = err instanceof Error ? err.message : String(err)
  return { ok: false, detail: clipUtf8(toWellFormedText(message), 600), text: "" }
}

export async function applyRemoteSnapshotQuery(op: SyncSnapshotQueryOp, locale: string): Promise<RemoteSnapshotResult> {
  try {
    const effect = await localEffect("snapshot_query", op)
    if (!effect || effect.kind !== "snapshot_query") {
      return { ok: false, detail: "invalid_snapshot_op", text: "" }
    }
    const outcome = await runLocalSnapshotQuery(peerContext(localeFromWire(locale)), effect)
    return reply(outcome, SNAPSHOT_QUERY_MAX_BYTES)
  } catch (err) {
    return failure(err)
  }
}

export async function applyRemoteSnapshotOps(op: SyncSnapshotOp, locale: string): Promise<RemoteSnapshotResult> {
  try {
    const effect = await localEffect("snapshot_ops", op)
    if (!effect || effect.kind !== "snapshot_ops") {
      return { ok: false, detail: "invalid_snapshot_op", text: "" }
    }
    const outcome = await runLocalSnapshotOps(peerContext(localeFromWire(locale)), effect)
    return reply(outcome, SNAPSHOT_OPS_RESULT_MAX_BYTES)
  } catch (err) {
    return failure(err)
  }
}
