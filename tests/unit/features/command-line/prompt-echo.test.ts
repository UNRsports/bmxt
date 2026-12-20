import { afterEach, describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  applyPromptEchoSign,
  applyPromptEchoSignToFirst,
  setPromptEchoApproval
} from "../../../../shared/lib/features/command-line/prompt-echo.ts"

describe("prompt echo sign (approval `#`)", () => {
  afterEach(() => {
    setPromptEchoApproval(false)
  })

  it("keeps `>` echoes while approval is not active", () => {
    assert.deepEqual(applyPromptEchoSign(["> tab -list", "1 tab"]), ["> tab -list", "1 tab"])
  })

  it("records echoes with `#` while approval is active", () => {
    setPromptEchoApproval(true)
    assert.deepEqual(applyPromptEchoSign(["> sync -allow dev --dom", "ok", "#t:1"]), [
      "# sync -allow dev --dom",
      "ok",
      "#t:1"
    ])
  })

  it("rewrites only the first line of a replaced log", () => {
    setPromptEchoApproval(true)
    assert.deepEqual(applyPromptEchoSignToFirst(["> clear", "> old"]), ["# clear", "> old"])
    assert.deepEqual(applyPromptEchoSignToFirst([]), [])
  })
})
