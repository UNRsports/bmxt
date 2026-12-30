/** EN: Helpers to drive a watched https page next to the BMXt prompt. */

import assert from "node:assert/strict"
import type { WebDriver } from "selenium-webdriver"
import { openBmxtPageAgain, seedHttpsTab, type BmxtSession } from "../harness.ts"
import { refreshChromeCoverage } from "./chrome-coverage.ts"
import { queryExtensionTabs } from "./chrome-state.ts"
import { readStoredSnapshots, readStoredWatchEntries } from "./snapshot-db.ts"

export const WATCH_MARK = "[BMXt watch] "

export type WatchedPage = { shell: string; page: string; tabId: number }

export type StoredWatch = { fileName: string; bodyText: string }

export async function openWatchablePage(session: BmxtSession): Promise<WatchedPage> {
  const { driver } = session
  const shell = await driver.getWindowHandle()
  await seedHttpsTab(session)
  const tab = (await queryExtensionTabs(driver)).find((t) => t.url.startsWith("https://example.com"))
  assert.ok(tab)
  let page = ""
  for (const handle of await driver.getAllWindowHandles()) {
    await driver.switchTo().window(handle)
    if ((await driver.getCurrentUrl()).startsWith("https://example.com")) {
      page = handle
    }
  }
  assert.ok(page)
  await driver.switchTo().window(page)
  await driver.executeScript(`document.body.innerHTML = '<main id="log"><p>Opening line of the watched page</p></main>';`)
  await driver.switchTo().window(shell)
  return { shell, page, tabId: tab.id }
}

export async function appendToWatchedPage(driver: WebDriver, page: string, text: string): Promise<void> {
  await driver.switchTo().window(page)
  await driver.executeScript(
    `const p = document.createElement("p");
     p.textContent = arguments[0];
     document.getElementById("log").appendChild(p);`,
    text
  )
}

export async function waitWatchMark(driver: WebDriver, page: string, present: boolean): Promise<void> {
  await driver.switchTo().window(page)
  await driver
    .wait(async () => (await driver.getTitle()).startsWith(WATCH_MARK) === present, 20_000)
    .catch(async () => {
      throw new Error(`watch mark present != ${String(present)}; title: ${await driver.getTitle()}`)
    })
}

export async function readStoredWatches(driver: WebDriver): Promise<StoredWatch[]> {
  const entries = await readStoredWatchEntries(driver)
  const files = await readStoredSnapshots(driver)
  return entries.map((entry) => ({ fileName: entry.fileName, bodyText: files[entry.fileName] ?? "" }))
}

export async function closePrompt(driver: WebDriver, watched: WatchedPage): Promise<void> {
  await driver.switchTo().window(watched.shell)
  // EN: CDP coverage must be taken before the prompt target disappears.
  // JA: プロンプトの対象が消える前に CDP のカバレッジを取る。
  await refreshChromeCoverage(driver)
  await driver.close()
  await driver.switchTo().window(watched.page)
}

export async function reopenPrompt(session: BmxtSession, watched: WatchedPage): Promise<void> {
  await openBmxtPageAgain(session)
  watched.shell = await session.driver.getWindowHandle()
}
