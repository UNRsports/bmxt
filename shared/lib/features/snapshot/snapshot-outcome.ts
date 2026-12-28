export type SnapshotOutcome = { ok: boolean; lines: string[] }

export function snapshotSucceeded(lines: string[]): SnapshotOutcome {
  return { ok: true, lines }
}

export function snapshotFailed(lines: string[]): SnapshotOutcome {
  return { ok: false, lines }
}

/** EN: Lines of a text body, keeping blank lines inside it. */
export function snapshotTextLines(text: string): string[] {
  if (text.length === 0) {
    return []
  }
  const lines = text.split(/\r?\n/)
  if (lines[lines.length - 1] === "") {
    lines.pop()
  }
  return lines
}
