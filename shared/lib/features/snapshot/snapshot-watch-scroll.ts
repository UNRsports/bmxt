export const SNAPSHOT_WATCH_SCROLL_SETTLE_MS = 400
export const SNAPSHOT_WATCH_MUTATION_DEBOUNCE_MS = 1500

export function snapshotWatchScrollMovedEnough(
  previousTop: number,
  nextTop: number,
  clientHeight: number
): boolean {
  const height = clientHeight > 0 ? clientHeight : 1
  return Math.abs(nextTop - previousTop) >= height * 0.5
}

export function snapshotWatchTextFingerprint(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}
