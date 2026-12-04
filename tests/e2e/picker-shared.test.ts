/**
 * EN: Shared picker shell e2e (open / vertical nav / Esc) — todo §26.2.
 * JA: 共有 picker シェル e2e（開閉・縦移動・Esc）— todo §26.2。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { By, Key } from "selenium-webdriver"
import {
  launchBmxtSession,
  openBmxtPage,
  promptValue,
  resetShellBetweenTests,
  runPromptLine,
  seedHttpsTab,
  type BmxtSession
} from "./harness.ts"
import {
  closePickerViaExitCommand,
  countHighlighted,
  dismissSidePicker,
  focusPickerList,
  openTabsPickerFromPrompt,
  sendPickerKey,
  waitPickerOpen,
  waitRowHi
} from "./helpers/picker.ts"

describe("picker shared shell", () => {
  let session: BmxtSession

  before(async () => {
    session = await launchBmxtSession()
    await openBmxtPage(session)
    await seedHttpsTab(session, "https://example.com/")
  })

  after(async () => {
    if (session) {
      await session.quit()
    }
  })

  it("shared-open-close: tab -list | browse opens then tab -exit -list closes", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await openTabsPickerFromPrompt(driver, runPromptLine)
    await waitPickerOpen(driver)
    await closePickerViaExitCommand(driver, runPromptLine, "tab")
    const open = await driver.findElements(By.css(".bmxt-tab-picker, .bmxt-side-picker"))
    assert.equal(open.length, 0, "picker column should be closed after tab -exit -list")
  })

  it("shared-vertical-nav: ArrowDown moves --hi", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await openTabsPickerFromPrompt(driver, runPromptLine)
    await waitRowHi(driver)
    const before = await driver.findElements(By.css(".bmxt-tab-picker-row--hi"))
    assert.ok(before.length >= 1, "expected a highlighted row before nav")
    const beforeId = await before[0]!.getAttribute("id")
    await sendPickerKey(driver, Key.ARROW_DOWN)
    await driver.wait(async () => {
      const after = await driver.findElements(By.css(".bmxt-tab-picker-row--hi"))
      if (after.length === 0) {
        return false
      }
      const afterId = await after[0]!.getAttribute("id")
      return afterId !== beforeId
    }, 10_000)
    assert.ok((await countHighlighted(driver)) >= 1)
  })

  it("shared-dismiss-keeps-prompt: Esc / exit does not wipe the prompt control", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await runPromptLine(driver, "tab -list | browse")
    await waitPickerOpen(driver)
    await focusPickerList(driver)
    await dismissSidePicker(driver)
    await closePickerViaExitCommand(driver, runPromptLine, "tab")
    const line = await promptValue(driver)
    assert.equal(typeof line, "string")
  })
})
