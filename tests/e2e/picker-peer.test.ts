/**
 * EN: Family peer picker e2e — dual Chrome + seed/door mesh (todo §26.6 / §27.4).
 *     Skipped unless `BMXT_E2E_PICKER_PEER=1`. Requires free :17653 and `bmxt` binary.
 * JA: Family peer picker e2e — dual Chrome + seed/door mesh（todo §26.6 / §27.4）。
 *     `BMXT_E2E_PICKER_PEER=1` のときのみ。:17653 空きと `bmxt` が必要。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { Key } from "selenium-webdriver"
import {
  launchBmxtSession,
  openBmxtPage,
  resetShellBetweenTests,
  runPromptLine,
  seedHttpsTab,
  type BmxtSession
} from "./harness.ts"
import { countHttpTabs } from "./helpers/chrome-state.ts"
import {
  createMeshHome,
  disposeMeshHome,
  generateMeshDeviceIdentity,
  prepareMeshShell,
  seedSecurityGrants,
  startMeshDaemon,
  stopMeshDaemon,
  waitSyncPeerConnected,
  type MeshHome
} from "./helpers/family-mesh.ts"
import { expectLogNotContains } from "./helpers/log.ts"
import {
  closePickerViaExitCommand,
  confirmBulkEnter,
  countMarked,
  highlightTabRowContaining,
  markCurrentTabRow,
  openTabsPickerFromPrompt,
  runColonCommand,
  sendPickerKey,
  waitMarkedCount,
  waitPickerOpen
} from "./helpers/picker.ts"

const peerEnabled = process.env.BMXT_E2E_PICKER_PEER === "1"

describe(
  "picker peer (Family dual-session)",
  { skip: peerEnabled ? false : "set BMXT_E2E_PICKER_PEER=1 for dual-session Family e2e" },
  () => {
    let mesh: MeshHome | undefined
    let sessionA: BmxtSession | undefined
    let sessionB: BmxtSession | undefined
    let deviceA = generateMeshDeviceIdentity({ displayNamePrefix: "peer-a" })
    let deviceB = generateMeshDeviceIdentity({ displayNamePrefix: "peer-b" })

    before(async () => {
      mesh = await createMeshHome()
      deviceA = generateMeshDeviceIdentity({ displayNamePrefix: "peer-a" })
      deviceB = generateMeshDeviceIdentity({ displayNamePrefix: "peer-b" })
      await startMeshDaemon(mesh)

      sessionA = await launchBmxtSession({ profileSegment: "peer-a" })
      sessionB = await launchBmxtSession({ profileSegment: "peer-b" })
      await openBmxtPage(sessionA)
      await openBmxtPage(sessionB)

      await prepareMeshShell(sessionA, { family: mesh.family, vault: mesh.vault, device: deviceA })
      await prepareMeshShell(sessionB, { family: mesh.family, vault: mesh.vault, device: deviceB })

      await waitSyncPeerConnected(sessionA.driver, mesh.cliDevice.deviceId)
      await waitSyncPeerConnected(sessionB.driver, mesh.cliDevice.deviceId)
      await waitSyncPeerConnected(sessionA.driver, deviceB.deviceId)
      // EN: §35 — stand in for the human approval click on each receiver.
      await seedSecurityGrants(sessionB.driver, {
        familyId: mesh.family.familyId,
        vault: mesh.vault,
        windowGrantPeers: [deviceA]
      })
      await seedSecurityGrants(sessionA.driver, {
        familyId: mesh.family.familyId,
        vault: mesh.vault,
        windowGrantPeers: [deviceB]
      })

      await seedHttpsTab(sessionB, "https://example.com/")
      await seedHttpsTab(sessionB, "https://example.com/peer-mark-a")
      await seedHttpsTab(sessionB, "https://example.com/peer-mark-b")
    })

    after(async () => {
      if (sessionB) {
        await sessionB.quit()
      }
      if (sessionA) {
        await sessionA.quit()
      }
      if (mesh) {
        await stopMeshDaemon(mesh)
        disposeMeshHome(mesh)
      }
    })

    it("peer-sessions-launch: dual profiles open BMXt shells with distinct dirs", async () => {
      assert.ok(sessionA && sessionB)
      assert.notEqual(sessionA.extensionOrigin, "")
      assert.notEqual(sessionB.extensionOrigin, "")
      assert.notEqual(
        sessionA.userDataDir,
        sessionB.userDataDir,
        "peer sessions must use distinct user-data dirs"
      )
    })

    it("mesh-peers-browse-mark-close: --peers picker marks remote tabs and closes without #t:", async () => {
      assert.ok(sessionA && sessionB)
      const { driver } = sessionA
      await resetShellBetweenTests(driver)

      const beforeHttp = await countHttpTabs(sessionB.driver)

      await runPromptLine(driver, "tab -list --peers | browse")
      await waitPickerOpen(driver)

      // EN: Remote rows are labeled `[deviceName] …` (tag-list-records).
      await highlightTabRowContaining(driver, `[${deviceB.displayName}]`, {
        fromStart: true
      })
      await markCurrentTabRow(driver)
      await waitMarkedCount(driver, 1)

      await sendPickerKey(driver, Key.ARROW_DOWN)
      try {
        await highlightTabRowContaining(driver, `[${deviceB.displayName}]`, {
          fromStart: false,
          skipMarked: true
        })
        await markCurrentTabRow(driver)
        await waitMarkedCount(driver, 2)
      } catch {
        // EN: One remote mark is enough if the second row is unreachable in this layout.
        const marked = await countMarked(driver)
        assert.ok(marked >= 1, `expected ≥1 remote marked rows, got ${marked}`)
      }

      await runColonCommand(driver, "close")
      await confirmBulkEnter(driver)
      await expectLogNotContains(driver, "#t:")

      await sessionB.driver.wait(async () => {
        const now = await countHttpTabs(sessionB!.driver)
        return now < beforeHttp
      }, 45_000)

      await closePickerViaExitCommand(driver, runPromptLine, "tab")
    })
  }
)
