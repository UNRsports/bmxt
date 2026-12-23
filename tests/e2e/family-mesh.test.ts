/**
 * EN: Automated Family → mesh e2e via seed inject + localhost door (todo §27).
 *     Skipped unless `BMXT_E2E_PICKER_PEER=1`. Requires free :17653 and `bmxt` binary.
 * JA: seed 注入＋localhost door による自動 Family → mesh e2e（todo §27）。
 *     `BMXT_E2E_PICKER_PEER=1` のときのみ。:17653 空きと `bmxt` が必要。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import {
  launchBmxtSession,
  openBmxtPage,
  resetShellBetweenTests,
  runPromptLine,
  seedHttpsTab,
  type BmxtSession
} from "./harness.ts"
import { countHttpTabs, queryExtensionTabs } from "./helpers/chrome-state.ts"
import {
  createMeshHome,
  disposeMeshHome,
  expectSyncPingOk,
  generateMeshDeviceIdentity,
  prepareMeshShell,
  seedSecurityGrants,
  startMeshDaemon,
  stopMeshDaemon,
  waitSyncPeerConnected,
  type MeshHome
} from "./helpers/family-mesh.ts"

const meshE2eEnabled =
  process.env.BMXT_E2E_FAMILY_MESH === "1" || process.env.BMXT_E2E_PICKER_PEER === "1"

describe(
  "family mesh (seed inject + door)",
  {
    skip: meshE2eEnabled
      ? false
      : "set BMXT_E2E_FAMILY_MESH=1 (or BMXT_E2E_PICKER_PEER=1) for Family mesh e2e"
  },
  () => {
    let mesh: MeshHome | undefined
    let sessionA: BmxtSession | undefined
    let sessionB: BmxtSession | undefined
    let deviceA = generateMeshDeviceIdentity({ displayNamePrefix: "chrome-a" })
    let deviceB = generateMeshDeviceIdentity({ displayNamePrefix: "chrome-b" })

    before(async () => {
      mesh = await createMeshHome()
      deviceA = generateMeshDeviceIdentity({ displayNamePrefix: "chrome-a" })
      deviceB = generateMeshDeviceIdentity({ displayNamePrefix: "chrome-b" })
      await startMeshDaemon(mesh)

      sessionA = await launchBmxtSession({ profileSegment: "mesh-a" })
      sessionB = await launchBmxtSession({ profileSegment: "mesh-b" })
      await openBmxtPage(sessionA)
      await openBmxtPage(sessionB)

      await prepareMeshShell(sessionA, { family: mesh.family, vault: mesh.vault, device: deviceA })
      await prepareMeshShell(sessionB, { family: mesh.family, vault: mesh.vault, device: deviceB })

      // EN: Both browsers door-connect to the CLI hub first.
      await waitSyncPeerConnected(sessionA.driver, mesh.cliDevice.deviceId)
      await waitSyncPeerConnected(sessionB.driver, mesh.cliDevice.deviceId)
      // EN: Auto-mesh completes A↔B via the CLI introducer.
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

    it("mesh-seed-door-connect: A and B show CLI + peer as connected", async () => {
      assert.ok(mesh && sessionA && sessionB)
      await resetShellBetweenTests(sessionA.driver)
      await waitSyncPeerConnected(sessionA.driver, mesh.cliDevice.deviceId, 30_000)
      await waitSyncPeerConnected(sessionA.driver, deviceB.deviceId, 30_000)
      await waitSyncPeerConnected(sessionB.driver, mesh.cliDevice.deviceId, 30_000)
    })

    it("mesh-ping: sync -ping to CLI and peer B reports ok=true", async () => {
      assert.ok(mesh && sessionA)
      await resetShellBetweenTests(sessionA.driver)
      await expectSyncPingOk(sessionA.driver, mesh.cliDevice.deviceId)
      await expectSyncPingOk(sessionA.driver, deviceB.deviceId)
    })

    it("mesh-prompt-activate-device: tab -activate --device flips active on B", async () => {
      assert.ok(sessionA && sessionB)
      await resetShellBetweenTests(sessionA.driver)

      await seedHttpsTab(sessionB, "https://example.com/")
      await seedHttpsTab(sessionB, "https://example.com/mesh-activate")

      const tabsB = await queryExtensionTabs(sessionB.driver)
      const target = tabsB.find((t) => t.url.includes("mesh-activate"))
      assert.ok(target, "B should have mesh-activate tab")
      assert.notEqual(target.id, undefined)

      await runPromptLine(
        sessionA.driver,
        `tab -activate ${target.id} --device ${deviceB.deviceId} --focus`
      )

      await sessionB.driver.wait(async () => {
        const active = await sessionB!.driver.executeAsyncScript(
          `
          const done = arguments[arguments.length - 1];
          const want = arguments[0];
          chrome.tabs
            .get(want)
            .then((tab) => done(!!(tab && tab.active === true)))
            .catch(() => done(false));
          `,
          target.id
        )
        return active === true
      }, 30_000)
    })

    it("mesh-prompt-close-device: close --device --tab removes tab on B", async () => {
      assert.ok(sessionA && sessionB)
      await resetShellBetweenTests(sessionA.driver)

      const before = await countHttpTabs(sessionB.driver)
      await seedHttpsTab(sessionB, "https://example.com/mesh-close-target")
      const afterSeed = await countHttpTabs(sessionB.driver)
      assert.ok(afterSeed > before, "seed should add an http tab on B")

      const tabsB = await queryExtensionTabs(sessionB.driver)
      const target = tabsB.find((t) => t.url.includes("mesh-close-target"))
      assert.ok(target, "B should have mesh-close-target tab")

      await runPromptLine(
        sessionA.driver,
        `close --device ${deviceB.deviceId} --tab ${target.id}`
      )

      await sessionB.driver.wait(async () => {
        const tabs = await queryExtensionTabs(sessionB.driver)
        return !tabs.some((t) => t.id === target.id)
      }, 30_000)
    })
  }
)
