import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  parseTutorialProgressStore,
  shouldAutoStartDefaultTutorial,
  withTutorialCompleted,
  withTutorialSkipped
} from "../../../../shared/lib/features/tutorial/progress-storage.ts"

describe("parseTutorialProgressStore", () => {
  it("returns empty store for invalid input", () => {
    const store = parseTutorialProgressStore(null)
    assert.equal(store.schemaVersion, 1)
    assert.equal(store.dismissedFirstRun, false)
    assert.deepEqual(store.tutorials, {})
  })

  it("keeps valid tutorial entries", () => {
    const store = parseTutorialProgressStore({
      schemaVersion: 1,
      dismissedFirstRun: true,
      tutorials: {
        "tab-list-picker": { status: "completed", stepIndex: 0 }
      }
    })
    assert.equal(store.dismissedFirstRun, true)
    assert.equal(store.tutorials["tab-list-picker"]?.status, "completed")
  })

  it("moves progress saved under the old tab-list-browse id", () => {
    const store = parseTutorialProgressStore({
      schemaVersion: 1,
      dismissedFirstRun: true,
      tutorials: {
        "tab-list-browse": { status: "skipped", stepIndex: 0 }
      }
    })
    assert.equal(store.tutorials["tab-list-picker"]?.status, "skipped")
    assert.equal(store.tutorials["tab-list-browse"], undefined)
  })

  it("keeps the current id when both old and current ids are stored", () => {
    const store = parseTutorialProgressStore({
      schemaVersion: 1,
      dismissedFirstRun: false,
      tutorials: {
        "tab-list-browse": { status: "completed", stepIndex: 0 },
        "tab-list-picker": { status: "in_progress", stepIndex: 2 }
      }
    })
    assert.deepEqual(store.tutorials["tab-list-picker"], { status: "in_progress", stepIndex: 2 })
    assert.equal(store.tutorials["tab-list-browse"], undefined)
  })
})

describe("shouldAutoStartDefaultTutorial", () => {
  it("starts when never dismissed", () => {
    assert.equal(
      shouldAutoStartDefaultTutorial({
        schemaVersion: 1,
        dismissedFirstRun: false,
        tutorials: {}
      }),
      true
    )
  })

  it("does not start after skip or complete", () => {
    const skipped = withTutorialSkipped(
      { schemaVersion: 1, dismissedFirstRun: false, tutorials: {} },
      "tab-list-picker"
    )
    assert.equal(shouldAutoStartDefaultTutorial(skipped), false)
    const completed = withTutorialCompleted(
      { schemaVersion: 1, dismissedFirstRun: false, tutorials: {} },
      "tab-list-picker"
    )
    assert.equal(shouldAutoStartDefaultTutorial(completed), false)
  })
})
