/**
 * EN: Background CLI work (watch mirroring) goes through the prompt's single door session
 *     (todo §48). Runs on Chrome and Firefox: the Firefox background also has RTCPeerConnection.
 * JA: background の CLI 処理（watch のミラー）がプロンプトの唯一の door セッションを通る（todo §48）。
 *     Firefox は background にも RTCPeerConnection があるため両ブラウザで実行する。
 */

import assert from "node:assert/strict"
import { existsSync, readdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { after, before, describe, it } from "node:test"
import type { WebDriver } from "selenium-webdriver"
import { launchBmxtSession, openBmxtPage, runPromptLine, type BmxtSession } from "./harness.ts"
import { connectedDeviceIds } from "./helpers/cli-setup.ts"
import {
  createMeshHome,
  disposeMeshHome,
  expectSyncPingOk,
  generateMeshDeviceIdentity,
  prepareMeshShell,
  startMeshDaemon,
  stopMeshDaemon,
  waitSyncPeerConnected,
  type MeshHome
} from "./helpers/family-mesh.ts"
import { countLogLinesWithAny, i18nVariants } from "./helpers/i18n.ts"
import { readOutLineTexts } from "./helpers/log.ts"
import {
  appendToWatchedPage,
  closePrompt,
  openWatchablePage,
  readStoredWatches,
  reopenPrompt,
  waitWatchMark,
  type WatchedPage
} from "./helpers/watch-page.ts"

async function waitFor(driver: WebDriver, what: string, check: () => boolean | Promise<boolean>): Promise<void> {
  await driver.wait(check, 30_000).catch(async () => {
    const lines = await readOutLineTexts(driver).catch(() => [])
    throw new Error(`timed out waiting for ${what}; log: ${lines.slice(-8).join(" | ")}`)
  })
}

describe(
  "CLI bridge relay through the prompt",
  { skip: process.env.BMXT_E2E_BRIDGE_RELAY === "1" ? false : "set BMXT_E2E_BRIDGE_RELAY=1 for bridge relay e2e" },
  () => {
    let mesh: MeshHome
    let session: BmxtSession
    let watched: WatchedPage
    let deviceId: string

    const configDir = () => join(mesh.homeDir, ".config", "bmxt")
    const bundleDir = () => join(configDir(), "bridge", session.browser, "bmxt-ui-settings")

    function readMirror(name: string): string {
      const path = join(bundleDir(), "snapshots", name)
      return existsSync(path) ? readFileSync(path, "utf8") : ""
    }

    function connectionCount(): number {
      const log = readFileSync(join(configDir(), "daemon.log"), "utf8")
      return log.split("\n").filter((line) => line.includes(`(${deviceId})`) && line.includes("connected")).length
    }

    before(async () => {
      mesh = await createMeshHome()
      await startMeshDaemon(mesh)
      session = await launchBmxtSession({ profileSegment: "bridge-relay" })
      const device = generateMeshDeviceIdentity({ displayNamePrefix: "relay", browser: session.browser })
      deviceId = device.deviceId
      await openBmxtPage(session)
      watched = await openWatchablePage(session)
      await prepareMeshShell(session, { family: mesh.family, vault: mesh.vault, device })
      watched.shell = await session.driver.getWindowHandle()
      await waitSyncPeerConnected(session.driver, mesh.cliDevice.deviceId)
      await runPromptLine(session.driver, "setting -storage bridge")
      await waitFor(session.driver, "settings.json on the bridge", () => existsSync(join(bundleDir(), "settings.json")))
    })

    after(async () => {
      if (session) {
        await session.quit()
      }
      if (mesh) {
        await stopMeshDaemon(mesh)
        disposeMeshHome(mesh)
      }
    })

    let fileName = ""

    it("mirrors watch updates without opening a second connection", async () => {
      const { driver } = session
      await driver.sleep(1_000)
      const before = connectionCount()
      assert.ok(before > 0, "daemon log records the connection")

      await runPromptLine(driver, "clear")
      await runPromptLine(driver, `snapshot -watch ${watched.tabId}`)
      await waitFor(driver, "watch registration", async () => (await readStoredWatches(driver)).length === 1)
      fileName = (await readStoredWatches(driver))[0]!.fileName
      await waitFor(driver, "first mirror", () => readMirror(fileName).includes("Opening line"))
      assert.equal(await countLogLinesWithAny(driver, i18nVariants("effect", "effect.snapshotWatch.mirrorFailed")), 0)

      for (const text of ["Second paragraph from the background watch", "Third paragraph from the background watch"]) {
        await appendToWatchedPage(driver, watched.page, text)
        await driver.switchTo().window(watched.shell)
        await waitFor(driver, text, () => readMirror(fileName).includes(text))
      }
      const cacheDir = join(bundleDir(), "snapshots", "cache")
      await waitFor(driver, "cache mirror", () => existsSync(cacheDir) && readdirSync(cacheDir).length >= 2)

      await expectSyncPingOk(driver, mesh.cliDevice.deviceId)
      assert.equal(connectionCount(), before, "no extra door session was opened")
    })

    it("stays off while closed and mirrors again after reopening", async () => {
      const { driver } = session
      await closePrompt(driver, watched)
      await waitWatchMark(driver, watched.page, false)
      await waitFor(driver, "CLI disconnect", async () => !(await connectedDeviceIds(mesh)).includes(deviceId))
      const before = connectionCount()

      const text = "Fourth paragraph written with the prompt closed"
      await appendToWatchedPage(driver, watched.page, text)
      await driver.sleep(5_000)
      assert.ok(!readMirror(fileName).includes(text))
      assert.equal(connectionCount(), before, "the background did not connect on its own")

      await reopenPrompt(session, watched)
      await waitFor(driver, text, () => readMirror(fileName).includes(text))
      await waitWatchMark(driver, watched.page, true)
    })
  }
)
