/**
 * EN: Prompt-window hook — keep retrying CLI localhost door for the window lifetime.
 * JA: プロンプト窓フック。窓の生存中は CLI localhost door へ継続リトライ。
 */

import { DEFAULT_CLI_DOOR_RETRY_MS } from "../../../setting/sync-timing.ts"
import { getSyncService } from "../../facade/sync-service.ts"

let started = false
let stopped = false
let retryMs = DEFAULT_CLI_DOOR_RETRY_MS
let syncMasterOn = true
let syncAutoReconnectOn = true

/**
 * EN: Idempotent — starts a background retry loop once per prompt window lifetime.
 *     Success does not stop the loop; window close / stopLocalhostDoorReconnect does.
 * JA: 冪等。プロンプト窓の生存中にバックグラウンドリトライを一度だけ開始。
 *     成功しても止めない。窓閉鎖または stop で終了。
 */
export function startLocalhostDoorReconnect(
  intervalMs: number = DEFAULT_CLI_DOOR_RETRY_MS
): void {
  retryMs = normalizeRetryMs(intervalMs)
  stopped = false
  if (started) {
    return
  }
  started = true
  void runLoop()
}

/** EN: End the retry loop (prompt window unmount). */
export function stopLocalhostDoorReconnect(): void {
  stopped = true
  started = false
}

/** EN: Update retry interval for subsequent sleeps in the active loop. */
export function setLocalhostDoorRetryMs(intervalMs: number): void {
  retryMs = normalizeRetryMs(intervalMs)
}

/**
 * EN: Gate background door retry (`setting sync` + `setting sync-auto-reconnect`).
 * JA: 背景 door リトライのゲート（`setting sync` と `sync-auto-reconnect`）。
 */
export function setLocalhostDoorReconnectGates(gates: {
  sync: boolean
  syncAutoReconnect: boolean
}): void {
  syncMasterOn = gates.sync
  syncAutoReconnectOn = gates.syncAutoReconnect
}

function normalizeRetryMs(intervalMs: number): number {
  if (typeof intervalMs === "number" && Number.isFinite(intervalMs) && intervalMs > 0) {
    return Math.round(intervalMs)
  }
  return DEFAULT_CLI_DOOR_RETRY_MS
}

async function runLoop(): Promise<void> {
  while (!stopped) {
    if (syncMasterOn && syncAutoReconnectOn) {
      try {
        // EN: ok / skipped / already connected — keep looping while the window lives.
        await getSyncService().tryLocalhostDoor()
      } catch {
        /* EN: Transient errors — retry. */
      }
    }
    if (stopped) {
      return
    }
    await sleep(retryMs)
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}
