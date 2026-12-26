import { isScriptablePageUrl } from "../url/is-scriptable-page-url.ts"

/**
 * EN: Canonical absolute URL key for snapshot watch (`origin + pathname + search + hash`).
 * JA: snapshot watch の絶対 URL キー（`origin + pathname + search + hash`）。
 */
export function normalizeSnapshotWatchUrl(raw: string | undefined): string | null {
  if (!raw || !isScriptablePageUrl(raw)) {
    return null
  }
  try {
    const parsed = new URL(raw)
    return `${parsed.origin}${parsed.pathname}${parsed.search}${parsed.hash}`
  } catch {
    return null
  }
}

export function snapshotWatchUrlsEqual(left: string | undefined, right: string | undefined): boolean {
  const a = normalizeSnapshotWatchUrl(left)
  const b = normalizeSnapshotWatchUrl(right)
  return a !== null && a === b
}
