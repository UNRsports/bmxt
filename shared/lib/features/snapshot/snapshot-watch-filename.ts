const MAX_HOST_SLUG = 40

function hostSlugFromUrl(url: string): string {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "")
    const slug = host.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "")
    if (slug.length > 0) {
      return slug.slice(0, MAX_HOST_SLUG)
    }
  } catch {
    /* ignore */
  }
  return "page"
}

/** EN: FNV-1a 32-bit hex of the canonical watch URL. */
export function snapshotWatchUrlHash(url: string): string {
  let hash = 0x811c9dc5
  for (let i = 0; i < url.length; i += 1) {
    hash ^= url.charCodeAt(i)
    hash = Math.imul(hash, 0x01000193)
  }
  return (hash >>> 0).toString(16).padStart(8, "0")
}

export function buildSnapshotWatchFileName(url: string): string {
  return `watch-${hostSlugFromUrl(url)}-${snapshotWatchUrlHash(url)}.md`
}

export function isSnapshotWatchFileName(fileName: string): boolean {
  return /^watch-[a-z0-9-]+-[0-9a-f]{8}\.md$/.test(fileName)
}
