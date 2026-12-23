import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { parseNavConfirmCloseAnswer } from "../../../../shared/lib/features/nav/nav-confirm-close.ts"

describe("parseNavConfirmCloseAnswer", () => {
  it("parses y/n answers", () => {
    assert.equal(parseNavConfirmCloseAnswer("y"), "yes")
    assert.equal(parseNavConfirmCloseAnswer("n"), "no")
    assert.equal(parseNavConfirmCloseAnswer("tabs -list"), "invalid")
  })
})
