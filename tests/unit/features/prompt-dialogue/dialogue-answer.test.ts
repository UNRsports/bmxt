import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  classifyDialogueText,
  isDialogueTextTooLong,
  matchDialogueChoice,
  summarizeDialogueCode,
  DIALOGUE_TEXT_MAX_BYTES
} from "../../../../shared/lib/features/prompt-dialogue/dialogue-answer.ts"

describe("prompt dialogue answers", () => {
  it("classifies cancel words on every step", () => {
    assert.deepEqual(classifyDialogueText("q", false), { kind: "cancel" })
    assert.deepEqual(classifyDialogueText("  キャンセル ", true), { kind: "cancel" })
  })

  it("honours back only when the step allows it", () => {
    assert.deepEqual(classifyDialogueText("b", true), { kind: "back" })
    assert.deepEqual(classifyDialogueText("戻る", true), { kind: "back" })
    assert.deepEqual(classifyDialogueText("b", false), { kind: "answer", value: "b" })
  })

  it("trims plain answers", () => {
    assert.deepEqual(classifyDialogueText("  2 ", true), { kind: "answer", value: "2" })
  })

  it("matches choices by key or label", () => {
    const choices = [
      { key: "1", label: "create" },
      { key: "2", label: "join" }
    ]
    assert.equal(matchDialogueChoice("1", choices), "1")
    assert.equal(matchDialogueChoice(" JOIN ", choices), "2")
    assert.equal(matchDialogueChoice("3", choices), null)
    assert.equal(matchDialogueChoice("", choices), null)
  })

  it("summarises codes without their body", () => {
    assert.deepEqual(summarizeDialogueCode("bmxt-inv2.abc def"), { prefix: "bmxt-inv2.", length: 16 })
    assert.deepEqual(summarizeDialogueCode("<script>.x"), { prefix: "", length: 10 })
    assert.deepEqual(summarizeDialogueCode("nodot"), { prefix: "", length: 5 })
  })

  it("rejects over-long text", () => {
    assert.equal(isDialogueTextTooLong("x".repeat(DIALOGUE_TEXT_MAX_BYTES)), false)
    assert.equal(isDialogueTextTooLong("x".repeat(DIALOGUE_TEXT_MAX_BYTES + 1)), true)
    assert.equal(isDialogueTextTooLong("あ".repeat(DIALOGUE_TEXT_MAX_BYTES / 3)), false)
    assert.equal(isDialogueTextTooLong("あ".repeat(DIALOGUE_TEXT_MAX_BYTES / 3 + 1)), true)
  })
})
