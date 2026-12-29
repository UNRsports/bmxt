/**
 * EN: Command-adapter picker e2e — tabs multi-select + setting no-mark (todo §26.3–26.4).
 *     search/dom no-mark: unit (`picker-single-family-no-mark`) — `| picker` waits on ListResult.
 * JA: コマンド別アダプタ e2e — tabs 複数選択＋setting no-mark（todo §26.3–26.4）。
 *     search/dom の no-mark は unit（`| picker` は ListResult 待ちで遅い）。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { By, Key } from "selenium-webdriver"
import {
  launchBmxtSession,
  openBmxtPage,
  resetShellBetweenTests,
  runPromptLine,
  seedHttpsTab,
  waitPromptIdle,
  type BmxtSession
} from "./harness.ts"
import { countHttpTabs, waitHttpTabsMatching } from "./helpers/chrome-state.ts"
import { readOutLineTexts } from "./helpers/log.ts"
import { i18nVariants } from "./helpers/i18n.ts"
import { readTexts } from "./helpers/dom-read.ts"
import {
  closePickerViaExitCommand,
  confirmBulkEnter,
  countMarked,
  focusPickerList,
  highlightFirstTabRow,
  highlightTabRowContaining,
  highlightedRowText,
  markCurrentTabRow,
  markRangeDown,
  openTabsPickerFromPrompt,
  PICKER_ROW_MARKED_CSS,
  runColonCommand,
  sendPickerKey,
  waitMarkedCount,
  waitPickerOpen
} from "./helpers/picker.ts"

describe("picker adapters", () => {
  let session: BmxtSession

  before(async () => {
    session = await launchBmxtSession()
    await openBmxtPage(session)
    // EN: Enough https tabs for multi-mark / range (plus BMXt shell tab).
    await seedHttpsTab(session, "https://example.com/")
    await seedHttpsTab(session, "https://example.com/path-a")
    await seedHttpsTab(session, "https://example.com/path-b")
  })

  after(async () => {
    if (session) {
      await session.quit()
    }
  })

  it("tabs-mark-toggle: Tab marks two tab rows", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await openTabsPickerFromPrompt(driver, runPromptLine)
    await highlightFirstTabRow(driver)
    await markCurrentTabRow(driver)
    await waitMarkedCount(driver, 1)
    await sendPickerKey(driver, Key.ARROW_DOWN)
    await highlightFirstTabRow(driver)
    // EN: If still on first marked tab, step once more to a sibling tab row.
    let marked = await countMarked(driver)
    if (marked < 2) {
      await sendPickerKey(driver, Key.ARROW_DOWN)
      await markCurrentTabRow(driver)
    }
    await waitMarkedCount(driver, 2)
    marked = await countMarked(driver)
    assert.ok(marked >= 2, `expected ≥2 marked rows, got ${marked}`)
    await closePickerViaExitCommand(driver, runPromptLine, "tab")
  })

  it("tabs-mark-range: Shift+ArrowDown marks a contiguous range", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await openTabsPickerFromPrompt(driver, runPromptLine)
    await highlightFirstTabRow(driver)
    await markRangeDown(driver, 2)
    await waitMarkedCount(driver, 2)
    const marked = await countMarked(driver)
    assert.ok(marked >= 2, `expected range mark ≥2, got ${marked}`)
    await closePickerViaExitCommand(driver, runPromptLine, "tab")
  })

  it("tabs-bulk-reload-line: two marks → :reload → pipe reload", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    // EN: Re-seed + wait — suite `before` tabs may still show (Untitled) before title settles.
    //     `-url` makes row text include example.com even when title lags.
    // JA: 再シード＋待機 — suite before のタブは title 確定前に (無題) のことがある。
    //     `-url` なら title 遅延でも行テキストに example.com が含まれる。
    await seedHttpsTab(session, "https://example.com/reload-a")
    await seedHttpsTab(session, "https://example.com/reload-b")
    await waitHttpTabsMatching(driver, "example", 2)
    const beforeHttp = await countHttpTabs(driver)
    assert.ok(beforeHttp >= 2, `need ≥2 http tabs, got ${beforeHttp}`)

    await openTabsPickerFromPrompt(driver, runPromptLine, { showUrl: true })
    await highlightTabRowContaining(driver, "example", { fromStart: true })
    await markCurrentTabRow(driver)
    await sendPickerKey(driver, Key.ARROW_DOWN)
    await highlightTabRowContaining(driver, "example", { fromStart: false, skipMarked: true })
    await markCurrentTabRow(driver)
    await waitMarkedCount(driver, 2)

    await runColonCommand(driver, "reload")
    await confirmBulkEnter(driver)
    await waitPromptIdle(driver)

    await driver.wait(async () => {
      const texts = await readOutLineTexts(driver)
      // EN: Chip faces may render titles instead of raw `#t:<id>` in the log.
      return texts.some((t) => t.includes("| reload") || t.trim() === "| reload")
    }, 20_000)
    const texts = await readOutLineTexts(driver)
    const joined = texts.join("\n")
    assert.ok(
      joined.includes("| reload"),
      `expected pipe reload in log (chip titles OK), got: ${joined}`
    )
    assert.equal(joined.includes("error:"), false, `unexpected error in log: ${joined}`)
    await closePickerViaExitCommand(driver, runPromptLine, "tab")
  })

  it("tabs-bulk-close-line: two example.com marks → :close", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await seedHttpsTab(session, "https://example.com/close-a")
    await seedHttpsTab(session, "https://example.com/close-b")
    await waitHttpTabsMatching(driver, "example", 2)
    const beforeHttp = await countHttpTabs(driver)
    assert.ok(beforeHttp >= 2, `need ≥2 http tabs before close, got ${beforeHttp}`)

    await openTabsPickerFromPrompt(driver, runPromptLine, { showUrl: true })
    // EN: Prefer URL-visible rows (`-url`) so "example" matches even if title is still Untitled.
    // JA: `-url` 行を使い、title がまだ無題でも "example" にマッチさせる。
    await highlightTabRowContaining(driver, "example", { fromStart: true })
    await markCurrentTabRow(driver)
    await sendPickerKey(driver, Key.ARROW_DOWN)
    await highlightTabRowContaining(driver, "example", { fromStart: false, skipMarked: true })
    await markCurrentTabRow(driver)
    await waitMarkedCount(driver, 2)

    await runColonCommand(driver, "close")
    await confirmBulkEnter(driver)
    await waitPromptIdle(driver)

    await driver.wait(async () => {
      const texts = await readOutLineTexts(driver)
      return texts.some((t) => t.includes("| close") || t.trim() === "| close")
    }, 20_000)
    const texts = await readOutLineTexts(driver)
    const joined = texts.join("\n")
    assert.ok(
      joined.includes("| close"),
      `expected pipe close in log (chip titles OK), got: ${joined}`
    )

    await driver.wait(async () => (await countHttpTabs(driver)) < beforeHttp, 30_000)
    const afterHttp = await countHttpTabs(driver)
    assert.ok(
      afterHttp < beforeHttp,
      `expected http tab count to drop (${beforeHttp} → ${afterHttp})`
    )
  })

  it("setting-no-mark: Tab / Space do not add --marked rows", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await runPromptLine(driver, "setting -list | picker")
    await waitPickerOpen(driver)
    try {
      await sendPickerKey(driver, Key.ARROW_DOWN)
      await sendPickerKey(driver, Key.TAB)
      await sendPickerKey(driver, Key.SPACE)
    } catch {
      // EN: Some setting rows steal focus into edit IME — still assert no marks.
    }
    const marked = await driver.findElements(By.css(PICKER_ROW_MARKED_CSS))
    assert.equal(marked.length, 0, "setting picker must not accumulate --marked")
    await closePickerViaExitCommand(driver, runPromptLine, "setting")
  })

  it("setting-log-level: the picker row runs setting -set log-level", async () => {
    const { driver } = session
    await resetShellBetweenTests(driver)
    await runPromptLine(driver, "setting -list | picker")
    await waitPickerOpen(driver)
    // EN: One real key per step: the setting list would count a doubled script event twice.
    const press = async (key: string): Promise<void> => {
      const input = await focusPickerList(driver)
      await input.sendKeys(key)
    }
    for (let step = 0; step < 20; step += 1) {
      if ((await highlightedRowText(driver)).includes("log-level")) {
        break
      }
      await press(Key.ARROW_DOWN)
    }
    assert.ok((await highlightedRowText(driver)).includes("log-level"), "log-level row is reachable")
    await press(Key.ARROW_RIGHT)
    const current = i18nVariants("setting", "setting.picker.logLevelInfo")
    await driver.wait(async () => {
      const text = await highlightedRowText(driver)
      return current.some((label) => text.includes(label))
    }, 15_000)
    await press(Key.ARROW_DOWN)
    await press(Key.ARROW_RIGHT)
    const chosen = i18nVariants("setting", "setting.picker.main.logLevel", { value: "debug" })
    await driver.wait(async () => {
      const rows = await readTexts(driver, ".bmxt-tab-picker-row")
      return rows.some((row) => chosen.some((label) => row.includes(label)))
    }, 15_000)
    await closePickerViaExitCommand(driver, runPromptLine, "setting")
    await runPromptLine(driver, "setting -set log-level warn")
    await runPromptLine(driver, "clear")
    await runPromptLine(driver, "setting -list")
    const warn = i18nVariants("setting", "setting.picker.main.logLevel", { value: "warn" })
    await driver.wait(async () => {
      const texts = await readOutLineTexts(driver)
      const echoed = texts.some((text) => text.includes("setting -list"))
      const listed = texts.some((text) => warn.some((label) => text.includes(label)))
      return echoed && listed
    }, 15_000)
    await runPromptLine(driver, "setting -set log-level default")
  })
})
