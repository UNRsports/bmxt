import type { SnapshotWatchCaptureMode } from "./snapshot-watch-title-mark.ts"
import { stripSnapshotWatchTitleMark } from "./snapshot-watch-title-mark.ts"

export function buildSnapshotWatchMarkdown(input: {
  title: string
  url: string
  savedAt: string
  capture: SnapshotWatchCaptureMode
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
    `capture: ${input.capture}`,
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
