/**
 * EN: Text framing for `snapshot_query` / `snapshot_ops` replies.
 * JA: `snapshot_query` / `snapshot_ops` 応答の本文の分割。
 */

import { clipUtf8, splitUtf8, toWellFormedText } from "../format/utf8-text.ts"
import { SNAPSHOT_QUERY_CHUNK_BYTES } from "../sync/wire/wire.gen.ts"

/** EN: Well-formed text without control characters (tab and line breaks stay). */
export function snapshotWireText(text: string, maxBytes: number): string {
  const clean = toWellFormedText(text).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f]/g, "")
  return clipUtf8(clean, maxBytes)
}

export type SnapshotQueryChunk = { seq: number; eof: boolean; text: string }

export function packSnapshotQueryChunks(text: string): SnapshotQueryChunk[] {
  const pieces = splitUtf8(text, SNAPSHOT_QUERY_CHUNK_BYTES)
  if (pieces.length === 0) {
    return [{ seq: 0, eof: true, text: "" }]
  }
  return pieces.map((piece, seq) => ({ seq, eof: seq === pieces.length - 1, text: piece }))
}
