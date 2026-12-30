import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  BMXT_RULE_SCHEMA,
  bmxtRuleRecord,
  bmxtRuleStreamFromListResult,
  getBmxtRuleEntry,
  getBmxtRuleProducerEntry,
  parseBmxtRuleStreamJson,
  serializeBmxtRuleStreamJson,
  validateBmxtRuleStream
} from "../../../../shared/lib/features/bmxt-rule/index.ts"
import { LIST_OUTPUT_SCHEMA, type ListResult } from "../../../../shared/lib/features/command-line/list-output/types.ts"

const __dirname = dirname(fileURLToPath(import.meta.url))
const fixturePath = join(
  __dirname,
  "..",
  "..",
  "..",
  "..",
  "shared",
  "lib",
  "features",
  "bmxt-rule",
  "fixtures",
  "tabs-list.sample.json"
)

describe("bmxtRule entries", () => {
  it("reads entry values by key from extensible arrays", () => {
    const record = bmxtRuleRecord("page.open", {
      url: "https://example.com",
      pageTitle: "Example",
      tabId: 42,
      favicon: "data:image/png;base64,abc"
    })
    assert.equal(getBmxtRuleEntry(record, "tabId"), 42)
    assert.equal(getBmxtRuleEntry(record, "favicon"), "data:image/png;base64,abc")
    assert.equal(getBmxtRuleEntry(record, "missing"), undefined)
  })
})

describe("bmxtRule stream validation", () => {
  it("accepts fixture envelope", () => {
    const raw = readFileSync(fixturePath, "utf8")
    const parsed: unknown = JSON.parse(raw)
    assert.equal(validateBmxtRuleStream(parsed), true)
  })

  it("round-trips stream JSON", () => {
    const raw = readFileSync(fixturePath, "utf8")
    const stream = parseBmxtRuleStreamJson(raw)
    const again = parseBmxtRuleStreamJson(serializeBmxtRuleStreamJson(stream))
    assert.deepEqual(again, stream)
  })
})

describe("bmxtRule adapter from ListResult", () => {
  it("maps tabs.tab to page.open with entry arrays", () => {
    const listResult: ListResult = {
      schema: LIST_OUTPUT_SCHEMA,
      command: "tab",
      subcommand: "-list",
      records: [
        {
          kind: "tabs.tab",
          fields: {
            tabId: 7,
            windowId: 1,
            groupId: null,
            title: "Example",
            url: "https://example.com",
            active: true
          }
        }
      ]
    }
    const stream = bmxtRuleStreamFromListResult(listResult)
    assert.equal(stream.schema, BMXT_RULE_SCHEMA)
    assert.equal(getBmxtRuleProducerEntry(stream.producer, "command"), "tab")
    assert.equal(stream.records.length, 1)
    assert.equal(stream.records[0]!.kind, "page.open")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "tabId"), 7)
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "pageTitle"), "Example")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "channel"), "page")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "absolutePath"), "https://example.com/")
  })

  it("keeps snapshot search hits as markdown.file with file absolute path", () => {
    const listResult: ListResult = {
      schema: LIST_OUTPUT_SCHEMA,
      command: "search",
      subcommand: "-list",
      records: [
        {
          kind: "search.hit",
          fields: {
            source: "snapshot",
            title: "Saved",
            url: "https://example.com/page",
            path: "note.md",
            store: "internal",
            absolutePath: "snapshot://internal/note.md"
          }
        }
      ]
    }
    const stream = bmxtRuleStreamFromListResult(listResult)
    assert.equal(stream.records[0]!.kind, "markdown.file")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "channel"), "snapshot")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "absolutePath"), "snapshot://internal/note.md")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "path"), "note.md")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "store"), "internal")
    assert.equal(getBmxtRuleEntry(stream.records[0]!, "url"), "https://example.com/page")
  })
})
