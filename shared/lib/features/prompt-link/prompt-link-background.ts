/**
 * EN: Background side of the prompt link. BMXt is ON only while a prompt window is open.
 *     The background entry and background-services are separate bundles, so state lives on
 *     `globalThis`.
 * JA: プロンプトリンクの background 側。BMXt が ON なのはプロンプト窓が開いている間だけ。
 *     background の入口と background-services は別バンドルなので、状態は `globalThis` に置く。
 */

import { cancelTransferScopeById, isTransferScopeId } from "../file-transfer/transfer-scope.ts"
import { isTrustedBmxtUiSender } from "../extension-permissions/trusted-ui-sender.ts"
import {
  PROMPT_LINK_PORT_NAME,
  PROMPT_LINK_REQUEST_TIMEOUT_MS,
  parsePromptLinkEnvelope
} from "./prompt-link-protocol.ts"
import { isPromptPageUrl, isPromptRealm } from "./prompt-realm.ts"

const HOLDER_KEY = "__bmxt_prompt_link_holder__" as const

/** EN: A prompt that exists but has not connected yet (still booting, or background restarted). */
const DEFAULT_CONNECT_WAIT_MS = 10_000

type PendingRequest = {
  port: chrome.runtime.Port
  resolve: (body: unknown) => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout>
}

type PresenceListener = (open: boolean) => void

type PromptLinkHolder = {
  registered: boolean
  ports: chrome.runtime.Port[]
  pending: Map<string, PendingRequest>
  nextId: number
  waiters: Set<(port: chrome.runtime.Port | null) => void>
  listeners: Set<PresenceListener>
  connectWaitMs: number
}

function holder(): PromptLinkHolder {
  const globalRef = globalThis as typeof globalThis & { [HOLDER_KEY]?: PromptLinkHolder }
  const existing = globalRef[HOLDER_KEY]
  if (existing !== undefined) {
    return existing
  }
  const created: PromptLinkHolder = {
    registered: false,
    ports: [],
    pending: new Map(),
    nextId: 1,
    waiters: new Set(),
    listeners: new Set(),
    connectWaitMs: DEFAULT_CONNECT_WAIT_MS
  }
  globalRef[HOLDER_KEY] = created
  return created
}

function notifyPresence(open: boolean): void {
  for (const listener of holder().listeners) {
    listener(open)
  }
}

function firstPort(): chrome.runtime.Port | null {
  return holder().ports[0] ?? null
}

/** EN: True when a prompt document exists, including one whose port is not connected yet. */
async function promptDocumentExists(): Promise<boolean> {
  try {
    if (typeof chrome.runtime.getContexts === "function") {
      const contexts = await chrome.runtime.getContexts({})
      return contexts.some((context) => isPromptPageUrl(context.documentUrl ?? ""))
    }
    const tabs = await chrome.tabs.query({})
    return tabs.some((tab) => !tab.discarded && isPromptPageUrl(tab.url ?? ""))
  } catch (error) {
    console.warn("[bmxt-prompt-link] could not list prompt windows", error)
    return false
  }
}

function waitForPort(): Promise<chrome.runtime.Port | null> {
  const state = holder()
  const connected = firstPort()
  if (connected !== null) {
    return Promise.resolve(connected)
  }
  return new Promise((resolve) => {
    const finish = (port: chrome.runtime.Port | null) => {
      clearTimeout(timer)
      state.waiters.delete(finish)
      resolve(port)
    }
    const timer = setTimeout(() => finish(null), state.connectWaitMs)
    state.waiters.add(finish)
  })
}

async function acquirePort(): Promise<chrome.runtime.Port | null> {
  const connected = firstPort()
  if (connected !== null) {
    return connected
  }
  if (!(await promptDocumentExists())) {
    return firstPort()
  }
  return await waitForPort()
}

function handleReply(port: chrome.runtime.Port, raw: unknown): void {
  const envelope = parsePromptLinkEnvelope(raw)
  if (envelope === null) {
    console.warn("[bmxt-prompt-link] dropped a malformed reply")
    return
  }
  if (envelope.signal === "cancel") {
    if (isTransferScopeId(envelope.body)) {
      cancelTransferScopeById(envelope.body)
    }
    return
  }
  const state = holder()
  const pending = state.pending.get(envelope.id)
  if (pending === undefined || pending.port !== port) {
    return
  }
  clearTimeout(pending.timer)
  if (envelope.signal === "progress") {
    pending.timer = timeoutFor(envelope.id, pending.reject)
    return
  }
  state.pending.delete(envelope.id)
  pending.resolve(envelope.body)
}

function detachPort(port: chrome.runtime.Port): void {
  // EN: Reading lastError keeps Chrome from reporting "Unchecked runtime.lastError".
  void chrome.runtime.lastError
  const state = holder()
  state.ports = state.ports.filter((candidate) => candidate !== port)
  for (const [id, pending] of state.pending) {
    if (pending.port !== port) {
      continue
    }
    clearTimeout(pending.timer)
    state.pending.delete(id)
    pending.reject(new Error("BMXt prompt window closed"))
  }
  if (state.ports.length === 0) {
    notifyPresence(false)
  }
}

function attachPort(port: chrome.runtime.Port): void {
  const state = holder()
  state.ports.push(port)
  port.onMessage.addListener((raw: unknown) => handleReply(port, raw))
  port.onDisconnect.addListener(() => detachPort(port))
  for (const finish of Array.from(state.waiters)) {
    finish(port)
  }
  if (state.ports.length === 1) {
    notifyPresence(true)
  }
}

/** EN: Register synchronously from the background entry so the waking `onConnect` is delivered. */
export function registerPromptLinkAccept(): void {
  const state = holder()
  if (state.registered) {
    return
  }
  state.registered = true
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== PROMPT_LINK_PORT_NAME) {
      return
    }
    const sender = port.sender
    if (sender === undefined || !isTrustedBmxtUiSender(sender)) {
      port.disconnect()
      return
    }
    attachPort(port)
  })
}

/** EN: Whether BMXt is ON. Code running inside the prompt document itself is always ON. */
export async function isPromptOpen(): Promise<boolean> {
  if (isPromptRealm()) {
    return true
  }
  const port = await acquirePort()
  return port !== null
}

/**
 * EN: Called with `true` when the first prompt connects and `false` when the last one leaves.
 *     If a prompt is already connected, `true` is delivered right away.
 * JA: 最初のプロンプト接続で true、最後の切断で false。接続済みなら直ちに true を届ける。
 */
export function subscribePromptPresence(listener: PresenceListener): void {
  holder().listeners.add(listener)
  if (firstPort() !== null) {
    listener(true)
  }
}

/**
 * EN: When the background wakes because the prompt closed, no port was ever attached here.
 *     Recheck and report closed so work left in pages is stopped.
 * JA: プロンプトを閉じたことで background が起動した場合、ポートは未接続のまま。
 *     再確認して閉鎖を知らせ、ページに残った処理を止める。
 */
export function recheckPromptPresence(): void {
  if (firstPort() !== null) {
    return
  }
  void isPromptOpen().then((open) => {
    if (!open && firstPort() === null) {
      notifyPresence(false)
    }
  })
}

function timeoutFor(id: string, reject: (error: Error) => void): ReturnType<typeof setTimeout> {
  return setTimeout(() => {
    holder().pending.delete(id)
    reject(new Error("BMXt prompt window did not answer in time"))
  }, PROMPT_LINK_REQUEST_TIMEOUT_MS)
}

/** EN: Send one request to the prompt document and wait for its reply body. */
export async function requestFromPrompt(body: unknown): Promise<unknown> {
  const port = await acquirePort()
  if (port === null) {
    throw new Error("BMXt prompt window is not open")
  }
  const state = holder()
  const id = String(state.nextId)
  state.nextId += 1
  return await new Promise((resolve, reject) => {
    const timer = timeoutFor(id, reject)
    state.pending.set(id, { port, resolve, reject, timer })
    try {
      port.postMessage({ id, body })
    } catch (error) {
      clearTimeout(timer)
      state.pending.delete(id)
      reject(error instanceof Error ? error : new Error(String(error)))
    }
  })
}

export function resetPromptLinkForTests(connectWaitMs: number = DEFAULT_CONNECT_WAIT_MS): void {
  const globalRef = globalThis as typeof globalThis & { [HOLDER_KEY]?: PromptLinkHolder }
  for (const pending of holder().pending.values()) {
    clearTimeout(pending.timer)
  }
  delete globalRef[HOLDER_KEY]
  holder().connectWaitMs = connectWaitMs
}
