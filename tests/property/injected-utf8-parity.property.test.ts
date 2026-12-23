/**
 * EN: Injected page functions cannot import, so each carries its own copy of the UTF-8 counter
 *     (todo §40.4). These properties check every copy against the shared helpers in
 *     `format/utf8-text.ts` on arbitrary text (ASCII, kana, emoji, lone surrogates). Browser globals
 *     (`document`, `window`, `XMLHttpRequest`, `location`) are replaced by minimal fakes per run.
 * JA: 注入関数はモジュールを読み込めないため、UTF-8 の数え方を各関数内に複製している（todo §40.4）。
 *     任意の文字列（ASCII · かな · 絵文字 · 対のないサロゲート）で、各複製を `format/utf8-text.ts` の
 *     共通部品と突き合わせる。ブラウザの大域変数は実行ごとに最小限の偽物へ差し替える。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import fc from "fast-check"
import {
  clipUtf8,
  clipUtf8End,
  clipUtf8WithEllipsis,
  utf8ByteLength
} from "../../shared/lib/features/format/utf8-text.ts"
import {
  bmxtExtractPageInnerTextInPage,
  bmxtProbePageInnerTextLengthInPage
} from "../../shared/lib/features/page-extract/page-extract-message.ts"
import { bmxtCollectPageNeedleMatchesInPage } from "../../shared/lib/features/page-extract/collect-page-needle-matches-in-page.ts"
import {
  bmxtCollectSheetsMatchesInPage,
  bmxtPreviewSheetsInPage
} from "../../shared/lib/features/page-extract/sheets/sheets-collect-in-page.ts"
import { cellRefFromIndices } from "../../shared/lib/features/page-extract/sheets/sheets-a1.ts"
import { bmxtDomShowInjected } from "../../shared/lib/features/page-dom/injected-dom-show.ts"
import { bmxtDomViewMapInjected } from "../../shared/lib/features/page-dom/injected-dom-view-map.ts"

// ---------------------------------------------------------------------------
// EN: Global fakes. JA: 大域変数の偽物。
// ---------------------------------------------------------------------------

type GlobalValues = Record<string, unknown>

/** EN: Install `values` on globalThis; the returned function restores the previous state. */
function installGlobals(values: GlobalValues): () => void {
  const saved: Array<{ key: string; descriptor: PropertyDescriptor | undefined }> = []
  for (const key of Object.keys(values)) {
    saved.push({ key, descriptor: Object.getOwnPropertyDescriptor(globalThis, key) })
    Object.defineProperty(globalThis, key, {
      value: values[key],
      configurable: true,
      writable: true
    })
  }
  return () => {
    for (const entry of saved) {
      if (entry.descriptor === undefined) {
        Reflect.deleteProperty(globalThis, entry.key)
      } else {
        Object.defineProperty(globalThis, entry.key, entry.descriptor)
      }
    }
  }
}

function withGlobals<T>(values: GlobalValues, run: () => T): T {
  const restore = installGlobals(values)
  try {
    return run()
  } finally {
    restore()
  }
}

async function withGlobalsAsync<T>(values: GlobalValues, run: () => Promise<T>): Promise<T> {
  const restore = installGlobals(values)
  try {
    return await run()
  } finally {
    restore()
  }
}

// ---------------------------------------------------------------------------
// EN: Text generators. JA: 文字列の生成。
// ---------------------------------------------------------------------------

/** EN: 1-, 2-, 3- and 4-byte characters plus both lone surrogate halves. */
const SAMPLE_UNITS = [
  "a",
  "Z",
  "0",
  "~",
  "é",
  "ß",
  "Ω",
  "あ",
  "日",
  "ｶ",
  "🍣",
  "😀",
  "\ud83c",
  "\udc00"
]

const anyUnit = fc.oneof(
  { weight: 3, arbitrary: fc.constantFrom(...SAMPLE_UNITS) },
  { weight: 1, arbitrary: fc.string({ unit: "binary", minLength: 1, maxLength: 1 }) }
)

/**
 * EN: Any text, including lone surrogates and long kana / emoji runs. `size: "max"` spreads lengths
 *     up to `maxLength`, so the byte limits under test are actually reached.
 */
function anyText(maxLength: number): fc.Arbitrary<string> {
  return fc.string({ unit: anyUnit, maxLength, size: "max" })
}

/**
 * EN: Units that keep the needle "QQ" unique and positions stable: no whitespace (trim), no q,
 *     no newline / ellipsis, and lower-casing keeps the UTF-16 length.
 */
function isNeedleSafeUnit(unit: string): boolean {
  if (/\s/u.test(unit) || /[qQ…\r\n]/u.test(unit)) {
    return false
  }
  const lower = unit.toLowerCase()
  return lower.length === unit.length && !lower.includes("q")
}

function needleSafeText(maxLength: number): fc.Arbitrary<string> {
  return fc.string({ unit: anyUnit.filter(isNeedleSafeUnit), maxLength, size: "max" })
}

/** EN: CSV-safe cell units (no separator / quote / newline) that never normalize to "q". */
function isCellSafeUnit(unit: string): boolean {
  if (/[,"\r\n]/u.test(unit)) {
    return false
  }
  let normalized = unit
  try {
    normalized = unit.normalize("NFKC")
  } catch {
    normalized = unit
  }
  return !normalized.toLowerCase().includes("q")
}

const cellText = fc.string({ unit: anyUnit.filter(isCellSafeUnit), maxLength: 120, size: "max" })
const cellValue = fc.oneof(
  { weight: 3, arbitrary: cellText },
  { weight: 1, arbitrary: fc.tuple(cellText, cellText).map(([a, b]) => `${a}qq${b}`) }
)

// ---------------------------------------------------------------------------
// EN: Page extract (`page-extract-message.ts`). JA: ページ抽出。
// ---------------------------------------------------------------------------

function fakeBodyDocument(text: string, title = ""): GlobalValues {
  return { document: { title, body: { innerText: text } } }
}

describe("injected UTF-8 parity: page extract", () => {
  it("bmxtExtractPageInnerTextInPage equals clipUtf8", () => {
    fc.assert(
      fc.property(anyText(400), fc.integer({ min: 1, max: 1600 }), (text, maxBytes) => {
        const got = withGlobals(fakeBodyDocument(text), () => bmxtExtractPageInnerTextInPage(maxBytes))
        assert.equal(got, clipUtf8(text, maxBytes))
      })
    )
  })

  it("bmxtProbePageInnerTextLengthInPage equals utf8ByteLength", () => {
    fc.assert(
      fc.property(anyText(400), (text) => {
        const got = withGlobals(fakeBodyDocument(text), () => bmxtProbePageInnerTextLengthInPage())
        assert.equal(got, utf8ByteLength(text))
      })
    )
  })
})

// ---------------------------------------------------------------------------
// EN: In-page needle matches. JA: ページ内のマッチ収集。
// ---------------------------------------------------------------------------

const NEEDLE = "QQ"
const COLLECT_SNIPPET_MAX_BYTES = 1500
const COLLECT_CONTEXT_BYTES = 144

function stripAddedEllipses(snippet: string): string {
  let core = snippet
  if (core.startsWith("…")) {
    core = core.slice(1)
  }
  if (core.endsWith("…")) {
    core = core.slice(0, -1)
  }
  return core
}

describe("injected UTF-8 parity: bmxtCollectPageNeedleMatchesInPage", () => {
  it("cuts the context around a hit like clipUtf8End / clipUtf8", () => {
    fc.assert(
      fc.property(needleSafeText(700), needleSafeText(700), (before, after) => {
        const line = `${before}${NEEDLE}${after}`
        const result = withGlobals(fakeBodyDocument(line), () =>
          bmxtCollectPageNeedleMatchesInPage(NEEDLE, 10, 50_000)
        )
        assert.equal(result.bodyBytes, utf8ByteLength(line))
        assert.equal(result.truncated, false)
        assert.equal(result.matches.length, 1)
        const snippet = result.matches[0]?.snippet ?? ""

        let expected: string
        if (utf8ByteLength(line) <= COLLECT_SNIPPET_MAX_BYTES) {
          expected = line
        } else {
          const kept = clipUtf8End(before, COLLECT_CONTEXT_BYTES)
          const tail = clipUtf8(after, COLLECT_CONTEXT_BYTES)
          const head = kept.length < before.length ? "…" : ""
          const rest = tail.length < after.length ? "…" : ""
          expected = `${head}${kept}${NEEDLE}${tail}${rest}`
        }
        assert.equal(snippet, expected)
      })
    )
  })

  it("counts the body and the scan budget like utf8ByteLength / clipUtf8", () => {
    const bodyText = fc
      .array(fc.oneof(anyText(80), fc.constant("\n")), { maxLength: 12 })
      .map((parts) => parts.join(NEEDLE))
    fc.assert(
      fc.property(bodyText, fc.integer({ min: 1, max: 900 }), (text, maxTextBytes) => {
        const result = withGlobals(fakeBodyDocument(text), () =>
          bmxtCollectPageNeedleMatchesInPage(NEEDLE, 500, maxTextBytes)
        )
        const bodyBytes = utf8ByteLength(text)
        assert.equal(result.bodyBytes, bodyBytes)
        assert.equal(result.truncated, bodyBytes > maxTextBytes)
        const scanned = clipUtf8(text, maxTextBytes)
        for (const match of result.matches) {
          assert.ok(utf8ByteLength(match.snippet) <= COLLECT_SNIPPET_MAX_BYTES)
          assert.ok(
            scanned.includes(stripAddedEllipses(match.snippet)),
            "a snippet must come from the scanned prefix"
          )
        }
      })
    )
  })
})

// ---------------------------------------------------------------------------
// EN: Google Sheets in-page functions. JA: Sheets のページ内関数。
// ---------------------------------------------------------------------------

const SHEET_ID = "abcdefghijk"
const SHEETS_SNIPPET_MAX_BYTES = 1500

/** EN: Serves `csv` for every request (the first candidate, full-sheet export, wins). */
function fakeSheetsGlobals(csv: string): GlobalValues {
  class FakeXhr {
    status = 0
    responseText = ""
    withCredentials = false
    timeout = 0
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    ontimeout: (() => void) | null = null

    open(_method: string, _url: string, _async: boolean): void {}

    getResponseHeader(_name: string): string {
      return "text/csv; charset=utf-8"
    }

    send(): void {
      this.status = 200
      this.responseText = csv
      queueMicrotask(() => {
        this.onload?.()
      })
    }
  }
  return {
    XMLHttpRequest: FakeXhr,
    location: { href: `https://docs.google.com/spreadsheets/d/${SHEET_ID}/edit#gid=0` },
    document: { title: "sheet" }
  }
}

function normalizeLikeSheets(text: string): string {
  const stripped = text.replace(/[\uFEFF\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/gu, "")
  try {
    return stripped.normalize("NFKC").toLowerCase()
  } catch {
    return stripped.toLowerCase()
  }
}

type ExpectedSheetsMatch = { cellRef: string; cellValue: string }

/** EN: Reference scan with the shared helpers (same order and stop rules as the injected code). */
function expectedSheetsScan(
  rows: string[][],
  needle: string,
  textCap: number
): { bodyBytes: number; truncated: boolean; matches: ExpectedSheetsMatch[] } {
  const needleNorm = normalizeLikeSheets(needle)
  const matches: ExpectedSheetsMatch[] = []
  let bodyBytes = 0
  let truncated = false
  for (let r = 0; r < rows.length; r += 1) {
    const cols = rows[r] ?? []
    for (let c = 0; c < cols.length; c += 1) {
      const value = cols[c] ?? ""
      if (!value) {
        continue
      }
      if (bodyBytes >= textCap) {
        return { bodyBytes, truncated: true, matches }
      }
      const scanned = clipUtf8(value, textCap - bodyBytes)
      bodyBytes += utf8ByteLength(scanned)
      if (scanned.length < value.length) {
        truncated = true
      }
      if (normalizeLikeSheets(scanned).includes(needleNorm)) {
        matches.push({ cellRef: cellRefFromIndices(c, r + 1), cellValue: scanned })
      }
      if (truncated) {
        return { bodyBytes, truncated, matches }
      }
    }
  }
  return { bodyBytes, truncated, matches }
}

const sheetRows = fc.array(fc.tuple(cellValue, cellValue), { minLength: 1, maxLength: 8 })

describe("injected UTF-8 parity: Sheets in-page", () => {
  it("bmxtCollectSheetsMatchesInPage budgets cells like clipUtf8 / utf8ByteLength", async () => {
    await fc.assert(
      fc.asyncProperty(sheetRows, fc.integer({ min: 1, max: 1200 }), async (pairs, maxTextBytes) => {
        const rows = pairs.map(([a, b]) => [a, b])
        const csv = rows.map((row) => row.join(",")).join("\n")
        const result = await withGlobalsAsync(fakeSheetsGlobals(csv), () =>
          bmxtCollectSheetsMatchesInPage(SHEET_ID, "0", "qq", 500, maxTextBytes)
        )
        assert.equal(result.ok, true)
        if (!result.ok) {
          return
        }
        const expected = expectedSheetsScan(rows, "qq", maxTextBytes)
        assert.equal(result.bodyBytes, expected.bodyBytes)
        assert.equal(result.truncated, expected.truncated)
        assert.deepEqual(
          result.matches.map((m) => ({ cellRef: m.cellRef, cellValue: m.cellValue })),
          expected.matches
        )
        for (const match of result.matches) {
          assert.ok(utf8ByteLength(match.snippet) <= SHEETS_SNIPPET_MAX_BYTES)
        }
      }),
      { numRuns: 60 }
    )
  })

  it("bmxtCollectSheetsMatchesInPage cuts the excerpt context like clipUtf8End / clipUtf8", async () => {
    // EN: Units whose NFKC + lower-case form keeps the UTF-16 length and survives trim, so the
    //     hit index in the normalized text equals the index in the cell.
    const stableUnit = anyUnit.filter((unit) => {
      if (!isCellSafeUnit(unit) || /\s/u.test(unit)) {
        return false
      }
      if (/[\uFEFF\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/u.test(unit)) {
        return false
      }
      return normalizeLikeSheets(unit).length === unit.length
    })
    const side = fc.string({ unit: stableUnit, maxLength: 400, size: "max" })
    await fc.assert(
      fc.asyncProperty(side, side, async (before, after) => {
        const cell = `${before}qq${after}`
        const result = await withGlobalsAsync(fakeSheetsGlobals(cell), () =>
          bmxtCollectSheetsMatchesInPage(SHEET_ID, "0", "qq", 500, 1_000_000)
        )
        assert.equal(result.ok, true)
        if (!result.ok) {
          return
        }
        const kept = clipUtf8End(before, 144)
        const tail = clipUtf8(after, 144)
        const head = kept.length < before.length ? "…" : ""
        const rest = tail.length < after.length ? "…" : ""
        const excerpt = `${head}${kept}qq${tail}${rest}`
        const valuePart = clipUtf8(excerpt.trim(), SHEETS_SNIPPET_MAX_BYTES - "A1".length - 2)
        assert.equal(result.matches.length, 1)
        assert.equal(result.matches[0]?.snippet, clipUtf8(`A1: ${valuePart}`, SHEETS_SNIPPET_MAX_BYTES))
      }),
      { numRuns: 60 }
    )
  })

  it("bmxtPreviewSheetsInPage clips lines and counts the budget like the shared helpers", async () => {
    const longCell = fc.oneof(cellText, fc.string({ unit: anyUnit.filter(isCellSafeUnit), maxLength: 700, size: "max" }))
    const rowsArb = fc.array(fc.tuple(longCell, longCell), { minLength: 1, maxLength: 6 })
    await fc.assert(
      fc.asyncProperty(rowsArb, fc.integer({ min: 1, max: 3000 }), async (pairs, maxTextBytes) => {
        const rows = pairs.map(([a, b]) => [a, b])
        const csv = rows.map((row) => row.join(",")).join("\n")
        const result = await withGlobalsAsync(fakeSheetsGlobals(csv), () =>
          bmxtPreviewSheetsInPage(SHEET_ID, "0", 1000, maxTextBytes)
        )
        assert.equal(result.ok, true)
        if (!result.ok) {
          return
        }
        const lines: string[] = []
        let bodyBytes = 0
        let truncated = false
        outer: for (let r = 0; r < rows.length; r += 1) {
          const cols = rows[r] ?? []
          for (let c = 0; c < cols.length; c += 1) {
            const value = (cols[c] ?? "").trim()
            if (!value) {
              continue
            }
            if (bodyBytes >= maxTextBytes) {
              truncated = true
              break outer
            }
            lines.push(clipUtf8(`${cellRefFromIndices(c, r + 1)}: ${value}`, SHEETS_SNIPPET_MAX_BYTES))
            bodyBytes += utf8ByteLength(value)
          }
        }
        assert.equal(result.text, lines.join("\n"))
        assert.equal(result.truncated, truncated)
      }),
      { numRuns: 60 }
    )
  })
})

// ---------------------------------------------------------------------------
// EN: DOM injected functions. JA: DOM の注入関数。
// ---------------------------------------------------------------------------

const HTML_OPEN_TAG_MAX_BYTES = 540

type FakeShowElement = {
  nodeType: number
  tagName: string
  id: string
  className: string
  children: FakeShowElement[]
}

function expectedOpenTag(tag: string, id: string, className: string, depth: number): string {
  let open = `<${tag}`
  if (id) {
    open += ` id="${id}"`
  }
  const parts = className.trim().split(/\s+/).filter(Boolean).slice(0, 4)
  if (parts.length > 0) {
    open += ` class="${parts.join(" ")}"`
  }
  open += ">"
  return clipUtf8WithEllipsis("  ".repeat(depth) + open, HTML_OPEN_TAG_MAX_BYTES)
}

describe("injected UTF-8 parity: DOM", () => {
  it("bmxtDomShowInjected clips --html lines like clipUtf8WithEllipsis", () => {
    fc.assert(
      fc.property(anyText(300), anyText(120), anyText(300), (bodyId, bodyClass, childId) => {
        const child: FakeShowElement = {
          nodeType: 1,
          tagName: "DIV",
          id: childId,
          className: "",
          children: []
        }
        const body: FakeShowElement = {
          nodeType: 1,
          tagName: "BODY",
          id: bodyId,
          className: bodyClass,
          children: [child]
        }
        const result = withGlobals({ document: { body } }, () => bmxtDomShowInjected("html"))
        const lines = (result.entries ?? []).map((entry) => entry.line)
        assert.deepEqual(lines, [
          expectedOpenTag("body", bodyId, bodyClass, 0),
          expectedOpenTag("div", childId, "", 1)
        ])
      })
    )
  })

  it("bmxtDomViewMapInjected clips labels like clipUtf8 (144 kept, 120 painted)", () => {
    fc.assert(
      fc.property(anyText(300), (labelTail) => {
        const ariaLabel = `x${labelTail}`
        const painted: string[] = []
        const context = {
          fillStyle: "",
          strokeStyle: "",
          lineWidth: 0,
          font: "",
          fillRect(): void {},
          strokeRect(): void {},
          fillText(text: string): void {
            painted.push(text)
          }
        }
        const canvas = {
          width: 0,
          height: 0,
          getContext(): typeof context {
            return context
          },
          toDataURL(): string {
            return "data:image/jpeg;base64,AAAA"
          }
        }
        const doc: Record<string, unknown> = {
          createElement(): typeof canvas {
            return canvas
          }
        }
        const button: Record<string, unknown> = {
          tagName: "BUTTON",
          children: [],
          shadowRoot: null,
          textContent: "",
          ownerDocument: doc,
          getAttribute(name: string): string | null {
            return name === "aria-label" ? ariaLabel : null
          },
          getBoundingClientRect() {
            return { left: 10, top: 20, right: 110, bottom: 40, width: 100, height: 20 }
          }
        }
        const body: Record<string, unknown> = { children: [button], ownerDocument: doc }
        button.parentElement = body
        doc.body = body
        const win = {
          innerWidth: 800,
          innerHeight: 600,
          getComputedStyle() {
            return { visibility: "visible", display: "block", opacity: "1" }
          }
        }
        const result = withGlobals({ document: doc, window: win }, () => bmxtDomViewMapInjected(60))
        assert.equal(result.ok, true)
        const label = clipUtf8(ariaLabel.trim(), 144)
        assert.equal(result.targets?.[0]?.label, label)
        assert.equal(painted[painted.length - 1], clipUtf8(label, 120))
      })
    )
  })
})
