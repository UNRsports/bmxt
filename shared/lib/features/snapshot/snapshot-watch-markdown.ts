import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"
import { SNAPSHOT_WATCH_CAPTURE_BODY_DIFF } from "./snapshot-watch-title-mark.ts"

export function buildSnapshotWatchMarkdown(input: {
  title: string
  url: string
  savedAt: string
  bodyText: string
}): string {
  const title = stripSnapshotWatchTitleMark(input.title).trim() || "(no title)"
  const lines = [
    "---",
    `title: ${JSON.stringify(title)}`,
    `url: ${JSON.stringify(input.url.trim())}`,
    `savedAt: ${JSON.stringify(input.savedAt)}`,
    "source: bmxt",
    "watch: exact-url",
    `capture: ${SNAPSHOT_WATCH_CAPTURE_BODY_DIFF}`,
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
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown)
  if (!match) {
    return markdown.replace(/^# .*\n+/, "").trim()
  }
  return markdown
    .slice(match[0].length)
    .replace(/^\n+/, "")
    .replace(/^# .*\n+/, "")
    .trim()
}

export function buildSnapshotWatchCacheMarkdown(input: {
  url: string
  capturedAt: string
  text: string
}): string {
  return [
    "---",
    `url: ${JSON.stringify(input.url)}`,
    `capturedAt: ${JSON.stringify(input.capturedAt)}`,
    "source: bmxt-watch-cache",
    "---",
    "",
    input.text
  ].join("\n")
}

export function snapshotWatchCacheMarkdownBody(markdown: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(markdown)
  if (!match) {
    return markdown.trim()
  }
  return markdown.slice(match[0].length).replace(/^\n+/, "").trim()
}
