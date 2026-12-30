import { tPicker } from "../setting/i18n/ns/picker"
import type { UiLocale } from "../setting/locale"
import type { SnapshotRulePickerLabels } from "./snapshot-rule-picker-message.ts"

export function buildSnapshotRulePickerLabels(locale: UiLocale): SnapshotRulePickerLabels {
  return {
    title: tPicker("picker.snapshotRule.title", locale),
    hint: tPicker("picker.snapshotRule.hint", locale),
    include: tPicker("picker.snapshotRule.include", locale),
    exclude: tPicker("picker.snapshotRule.exclude", locale),
    includeList: tPicker("picker.snapshotRule.includeList", locale),
    excludeList: tPicker("picker.snapshotRule.excludeList", locale),
    remove: tPicker("picker.snapshotRule.remove", locale),
    preview: tPicker("picker.snapshotRule.preview", locale),
    previewEmpty: tPicker("picker.snapshotRule.previewEmpty", locale),
    scope: tPicker("picker.snapshotRule.scope", locale),
    save: tPicker("picker.snapshotRule.save", locale),
    cancel: tPicker("picker.snapshotRule.cancel", locale),
    noSelector: tPicker("picker.snapshotRule.noSelector", locale),
    limit: tPicker("picker.snapshotRule.limit", locale),
    scopeExact: tPicker("picker.snapshotRule.scopeExact", locale),
    scopePath: tPicker("picker.snapshotRule.scopePath", locale),
    scopeHost: tPicker("picker.snapshotRule.scopeHost", locale),
    scopeDomain: tPicker("picker.snapshotRule.scopeDomain", locale)
  }
}
