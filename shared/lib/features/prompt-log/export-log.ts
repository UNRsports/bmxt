/**
 * EN: `setting -log-export`: saves this window's whole log as a downloaded text file.
 * JA: `setting -log-export`。この窓のログ全体をテキストファイルとしてダウンロードする。
 */

import { expandDispatchMsg } from "../bmxt-core/expand-msgs.ts"
import { tError } from "../setting/i18n/ns/error.ts"
import { tSetting } from "../setting/i18n/ns/setting.ts"
import { UI_LOCALE_IDS, type UiLocale } from "../setting/locale.ts"
import { readLogArchive } from "./log-archive.ts"
import { buildLogExportText, logExportFilename } from "./plain-log.ts"

export type LogExportOutcome = { ok: boolean; line: string }

/** EN: Firefox may cancel a download whose object URL is revoked in the same tick. */
const REVOKE_DELAY_MS = 10_000

function downloadText(text: string, filename: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }))
  try {
    const anchor = document.createElement("a")
    anchor.href = url
    anchor.download = filename
    anchor.style.display = "none"
    document.body.appendChild(anchor)
    anchor.click()
    anchor.remove()
  } finally {
    setTimeout(() => {
      URL.revokeObjectURL(url)
    }, REVOKE_DELAY_MS)
  }
}

function passwordErrorLeads(): string[] {
  const marker = "\u0000"
  const leads: string[] = []
  for (const locale of UI_LOCALE_IDS) {
    const msg = { key: "cmd.password.error.unknownOption", params: { option: marker } }
    for (const text of expandDispatchMsg(msg, locale)) {
      if (!text.includes(marker)) {
        continue
      }
      const lead = text.split(marker)[0] ?? ""
      leads.push(lead.replace(/^error:\s*/, ""))
    }
  }
  return leads
}

export function runLogExport(locale: UiLocale): LogExportOutcome {
  try {
    const { text, count } = buildLogExportText(
      readLogArchive(),
      (index) => tSetting("setting.logExport.session", locale, { index: String(index) }),
      passwordErrorLeads()
    )
    if (count === 0) {
      return { ok: true, line: tSetting("setting.logExport.empty", locale) }
    }
    const filename = logExportFilename(new Date())
    downloadText(text, filename)
    return {
      ok: true,
      line: tSetting("setting.logExport.done", locale, { filename, count: String(count) })
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    return { ok: false, line: tError("error.generic", locale, { message }) }
  }
}
