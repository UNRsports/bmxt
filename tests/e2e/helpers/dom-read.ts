/**
 * EN: Read DOM state in one in-page script call. `findElements` followed by `getText` /
 *     `getAttribute` is two round trips, and a React re-render between them makes the handle
 *     stale. A single script reads a consistent snapshot, so it can never be stale.
 * JA: DOM の状態をページ内スクリプト 1 回で読む。`findElements` → `getText` / `getAttribute` は
 *     往復 2 回で、その間に React が描き直すと要素の参照が古くなる。1 回のスクリプトなら
 *     同じ瞬間の状態を読むため、古い参照は生じない。
 */

import type { WebDriver } from "selenium-webdriver"

export interface ElementSnapshot {
  /** EN: Rendered text like WebDriver `getText` (empty when not rendered, nbsp → space, trimmed). */
  text: string
  className: string
  id: string
}

const SNAPSHOT_SCRIPT = `
const out = [];
for (const el of document.querySelectorAll(arguments[0])) {
  const rendered = el.getClientRects().length > 0;
  const text = rendered && typeof el.innerText === "string" ? el.innerText : "";
  out.push({
    text: text.replace(/\\u00a0/g, " ").trim(),
    className: typeof el.className === "string" ? el.className : "",
    id: el.id || ""
  });
}
return out;
`

function stringField(value: unknown, key: string): string {
  if (value === null || typeof value !== "object") {
    return ""
  }
  const field: unknown = (value as Record<string, unknown>)[key]
  return typeof field === "string" ? field : ""
}

/** EN: Every element matching `css`, read at one instant. */
export async function snapshotAll(driver: WebDriver, css: string): Promise<ElementSnapshot[]> {
  const raw: unknown = await driver.executeScript(SNAPSHOT_SCRIPT, css)
  if (!Array.isArray(raw)) {
    throw new Error(`DOM snapshot for ${JSON.stringify(css)} did not return a list`)
  }
  const out: ElementSnapshot[] = []
  for (const entry of raw) {
    out.push({
      text: stringField(entry, "text"),
      className: stringField(entry, "className"),
      id: stringField(entry, "id")
    })
  }
  return out
}

/** EN: First element matching `css`, or null when there is none. */
export async function snapshotFirst(driver: WebDriver, css: string): Promise<ElementSnapshot | null> {
  const all = await snapshotAll(driver, css)
  return all.length > 0 ? all[0]! : null
}

/** EN: Rendered text of every element matching `css`. */
export async function readTexts(driver: WebDriver, css: string): Promise<string[]> {
  const all = await snapshotAll(driver, css)
  return all.map((entry) => entry.text)
}

const FIELD_VALUE_SCRIPT = `
const el = document.querySelector(arguments[0]);
if (!el || !("value" in el)) {
  return null;
}
return el.value;
`

/** EN: Current value of the first matching input / textarea, or null when none. */
export async function readFieldValue(driver: WebDriver, css: string): Promise<string | null> {
  const raw: unknown = await driver.executeScript(FIELD_VALUE_SCRIPT, css)
  if (raw === null) {
    return null
  }
  if (typeof raw !== "string") {
    throw new Error(`field value for ${JSON.stringify(css)} was not a string`)
  }
  return raw
}
