/**
 * EN: Locale-independent text assertions for e2e: read the product i18n namespace JSON and return
 *     the EN and JA renderings of a key, so a test passes whichever UI locale the browser picks.
 * JA: e2e 用の言語に依存しない文言照合。製品の i18n 名前空間 JSON を読み、キーの EN と JA を返す。
 *     ブラウザの表示言語がどちらでも通る。
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { WebDriver } from "selenium-webdriver"
import { readOutLineTexts } from "./log.ts"

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..")
const NAMESPACE_DIR = join(root, "shared", "lib", "features", "setting", "i18n", "namespaces")
const NAMESPACE_PATTERN = /^[a-zA-Z]+$/

type Entry = { en?: unknown; ja?: unknown }

const cache = new Map<string, Record<string, Entry>>()

function loadNamespace(namespace: string): Record<string, Entry> {
  if (!NAMESPACE_PATTERN.test(namespace)) {
    throw new Error(`invalid i18n namespace: ${namespace}`)
  }
  const cached = cache.get(namespace)
  if (cached !== undefined) {
    return cached
  }
  const parsed: unknown = JSON.parse(readFileSync(join(NAMESPACE_DIR, `${namespace}.json`), "utf8"))
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error(`i18n namespace ${namespace} is not an object`)
  }
  const table = parsed as Record<string, Entry>
  cache.set(namespace, table)
  return table
}

function fill(template: string, params: Record<string, string>): string {
  let out = template
  for (const [name, value] of Object.entries(params)) {
    out = out.split(`{${name}}`).join(value)
  }
  return out
}

/** EN: `[en, ja]` for `key` with `{param}` placeholders filled. Throws on a missing key. */
export function i18nVariants(namespace: string, key: string, params: Record<string, string> = {}): string[] {
  const entry = loadNamespace(namespace)[key]
  if (entry === undefined) {
    throw new Error(`missing i18n key ${namespace}:${key}`)
  }
  const out: string[] = []
  for (const value of [entry.en, entry.ja]) {
    if (typeof value === "string" && value.length > 0) {
      out.push(fill(value, params))
    }
  }
  if (out.length === 0) {
    throw new Error(`i18n key ${namespace}:${key} has no text`)
  }
  return out
}

/** EN: Wait until some terminal log line contains one of `variants`. */
export async function waitLogContainsAny(
  driver: WebDriver,
  variants: readonly string[],
  timeoutMs = 30_000
): Promise<void> {
  let last: string[] = []
  await driver
    .wait(async () => {
      last = await readOutLineTexts(driver)
      return last.some((line) => variants.some((variant) => line.includes(variant)))
    }, timeoutMs)
    .catch(() => {
      throw new Error(`log never showed any of ${JSON.stringify(variants)}; last lines: ${last.slice(-8).join(" | ")}`)
    })
}

/** EN: Count of log lines containing one of `variants` (to detect a line appearing again). */
export async function countLogLinesWithAny(driver: WebDriver, variants: readonly string[]): Promise<number> {
  const lines = await readOutLineTexts(driver)
  return lines.filter((line) => variants.some((variant) => line.includes(variant))).length
}
