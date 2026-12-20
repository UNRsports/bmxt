import { afterEach, describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  PROMPT_ECHO_LINE_RE,
  applyPromptEchoSign,
  applyPromptEchoSignToFirst,
  setPromptEchoApproval
} from "../../../../shared/lib/features/command-line/prompt-echo.ts"

describe("prompt echo sign (approval `!!!>`)", () => {
  afterEach(() => {
    setPromptEchoApproval(false)
  })

  it("keeps plain `>` echoes while approval is not active", () => {
    assert.deepEqual(applyPromptEchoSign(["> tab -list", "1 tab"]), ["> tab -list", "1 tab"])
  })

  it("records echoes with `!!!>` while approval is active", () => {
    setPromptEchoApproval(true)
    assert.deepEqual(applyPromptEchoSign(["> reload #t:3", "ok", "#t:1"]), [
      "!!!> reload #t:3",
      "ok",
      "#t:1"
    ])
  })

  it("rewrites only the first line of a replaced log", () => {
    setPromptEchoApproval(true)
    assert.deepEqual(applyPromptEchoSignToFirst(["> clear", "> old"]), ["!!!> clear", "> old"])
    assert.deepEqual(applyPromptEchoSignToFirst([]), [])
  })

  it("reads the command from plain and approval echoes", () => {
    assert.equal(PROMPT_ECHO_LINE_RE.exec("> tab -list")?.[1], "tab -list")
    assert.equal(PROMPT_ECHO_LINE_RE.exec("!!!> reload #t:3")?.[1], "reload #t:3")
    assert.equal(PROMPT_ECHO_LINE_RE.exec("#t:3"), null)
    assert.equal(PROMPT_ECHO_LINE_RE.exec("plain output"), null)
  })
})
