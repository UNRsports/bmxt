import { resolveSnapshotTargetTab } from "./snapshot-resolve-tab"
import type { SnapshotRuleCompletionZone } from "./snapshot-rule-completion.ts"
import type { SnapshotRuleItem } from "./snapshot-rule-core.ts"
import { listSnapshotRules, snapshotRuleCandidatesForUrl } from "./snapshot-rule-store.ts"

export async function listSnapshotRuleCandidates(
  zone: SnapshotRuleCompletionZone,
  sessionId: string
): Promise<SnapshotRuleItem[]> {
  let items: SnapshotRuleItem[]
  if (zone.kind === "all") {
    items = await listSnapshotRules()
  } else {
    const tab = await resolveSnapshotTargetTab(zone.tabId, { sessionId })
    items = tab?.url ? await snapshotRuleCandidatesForUrl(tab.url) : []
  }
  const needle = zone.prefix.trim().toLowerCase()
  if (needle.length === 0) {
    return items
  }
  return items.filter(
    (item) => item.rule.id.includes(needle) || item.rule.url.toLowerCase().includes(needle)
  )
}
