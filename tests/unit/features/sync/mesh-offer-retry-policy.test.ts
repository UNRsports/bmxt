/**
 * EN: Directed-offer retry budget helpers (auto-mesh remesh hardening).
 * JA: directed offer 再試行予算（auto-mesh remesh 堅牢化）。
 */

import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  MESH_OFFER_MAX_ATTEMPTS,
  shouldScheduleOfferRetry
} from "../../../../shared/lib/features/sync/mesh/mesh-offer-retry.ts"

describe("mesh offer retry policy", () => {
  it("allows retries until the attempt budget is exhausted", () => {
    assert.equal(MESH_OFFER_MAX_ATTEMPTS, 3)
    assert.equal(shouldScheduleOfferRetry(0), true)
    assert.equal(shouldScheduleOfferRetry(2), true)
    assert.equal(shouldScheduleOfferRetry(3), false)
    assert.equal(shouldScheduleOfferRetry(4), false)
  })
})
