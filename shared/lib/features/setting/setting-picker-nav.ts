import type { SettingListPickerView } from "./setting-list-picker-state"
import type { SettingPickerRowId } from "./setting-picker-rows"

/** EN: Main-list row → detail / action view (null = immediate action on Right). */
export function settingMainRowTargetView(rowId: SettingPickerRowId): SettingListPickerView | null {
  switch (rowId) {
    case "language":
      return "language"
    case "edit-picker":
      return "editPicker"
    case "ime-candidate-help":
      return "imeCandidateHelp"
    case "prompt-fire":
      return "promptFire"
    case "sync-enabled":
      return "syncEnabled"
    case "sync-auto-reconnect":
      return "syncAutoReconnect"
    case "search-legend":
      return "searchLegend"
    case "log-level":
      return "logLevel"
    case "storage":
      return "storageMode"
    case "snapshot-storage":
      return "snapshotStorageMode"
    case "sync":
      return "syncPanel"
    case "sync-device-name":
      return "syncDeviceName"
    case "fg":
      return "fg"
    case "fg-picker":
      return "fgPicker"
    case "bg-color":
      return "bgColor"
    case "search-hit-highlight":
      return "searchHitHighlight"
    case "search-jump-highlight":
      return "searchJumpHighlight"
    case "sync-link-bg":
      return "syncLinkBg"
    case "sync-link-fg":
      return "syncLinkFg"
    case "bg-color-picker":
      return "bgColorPicker"
    case "size":
      return "fontSize"
    case "size-picker":
      return "pickerFontSize"
    case "font":
      return "font"
    case "font-picker":
      return "fontPicker"
    case "bg-image":
      return "bgImage"
    case "bg-image-picker":
      return "pickerBgImage"
    case "reset-default":
      return "resetConfirm"
    case "storage-pick-dir":
    case "storage-reload":
    case "snapshot-vault-pick-dir":
    case "sync-setup-guide":
    case "export":
    case "import":
      return null
    default:
      return null
  }
}

/** EN: Parent view when leaving a sync sub-flow with ← / Esc. */
export function settingSyncBackView(view: SettingListPickerView): SettingListPickerView | null {
  if (view === "syncDeviceName") {
    return "syncPanel"
  }
  return null
}

export function isSettingListSubView(view: SettingListPickerView): boolean {
  return (
    view === "language" ||
    view === "editPicker" ||
    view === "imeCandidateHelp" ||
    view === "promptFire" ||
    view === "syncEnabled" ||
    view === "syncAutoReconnect" ||
    view === "searchLegend" ||
    view === "logLevel" ||
    view === "storageMode" ||
    view === "snapshotStorageMode" ||
    view === "syncPanel" ||
    view === "fontSize" ||
    view === "pickerFontSize" ||
    view === "bgImage" ||
    view === "pickerBgImage" ||
    view === "resetConfirm"
  )
}

export function isSettingGlobalDetailView(view: SettingListPickerView): boolean {
  return (
    view === "fg" ||
    view === "bgColor" ||
    view === "searchHitHighlight" ||
    view === "searchJumpHighlight" ||
    view === "syncLinkBg" ||
    view === "syncLinkFg" ||
    view === "font" ||
    view === "syncDeviceName"
  )
}

export function isSettingPickerDetailView(view: SettingListPickerView): boolean {
  return view === "fgPicker" || view === "bgColorPicker" || view === "fontPicker"
}

export function isSettingDetailView(view: SettingListPickerView): boolean {
  return isSettingGlobalDetailView(view) || isSettingPickerDetailView(view)
}
