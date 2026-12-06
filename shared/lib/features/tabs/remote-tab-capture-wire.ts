/**
 * EN: Pack DOM view-map JPEG (+ inventory) into DataChannel-sized `tab_capture` chunks.
 * JA: DOM 模式図 JPEG（+ inventory）を DataChannel サイズの `tab_capture` チャンクへ分割する。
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
  inventory: string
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
  inventory: string
}

function resultProbeBytes(mime: string, data: string, inventory: string): number {
  const probe: TabCaptureResultEnvelope = {
    type: "tab_capture_result",
    id: "probe",
    replyTo: "probe",
    from: "probe",
    ok: true,
    detail: null,
    mime,
    data,
    inventory
  }
  return utf8ByteLength(JSON.stringify(probe))
}

function chunkProbeBytes(
  mime: string,
  data: string,
  inventory: string,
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
    data,
    inventory
  }
  return utf8ByteLength(JSON.stringify(probe))
}

/**
 * EN: True when mime + data + inventory fit a single `tab_capture_result`.
 * JA: mime + data + inventory が単発 `tab_capture_result` に収まるとき true。
 */
export function tabCaptureFitsSingleResult(
  mime: string,
  data: string,
  inventory: string = "",
  softCapBytes: number = SEARCH_WIRE_SOFT_CAP_BYTES
): boolean {
  return resultProbeBytes(mime, data, inventory) <= softCapBytes
}

export type RemoteTabCaptureWireChunk = {
  seq: number
  eof: boolean
  mime: string
  data: string
  inventory: string
}

/**
 * EN: Split base64 into ordered chunks; inventory rides on seq 0 only.
 * JA: base64 を順序付き断片に分割し、inventory は seq 0 のみに載せる。
 */
export function packTabCaptureDataIntoChunks(
  mime: string,
  data: string,
  inventory: string = "",
  targetBytes: number = SEARCH_WIRE_CHUNK_TARGET_BYTES
): RemoteTabCaptureWireChunk[] {
  if (data.length === 0) {
    return [{ seq: 0, eof: true, mime, data: "", inventory }]
  }

  const chunks: RemoteTabCaptureWireChunk[] = []
  let offset = 0
  let seq = 0

  while (offset < data.length) {
    let low = 1
    let high = data.length - offset
    let best = 1
    const inventoryForProbe = seq === 0 ? inventory : ""

    while (low <= high) {
      const mid = Math.floor((low + high) / 2)
      const slice = data.slice(offset, offset + mid)
      const eof = offset + mid >= data.length
      const mimeForProbe = seq === 0 ? mime : ""
      if (
        chunkProbeBytes(mimeForProbe, slice, inventoryForProbe, seq, eof) <= targetBytes
      ) {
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
    const inventoryOut = seq === 0 ? inventory : ""
    if (
      chunkProbeBytes(mimeOut, slice, inventoryOut, seq, eof) > SEARCH_WIRE_SOFT_CAP_BYTES
    ) {
      while (
        slice.length > 0 &&
        chunkProbeBytes(mimeOut, slice, inventoryOut, seq, eof) > SEARCH_WIRE_SOFT_CAP_BYTES
      ) {
        slice = slice.slice(0, Math.max(0, Math.floor(slice.length * 0.5)))
      }
    }
    chunks.push({ seq, eof, mime: mimeOut, data: slice, inventory: inventoryOut })
    seq += 1
  }

  if (chunks.length === 0) {
    return [{ seq: 0, eof: true, mime, data: "", inventory }]
  }
  const last = chunks[chunks.length - 1]!
  if (!last.eof) {
    chunks[chunks.length - 1] = { ...last, eof: true }
  }
  return chunks
}
