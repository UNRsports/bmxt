/**
 * EN: BMXT-WIRE/1 L3 receiver-side de-duplication for non-idempotent requests carrying
 *     `idempotencyKey`. A retried request (new `id`, same `from` + key) is not executed again;
 *     the receiver re-sends the first reply re-addressed to the new request id.
 * JA: BMXT-WIRE/1 L3 受信側の重複排除。`idempotencyKey` 付きの非冪等リクエストを再送されても
 *     再実行せず、最初の応答を新しい request id 宛てに送り直す。
 */

/** EN: How long a key is remembered after first sight. */
export const IDEMPOTENCY_ENTRY_TTL_MS = 120_000
/** EN: Hard cap on remembered keys (oldest evicted first). */
export const IDEMPOTENCY_MAX_ENTRIES = 256

type Entry<R> = {
  firstSeenAt: number
  /** EN: Reply of the first execution; null while still in flight. */
  reply: R | null
  /** EN: Request ids of retries that arrived while in flight. */
  waitingRequestIds: string[]
}

export type IdempotencyDecision<R> =
  | { kind: "execute" }
  | { kind: "replay"; reply: R }
  | { kind: "wait" }

export type IdempotencyCache<R> = {
  /** EN: Call when a request with a key arrives. */
  begin(from: string, key: string, requestId: string, now: number): IdempotencyDecision<R>
  /**
   * EN: Call when sending a reply. Returns retry request ids that should also receive it
   *     (empty when `replyTo` is not tracked).
   */
  complete(replyToRequestId: string, reply: R): string[]
  size(): number
}

export function createIdempotencyCache<R>(): IdempotencyCache<R> {
  const entries = new Map<string, Entry<R>>()
  const keyByRequestId = new Map<string, string>()

  function cacheKey(from: string, key: string): string {
    return `${from}\n${key}`
  }

  function prune(now: number): void {
    for (const [k, entry] of entries) {
      if (now - entry.firstSeenAt > IDEMPOTENCY_ENTRY_TTL_MS) {
        entries.delete(k)
      }
    }
    while (entries.size > IDEMPOTENCY_MAX_ENTRIES) {
      const oldest = entries.keys().next()
      if (oldest.done === true) {
        break
      }
      entries.delete(oldest.value)
    }
    for (const [requestId, k] of keyByRequestId) {
      if (!entries.has(k)) {
        keyByRequestId.delete(requestId)
      }
    }
  }

  return {
    begin(from, key, requestId, now) {
      prune(now)
      const k = cacheKey(from, key)
      const existing = entries.get(k)
      if (existing === undefined) {
        entries.set(k, { firstSeenAt: now, reply: null, waitingRequestIds: [] })
        keyByRequestId.set(requestId, k)
        return { kind: "execute" }
      }
      if (existing.reply !== null) {
        return { kind: "replay", reply: existing.reply }
      }
      existing.waitingRequestIds.push(requestId)
      return { kind: "wait" }
    },

    complete(replyToRequestId, reply) {
      const k = keyByRequestId.get(replyToRequestId)
      if (k === undefined) {
        return []
      }
      keyByRequestId.delete(replyToRequestId)
      const entry = entries.get(k)
      if (entry === undefined) {
        return []
      }
      entry.reply = reply
      const waiting = entry.waitingRequestIds
      entry.waitingRequestIds = []
      return waiting
    },

    size() {
      return entries.size
    }
  }
}
