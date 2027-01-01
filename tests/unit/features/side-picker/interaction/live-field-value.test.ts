/**
 * EN: Live field value is the typed text even when React state has not caught up.
 * JA: React の値が遅れていても、入力欄の現在値が打った文字になる。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { liveFieldValue } from "../../../../../shared/lib/features/side-picker/interaction/live-field-value.ts"

describe("live field value", () => {
  it("uses the field value when the field is mounted", () => {
    const field = { value: "typed" } as HTMLTextAreaElement
    assert.equal(liveFieldValue(field, ""), "typed")
  })

  it("uses the fallback when the field is not mounted", () => {
    assert.equal(liveFieldValue(null, "react"), "react")
  })
})
