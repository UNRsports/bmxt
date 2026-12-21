import { useSyncExternalStore } from "react"
import { tModeStatus } from "../../setting/i18n/ns/mode-status"
import { useUiSettings } from "../../setting/use-ui-settings"
import type { HeldRequestView } from "../hold/held-view.ts"
import { getHoldStore } from "../runtime.ts"

function subscribeHolds(listener: () => void): () => void {
  return getHoldStore().subscribe(listener)
}

function holdsSnapshot(): readonly HeldRequestView[] {
  return getHoldStore().list()
}

/** EN: Detail bar for the approval picker (todo §38.L). */
export function HoldStatusBar() {
  const { settings: uiSettings } = useUiSettings()
  const locale = uiSettings.locale
  const holds = useSyncExternalStore(subscribeHolds, holdsSnapshot, holdsSnapshot)

  return (
    <div className="bmxt-mode-status" role="status" aria-live="polite">
      <span className="bmxt-mode-status-seg bmxt-mode-status-seg--label bmxt-mode-status-seg--label-hold">
        hold
      </span>
      <span className="bmxt-mode-status-seg bmxt-mode-status-seg--state bmxt-mode-status-seg--on">
        {tModeStatus("modeStatus.hold.state", locale, { count: String(holds.length) })}
      </span>
      <span className="bmxt-mode-status-seg bmxt-mode-status-seg--meta">
        {tModeStatus("modeStatus.hold.meta", locale)}
      </span>
      <span className="bmxt-mode-status-seg bmxt-mode-status-seg--hint">
        {tModeStatus("modeStatus.hold.hint", locale)}
      </span>
    </div>
  )
}
