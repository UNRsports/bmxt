import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { parseDomListLine } from "../../../../shared/lib/features/command-line/list-commands/list-line-match.ts"

before(() => {
  ensureBmxtCoreForTests()
})

describe("parseDomListLine", () => {
  it("parses plain list", () => {
    assert.deepEqual(parseDomListLine("dom -list --with --html"), {
      pickerMode: "with",
      flavor: "--html",
      showTag: false,
      pattern: ""
    })
  })

  it("defaults flavor and keeps --with", () => {
    assert.deepEqual(parseDomListLine("dom -list --with"), {
      pickerMode: "with",
      flavor: "--html",
      showTag: false,
      pattern: ""
    })
  })

  it("rejects unknown option tokens such as --picker", () => {
    assert.equal(parseDomListLine("dom -list --picker"), null)
  })

  it("ignores --paths for picker match fields", () => {
    assert.deepEqual(parseDomListLine("dom -list --html --paths"), {
      pickerMode: "normal",
      flavor: "--html",
      showTag: false,
      pattern: ""
    })
  })
})
