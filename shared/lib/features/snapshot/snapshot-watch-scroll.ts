export const SNAPSHOT_WATCH_SCROLL_SETTLE_MS = 400
export const SNAPSHOT_WATCH_MUTATION_DEBOUNCE_MS = 1500

export function snapshotWatchTextFingerprint(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}
