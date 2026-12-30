import { markGrantedPeers } from "../../security/hold/session-grant-view.ts"
import type { ReactNode } from "react"
import { useGrantedPeers } from "../../security/ui/use-granted-peers.ts"
import { tCmd } from "../../setting/i18n/ns/cmd"
import { tSecurity } from "../../setting/i18n/ns/security"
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
  const granted = useGrantedPeers()
  if (status.connectedPeers.length === 0) {
    return null
  }
  const marked = markGrantedPeers(status.connectedPeers, granted, (name) =>
    tSecurity("security.window.peerMark", props.locale, { name })
  )
  const names = marked.names.join(", ")
  return (
    <div
      className="bmxt-sync-link-status"
      title={marked.anyGranted ? tSecurity("security.window.peerMarkHint", props.locale) : undefined}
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
