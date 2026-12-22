/**
 * EN: Runs via `executeScript({ func })` / content script — no imports and no free
 *     variables (Chrome serializes only the function body; module consts are NOT available).
 *     Collects title + body line hits in-page and returns a compact match list.
 * JA: CS / executeScript 用。import・外スコープ定数禁止（Chrome は関数本体だけ送る）。
 *     ページ内でタイトル／本文ヒットを集め、マッチ配列だけ返す。
 */

export type InPageNeedleMatch = {
  lineNo: number
  snippet: string
  occurrence: number
  globalOccurrence: number
}

export type InPageNeedleMatchCollectResult = {
  title: string
  /** EN: Full innerText size in UTF-8 bytes. JA: innerText 全体の UTF-8 バイト数。 */
  bodyBytes: number
  truncated: boolean
  matches: InPageNeedleMatch[]
}

/**
 * EN: In-page collector. Callers pass positive finite caps from clamp helpers.
 *     `maxTextBytes` and all snippet limits count UTF-8 bytes; cuts fall between whole code points.
 * JA: ページ内コレクタ。呼び出し側で有限の正の上限を渡すこと。
 *     `maxTextBytes` と抜粋の上限は UTF-8 バイトで数え、文字の境目でだけ切る。
 */
export function bmxtCollectPageNeedleMatchesInPage(
  needleRaw: string,
  maxMatches: number,
  maxTextBytes: number
): InPageNeedleMatchCollectResult {
  // EN: All locals must live inside this function — executeScript cannot close over module scope.
  // JA: すべて関数内ローカル。executeScript はモジュールスコープを閉じ込めない。
  const snippetContextBytes = 144
  const snippetMaxBytes = 1500
  const fallbackContextBytes = 288
  const empty: InPageNeedleMatchCollectResult = {
    title: "",
    bodyBytes: 0,
    truncated: false,
    matches: []
  }

  // EN: UTF-8 size of the code point starting at `index` and its UTF-16 unit count.
  //     A lone surrogate counts as U+FFFD (3 bytes).
  // JA: `index` から始まる文字の UTF-8 バイト数と UTF-16 単位数。対のないサロゲートは U+FFFD（3 バイト）。
  const codePointAt = (text: string, index: number): { bytes: number; units: number } => {
    const code = text.charCodeAt(index)
    if (code < 0x80) {
      return { bytes: 1, units: 1 }
    }
    if (code < 0x800) {
      return { bytes: 2, units: 1 }
    }
    if (code >= 0xd800 && code <= 0xdbff && index + 1 < text.length) {
      const next = text.charCodeAt(index + 1)
      if (next >= 0xdc00 && next <= 0xdfff) {
        return { bytes: 4, units: 2 }
      }
    }
    return { bytes: 3, units: 1 }
  }

  const byteLength = (text: string): number => {
    let bytes = 0
    let index = 0
    while (index < text.length) {
      const cp = codePointAt(text, index)
      bytes += cp.bytes
      index += cp.units
    }
    return bytes
  }

  // EN: Largest end index so that text[from, end) fits in `maxBytes`.
  // JA: text[from, end) が `maxBytes` に収まる最大の end。
  const forwardEnd = (text: string, from: number, maxBytes: number): number => {
    let bytes = 0
    let index = from
    while (index < text.length) {
      const cp = codePointAt(text, index)
      if (bytes + cp.bytes > maxBytes) {
        break
      }
      bytes += cp.bytes
      index += cp.units
    }
    return index
  }

  // EN: Smallest start index so that text[start, to) fits in `maxBytes`.
  // JA: text[start, to) が `maxBytes` に収まる最小の start。
  const backwardStart = (text: string, to: number, maxBytes: number): number => {
    let bytes = 0
    let index = to
    while (index > 0) {
      let units = 1
      let unitBytes = 3
      const code = text.charCodeAt(index - 1)
      if (code < 0x80) {
        unitBytes = 1
      } else if (code < 0x800) {
        unitBytes = 2
      } else if (code >= 0xdc00 && code <= 0xdfff && index - 2 >= 0) {
        const prev = text.charCodeAt(index - 2)
        if (prev >= 0xd800 && prev <= 0xdbff) {
          unitBytes = 4
          units = 2
        }
      }
      if (bytes + unitBytes > maxBytes) {
        break
      }
      bytes += unitBytes
      index -= units
    }
    return index
  }

  const clipBytes = (text: string, maxBytes: number): string => {
    if (text.length * 3 <= maxBytes) {
      return text
    }
    return text.slice(0, forwardEnd(text, 0, maxBytes))
  }

  try {
    const needle = typeof needleRaw === "string" ? needleRaw.trim() : ""
    if (!needle || !Number.isFinite(maxMatches) || maxMatches <= 0) {
      return empty
    }
    const matchCap = Math.min(Math.floor(maxMatches), 500)
    const title = document.title ?? ""
    const fullText = document.body?.innerText ?? ""
    const bodyBytes = byteLength(fullText)
    const textCap =
      Number.isFinite(maxTextBytes) && maxTextBytes > 0 ? Math.floor(maxTextBytes) : bodyBytes
    const truncated = bodyBytes > textCap
    const text = truncated ? clipBytes(fullText, textCap) : fullText
    const lowerNeedle = needle.toLowerCase()

    const matches: InPageNeedleMatch[] = []
    const occurrence = new Map<string, number>()
    let nextBodyGlobal = 0

    const pushMatch = (lineNo: number, snippetRaw: string, globalOccurrence: number): void => {
      if (matches.length >= matchCap) {
        return
      }
      const snippet = clipBytes(snippetRaw.trim(), snippetMaxBytes)
      if (!snippet) {
        return
      }
      const key = snippet.toLowerCase()
      const occ = occurrence.get(key) ?? 0
      occurrence.set(key, occ + 1)
      matches.push({
        lineNo,
        snippet,
        occurrence: occ,
        globalOccurrence
      })
    }

    // EN: Title is not in document.body Ranges — do not consume body globalOccurrence slots.
    // JA: タイトルは body Range に含まれない。body の globalOccurrence をずらさない。
    if (title.trim().length > 0 && title.toLowerCase().includes(lowerNeedle)) {
      pushMatch(0, title, -1)
    }

    if (text.length === 0 || !text.toLowerCase().includes(lowerNeedle)) {
      return { title, bodyBytes, truncated, matches }
    }

    const lines = text.split(/\r?\n/)
    outer: for (let lineIdx = 0; lineIdx < lines.length; lineIdx += 1) {
      if (matches.length >= matchCap) {
        break
      }
      const line = lines[lineIdx] ?? ""
      const lineNo = lineIdx + 1
      const lowerLine = line.toLowerCase()
      const lineFits = byteLength(line) <= snippetMaxBytes
      let from = 0
      let hitOnLine = 0
      while (from < line.length) {
        if (matches.length >= matchCap) {
          break outer
        }
        const at = lowerLine.indexOf(lowerNeedle, from)
        if (at < 0) {
          break
        }
        let snippet: string
        if (hitOnLine === 0 && lineFits) {
          snippet = line.trim()
        } else {
          const start = backwardStart(line, at, snippetContextBytes)
          const end = forwardEnd(line, at + needle.length, snippetContextBytes)
          snippet = line.slice(start, end).trim()
          if (start > 0) {
            snippet = `…${snippet}`
          }
          if (end < line.length) {
            snippet = `${snippet}…`
          }
        }
        pushMatch(lineNo, snippet, nextBodyGlobal)
        nextBodyGlobal += 1
        hitOnLine += 1
        from = at + Math.max(1, needle.length)
      }
    }

    const bodyHitCount = matches.filter((m) => m.lineNo > 0).length
    if (bodyHitCount === 0 && text.toLowerCase().includes(lowerNeedle) && matches.length < matchCap) {
      const at = text.toLowerCase().indexOf(lowerNeedle)
      if (at >= 0) {
        const start = backwardStart(text, at, fallbackContextBytes)
        const end = forwardEnd(text, Math.min(text.length, at + needle.length), fallbackContextBytes)
        let snippet = text.slice(start, end).trim()
        if (start > 0) {
          snippet = `…${snippet}`
        }
        if (end < text.length) {
          snippet = `${snippet}…`
        }
        pushMatch(1, snippet, nextBodyGlobal)
      }
    }

    return { title, bodyBytes, truncated, matches }
  } catch {
    return empty
  }
}
