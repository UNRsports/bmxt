/**
 * EN: Phase 47 collection helpers — inner scroller, `dom -list --paths`, watched `snapshot -scan`.
 * JA: フェーズ47の収集補助。内側スクロール、`dom -list --paths`、監視中の `snapshot -scan`。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import {
  launchBmxtSession,
  openBmxtPage,
  runPromptLine,
  seedHttpsTab,
  type BmxtSession
} from "./harness.ts"
import { queryExtensionTabs } from "./helpers/chrome-state.ts"
import { readOutLineTexts } from "./helpers/log.ts"

const TOKEN = "SNAPSHOT_COLLECT_TOKEN"

async function prepareCollectPage(session: BmxtSession): Promise<number> {
  const { driver } = session
  const shell = await driver.getWindowHandle()
  await seedHttpsTab(session, "https://example.com/snapshot-collect")
  const tab = (await queryExtensionTabs(driver)).find((t) => t.url.includes("snapshot-collect"))
  assert.ok(tab, "collect tab should exist")
  const handles = await driver.getAllWindowHandles()
  let page = ""
  for (const handle of handles) {
    await driver.switchTo().window(handle)
    const url = await driver.getCurrentUrl()
    if (url.includes("snapshot-collect")) {
      page = handle
      break
    }
  }
  assert.ok(page.length > 0, "collect page should exist")
  await driver.switchTo().window(page)
  await driver.executeScript(`
    document.documentElement.style.overflow = "hidden";
    document.body.style.margin = "0";
    document.body.style.overflow = "hidden";
    document.body.innerHTML =
      '<div id="chat" style="height:180px;overflow:auto;border:1px solid #000">' +
      Array.from({ length: 80 }, (_, i) => "<p>ROW " + i + " ${TOKEN}</p>").join("") +
      "</div>";
  `)
  await driver.switchTo().window(shell)
  return tab.id
}

describe("snapshot collection helpers", () => {
  let session: BmxtSession
  let tabId: number

  before(async () => {
    session = await launchBmxtSession({ profileSegment: "snapshot-collect" })
    await openBmxtPage(session)
    tabId = await prepareCollectPage(session)
  })

  after(async () => {
    if (session) {
      await session.quit()
    }
  })

  it("scrolls an inner region and lists DOM paths", async () => {
    const { driver } = session
    await runPromptLine(driver, `nav -scroll --tab ${tabId} --down --selector '#chat' --step 80`)
    const scrollLines = await readOutLineTexts(driver)
    const scrollLine = scrollLines.find((line) => line.includes("target=#chat"))
    assert.ok(scrollLine, `scroll result should name the inner region: ${scrollLines.join(" | ")}`)
    const pos = /pos=(\d+)\//.exec(scrollLine)
    assert.ok(pos, `scroll result should include pos: ${scrollLine}`)
    assert.ok(Number(pos[1]) > 0, `inner region should move: ${scrollLine}`)

    await runPromptLine(driver, `tab -activate ${tabId}`)
    await runPromptLine(driver, "dom -list --html --paths")
    const listLines = await readOutLineTexts(driver)
    assert.ok(
      listLines.some((line) => line.includes('id="chat"') && /\s\d+(\.\d+)*\s*$/.test(line)),
      `dom -list --paths should append a dotted path: ${listLines.slice(-8).join(" | ")}`
    )
  })

  it("scans a watched tab until --max", async () => {
    const { driver } = session
    await runPromptLine(driver, `snapshot -watch ${tabId}`)
    const watchLines = await readOutLineTexts(driver)
    assert.ok(
      watchLines.some((line) => line.includes("watch-v1-body-")),
      `watch should print the merged file: ${watchLines.join(" | ")}`
    )
    await runPromptLine(driver, `snapshot -scan ${tabId} --down --max 2`)
    const scanLines = await readOutLineTexts(driver)
    assert.ok(
      scanLines.some((line) => line.includes("steps=2") && line.includes("reason=max")),
      `scan should stop at --max: ${scanLines.join(" | ")}`
    )
  })
})
