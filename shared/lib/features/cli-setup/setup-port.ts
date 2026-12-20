/**
 * EN: Background listener for the `/setup` content script port (todo §33). Accepts only the
 *     top frame of this extension's content script on the door's `/setup` page. One claim at a
 *     time; "open prompt" is allowed only after this port joined and needs a trusted click.
 * JA: `/setup` コンテンツスクリプトのポートを受ける background リスナ（todo §33）。door の `/setup`
 *     ページ上の自拡張トップフレームのみ受け付ける。claim は同時に 1 件。「プロンプトを開く」は
 *     このポートで参加完了後のみ（クリックはコンテンツスクリプト側で isTrusted を確認）。
 */

import {
  loadUiSettingsInternalCache,
  mirrorUiSettingsToInternalCache,
  normalizeUiSettings
} from "../setting/settings"
import { BMXT_COMPAT_FEATURES } from "../sync/compat/constants.ts"
import { loadOrCreateDeviceIdentity } from "../sync/device/device-identity.ts"
import { joinFamilyInVault, loadVaultStatus } from "../security/index.ts"
import { upsertLocalRosterMember } from "../sync/adapters/local-roster-store.ts"
import { pollDoorSetupClaim, postDoorSetupClaim } from "../sync/handshake/localhost/door-setup-claim.ts"
import { deriveSetupKeys, generateSetupEphemeral, openSetupResult } from "./setup-claim-crypto.ts"
import { runSetupClaimFlow, type SetupClaimResult, type SetupPageState } from "./setup-claim-flow.ts"
import { CLI_SETUP_PORT_NAME, isTrustedSetupPortSender, parseSetupPortRequest } from "./setup-page-protocol.ts"
import { saveCliSetupSession } from "./setup-session-store.ts"

let claimInFlight = false

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** EN: True when committed settings differ from defaults (the push will overwrite them). */
async function isUiSettingsCustomized(): Promise<boolean> {
  const current = await loadUiSettingsInternalCache()
  return JSON.stringify(normalizeUiSettings(current)) !== JSON.stringify(normalizeUiSettings(null))
}

function detectBrowser(): string {
  return chrome.runtime.getURL("").startsWith("moz-extension://") ? "firefox" : "chrome"
}

/**
 * EN: Seal the received Family secret into the unlocked vault (todo §36) before anything syncs.
 * JA: 受け取った Family 鍵を解錠中の金庫へ封印してから同期を始める（todo §36）。
 */
async function joinFromSetupResult(result: SetupClaimResult): Promise<boolean> {
  const sealed = await joinFamilyInVault({ familyId: result.familyId, seedB64: result.seedB64 })
  if (sealed.ok === false) {
    return false
  }
  await upsertLocalRosterMember({
    deviceId: result.fromDeviceId,
    displayName: result.fromDisplayName,
    browser: "unknown",
    familyId: result.familyId,
    updatedAt: new Date().toISOString(),
    endpointHint: null
  })
  // EN: The push needs the prompt window to reach the door; setup overwrites settings anyway.
  // JA: push にはプロンプト窓が door へ接続する必要がある。どのみち設定は上書きされる。
  const current = await loadUiSettingsInternalCache()
  if (current.sync === false || current.syncAutoReconnect === false) {
    await mirrorUiSettingsToInternalCache({ ...current, sync: true, syncAutoReconnect: true })
  }
  return saveCliSetupSession({
    setupSessionId: result.setupSessionId,
    fromDeviceId: result.fromDeviceId,
    familyId: result.familyId,
    expiresAtMs: result.sessionExpiresAtMs,
    cliVersion: result.cliVersion
  })
}

function handleSetupPort(port: chrome.runtime.Port, openPrompt: () => Promise<void>): void {
  let disconnected = false
  let joined = false
  let claimStarted = false

  const emit = (state: SetupPageState): void => {
    if (disconnected) {
      return
    }
    try {
      port.postMessage(state)
    } catch {
      disconnected = true
    }
  }

  port.onDisconnect.addListener(() => {
    disconnected = true
  })

  port.onMessage.addListener((raw: unknown) => {
    const request = parseSetupPortRequest(raw)
    if (request === null) {
      return
    }
    if (request.type === "claim") {
      if (claimStarted) {
        return
      }
      claimStarted = true
      if (claimInFlight) {
        emit({ state: "error", error: "busy" })
        return
      }
      claimInFlight = true
      const runClaim = async (): Promise<SetupClaimResult | null> => {
        const vault = await loadVaultStatus()
        if (vault.kind !== "unlocked") {
          emit({ state: "error", error: "vault_locked" })
          return null
        }
        const device = await loadOrCreateDeviceIdentity()
        const settingsCustomized = await isUiSettingsCustomized()
        return runSetupClaimFlow(
          request.claimToken,
          {
            claim: postDoorSetupClaim,
            poll: pollDoorSetupClaim,
            generateEphemeral: generateSetupEphemeral,
            deriveKeys: deriveSetupKeys,
            openResult: openSetupResult,
            join: joinFromSetupResult,
            sleep,
            now: () => Date.now(),
            isCancelled: () => disconnected,
            extVersion: chrome.runtime.getManifest().version,
            features: BMXT_COMPAT_FEATURES,
            browser: detectBrowser(),
            deviceId: device.deviceId,
            settingsCustomized
          },
          emit
        )
      }
      void runClaim()
        .then((result) => {
          joined = result !== null
        })
        .catch(() => {
          emit({ state: "error", error: "join_failed" })
        })
        .finally(() => {
          claimInFlight = false
        })
      return
    }
    if (!joined) {
      return
    }
    void openPrompt()
      .then(() => {
        emit({ state: "opened" })
      })
      .catch(() => {
        emit({ state: "error", error: "network" })
      })
  })
}

/**
 * EN: Register once from the service worker entry.
 * JA: service worker の入口で 1 回だけ登録する。
 */
export function registerCliSetupPort(openPrompt: () => Promise<void>): void {
  chrome.runtime.onConnect.addListener((port) => {
    if (port.name !== CLI_SETUP_PORT_NAME) {
      return
    }
    if (!isTrustedSetupPortSender(port.sender, chrome.runtime.id)) {
      port.disconnect()
      return
    }
    handleSetupPort(port, openPrompt)
  })
}
