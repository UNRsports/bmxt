/**
 * EN: Watches run only while the prompt is open and resume when it opens again (todo §48).
 * JA: 監視はプロンプトが開いている間だけ動き、開き直すと再開する（todo §48）。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { launchBmxtSession, openBmxtPage, runPromptLine, type BmxtSession } from "./harness.ts"
import {
  WATCH_MARK,
  appendToWatchedPage,
  closePrompt,
  openWatchablePage,
  readStoredWatches,
  reopenPrompt,
  waitWatchMark,
  type WatchedPage
} from "./helpers/watch-page.ts"

describe("snapshot watch follows the prompt window", () => {
  let session: BmxtSession
  let watched: WatchedPage

  before(async () => {
    session = await launchBmxtSession({ profileSegment: "snapshot-watch-presence" })
    await openBmxtPage(session)
    watched = await openWatchablePage(session)
  })

  after(async () => {
    if (session) {
      await session.quit()
    }
  })

  it("pauses on close, keeps the registration, and resumes on reopen", async () => {
    const { driver } = session
    await runPromptLine(driver, `snapshot -watch ${watched.tabId}`)
    await waitWatchMark(driver, watched.page, true)

    await closePrompt(driver, watched)
    await waitWatchMark(driver, watched.page, false)
    await appendToWatchedPage(driver, watched.page, "Added while the prompt was closed")
    await driver.executeScript("window.dispatchEvent(new Event('scroll'))")
    // EN: Long enough for the mutation debounce (1.5 s) to have fired if still armed.
    await driver.sleep(3_000)
    assert.ok(!(await driver.getTitle()).startsWith(WATCH_MARK))

    await reopenPrompt(session, watched)
    await driver.wait(async () => {
      const [entry] = await readStoredWatches(driver)
      return entry?.bodyText.includes("Added while the prompt was closed") === true
    }, 20_000)
    assert.equal((await readStoredWatches(driver)).length, 1)
    await waitWatchMark(driver, watched.page, true)

    await appendToWatchedPage(driver, watched.page, "Captured after the watch resumed")
    await driver.switchTo().window(watched.shell)
    await driver.wait(async () => {
      const [entry] = await readStoredWatches(driver)
      return entry?.bodyText.includes("Captured after the watch resumed") === true
    }, 20_000)
  })
})
