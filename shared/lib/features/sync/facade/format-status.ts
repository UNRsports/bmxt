import { expandSecurityGuidanceToken } from "../../security/index.ts"
import { tCmd } from "../../setting/i18n/ns/cmd"
import type { UiLocale } from "../../setting/locale"
import { BMXT_WIRE_PROTOCOL } from "../compat/constants.ts"
import { evaluateCompat } from "../compat/evaluate-compat.ts"
import { formatCompatLines } from "../compat/format-compat-lines.ts"
import { localExtensionProductVersion } from "../compat/local-product-version.ts"
import { getPeerCompat } from "../compat/peer-compat-store.ts"
import type { SyncStatusSnapshot } from "../types"
import { countLiveSyncPeers } from "./count-live-peers.ts"

export function formatSyncStatusLines(status: SyncStatusSnapshot, locale: UiLocale): string[] {
  const lines: string[] = []
  lines.push(
    tCmd("cmd.sync.status.device", locale, {
      name: status.device.displayName,
      deviceId: status.device.deviceId,
      browser: status.device.browser
    })
  )
  if (status.family) {
    lines.push(
      tCmd("cmd.sync.status.family", locale, {
        familyId: status.family.familyId
      })
    )
  } else {
    lines.push(tCmd("cmd.sync.status.noFamily", locale))
  }
  const vaultLine =
    typeof status.vaultGuidance === "string" ? expandSecurityGuidanceToken(status.vaultGuidance, locale) : null
  if (vaultLine !== null) {
    lines.push(vaultLine)
  }
  lines.push(
    tCmd("cmd.sync.status.membersCount", locale, {
      count: String(status.members.length)
    })
  )
  lines.push(
    tCmd("cmd.sync.status.livePeersCount", locale, {
      count: String(countLiveSyncPeers(status.connections))
    })
  )
  lines.push(
    tCmd("cmd.sync.compat.local", locale, {
      wire: String(BMXT_WIRE_PROTOCOL),
      version: localExtensionProductVersion()
    })
  )
  if (status.connections.length === 0) {
    lines.push(tCmd("cmd.sync.status.connectionsEmpty", locale))
  } else {
    for (const c of status.connections) {
      lines.push(
        tCmd("cmd.sync.status.connection", locale, {
          deviceId: c.deviceId,
          state: c.state
        })
      )
      if (c.state === "connected") {
        const advert = getPeerCompat(c.deviceId)
        if (advert === null) {
          lines.push(
            tCmd("cmd.sync.compat.pending", locale, {
              peer: c.deviceId
            })
          )
        } else {
          lines.push(
            ...formatCompatLines(evaluateCompat(advert), locale, {
              peerLabel: c.deviceId,
              includeOk: true
            })
          )
        }
      }
    }
  }
  if (status.invite) {
    lines.push(tCmd("cmd.sync.status.inviteHint", locale))
  }
  lines.push(tCmd("cmd.sync.status.transportHint", locale))
  return lines
}
