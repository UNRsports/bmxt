export const SNAPSHOT_WATCH_SCROLL_SETTLE_MS = 400
export const SNAPSHOT_WATCH_MUTATION_DEBOUNCE_MS = 1500

export function snapshotWatchTextFingerprint(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

/** EN: Short digest of a fingerprint, stored with a watch registration. */
export async function snapshotWatchFingerprintDigest(fingerprint: string): Promise<string> {
  if (fingerprint.length === 0) {
    return ""
  }
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(fingerprint))
  let out = ""
  for (const byte of new Uint8Array(digest)) {
    out += byte.toString(16).padStart(2, "0")
  }
  return out
}
