import { SNAPSHOT_SOURCE, SNAPSHOT_SPEC_VERSION } from "./snapshot-spec.gen.ts"
import type { SnapshotSaveInput } from "./snapshot-types"

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?\r?\n)?---(?:\r?\n|$)/

function frontmatterBlock(markdown: string): string | null {
  const match = FRONTMATTER_RE.exec(markdown)
  if (!match) {
    return null
  }
  return match[1] ?? ""
}

/** EN: Value of one frontmatter key, or `null` when the block or key is absent. */
export function snapshotFrontmatterValue(markdown: string, key: string): string | null {
  const block = frontmatterBlock(markdown)
  if (block === null) {
    return null
  }
  const prefix = `${key}:`
  for (const line of block.split(/\r?\n/)) {
    if (!line.startsWith(prefix)) {
      continue
    }
    const raw = line.slice(prefix.length).trim()
    if (raw.length === 0) {
      continue
    }
    if (raw.length >= 2 && raw.startsWith('"') && raw.endsWith('"')) {
      try {
        const parsed: unknown = JSON.parse(raw)
        if (typeof parsed === "string") {
          return parsed
        }
      } catch {
        /* fall through to the bare inner text */
      }
      return raw.slice(1, -1)
    }
    return raw
  }
  return null
}

export function parseSnapshotVersion(raw: string): number | null {
  if (!/^[1-9][0-9]{0,5}$/.test(raw)) {
    return null
  }
  return Number(raw)
}

/** EN: Spec version of a document. A missing field is version 1; a malformed one is `null`. */
export function snapshotSpecVersion(markdown: string): number | null {
  const raw = snapshotFrontmatterValue(markdown, "snapshotSpec")
  if (raw === null) {
    return 1
  }
  return parseSnapshotVersion(raw)
}

/** EN: Only documents of this spec version may be rewritten. */
export function isWritableSnapshot(markdown: string): boolean {
  return snapshotSpecVersion(markdown) === SNAPSHOT_SPEC_VERSION
}

/** EN: Whether `next` may replace `existing` without destroying an unknown spec version. */
export function canOverwriteSnapshot(existing: string | null, next: string): boolean {
  if (existing === null || existing === next) {
    return true
  }
  return isWritableSnapshot(existing)
}

export function assertSnapshotOverwritable(existing: string | null, next: string, fileName: string): void {
  if (!canOverwriteSnapshot(existing, next)) {
    throw new Error(`snapshot has an unknown spec version: ${fileName}`)
  }
}

export function stripSnapshotFrontmatter(markdown: string): string {
  return markdown.replace(FRONTMATTER_RE, "")
}

export function hasSnapshotFrontmatter(markdown: string): boolean {
  return FRONTMATTER_RE.test(markdown)
}

/** EN: Optional frontmatter lines naming the rule used for a capture. */
export function snapshotRuleFrontmatter(rule: { id: string; hash: string } | undefined): string[] {
  if (!rule) {
    return []
  }
  return [`rule: ${rule.id}`, `ruleHash: ${rule.hash}`]
}

export function hasSnapshotRuleStamp(
  markdown: string,
  rule: { id: string; hash: string } | undefined
): boolean {
  const id = snapshotFrontmatterValue(markdown, "rule")
  const hash = snapshotFrontmatterValue(markdown, "ruleHash")
  if (!rule) {
    return id === null && hash === null
  }
  return id === rule.id && hash === rule.hash
}

/** EN: Build Obsidian-friendly Markdown with YAML frontmatter. */
export function buildSnapshotMarkdown(input: SnapshotSaveInput, savedAt: string): string {
  const title = input.title.trim() || "(no title)"
  const url = input.url.trim()
  const body = input.bodyText.trim()
  const lines = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `url: ${JSON.stringify(url)}`,
    `savedAt: ${JSON.stringify(savedAt)}`,
    `source: ${SNAPSHOT_SOURCE}`,
    `snapshotSpec: ${SNAPSHOT_SPEC_VERSION}`,
    ...snapshotRuleFrontmatter(input.rule),
    "---",
    "",
    `# ${title}`,
    ""
  ]
  if (body.length > 0) {
    lines.push(body)
  }
  return lines.join("\n")
}

export function parseSnapshotMarkdownMeta(markdown: string): {
  title: string
  url: string
  savedAt: string
} {
  return {
    title: snapshotFrontmatterValue(markdown, "title") ?? "",
    url: snapshotFrontmatterValue(markdown, "url") ?? "",
    savedAt: snapshotFrontmatterValue(markdown, "savedAt") ?? ""
  }
}

export function snapshotMarkdownBodyLines(markdown: string): string[] {
  const withoutFm = stripSnapshotFrontmatter(markdown)
  return withoutFm.split(/\r?\n/)
}
