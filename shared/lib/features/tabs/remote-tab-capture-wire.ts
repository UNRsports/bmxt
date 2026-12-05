/**
 * EN: Pack JPEG base64 into DataChannel-sized `tab_capture` chunks.
 * JA: JPEG base64 を DataChannel サイズの `tab_capture` チャンクへ分割する。
 */

import {
  SEARCH_WIRE_CHUNK_TARGET_BYTES,
  SEARCH_WIRE_SOFT_CAP_BYTES
} from "../search/peer/remote-search-wire-limits.ts"

export function utf8ByteLength(text: string): number {
  return new TextEncoder().encode(text).length
}

type TabCaptureResultEnvelope = {
  type: "tab_capture_result"
  id: string
  replyTo: string
  from: string
  ok: boolean
  detail: string | null
  mime: string
  data: string
}

type TabCaptureChunkEnvelope = {
  type: "tab_capture_chunk"
  id: string
  replyTo: string
  from: string
  ok: boolean
  detail: string | null
  seq: number
  eof: boolean
  mime: string
  data: string
}

function resultProbeBytes(mime: string, data: string): number {
  const probe: TabCaptureResultEnvelope = {
    type: "tab_capture_result",
    id: "probe",
    replyTo: "probe",
    from: "probe",
    ok: true,
    detail: null,
    mime,
    data
  }
  return utf8ByteLength(JSON.stringify(probe))
}

function chunkProbeBytes(
  mime: string,
  data: string,
  seq: number,
  eof: boolean
): number {
  const probe: TabCaptureChunkEnvelope = {
    type: "tab_capture_chunk",
    id: "probe",
    replyTo: "probe",
    from: "probe",
    ok: true,
    detail: null,
    seq,
    eof,
    mime,
    data
  }
  return utf8ByteLength(JSON.stringify(probe))
}

/**
 * EN: True when the full payload fits a single `tab_capture_result`.
 * JA: 全体が単発 `tab_capture_result` に収まるとき true。
 */
export function tabCaptureFitsSingleResult(
  mime: string,
  data: string,
  softCapBytes: number = SEARCH_WIRE_SOFT_CAP_BYTES
): boolean {
  return resultProbeBytes(mime, data) <= softCapBytes
}

export type RemoteTabCaptureWireChunk = {
  seq: number
  eof: boolean
  mime: string
  data: string
}

/**
 * EN: Split base64 into ordered chunks under the UTF-8 target.
 * JA: base64 をチャンク UTF-8 目標以下の順序付き断片に分割する。
 */
export function packTabCaptureDataIntoChunks(
  mime: string,
  data: string,
  targetBytes: number = SEARCH_WIRE_CHUNK_TARGET_BYTES
): RemoteTabCaptureWireChunk[] {
  if (data.length === 0) {
    return [{ seq: 0, eof: true, mime, data: "" }]
  }

  const chunks: RemoteTabCaptureWireChunk[] = []
  let offset = 0
  let seq = 0

  while (offset < data.length) {
    let low = 1
    let high = data.length - offset
    let best = 1

    while (low <= high) {
      const mid = Math.floor((low + high) / 2)
      const slice = data.slice(offset, offset + mid)
      const eof = offset + mid >= data.length
      const mimeForProbe = seq === 0 ? mime : ""
      if (chunkProbeBytes(mimeForProbe, slice, seq, eof) <= targetBytes) {
        best = mid
        low = mid + 1
      } else {
        high = mid - 1
      }
    }

    const take = Math.max(1, best)
    let slice = data.slice(offset, offset + take)
    offset += take
    const eof = offset >= data.length
    const mimeOut = seq === 0 ? mime : ""
    if (chunkProbeBytes(mimeOut, slice, seq, eof) > SEARCH_WIRE_SOFT_CAP_BYTES) {
      // EN: Soft-cap defense — shrink fragment aggressively.
      while (
        slice.length > 0 &&
        chunkProbeBytes(mimeOut, slice, seq, eof) > SEARCH_WIRE_SOFT_CAP_BYTES
      ) {
        slice = slice.slice(0, Math.max(0, Math.floor(slice.length * 0.5)))
      }
    }
    chunks.push({ seq, eof, mime: mimeOut, data: slice })
    seq += 1
  }

  if (chunks.length === 0) {
    return [{ seq: 0, eof: true, mime, data: "" }]
  }
  const last = chunks[chunks.length - 1]!
  if (!last.eof) {
    chunks[chunks.length - 1] = { ...last, eof: true }
  }
  return chunks
}
