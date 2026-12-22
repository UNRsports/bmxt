/**
 * EN: In-tab Sheets CSV/HTML load + needle match (MAIN world). Returns compact matches only —
 *     never ships the full sheet text through `executeScript` (size / timeout failure mode).
 * JA: タブ内で Sheets 取得＋needle マッチ（MAIN world）。マッチ配列だけ返す
 *     （全文を executeScript で運ばない＝サイズ／タイムアウト失敗を避ける）。
 */

export type SheetsInPageMatch = {
  lineNo: number
  snippet: string
  occurrence: number
  globalOccurrence: number
  cellRef: string
  cellValue: string
  /** EN: True when rows came from full-sheet CSV export (A1 trustworthy). */
  rowTrusted: boolean
}

export type SheetsInPageCollectOk = {
  ok: true
  title: string
  /** EN: Scanned cell text in UTF-8 bytes. JA: 走査したセル文字列の UTF-8 バイト数。 */
  bodyBytes: number
  truncated: boolean
  matches: SheetsInPageMatch[]
  source: "gviz" | "export" | "htmlembed"
}

export type SheetsInPageCollectErr = {
  ok: false
  reason: "bad_args" | "load_failed" | "empty"
}

export type SheetsInPageCollectResult = SheetsInPageCollectOk | SheetsInPageCollectErr

export type SheetsInPagePreviewOk = {
  ok: true
  title: string
  text: string
  truncated: boolean
  source: "gviz" | "export" | "htmlembed"
}

export type SheetsInPagePreviewResult = SheetsInPagePreviewOk | SheetsInPageCollectErr

/**
 * EN: Self-contained for `executeScript({ func, world: "MAIN" })` — no imports / free vars.
 *     `maxTextBytes` and snippet limits count UTF-8 bytes.
 * JA: executeScript MAIN 用。import・外スコープ禁止。`maxTextBytes` と抜粋の上限は UTF-8 バイト。
 */
export async function bmxtCollectSheetsMatchesInPage(
  spreadsheetId: string,
  gid: string,
  needleRaw: string,
  maxMatches: number,
  maxTextBytes: number
): Promise<SheetsInPageCollectResult> {
  const idOk = typeof spreadsheetId === "string" && /^[a-zA-Z0-9_-]{10,128}$/.test(spreadsheetId)
  const needle = typeof needleRaw === "string" ? needleRaw.trim() : ""
  if (!idOk || !needle || !Number.isFinite(maxMatches) || maxMatches <= 0) {
    return { ok: false, reason: "bad_args" }
  }
  if (!Number.isFinite(maxTextBytes) || maxTextBytes <= 0) {
    return { ok: false, reason: "bad_args" }
  }
  // EN: Prefer gid from location — `tabs.Tab.url` may omit the hash fragment.
  // JA: location の gid を優先（`tabs.Tab.url` は hash を落とすことがある）。
  let effectiveGid = typeof gid === "string" && /^\d{1,20}$/.test(gid) ? gid : "0"
  try {
    const href = String(location.href || "")
    const fromQuery = new URL(href).searchParams.get("gid")
    if (fromQuery && /^\d{1,20}$/.test(fromQuery)) {
      effectiveGid = fromQuery
    } else {
      const hash = href.includes("#") ? href.slice(href.indexOf("#") + 1) : ""
      const fromHash = new URLSearchParams(hash).get("gid")
      if (fromHash && /^\d{1,20}$/.test(fromHash)) {
        effectiveGid = fromHash
      }
    }
  } catch {
    // keep effectiveGid
  }
  const matchCap = Math.min(Math.floor(maxMatches), 500)
  const textCap = Math.floor(maxTextBytes)
  const snippetMaxBytes = 1500
  const snippetContextBytes = 144

  // EN: UTF-8 helpers (local — executeScript cannot close over module scope). A lone surrogate
  //     counts as U+FFFD (3 bytes); cuts fall between whole code points.
  // JA: UTF-8 の補助（executeScript は外スコープを持ち込めないため関数内に置く）。
  //     対のないサロゲートは U+FFFD（3 バイト）。文字の境目でだけ切る。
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
  const clipBytes = (text: string, maxBytes: number): string => {
    if (maxBytes <= 0) {
      return ""
    }
    if (text.length * 3 <= maxBytes) {
      return text
    }
    return text.slice(0, forwardEnd(text, 0, maxBytes))
  }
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

  const xhrGet = (url: string): Promise<{ status: number; text: string; contentType: string }> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open("GET", url, true)
      xhr.withCredentials = true
      xhr.timeout = 10000
      xhr.onload = () => {
        resolve({
          status: xhr.status,
          text: typeof xhr.responseText === "string" ? xhr.responseText : "",
          contentType: xhr.getResponseHeader("content-type") ?? ""
        })
      }
      xhr.onerror = () => reject(new Error("network"))
      xhr.ontimeout = () => reject(new Error("network"))
      xhr.send()
    })
  }

  const looksLikeHtml = (contentType: string, text: string): boolean => {
    const lowerType = contentType.toLowerCase()
    const head = text.slice(0, 280).toLowerCase()
    return (
      lowerType.includes("text/html") ||
      head.includes("<!doctype html") ||
      head.includes("<html")
    )
  }

  const parseCsv = (text: string): string[][] => {
    const rows: string[][] = []
    let row: string[] = []
    let field = ""
    let i = 0
    let inQuotes = false
    const n = text.length
    const pushField = (): void => {
      row.push(field)
      field = ""
    }
    const pushRow = (): void => {
      if (row.length === 1 && row[0] === "" && rows.length > 0) {
        row = []
        return
      }
      rows.push(row)
      row = []
    }
    while (i < n) {
      const ch = text[i]!
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"'
            i += 2
            continue
          }
          inQuotes = false
          i += 1
          continue
        }
        field += ch
        i += 1
        continue
      }
      if (ch === '"') {
        inQuotes = true
        i += 1
        continue
      }
      if (ch === ",") {
        pushField()
        i += 1
        continue
      }
      if (ch === "\r") {
        pushField()
        pushRow()
        i += 1
        if (text[i] === "\n") {
          i += 1
        }
        continue
      }
      if (ch === "\n") {
        pushField()
        pushRow()
        i += 1
        continue
      }
      field += ch
      i += 1
    }
    if (inQuotes || field.length > 0 || row.length > 0) {
      pushField()
      pushRow()
    }
    return rows
  }

  const parseHtmlTables = (html: string): string[][] => {
    const rows: string[][] = []
    try {
      const doc = new DOMParser().parseFromString(html, "text/html")
      const tables = doc.querySelectorAll("table")
      for (let t = 0; t < tables.length; t += 1) {
        const trs = tables[t]!.querySelectorAll("tr")
        for (let r = 0; r < trs.length; r += 1) {
          const cells = trs[r]!.querySelectorAll("td, th")
          if (cells.length === 0) {
            continue
          }
          const row: string[] = []
          for (let c = 0; c < cells.length; c += 1) {
            row.push((cells[c]!.textContent ?? "").replace(/\s+/g, " ").trim())
          }
          rows.push(row)
        }
      }
    } catch {
      return []
    }
    return rows
  }

  const colLetters = (colZeroBased: number): string => {
    let n = Math.floor(colZeroBased) + 1
    let out = ""
    while (n > 0) {
      const rem = (n - 1) % 26
      out = String.fromCharCode(65 + rem) + out
      n = Math.floor((n - 1) / 26)
    }
    return out || "A"
  }

  const normalize = (s: string): string => {
    const stripped = s.replace(/[\uFEFF\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, "")
    try {
      return stripped.normalize("NFKC").toLowerCase()
    } catch {
      return stripped.toLowerCase()
    }
  }

  const excerpt = (text: string, needleNorm: string, needleLen: number): string => {
    const trimmed = text.trim()
    if (!trimmed) {
      return ""
    }
    const hay = normalize(trimmed)
    const idx = hay.indexOf(needleNorm)
    if (idx < 0) {
      return byteLength(trimmed) <= snippetContextBytes * 2 + 8
        ? trimmed
        : `${clipBytes(trimmed, snippetContextBytes * 2)}…`
    }
    const start = backwardStart(trimmed, idx, snippetContextBytes)
    const end = forwardEnd(trimmed, Math.min(trimmed.length, idx + needleLen), snippetContextBytes)
    const prefix = start > 0 ? "…" : ""
    const suffix = end < trimmed.length ? "…" : ""
    return `${prefix}${trimmed.slice(start, end)}${suffix}`
  }

  type Loaded = { rows: string[][]; source: "gviz" | "export" | "htmlembed" }

  const tryLoad = async (): Promise<Loaded | null> => {
    const base = `https://docs.google.com/spreadsheets/d/${spreadsheetId}`
    // EN: Prefer full-sheet export first — gviz/htmlembed follow filters and skew A1 row numbers.
    // JA: フルシート export を優先。gviz/htmlembed はフィルタに従い A1 行がずれる。
    const candidates: { source: "gviz" | "export" | "htmlembed"; url: string; kind: "csv" | "html" }[] =
      [
        {
          source: "export",
          url: `${base}/export?format=csv&gid=${effectiveGid}`,
          kind: "csv"
        },
        {
          source: "export",
          url: `https://docs.google.com/spreadsheets/export?format=csv&id=${spreadsheetId}&gid=${effectiveGid}`,
          kind: "csv"
        },
        {
          source: "gviz",
          url: `${base}/gviz/tq?tqx=out:csv&gid=${effectiveGid}`,
          kind: "csv"
        },
        {
          source: "htmlembed",
          url: `${base}/htmlembed?gid=${effectiveGid}`,
          kind: "html"
        }
      ]
    for (const c of candidates) {
      try {
        const res = await xhrGet(c.url)
        if (res.status < 200 || res.status >= 300 || !res.text) {
          continue
        }
        if (c.kind === "csv") {
          if (looksLikeHtml(res.contentType, res.text)) {
            continue
          }
          const rows = parseCsv(res.text)
          if (rows.length > 0) {
            return { rows, source: c.source }
          }
        } else {
          const rows = parseHtmlTables(res.text)
          if (rows.length > 0) {
            return { rows, source: c.source }
          }
        }
      } catch {
        // EN: Try the next endpoint.
      }
    }
    return null
  }

  const loaded = await tryLoad()
  if (!loaded) {
    return { ok: false, reason: "load_failed" }
  }
  if (loaded.rows.length === 0) {
    return { ok: false, reason: "empty" }
  }

  const needleNorm = normalize(needle)
  const matches: SheetsInPageMatch[] = []
  const occurrence = new Map<string, number>()
  let bodyBytes = 0
  let truncated = false
  let globalOccurrence = 0

  for (let r = 0; r < loaded.rows.length; r += 1) {
    const cols = loaded.rows[r]!
    for (let c = 0; c < cols.length; c += 1) {
      const value = cols[c] ?? ""
      if (!value) {
        continue
      }
      if (bodyBytes >= textCap) {
        truncated = true
        return {
          ok: true,
          title: typeof document.title === "string" ? document.title : "",
          bodyBytes,
          truncated,
          matches,
          source: loaded.source
        }
      }
      const remaining = textCap - bodyBytes
      const scanned = clipBytes(value, remaining)
      bodyBytes += byteLength(scanned)
      if (scanned.length < value.length) {
        truncated = true
      }
      if (!normalize(scanned).includes(needleNorm)) {
        if (truncated) {
          return {
            ok: true,
            title: typeof document.title === "string" ? document.title : "",
            bodyBytes,
            truncated,
            matches,
            source: loaded.source
          }
        }
        continue
      }
      if (matches.length >= matchCap) {
        truncated = true
        return {
          ok: true,
          title: typeof document.title === "string" ? document.title : "",
          bodyBytes,
          truncated,
          matches,
          source: loaded.source
        }
      }
      const cellRef = `${colLetters(c)}${r + 1}`
      const valuePart = clipBytes(
        excerpt(scanned, needleNorm, needle.length).trim(),
        snippetMaxBytes - cellRef.length - 2
      )
      const snippet = clipBytes(`${cellRef}: ${valuePart}`, snippetMaxBytes)
      const key = snippet.toLowerCase()
      const occ = occurrence.get(key) ?? 0
      occurrence.set(key, occ + 1)
      matches.push({
        lineNo: r + 1,
        snippet,
        occurrence: occ,
        globalOccurrence,
        cellRef,
        cellValue: scanned,
        rowTrusted: loaded.source === "export"
      })
      globalOccurrence += 1
      if (truncated) {
        return {
          ok: true,
          title: typeof document.title === "string" ? document.title : "",
          bodyBytes,
          truncated,
          matches,
          source: loaded.source
        }
      }
    }
  }

  return {
    ok: true,
    title: typeof document.title === "string" ? document.title : "",
    bodyBytes,
    truncated,
    matches,
    source: loaded.source
  }
}

/**
 * EN: Preview-only Sheets load for empty-pattern page scan (compact text return).
 * JA: 空パターン用の Sheets プレビュー（短いテキストのみ返す）。
 */
export async function bmxtPreviewSheetsInPage(
  spreadsheetId: string,
  gid: string,
  maxLines: number,
  maxTextBytes: number
): Promise<SheetsInPagePreviewResult> {
  const idOk = typeof spreadsheetId === "string" && /^[a-zA-Z0-9_-]{10,128}$/.test(spreadsheetId)
  if (!idOk || !Number.isFinite(maxLines) || maxLines <= 0) {
    return { ok: false, reason: "bad_args" }
  }
  if (!Number.isFinite(maxTextBytes) || maxTextBytes <= 0) {
    return { ok: false, reason: "bad_args" }
  }
  let effectiveGid = typeof gid === "string" && /^\d{1,20}$/.test(gid) ? gid : "0"
  try {
    const href = String(location.href || "")
    const fromQuery = new URL(href).searchParams.get("gid")
    if (fromQuery && /^\d{1,20}$/.test(fromQuery)) {
      effectiveGid = fromQuery
    } else {
      const hash = href.includes("#") ? href.slice(href.indexOf("#") + 1) : ""
      const fromHash = new URLSearchParams(hash).get("gid")
      if (fromHash && /^\d{1,20}$/.test(fromHash)) {
        effectiveGid = fromHash
      }
    }
  } catch {
    // keep effectiveGid
  }
  const lineCap = Math.floor(maxLines)
  const textCap = Math.floor(maxTextBytes)
  const lineMaxBytes = 1500

  // EN: UTF-8 helpers (local — executeScript cannot close over module scope). A lone surrogate
  //     counts as U+FFFD (3 bytes); cuts fall between whole code points.
  // JA: UTF-8 の補助（executeScript は外スコープを持ち込めないため関数内に置く）。
  //     対のないサロゲートは U+FFFD（3 バイト）。文字の境目でだけ切る。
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
  const clipBytes = (text: string, maxBytes: number): string => {
    if (maxBytes <= 0) {
      return ""
    }
    if (text.length * 3 <= maxBytes) {
      return text
    }
    return text.slice(0, forwardEnd(text, 0, maxBytes))
  }

  const xhrGet = (url: string): Promise<{ status: number; text: string; contentType: string }> => {
    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      xhr.open("GET", url, true)
      xhr.withCredentials = true
      xhr.timeout = 10000
      xhr.onload = () => {
        resolve({
          status: xhr.status,
          text: typeof xhr.responseText === "string" ? xhr.responseText : "",
          contentType: xhr.getResponseHeader("content-type") ?? ""
        })
      }
      xhr.onerror = () => reject(new Error("network"))
      xhr.ontimeout = () => reject(new Error("network"))
      xhr.send()
    })
  }

  const looksLikeHtml = (contentType: string, text: string): boolean => {
    const lowerType = contentType.toLowerCase()
    const head = text.slice(0, 280).toLowerCase()
    return (
      lowerType.includes("text/html") ||
      head.includes("<!doctype html") ||
      head.includes("<html")
    )
  }

  const parseCsv = (text: string): string[][] => {
    const rows: string[][] = []
    let row: string[] = []
    let field = ""
    let i = 0
    let inQuotes = false
    const n = text.length
    const pushField = (): void => {
      row.push(field)
      field = ""
    }
    const pushRow = (): void => {
      if (row.length === 1 && row[0] === "" && rows.length > 0) {
        row = []
        return
      }
      rows.push(row)
      row = []
    }
    while (i < n) {
      const ch = text[i]!
      if (inQuotes) {
        if (ch === '"') {
          if (text[i + 1] === '"') {
            field += '"'
            i += 2
            continue
          }
          inQuotes = false
          i += 1
          continue
        }
        field += ch
        i += 1
        continue
      }
      if (ch === '"') {
        inQuotes = true
        i += 1
        continue
      }
      if (ch === ",") {
        pushField()
        i += 1
        continue
      }
      if (ch === "\r") {
        pushField()
        pushRow()
        i += 1
        if (text[i] === "\n") {
          i += 1
        }
        continue
      }
      if (ch === "\n") {
        pushField()
        pushRow()
        i += 1
        continue
      }
      field += ch
      i += 1
    }
    if (inQuotes || field.length > 0 || row.length > 0) {
      pushField()
      pushRow()
    }
    return rows
  }

  const parseHtmlTables = (html: string): string[][] => {
    const rows: string[][] = []
    try {
      const doc = new DOMParser().parseFromString(html, "text/html")
      const tables = doc.querySelectorAll("table")
      for (let t = 0; t < tables.length; t += 1) {
        const trs = tables[t]!.querySelectorAll("tr")
        for (let r = 0; r < trs.length; r += 1) {
          const cells = trs[r]!.querySelectorAll("td, th")
          if (cells.length === 0) {
            continue
          }
          const row: string[] = []
          for (let c = 0; c < cells.length; c += 1) {
            row.push((cells[c]!.textContent ?? "").replace(/\s+/g, " ").trim())
          }
          rows.push(row)
        }
      }
    } catch {
      return []
    }
    return rows
  }

  const colLetters = (colZeroBased: number): string => {
    let n = Math.floor(colZeroBased) + 1
    let out = ""
    while (n > 0) {
      const rem = (n - 1) % 26
      out = String.fromCharCode(65 + rem) + out
      n = Math.floor((n - 1) / 26)
    }
    return out || "A"
  }

  const base = `https://docs.google.com/spreadsheets/d/${spreadsheetId}`
  const candidates: { source: "gviz" | "export" | "htmlembed"; url: string; kind: "csv" | "html" }[] =
    [
      { source: "export", url: `${base}/export?format=csv&gid=${effectiveGid}`, kind: "csv" },
      {
        source: "export",
        url: `https://docs.google.com/spreadsheets/export?format=csv&id=${spreadsheetId}&gid=${effectiveGid}`,
        kind: "csv"
      },
      { source: "gviz", url: `${base}/gviz/tq?tqx=out:csv&gid=${effectiveGid}`, kind: "csv" },
      { source: "htmlembed", url: `${base}/htmlembed?gid=${effectiveGid}`, kind: "html" }
    ]

  let rows: string[][] | null = null
  let source: "gviz" | "export" | "htmlembed" = "gviz"
  for (const c of candidates) {
    try {
      const res = await xhrGet(c.url)
      if (res.status < 200 || res.status >= 300 || !res.text) {
        continue
      }
      if (c.kind === "csv") {
        if (looksLikeHtml(res.contentType, res.text)) {
          continue
        }
        const parsed = parseCsv(res.text)
        if (parsed.length > 0) {
          rows = parsed
          source = c.source
          break
        }
      } else {
        const parsed = parseHtmlTables(res.text)
        if (parsed.length > 0) {
          rows = parsed
          source = c.source
          break
        }
      }
    } catch {
      // continue
    }
  }
  if (!rows) {
    return { ok: false, reason: "load_failed" }
  }

  const lines: string[] = []
  let bodyBytes = 0
  let truncated = false
  for (let r = 0; r < rows.length; r += 1) {
    const cols = rows[r]!
    for (let c = 0; c < cols.length; c += 1) {
      const value = (cols[c] ?? "").trim()
      if (!value) {
        continue
      }
      if (bodyBytes >= textCap || lines.length >= lineCap) {
        truncated = true
        return {
          ok: true,
          title: typeof document.title === "string" ? document.title : "",
          text: lines.join("\n"),
          truncated,
          source
        }
      }
      const cellRef = `${colLetters(c)}${r + 1}`
      lines.push(clipBytes(`${cellRef}: ${value}`, lineMaxBytes))
      bodyBytes += byteLength(value)
    }
  }
  return {
    ok: true,
    title: typeof document.title === "string" ? document.title : "",
    text: lines.join("\n"),
    truncated,
    source
  }
}
