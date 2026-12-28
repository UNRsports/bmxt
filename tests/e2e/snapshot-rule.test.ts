/**
 * EN: Snapshot capture rules — pick elements on a page, then save and watch with the rule.
 * JA: snapshot 取得ルール。ページ上で要素を選び、そのルールで保存と監視を行う。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { By, Key, type WebDriver } from "selenium-webdriver"
import {
  launchBmxtSession,
  openBmxtPage,
  pressPromptKey,
  runPromptLine,
  seedHttpsTab,
  setPromptLine,
  type BmxtSession
} from "./harness.ts"
import { queryExtensionTabs } from "./helpers/chrome-state.ts"
import { snapshotAll } from "./helpers/dom-read.ts"
import { expectLogContains } from "./helpers/log.ts"

type StoredRule = { id: string; scope: string; url: string; include: string[]; exclude: string[] }

async function readStorage(driver: WebDriver, key: string): Promise<unknown> {
  return driver.executeAsyncScript(
    `const done = arguments[arguments.length - 1];
     const key = arguments[0];
     chrome.storage.local.get(key).then((r) => done(r[key] ?? null), () => done(null));`,
    key
  )
}

async function storedRules(driver: WebDriver): Promise<StoredRule[]> {
  const store = (await readStorage(driver, "bmxt_snapshot_rules_v1")) as { rules?: StoredRule[] } | null
  return store?.rules ?? []
}

async function storedSnapshots(driver: WebDriver): Promise<Record<string, string>> {
  const store = (await readStorage(driver, "bmxt_snapshots_v1")) as { files?: Record<string, string> } | null
  return store?.files ?? {}
}

async function watchCount(driver: WebDriver): Promise<number> {
  const store = (await readStorage(driver, "bmxt_snapshot_watch_v1")) as { entries?: unknown[] } | null
  return store?.entries?.length ?? 0
}

describe("snapshot capture rules", () => {
  let session: BmxtSession
  let shell: string
  let page: string
  let tabId: number

  before(async () => {
    session = await launchBmxtSession({ profileSegment: "snapshot-rule" })
    await openBmxtPage(session)
    const { driver } = session
    shell = await driver.getWindowHandle()
    await seedHttpsTab(session)
    const handles = await driver.getAllWindowHandles()
    page = handles[handles.length - 1]!
    const tab = (await queryExtensionTabs(driver)).find((t) => t.url.startsWith("https://example.com"))
    assert.ok(tab)
    tabId = tab.id
    await driver.switchTo().window(page)
    await driver.executeScript(`
      document.body.innerHTML =
        '<aside id="side">SIDEBAR</aside>' +
        '<main id="log"><p id="first">FIRST LINE</p><div id="tools">TOOLBAR</div><p>LAST LINE</p></main>';
    `)
    await driver.switchTo().window(shell)
  })

  after(async () => {
    if (session) {
      await session.quit()
    }
  })

  it("picks elements and saves only their text", async () => {
    const { driver } = session
    await runPromptLine(driver, `snapshot -rule-pick ${tabId}`)
    await driver.switchTo().window(page)
    await driver.wait(async () => (await snapshotAll(driver, "bmxt-snapshot-rule-picker")).length === 1, 15_000)

    const first = await driver.findElement(By.css("#first"))
    await driver.actions().move({ origin: first }).perform()
    await driver.actions().sendKeys(Key.ARROW_UP).perform()
    await driver.actions().click().perform()
    await driver.actions().sendKeys("x").perform()
    const tools = await driver.findElement(By.css("#tools"))
    await driver.actions().move({ origin: tools }).click().perform()
    await driver.actions().keyDown(Key.CONTROL).sendKeys(Key.ENTER).keyUp(Key.CONTROL).perform()
    await driver.wait(async () => (await snapshotAll(driver, "bmxt-snapshot-rule-picker")).length === 0, 15_000)

    await driver.switchTo().window(shell)
    await driver.wait(async () => (await storedRules(driver)).length === 1, 15_000)
    const [rule] = await storedRules(driver)
    assert.equal(rule!.scope, "exact")
    assert.deepEqual(rule!.include, ["#log"])
    assert.deepEqual(rule!.exclude, ["#tools"])

    await setPromptLine(driver, `snapshot -save ${tabId} --rule `)
    await pressPromptKey(driver, Key.TAB)
    await driver.wait(async () => {
      const rows = await snapshotAll(driver, ".bmxt-subcmd-picker")
      return rows.some((row) => row.text.includes(rule!.id))
    }, 15_000)

    await runPromptLine(driver, `snapshot -save ${tabId} --rule ${rule!.id}`)
    await expectLogContains(driver, "snapshot saved:")
    const saved = Object.values(await storedSnapshots(driver)).find((md) => md.includes(`rule: ${rule!.id}`))
    assert.ok(saved)
    assert.match(saved, /FIRST LINE\n+LAST LINE/)
    assert.doesNotMatch(saved, /SIDEBAR|TOOLBAR/)
  })

  it("lists selector candidates, previews a selection, and reads a saved snapshot", async () => {
    const { driver } = session
    await runPromptLine(driver, `snapshot -rule-candidates ${tabId}`)
    await expectLogContains(driver, "#log")
    await runPromptLine(driver, `snapshot -rule-preview ${tabId} --include '#first'`)
    await expectLogContains(driver, "FIRST LINE")
    const [name] = Object.keys(await storedSnapshots(driver))
    assert.ok(name)
    await runPromptLine(driver, `snapshot -read --path ${name}`)
    await expectLogContains(driver, "LAST LINE")
  })

  it("watches with a rule and stops when the rule is deleted", async () => {
    const { driver } = session
    const [rule] = await storedRules(driver)
    await runPromptLine(driver, `snapshot -watch ${tabId} --rule ${rule!.id}`)
    await driver.wait(async () => (await watchCount(driver)) === 1, 15_000)
    const names = Object.keys(await storedSnapshots(driver))
    assert.ok(names.some((name) => name.startsWith("watch-v1-rule-")))

    await driver.switchTo().window(page)
    await driver.executeScript(`window.keptLog = document.querySelector("#log"); window.keptLog.remove();`)
    await driver.wait(async () => (await driver.getTitle()).startsWith("[BMXt watch: no match]"), 15_000)
    await driver.executeScript(`document.body.append(window.keptLog);`)
    await driver.wait(async () => (await driver.getTitle()).startsWith("[BMXt watch] "), 15_000)
    await driver.switchTo().window(shell)

    await runPromptLine(driver, `snapshot -rule-delete --id ${rule!.id}`)
    await driver.wait(async () => (await watchCount(driver)) === 0, 15_000)
    assert.equal((await storedRules(driver)).length, 0)
  })
})
