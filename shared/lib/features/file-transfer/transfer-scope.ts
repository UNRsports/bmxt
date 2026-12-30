/**
 * EN: Who started a file transfer. Callers pass a scope from the command origin down to the
 *     transfer client; a call without one is idle background work (todo §51).
 * JA: ファイル転送の実行元。コマンドの実行元から転送クライアントまでスコープを渡す。
 *     スコープの無い呼び出しは裏の処理として扱う（todo §51）。
 */

import type { TransferOrigin } from "./file-transfer-core.ts"

export type TransferBatch = { index: number; total: number }

export type TransferScope = {
  readonly id: string
  readonly origin: TransferOrigin
  cancelled: boolean
  /** EN: Position inside a multi-file operation, 1-based. */
  batch: TransferBatch | null
  readonly listeners: Set<() => void>
}

export const TRANSFER_SCOPE_ID_MAX = 64
export const TRANSFER_CANCELLED = "transfer_cancelled"

const HOLDER_KEY = "__bmxt_transfer_scopes__" as const

type ScopeHolder = {
  scopes: Map<string, TransferScope>
  cancelledIds: Set<string>
}

function holder(): ScopeHolder {
  const globalRef = globalThis as typeof globalThis & { [HOLDER_KEY]?: ScopeHolder }
  const existing = globalRef[HOLDER_KEY]
  if (existing !== undefined) {
    return existing
  }
  const created: ScopeHolder = { scopes: new Map(), cancelledIds: new Set() }
  globalRef[HOLDER_KEY] = created
  return created
}

export function newTransferScopeId(): string {
  const bytes = new Uint8Array(12)
  crypto.getRandomValues(bytes)
  let out = ""
  for (const byte of bytes) {
    out += byte.toString(16).padStart(2, "0")
  }
  return out
}

export function isTransferScopeId(raw: unknown): raw is string {
  return typeof raw === "string" && raw.length > 0 && raw.length <= TRANSFER_SCOPE_ID_MAX && /^[A-Za-z0-9_-]+$/.test(raw)
}

export function isTransferOrigin(raw: unknown): raw is TransferOrigin {
  return raw === "prompt" || raw === "watch" || raw === "remote" || raw === "idle"
}

export function createTransferScope(origin: TransferOrigin, id: string = newTransferScopeId()): TransferScope {
  return {
    id,
    origin,
    cancelled: holder().cancelledIds.has(id),
    batch: null,
    listeners: new Set()
  }
}

export const IDLE_TRANSFER_SCOPE: TransferScope = createTransferScope("idle", "idle")
export const WATCH_TRANSFER_SCOPE: TransferScope = createTransferScope("watch", "watch")
export const REMOTE_TRANSFER_SCOPE: TransferScope = createTransferScope("remote", "remote")

export function scopeOrIdle(scope: TransferScope | undefined): TransferScope {
  return scope ?? IDLE_TRANSFER_SCOPE
}

/** EN: Make a scope findable by id while its command runs. */
export function registerTransferScope(scope: TransferScope): void {
  holder().scopes.set(scope.id, scope)
}

export function unregisterTransferScope(scope: TransferScope): void {
  const state = holder()
  if (state.scopes.get(scope.id) === scope) {
    state.scopes.delete(scope.id)
  }
  if (scope.cancelled) {
    rememberCancelled(scope.id)
  }
}

function rememberCancelled(id: string): void {
  const state = holder()
  if (state.cancelledIds.size > 64) {
    state.cancelledIds.clear()
  }
  state.cancelledIds.add(id)
}

export function findTransferScope(id: string): TransferScope | null {
  return holder().scopes.get(id) ?? null
}

export function cancelTransferScope(scope: TransferScope): void {
  if (scope.cancelled || scope.origin !== "prompt") {
    return
  }
  scope.cancelled = true
  for (const listener of Array.from(scope.listeners)) {
    listener()
  }
}

/** EN: Cancel the scope named by a message from the other realm. */
export function cancelTransferScopeById(id: string): void {
  const state = holder()
  const scope = state.scopes.get(id)
  if (scope !== undefined) {
    cancelTransferScope(scope)
    return
  }
  rememberCancelled(id)
}

export function onTransferCancel(scope: TransferScope, listener: () => void): () => void {
  scope.listeners.add(listener)
  return () => {
    scope.listeners.delete(listener)
  }
}

export function throwIfTransferCancelled(scope: TransferScope | undefined): void {
  if (scope?.cancelled === true) {
    throw new Error(TRANSFER_CANCELLED)
  }
}

export function isTransferCancelledError(error: unknown): boolean {
  return error instanceof Error && error.message === TRANSFER_CANCELLED
}

export function setTransferBatch(scope: TransferScope | undefined, index: number, total: number): void {
  if (scope === undefined || scope.origin !== "prompt") {
    return
  }
  scope.batch = total > 1 ? { index, total } : null
}

export function parseTransferBatch(raw: unknown): TransferBatch | null {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return null
  }
  const { index, total } = raw as { index?: unknown; total?: unknown }
  if (typeof index !== "number" || typeof total !== "number") {
    return null
  }
  if (!Number.isInteger(index) || !Number.isInteger(total)) {
    return null
  }
  if (index < 1 || total < 1 || index > total || total > 100_000) {
    return null
  }
  return { index, total }
}
