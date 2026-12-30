import {
  hasSnapshotFrontmatter,
  hasSnapshotRuleStamp,
  snapshotRuleFrontmatter,
  isWritableSnapshot,
  snapshotFrontmatterValue,
  stripSnapshotFrontmatter
} from "./snapshot-markdown.ts"
import {
  SNAPSHOT_CACHE_SOURCE,
  SNAPSHOT_CAPTURE_DEFAULT,
  SNAPSHOT_SOURCE,
  SNAPSHOT_SPEC_VERSION,
  SNAPSHOT_WATCH_KIND
} from "./snapshot-spec.gen.ts"
import type { SnapshotRuleStamp } from "./snapshot-rule-types.ts"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"

export function buildSnapshotWatchMarkdown(input: {
  title: string
  url: string
  savedAt: string
  bodyText: string
  capture?: string
  rule?: SnapshotRuleStamp
}): string {
  const title = stripSnapshotWatchTitleMark(input.title).trim() || "(no title)"
  const capture = input.capture ?? SNAPSHOT_CAPTURE_DEFAULT
  const lines = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `url: ${JSON.stringify(input.url.trim())}`,
    `savedAt: ${JSON.stringify(input.savedAt)}`,
    `source: ${SNAPSHOT_SOURCE}`,
    `snapshotSpec: ${SNAPSHOT_SPEC_VERSION}`,
    `watch: ${SNAPSHOT_WATCH_KIND}`,
    `capture: ${capture}`,
    ...snapshotRuleFrontmatter(input.rule),
    "---",
    "",
    `# ${title}`,
    ""
  ]
  const body = input.bodyText.trim()
  if (body.length > 0) {
    lines.push(body)
  }
  return lines.join("\n")
}

export function snapshotWatchMarkdownBody(markdown: string): string {
  if (!hasSnapshotFrontmatter(markdown)) {
    return markdown.replace(/^# .*\n+/, "").trim()
  }
  return stripSnapshotFrontmatter(markdown)
    .replace(/^\n+/, "")
    .replace(/^# .*\n+/, "")
    .trim()
}

/** EN: Body to resume from, or `null` when the stored file must not be rewritten. */
export function resumableSnapshotWatchBody(
  markdown: string,
  url: string,
  capture: string,
  rule?: SnapshotRuleStamp
): string | null {
  if (!isWritableSnapshot(markdown)) {
    return null
  }
  if (snapshotFrontmatterValue(markdown, "watch") !== SNAPSHOT_WATCH_KIND) {
    return null
  }
  if (snapshotFrontmatterValue(markdown, "capture") !== capture) {
    return null
  }
  if (snapshotFrontmatterValue(markdown, "url") !== url) {
    return null
  }
  if (!hasSnapshotRuleStamp(markdown, rule)) {
    return null
  }
  return snapshotWatchMarkdownBody(markdown)
}

export function buildSnapshotWatchCacheMarkdown(input: {
  url: string
  capturedAt: string
  text: string
  capture?: string
  rule?: SnapshotRuleStamp
}): string {
  const capture = input.capture ?? SNAPSHOT_CAPTURE_DEFAULT
  return [
    "---",
    `url: ${JSON.stringify(input.url)}`,
    `capturedAt: ${JSON.stringify(input.capturedAt)}`,
    `source: ${SNAPSHOT_CACHE_SOURCE}`,
    `snapshotSpec: ${SNAPSHOT_SPEC_VERSION}`,
    `capture: ${capture}`,
    ...snapshotRuleFrontmatter(input.rule),
    "---",
    "",
    input.text
  ].join("\n")
}

export function snapshotWatchCacheMarkdownBody(markdown: string): string {
  if (!hasSnapshotFrontmatter(markdown)) {
    return markdown.trim()
  }
  return stripSnapshotFrontmatter(markdown).replace(/^\n+/, "").trim()
}
