import { SNAPSHOT_RULES_STORAGE_KEY } from "../extension-storage/keys.ts"
import {
  hasUnknownSnapshotStoreVersion,
  UnknownSnapshotStoreVersionError
} from "./snapshot-bundle-layout.ts"
import {
  listValidSnapshotRules,
  mergeSnapshotRules,
  planSnapshotRuleDelete,
  planSnapshotRuleUpsert,
  resolveSnapshotRule,
  snapshotRuleCandidates,
  type SnapshotRuleFailure,
  type SnapshotRuleItem
} from "./snapshot-rule-core.ts"
import type { SnapshotRule } from "./snapshot-rule-types.ts"
import { SNAPSHOT_RULE_MAX_ENTRIES, SNAPSHOT_RULE_VERSION, SNAPSHOT_STORE_VERSION } from "./snapshot-spec.gen.ts"
import { normalizeSnapshotWatchUrl } from "./snapshot-watch-url.ts"

type RuleStore = {
  version: number
  rules: unknown[]
}

async function loadRaw(): Promise<unknown> {
  const result = await chrome.storage.local.get(SNAPSHOT_RULES_STORAGE_KEY)
  return result[SNAPSHOT_RULES_STORAGE_KEY]
}

function entriesOf(raw: unknown): unknown[] {
  if (!raw || typeof raw !== "object") {
    return []
  }
  const o = raw as Partial<RuleStore>
  if (o.version !== SNAPSHOT_STORE_VERSION || !Array.isArray(o.rules)) {
    return []
  }
  return o.rules.slice(0, SNAPSHOT_RULE_MAX_ENTRIES * 2)
}

/** EN: Rules of an unknown version stay stored untouched. */
function unknownVersionRules(entries: readonly unknown[]): unknown[] {
  return entries.filter((entry) => {
    if (!entry || typeof entry !== "object") {
      return false
    }
    const version = (entry as { version?: unknown }).version
    return typeof version === "number" && version !== SNAPSHOT_RULE_VERSION
  })
}

function hasUnknownRuleWithId(entries: readonly unknown[], id: string): boolean {
  return unknownVersionRules(entries).some((entry) => (entry as { id?: unknown }).id === id)
}

async function saveRules(previous: readonly unknown[], next: readonly SnapshotRule[]): Promise<void> {
  const store: RuleStore = {
    version: SNAPSHOT_STORE_VERSION,
    rules: [...next, ...unknownVersionRules(previous)]
  }
  await chrome.storage.local.set({ [SNAPSHOT_RULES_STORAGE_KEY]: store })
}

function randomNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(4))
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")
}

export async function listSnapshotRules(): Promise<SnapshotRuleItem[]> {
  const entries = entriesOf(await loadRaw())
  if (entries.length === 0) {
    return []
  }
  return listValidSnapshotRules(entries)
}

export async function findSnapshotRule(id: string): Promise<SnapshotRuleItem | null> {
  const items = await listSnapshotRules()
  return items.find((item) => item.rule.id === id) ?? null
}

export async function resolveSnapshotRuleForUrl(
  id: string,
  urlRaw: string
): Promise<{ ok: true; item: SnapshotRuleItem } | SnapshotRuleFailure> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return { ok: false, reason: "out_of_scope" }
  }
  return resolveSnapshotRule(entriesOf(await loadRaw()), id, url)
}

export async function snapshotRuleCandidatesForUrl(urlRaw: string): Promise<SnapshotRuleItem[]> {
  const url = normalizeSnapshotWatchUrl(urlRaw)
  if (!url) {
    return []
  }
  return snapshotRuleCandidates(entriesOf(await loadRaw()), url)
}

export async function upsertSnapshotRule(
  draft: SnapshotRule
): Promise<{ ok: true; updated: boolean; saved: SnapshotRuleItem } | SnapshotRuleFailure> {
  const raw = await loadRaw()
  if (hasUnknownSnapshotStoreVersion(raw)) {
    return { ok: false, reason: "unknown_store_version" }
  }
  const entries = entriesOf(raw)
  if (draft.id.length > 0 && hasUnknownRuleWithId(entries, draft.id)) {
    return { ok: false, reason: "unknown_store_version" }
  }
  const url = normalizeSnapshotWatchUrl(draft.url)
  if (!url) {
    return { ok: false, reason: "invalid" }
  }
  const plan = await planSnapshotRuleUpsert({
    rules: entries,
    draft: { ...draft, url },
    nonce: randomNonce(),
    now: new Date().toISOString()
  })
  if (!plan.ok) {
    return plan
  }
  await saveRules(entries, plan.rules)
  return { ok: true, updated: plan.updated, saved: plan.saved }
}

export async function deleteSnapshotRule(
  id: string
): Promise<{ ok: true; removed: SnapshotRuleItem } | SnapshotRuleFailure> {
  const raw = await loadRaw()
  if (hasUnknownSnapshotStoreVersion(raw)) {
    return { ok: false, reason: "unknown_store_version" }
  }
  const entries = entriesOf(raw)
  const plan = await planSnapshotRuleDelete(entries, id)
  if (!plan.ok) {
    return plan
  }
  await saveRules(entries, plan.rules)
  return { ok: true, removed: plan.removed }
}

/** EN: Overlay rules read from disk. Returns the ids whose content changed. */
export async function overlaySnapshotRules(incoming: readonly unknown[]): Promise<string[]> {
  if (incoming.length === 0) {
    return []
  }
  const raw = await loadRaw()
  if (hasUnknownSnapshotStoreVersion(raw)) {
    throw new UnknownSnapshotStoreVersionError(SNAPSHOT_RULES_STORAGE_KEY)
  }
  const entries = entriesOf(raw)
  const accepted = incoming.filter((entry) => {
    const id = (entry as { id?: unknown } | null)?.id
    return typeof id === "string" && !hasUnknownRuleWithId(entries, id)
  })
  const merged = await mergeSnapshotRules(entries, accepted)
  if (!merged) {
    return []
  }
  await saveRules(entries, merged.rules)
  return merged.changed
}
