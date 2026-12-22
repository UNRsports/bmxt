import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  ABSOLUTE_MAX_PAGE_EXTRACT_BYTES,
  clampPageExtractMaxBytes
} from "../../../../shared/lib/features/page-extract/page-extract-limits.ts"

describe("clampPageExtractMaxBytes", () => {
  it("rejects non-finite and negative values as empty", () => {
    assert.equal(clampPageExtractMaxBytes(Number.NaN), 0)
    assert.equal(clampPageExtractMaxBytes(Number.POSITIVE_INFINITY), 0)
    assert.equal(clampPageExtractMaxBytes(-1), 0)
  })

  it("maps unlimit (0) and oversized values to the absolute ceiling", () => {
    assert.equal(clampPageExtractMaxBytes(0), ABSOLUTE_MAX_PAGE_EXTRACT_BYTES)
    assert.equal(
      clampPageExtractMaxBytes(ABSOLUTE_MAX_PAGE_EXTRACT_BYTES + 1),
      ABSOLUTE_MAX_PAGE_EXTRACT_BYTES
    )
  })

  it("keeps finite positive values within the ceiling", () => {
    assert.equal(clampPageExtractMaxBytes(100), 100)
    assert.equal(clampPageExtractMaxBytes(500_000), 500_000)
  })
})
