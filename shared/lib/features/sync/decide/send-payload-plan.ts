/**
 * EN: Typed wrapper over the Rust send-payload plan (`bmxt_core::send_payload`, todo §38.K-6).
 *     `tab -send` / SyncOpen and `bookmark -send` / SyncBookmarkSend payloads are read in Rust
 *     (http(s) URLs only, at most 20, sanitized group title / parent id); the host only opens
 *     or imports what the plan lists. A reply of the wrong shape throws (fail closed).
 * JA: Rust の送信 payload の計画（`bmxt_core::send_payload`、todo §38.K-6）を型付きで呼ぶ。
 *     `tab -send` / SyncOpen と `bookmark -send` / SyncBookmarkSend の payload は Rust が読む
 *     （http(s) の URL のみ · 最大 20 件 · グループ名と親 ID は無害化）。ホストは計画にあるものを
 *     開く · 取り込むだけ。形の違う応答は例外にする（失敗で閉じる）。
 */

import { ensureBmxtCore, wasmSendPayloadPlan } from "../../bmxt-core/wasm-host.ts"

export type SendRefusal = { kind: "refuse"; line: string }

export type OpenSendPlan =
  | SendRefusal
  | { kind: "send"; urls: string[]; groupTitle: string | null; closeAfter: boolean }

export type BookmarkSendPlan =
  | SendRefusal
  | {
      kind: "send"
      open: boolean
      save: boolean
      urls: string[]
      groupTitle: string | null
      parentId: string | null
    }

type Reply = Record<string, unknown>

class SendPayloadPlanError extends Error {
  constructor(kind: string) {
    super(`send_payload_plan ${kind}: unexpected reply`)
  }
}

async function plan(kind: string, mode: string, payload: string): Promise<Reply> {
  await ensureBmxtCore()
  const raw = wasmSendPayloadPlan(kind, mode, payload)
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    throw new SendPayloadPlanError(kind)
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new SendPayloadPlanError(kind)
  }
  const reply = parsed as Reply
  if (Object.hasOwn(reply, "error")) {
    throw new SendPayloadPlanError(kind)
  }
  return reply
}

function refusal(kind: string, reply: Reply): SendRefusal | null {
  if (reply.kind !== "refuse") {
    if (reply.kind !== "send") {
      throw new SendPayloadPlanError(kind)
    }
    return null
  }
  if (typeof reply.line !== "string") {
    throw new SendPayloadPlanError(kind)
  }
  return { kind: "refuse", line: reply.line }
}

function urlList(kind: string, reply: Reply): string[] {
  const value = reply.urls
  if (!Array.isArray(value)) {
    throw new SendPayloadPlanError(kind)
  }
  const out: string[] = []
  for (const entry of value) {
    if (typeof entry !== "string") {
      throw new SendPayloadPlanError(kind)
    }
    out.push(entry)
  }
  return out
}

function optText(kind: string, reply: Reply, key: string): string | null {
  const value = reply[key]
  if (value === null) {
    return null
  }
  if (typeof value !== "string") {
    throw new SendPayloadPlanError(kind)
  }
  return value
}

function flag(kind: string, reply: Reply, key: string): boolean {
  const value = reply[key]
  if (typeof value !== "boolean") {
    throw new SendPayloadPlanError(kind)
  }
  return value
}

/** EN: Plan for a `tab -send` / SyncOpen payload. */
export async function openSendPlan(payload: string): Promise<OpenSendPlan> {
  const reply = await plan("open", "", payload)
  const refused = refusal("open", reply)
  if (refused !== null) {
    return refused
  }
  return {
    kind: "send",
    urls: urlList("open", reply),
    groupTitle: optText("open", reply, "groupTitle"),
    closeAfter: flag("open", reply, "closeAfter")
  }
}

/** EN: Plan for a `bookmark -send` / SyncBookmarkSend payload (`mode`: open / save / both). */
export async function bookmarkSendPlan(mode: string, payload: string): Promise<BookmarkSendPlan> {
  const reply = await plan("bookmark", mode, payload)
  const refused = refusal("bookmark", reply)
  if (refused !== null) {
    return refused
  }
  return {
    kind: "send",
    open: flag("bookmark", reply, "open"),
    save: flag("bookmark", reply, "save"),
    urls: urlList("bookmark", reply),
    groupTitle: optText("bookmark", reply, "groupTitle"),
    parentId: optText("bookmark", reply, "parentId")
  }
}
