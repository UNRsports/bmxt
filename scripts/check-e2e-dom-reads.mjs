#!/usr/bin/env node
/**
 * EN: e2e must read DOM text / attributes through `tests/e2e/helpers/dom-read.ts` (one in-page
 *     script call). A WebElement read (`el.getText()` etc.) is a second round trip after
 *     `findElements`; a React re-render in between makes the handle stale and the test flaky,
 *     which hides whether a failure is a product bug.
 * JA: e2e では DOM の文字・属性を `tests/e2e/helpers/dom-read.ts`（ページ内スクリプト 1 回）で読む。
 *     WebElement の読み取り（`el.getText()` など）は `findElements` の後の 2 回目の往復で、その間に
 *     React が描き直すと参照が古くなり、テストが不安定になって製品の不具合かどうかが見えなくなる。
 */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const e2eRoot = join(root, "tests", "e2e")

/** EN: `harness.ts` wraps its prompt reads in `withStaleElementRetry`. */
const ALLOWED = new Set(["tests/e2e/harness.ts", "tests/e2e/helpers/dom-read.ts"])

const readRe = /\.(getText|getAttribute|getCssValue|getTagName|getRect|isDisplayed|isSelected|isEnabled)\s*\(/g

async function walkTsFiles(dir, out = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) {
      await walkTsFiles(p, out)
    } else if (/\.(ts|mts|mjs)$/.test(ent.name)) {
      out.push(p)
    }
  }
  return out
}

/** EN: True when `index` sits inside a quoted string on this line (in-page script text). */
function insideQuotes(line, index) {
  let quote = ""
  for (let i = 0; i < index; i += 1) {
    const ch = line[i]
    if (quote !== "") {
      if (ch === "\\") {
        i += 1
      } else if (ch === quote) {
        quote = ""
      }
    } else if (ch === '"' || ch === "'" || ch === "`") {
      quote = ch
    }
  }
  return quote !== ""
}

async function main() {
  const files = await walkTsFiles(e2eRoot)
  const hits = []
  for (const abs of files) {
    const rel = relative(root, abs).replace(/\\/g, "/")
    if (ALLOWED.has(rel)) {
      continue
    }
    const lines = (await readFile(abs, "utf8")).split("\n")
    for (let n = 0; n < lines.length; n += 1) {
      const line = lines[n]
      readRe.lastIndex = 0
      let match
      while ((match = readRe.exec(line)) !== null) {
        if (!insideQuotes(line, match.index)) {
          hits.push(`${rel}:${n + 1}: ${line.trim()}`)
          break
        }
      }
    }
  }
  if (hits.length > 0) {
    console.error(
      "check-e2e-dom-reads: read the DOM via tests/e2e/helpers/dom-read.ts, not WebElement reads:\n  " +
        hits.join("\n  ")
    )
    process.exit(1)
  }
  console.log(`check-e2e-dom-reads: ok (${files.length} files)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
