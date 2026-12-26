/**
 * EN: Validate and normalize snapshot store/path tokens for `--open-url` / `--open-file`.
 * JA: `--open-url` / `--open-file` 用の snapshot store/path を検証・正規化する。
 */

export type SnapshotOpenStore = "internal" | "bridge"

export type SnapshotOpenTarget = {
  store: SnapshotOpenStore
  path: string
}

const MAX_PATH_BYTES = 192

export function isSafeSnapshotPath(path: string): boolean {
  if (path.length === 0 || path.length > MAX_PATH_BYTES) {
    return false
  }
  if (path.startsWith("/") || path.includes("\\") || path.includes("..")) {
    return false
  }
  return /^[A-Za-z0-9._/-]+$/.test(path)
}

export function parseSnapshotOpenStore(raw: string): SnapshotOpenStore | null {
  const store = raw.trim().toLowerCase()
  if (store === "internal" || store === "bridge") {
    return store
  }
  return null
}

/** EN: Candidate relative paths that may identify the same snapshot document. */
export function snapshotPathCandidates(store: SnapshotOpenStore, path: string): string[] {
  const trimmed = path.trim()
  const out: string[] = []
  const push = (value: string) => {
    if (value.length > 0 && !out.includes(value)) {
      out.push(value)
    }
  }
  push(trimmed)
  if (store === "bridge") {
    const bridgePrefix = /^bridge\/(chrome|brave|firefox)\//.exec(trimmed)
    if (bridgePrefix) {
      push(trimmed.slice(bridgePrefix[0].length))
    }
    if (!trimmed.startsWith("snapshots/") && !trimmed.includes("/")) {
      push(`snapshots/${trimmed}`)
    }
  }
  if (store === "internal" && trimmed.startsWith("snapshots/")) {
    push(trimmed.slice("snapshots/".length))
  }
  return out
}

/** EN: Last path segment when it is a snapshot Markdown file name. */
export function snapshotMarkdownFileName(path: string): string | null {
  const trimmed = path.trim()
  if (trimmed.includes("..") || trimmed.includes("\\")) {
    return null
  }
  const slash = trimmed.lastIndexOf("/")
  const name = slash >= 0 ? trimmed.slice(slash + 1) : trimmed
  if (name.length < 4 || name.length > 184 || !name.endsWith(".md")) {
    return null
  }
  const stem = name.slice(0, name.length - 3)
  if (stem.length === 0) {
    return null
  }
  if (!/^[A-Za-z0-9._-]+$/.test(stem)) {
    return null
  }
  return name
}

export function snapshotPathsMatch(
  store: SnapshotOpenStore,
  requested: string,
  actual: string
): boolean {
  const wanted = snapshotPathCandidates(store, requested)
  const have = snapshotPathCandidates(store, actual)
  for (const left of wanted) {
    if (have.includes(left)) {
      return true
    }
  }
  return false
}
