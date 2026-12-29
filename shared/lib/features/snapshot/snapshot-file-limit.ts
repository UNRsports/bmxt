import { exceedsUtf8Bytes } from "../format/utf8-text.ts"
import { SNAPSHOT_FILE_MAX_BYTES } from "./snapshot-spec.gen.ts"

export class SnapshotFileTooLargeError extends Error {
  constructor(fileName: string) {
    super(`snapshot file is too large: ${fileName}`)
    this.name = "SnapshotFileTooLargeError"
  }
}

export function isSnapshotFileWithinLimit(bytes: number): boolean {
  return bytes <= SNAPSHOT_FILE_MAX_BYTES
}

export function assertSnapshotFileFits(text: string): void {
  if (exceedsUtf8Bytes(text, SNAPSHOT_FILE_MAX_BYTES)) {
    throw new SnapshotFileTooLargeError("too_large")
  }
}
