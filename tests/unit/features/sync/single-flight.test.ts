import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { createSingleFlight } from "../../../../shared/lib/features/sync/handshake/localhost/single-flight.ts"

describe("createSingleFlight", () => {
  it("shares one running attempt and starts a new one afterwards", async () => {
    let calls = 0
    const flight = createSingleFlight(async () => {
      calls += 1
      return calls
    })
    assert.deepEqual(await Promise.all([flight.run(), flight.run()]), [1, 1])
    assert.equal(await flight.run(), 2)
  })

  it("runFresh waits for the running attempt, even a failed one", async () => {
    let calls = 0
    let active = 0
    const flight = createSingleFlight(async () => {
      calls += 1
      active += 1
      assert.equal(active, 1)
      await new Promise((resolve) => setTimeout(resolve, 5))
      active -= 1
      if (calls === 1) {
        throw new Error("first")
      }
      return calls
    })
    const first = flight.run()
    const fresh = flight.runFresh()
    await assert.rejects(first, /first/)
    assert.equal(await fresh, 2)
  })
})
