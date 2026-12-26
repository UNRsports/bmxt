import { tSearch } from "../setting/i18n/ns/search.ts"
import type { UiLocale } from "../setting/locale.ts"
import type { SnapshotOpenMode } from "../picker/build-picker-command-line.ts"

export type SearchSnapshotActionRow = {
  mode: SnapshotOpenMode
  label: string
}

export function buildSearchSnapshotActionRows(locale: UiLocale): SearchSnapshotActionRow[] {
  return [
    {
      mode: "url",
      label: tSearch("search.snapshotAction.openUrl", locale)
    },
    {
      mode: "file",
      label: tSearch("search.snapshotAction.openFile", locale)
    }
  ]
}
