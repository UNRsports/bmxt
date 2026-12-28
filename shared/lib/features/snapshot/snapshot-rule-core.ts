import { ensureBmxtCore, isBmxtCoreReady, wasmSnapshotRule } from "../bmxt-core/wasm-host.ts"
import type { SnapshotRule } from "./snapshot-rule-types.ts"
import type { SnapshotRuleScope } from "./snapshot-spec.gen.ts"

export type SnapshotRuleItem = {
  rule: SnapshotRule
  hash: string
  fileName: string
  text: string
}

export type SnapshotRuleFailure = { ok: false; reason: string }

export type SnapshotRuleScopeChoice = { scope: SnapshotRuleScope; url: string }

async function call<T>(request: Record<string, unknown>): Promise<T | SnapshotRuleFailure> {
  if (!isBmxtCoreReady()) {
    await ensureBmxtCore()
  }
  return JSON.parse(wasmSnapshotRule(JSON.stringify(request))) as T | SnapshotRuleFailure
}

export async function listValidSnapshotRules(rules: readonly unknown[]): Promise<SnapshotRuleItem[]> {
  const out = await call<{ ok: true; items: SnapshotRuleItem[] }>({ op: "list", rules })
  return out.ok ? out.items : []
}

export function planSnapshotRuleUpsert(input: {
  rules: readonly unknown[]
  draft: unknown
  nonce: string
  now: string
}): Promise<
  { ok: true; updated: boolean; saved: SnapshotRuleItem; rules: SnapshotRule[] } | SnapshotRuleFailure
> {
  return call({
    op: "upsert",
    rules: input.rules,
    rule: input.draft,
    nonce: input.nonce,
    now: input.now
  })
}

export function planSnapshotRuleDelete(
  rules: readonly unknown[],
  id: string
): Promise<{ ok: true; removed: SnapshotRuleItem; rules: SnapshotRule[] } | SnapshotRuleFailure> {
  return call({ op: "delete", rules, id })
}

export function resolveSnapshotRule(
  rules: readonly unknown[],
  id: string,
  url: string
): Promise<{ ok: true; item: SnapshotRuleItem } | SnapshotRuleFailure> {
  return call({ op: "resolve", rules, id, url })
}

export async function snapshotRuleCandidates(
  rules: readonly unknown[],
  url: string
): Promise<SnapshotRuleItem[]> {
  const out = await call<{ ok: true; items: SnapshotRuleItem[] }>({ op: "candidates", rules, url })
  return out.ok ? out.items : []
}

export async function snapshotRuleScopeChoices(
  url: string
): Promise<{ items: SnapshotRuleScopeChoice[]; default: SnapshotRuleScope } | null> {
  const out = await call<{ ok: true; items: SnapshotRuleScopeChoice[]; default: SnapshotRuleScope }>({
    op: "scopes",
    url
  })
  return out.ok ? { items: out.items, default: out.default } : null
}

export async function mergeSnapshotRules(
  rules: readonly unknown[],
  incoming: readonly unknown[]
): Promise<{ rules: SnapshotRule[]; changed: string[] } | null> {
  const out = await call<{ ok: true; rules: SnapshotRule[]; changed: string[] }>({
    op: "merge",
    rules,
    rule: incoming
  })
  return out.ok ? { rules: out.rules, changed: out.changed } : null
}
