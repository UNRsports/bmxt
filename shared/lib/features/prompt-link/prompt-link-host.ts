/**
 * EN: Prompt side of the prompt link. Holds one port for the lifetime of the page and serves
 *     requests from the background.
 * JA: プロンプトリンクのプロンプト側。頁の生存中ポートを 1 本保ち、background からの依頼を処理する。
 */

import { watchTransferActivity } from "../file-transfer/transfer-progress.ts"
import {
  PROMPT_LINK_PORT_NAME,
  PROMPT_LINK_PROGRESS_MS,
  parsePromptLinkEnvelope
} from "./prompt-link-protocol.ts"
import { isPromptRealm } from "./prompt-realm.ts"

const RECONNECT_MIN_MS = 250
const RECONNECT_MAX_MS = 5_000

export type PromptLinkHandler = (body: unknown) => Promise<unknown>

let running = false
let currentPort: chrome.runtime.Port | null = null

/** EN: Tell the background that the user cancelled this transfer scope. */
export function sendPromptLinkCancel(scopeId: string): void {
  try {
    currentPort?.postMessage({ id: "0", body: scopeId, signal: "cancel" })
  } catch {
    /* EN: The background is gone, and so is the command it was running. */
  }
}

function keepAlive(port: chrome.runtime.Port, id: string): () => void {
  let moved = false
  const stop = watchTransferActivity(() => {
    moved = true
  })
  const timer = setInterval(() => {
    if (!moved) {
      return
    }
    moved = false
    try {
      port.postMessage({ id, body: null, signal: "progress" })
    } catch {
      /* EN: The background went away. */
    }
  }, PROMPT_LINK_PROGRESS_MS)
  return () => {
    clearInterval(timer)
    stop()
  }
}

async function serve(port: chrome.runtime.Port, raw: unknown, handler: PromptLinkHandler): Promise<void> {
  const envelope = parsePromptLinkEnvelope(raw)
  if (envelope === null) {
    console.warn("[bmxt-prompt-link] dropped a malformed request")
    return
  }
  let body: unknown = null
  const stopKeepAlive = keepAlive(port, envelope.id)
  try {
    body = await handler(envelope.body)
  } catch (error) {
    console.warn("[bmxt-prompt-link] request handler failed", error)
  } finally {
    stopKeepAlive()
  }
  try {
    port.postMessage({ id: envelope.id, body })
  } catch {
    /* EN: The background went away; it has nobody waiting for this reply. */
  }
}

function connect(handler: PromptLinkHandler, reconnectMs: number): void {
  if (typeof chrome.runtime?.id !== "string") {
    // EN: The extension was reloaded or removed; this page can no longer reach it.
    return
  }
  let port: chrome.runtime.Port
  try {
    port = chrome.runtime.connect({ name: PROMPT_LINK_PORT_NAME })
  } catch (error) {
    console.warn("[bmxt-prompt-link] connect failed", error)
    return
  }
  const openedAt = Date.now()
  currentPort = port
  port.onMessage.addListener((raw: unknown) => {
    void serve(port, raw, handler)
  })
  port.onDisconnect.addListener(() => {
    void chrome.runtime.lastError
    if (currentPort === port) {
      currentPort = null
    }
    // EN: MV3 backgrounds are suspended when idle. Reconnect so closing this page is noticed.
    // JA: MV3 の background は休止する。頁を閉じたことが伝わるよう再接続する。
    const livedLongEnough = Date.now() - openedAt > RECONNECT_MAX_MS
    const delayMs = livedLongEnough ? RECONNECT_MIN_MS : reconnectMs
    const nextMs = Math.min(delayMs * 2, RECONNECT_MAX_MS)
    setTimeout(() => connect(handler, nextMs), delayMs)
  })
}

/** EN: Idempotent; lives until the page closes. */
export function startPromptLinkHost(handler: PromptLinkHandler): void {
  if (running || !isPromptRealm()) {
    return
  }
  running = true
  connect(handler, RECONNECT_MIN_MS)
}
