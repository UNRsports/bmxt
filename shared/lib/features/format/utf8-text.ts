/**
 * EN: UTF-8 length helpers. Every BMXt length limit (wire fields, frames, chunks, local inputs,
 *     storage, display clips, processing budgets) is counted in UTF-8 bytes (todo §40). These
 *     helpers count without allocating and cut only between code points, so a surrogate pair is
 *     never split. A lone surrogate counts as 3 bytes (the U+FFFD it becomes when encoded).
 * JA: UTF-8 の長さの共通部品。BMXt の長さの上限（wire のフィールド · フレーム · 分割 · ローカルの
 *     入力 · 保存 · 表示の切り詰め · 処理の予算）はすべて UTF-8 バイトで数える（todo §40）。
 *     コピーせずに数え、コードポイントの境目でだけ切るのでサロゲートペアを裂かない。
 *     対になっていないサロゲートは 3 バイト（符号化で U+FFFD になるため）。
 */

/** EN: Longest UTF-8 encoding of one code point. Clipping drops fewer bytes than this. */
export const MAX_UTF8_CHAR_BYTES = 4

const ELLIPSIS = "…"
/** EN: UTF-8 bytes of "…". */
export const ELLIPSIS_BYTES = 3

function isHighSurrogate(unit: number): boolean {
  return unit >= 0xd800 && unit <= 0xdbff
}

function isLowSurrogate(unit: number): boolean {
  return unit >= 0xdc00 && unit <= 0xdfff
}

/**
 * EN: UTF-8 bytes of the code point starting at `index`, and how many UTF-16 units it uses.
 * JA: `index` から始まるコードポイントの UTF-8 バイト数と、使う UTF-16 単位数。
 */
/** EN: UTF-8 bytes of the code point starting at `index`. */
function codePointBytesAt(text: string, index: number): number {
  const unit = text.charCodeAt(index)
  if (unit < 0x80) {
    return 1
  }
  if (unit < 0x800) {
    return 2
  }
  if (isHighSurrogate(unit) && index + 1 < text.length && isLowSurrogate(text.charCodeAt(index + 1))) {
    return 4
  }
  return 3
}

/** EN: UTF-16 units used by a code point of `bytes` UTF-8 bytes. */
function unitsOf(bytes: number): number {
  return bytes === 4 ? 2 : 1
}

/** EN: UTF-8 byte length of `text`. */
export function utf8ByteLength(text: string): number {
  let bytes = 0
  let index = 0
  while (index < text.length) {
    const size = codePointBytesAt(text, index)
    bytes += size
    index += unitsOf(size)
  }
  return bytes
}

/** EN: True when `text` is longer than `maxBytes` UTF-8 bytes (stops counting early). */
export function exceedsUtf8Bytes(text: string, maxBytes: number): boolean {
  if (text.length > maxBytes) {
    // EN: Every UTF-16 unit is at least one UTF-8 byte.
    return true
  }
  if (text.length * 3 <= maxBytes) {
    // EN: Every UTF-16 unit is at most three UTF-8 bytes.
    return false
  }
  let bytes = 0
  let index = 0
  while (index < text.length) {
    const size = codePointBytesAt(text, index)
    bytes += size
    if (bytes > maxBytes) {
      return true
    }
    index += unitsOf(size)
  }
  return false
}

/**
 * EN: Longest prefix of `text` that fits in `maxBytes` UTF-8 bytes, cut between code points.
 * JA: `maxBytes` バイトに収まる最長の先頭部分（コードポイントの境目で切る）。
 */
export function clipUtf8(text: string, maxBytes: number): string {
  if (!exceedsUtf8Bytes(text, maxBytes)) {
    return text
  }
  let bytes = 0
  let index = 0
  while (index < text.length) {
    const size = codePointBytesAt(text, index)
    if (bytes + size > maxBytes) {
      break
    }
    bytes += size
    index += unitsOf(size)
  }
  return text.slice(0, index)
}

/**
 * EN: Longest suffix of `text` that fits in `maxBytes` UTF-8 bytes, cut between code points.
 * JA: `maxBytes` バイトに収まる最長の末尾部分（コードポイントの境目で切る）。
 */
export function clipUtf8End(text: string, maxBytes: number): string {
  if (!exceedsUtf8Bytes(text, maxBytes)) {
    return text
  }
  let bytes = 0
  let index = text.length
  while (index > 0) {
    const last = text.charCodeAt(index - 1)
    let cpBytes = 3
    let cpUnits = 1
    if (last < 0x80) {
      cpBytes = 1
    } else if (last < 0x800) {
      cpBytes = 2
    } else if (isLowSurrogate(last) && index >= 2 && isHighSurrogate(text.charCodeAt(index - 2))) {
      cpBytes = 4
      cpUnits = 2
    }
    if (bytes + cpBytes > maxBytes) {
      break
    }
    bytes += cpBytes
    index -= cpUnits
  }
  return text.slice(index)
}

/**
 * EN: Like `clipUtf8`, but a clipped result ends with "…" and still fits in `maxBytes`.
 * JA: `clipUtf8` と同じだが、切った場合は末尾を「…」にし、それを含めて `maxBytes` に収める。
 */
export function clipUtf8WithEllipsis(text: string, maxBytes: number): string {
  if (!exceedsUtf8Bytes(text, maxBytes)) {
    return text
  }
  if (maxBytes < ELLIPSIS_BYTES) {
    return clipUtf8(text, maxBytes)
  }
  return `${clipUtf8(text, maxBytes - ELLIPSIS_BYTES)}${ELLIPSIS}`
}

/**
 * EN: Split `text` into pieces of at most `maxBytes` UTF-8 bytes each, cut between code points.
 *     `maxBytes` must be at least 4 (the largest code point). Empty text gives no pieces.
 * JA: `text` を各 `maxBytes` バイト以下に分割する（コードポイントの境目で切る）。
 *     `maxBytes` は 4 以上（最大のコードポイント）。空文字列は 0 個。
 */
export function splitUtf8(text: string, maxBytes: number): string[] {
  if (!Number.isInteger(maxBytes) || maxBytes < 4) {
    throw new RangeError("splitUtf8: maxBytes must be an integer >= 4")
  }
  const pieces: string[] = []
  let start = 0
  let bytes = 0
  let index = 0
  while (index < text.length) {
    const size = codePointBytesAt(text, index)
    if (bytes + size > maxBytes) {
      pieces.push(text.slice(start, index))
      start = index
      bytes = 0
    }
    bytes += size
    index += unitsOf(size)
  }
  if (start < text.length) {
    pieces.push(text.slice(start))
  }
  return pieces
}

/**
 * EN: Replace lone surrogates with U+FFFD so the text is valid Unicode. Strings sent on the wire
 *     MUST be well-formed (§3): a lone surrogate is written as `\udXXX` by JSON.stringify and the
 *     Rust reader rejects the whole frame.
 * JA: 対になっていないサロゲートを U+FFFD に置き換え、正しい Unicode にする。wire で送る文字列は
 *     正しい形でなければならない（§3）。JSON.stringify は `\udXXX` と書き、Rust 側はフレームごと拒否する。
 */
export function toWellFormedText(text: string): string {
  if (isWellFormedText(text)) {
    return text
  }
  let out = ""
  let index = 0
  while (index < text.length) {
    const unit = text.charCodeAt(index)
    if (isHighSurrogate(unit) && index + 1 < text.length && isLowSurrogate(text.charCodeAt(index + 1))) {
      out += text.slice(index, index + 2)
      index += 2
      continue
    }
    if (isHighSurrogate(unit) || isLowSurrogate(unit)) {
      out += "\ufffd"
      index += 1
      continue
    }
    out += text[index]
    index += 1
  }
  return out
}

/** EN: True when `text` has no lone surrogate. */
export function isWellFormedText(text: string): boolean {
  let index = 0
  while (index < text.length) {
    const unit = text.charCodeAt(index)
    if (isHighSurrogate(unit)) {
      if (index + 1 < text.length && isLowSurrogate(text.charCodeAt(index + 1))) {
        index += 2
        continue
      }
      return false
    }
    if (isLowSurrogate(unit)) {
      return false
    }
    index += 1
  }
  return true
}
