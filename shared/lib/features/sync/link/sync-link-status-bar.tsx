import type { ReactNode } from "react"
import { tCmd } from "../../setting/i18n/ns/cmd"
import type { UiLocale } from "../../setting/locale"
import { useSyncLinkStatus } from "./use-sync-link-status.ts"

export type SyncLinkStatusBarProps = {
  locale: UiLocale
}

/**
 * EN: Fixed top belt listing WebRTC-connected peer browser names.
 * JA: WebRTC 接続中のピア名をターミナル最上段の帯で常時表示する。
 */
export function SyncLinkStatusBar(props: SyncLinkStatusBarProps): ReactNode {
  const status = useSyncLinkStatus()
  if (status.connectedPeers.length === 0) {
    return null
  }
  const names = status.connectedPeers.map((p) => p.displayName).join(", ")
  return (
    <div
      className="bmxt-sync-link-status"
      role="status"
      aria-live="polite"
      aria-label={tCmd("cmd.sync.link.statusLabel", props.locale)}>
      <span className="bmxt-sync-link-status-mark">--</span>
      <span className="bmxt-sync-link-status-body">
        {tCmd("cmd.sync.link.statusConnected", props.locale, { names })}
      </span>
      <span className="bmxt-sync-link-status-mark">--</span>
    </div>
  )
}
