/**
 * EN: Read Chrome tab state via the extension page (`chrome.tabs.query`).
 * JA: 拡張ページ経由でタブ状態を読む（`chrome.tabs.query`）。
 */

import type { WebDriver } from "selenium-webdriver"

export type TabSnapshot = {
  id: number
  url: string
  title: string
  status: string
}

/** EN: Query all tabs visible to the extension (`chrome.tabs.query`). */
export async function queryExtensionTabs(driver: WebDriver): Promise<TabSnapshot[]> {
  const result = await driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    chrome.tabs.query({})
      .then((tabs) => {
        const out = [];
        for (const tab of tabs) {
          if (typeof tab.id !== "number") {
            continue;
          }
          out.push({
            id: tab.id,
            url: tab.url ?? "",
            title: tab.title ?? "",
            status: tab.status ?? ""
          });
        }
        done(out);
      })
      .catch((err) => {
        done({ __error: String(err && err.message ? err.message : err) });
      });
  `)

  if (result && typeof result === "object" && "__error" in (result as object)) {
    throw new Error(`chrome.tabs.query failed: ${(result as { __error: string }).__error}`)
  }
  return result as TabSnapshot[]
}

export async function countHttpTabs(driver: WebDriver): Promise<number> {
  const tabs = await queryExtensionTabs(driver)
  return tabs.filter((t) => t.url.startsWith("http://") || t.url.startsWith("https://")).length
}

/**
 * EN: Wait until ≥ `minCount` http(s) tabs match `needle` in url or title (CI title lag).
 * JA: url または title に needle を含む http(s) タブが minCount 以上になるまで待つ（CI の title 遅延対策）。
 */
export async function waitHttpTabsMatching(
  driver: WebDriver,
  needle: string,
  minCount: number,
  timeoutMs = 60_000
): Promise<void> {
  const lower = needle.toLowerCase()
  const deadline = Date.now() + timeoutMs
  let lastDetail = ""
  while (Date.now() < deadline) {
    const tabs = await queryExtensionTabs(driver)
    const matched = tabs.filter((t) => {
      const isHttp = t.url.startsWith("http://") || t.url.startsWith("https://")
      if (!isHttp) {
        return false
      }
      return t.url.toLowerCase().includes(lower) || t.title.toLowerCase().includes(lower)
    })
    if (matched.length >= minCount) {
      return
    }
    lastDetail = tabs
      .map((t) => `${t.title || "(no title)"} | ${t.url || "(no url)"}`)
      .join(" || ")
    await new Promise((resolve) => {
      setTimeout(resolve, 250)
    })
  }
  throw new Error(
    `waitHttpTabsMatching timeout for ${JSON.stringify(needle)} (need ≥${String(minCount)}). tabs: ${lastDetail}`
  )
}
