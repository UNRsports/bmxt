/**
 * EN: Default RemoteNavTransport — sync service `nav_control` + peer compat adverts.
 * JA: 既定のリモート nav 輸送 — sync service の nav_control と peer 互換広告。
 */

import { clipUtf8 } from "../format/utf8-text.ts"
import { getPeerCompat } from "../sync/compat/peer-compat-store"
import { peerHasCapability } from "../sync/compat/local-capabilities"
import { runRemoteNavControl } from "../tabs/run-remote-nav-control"
import { tNav } from "../setting/i18n/ns/nav"
import type { UiLocale } from "../setting/locale"
import type { RemoteNavTransport } from "./nav-tab-driver"

export function createDefaultRemoteNavTransport(getLocale: () => UiLocale): RemoteNavTransport {
  return {
    send: runRemoteNavControl,
    peerSupportsLease(deviceId) {
      const advert = getPeerCompat(deviceId)
      return advert?.features?.includes("nav_lease") === true
    },
    peerAcceptsRemoteNav(deviceId) {
      const advert = getPeerCompat(deviceId)
      if (advert === null || advert.capabilities === null || advert.capabilities === undefined) {
        return true
      }
      return peerHasCapability(advert.capabilities, "nav_remote_accept")
    },
    tabTitle(deviceId, tabId) {
      return tNav("nav.remote.tabTitle", getLocale(), {
        device: clipUtf8(deviceId, 12),
        tabId: String(tabId)
      })
    }
  }
}
