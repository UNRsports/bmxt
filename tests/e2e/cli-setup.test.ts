/**
 * EN: `bmxt setup` end-to-end (todo §33.9): daemon setup page → content script claim → SAS
 *     approval → Family join → prompt window opened by the page button → WebRTC → settings push.
 *     The TUI needs a TTY, so the test drives the same hub rpc methods the wizard calls.
 *     Skipped unless `BMXT_E2E_CLI_SETUP=1`. Requires free :17653 and a current `bmxt` binary.
 * JA: `bmxt setup` の e2e（todo §33.9）: daemon の setup ページ → content script の引き換え → SAS 承認
 *     → Family 参加 → ページのボタンでプロンプト窓 → WebRTC → 設定送信。
 *     TUI は TTY が必要なため、ウィザードと同じ hub rpc を直接呼ぶ。
 *     `BMXT_E2E_CLI_SETUP=1` のときのみ。:17653 の空きと最新の `bmxt` が必要。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { By } from "selenium-webdriver"
import { launchBmxtSession, openBmxtPage, type BmxtSession } from "./harness.ts"
import { snapshotFirst } from "./helpers/dom-read.ts"
import {
  connectedDeviceIds,
  hubRpc,
  hubRpcOk,
  setupStatus
} from "./helpers/cli-setup.ts"
import {
  createMeshHome,
  createMeshVault,
  disposeMeshHome,
  injectExtensionVault,
  runBmxt,
  startMeshDaemon,
  stopMeshDaemon,
  writeCliUiSettings,
  type MeshHome
} from "./helpers/family-mesh.ts"

const setupE2eEnabled = process.env.BMXT_E2E_CLI_SETUP === "1"

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function pageSetupState(session: BmxtSession): Promise<string> {
  const value = await session.driver.executeScript(
    "return document.documentElement.getAttribute('data-bmxt-setup-state') || '';"
  )
  return typeof value === "string" ? value : ""
}

async function waitPageState(session: BmxtSession, want: string, timeoutMs = 30_000): Promise<void> {
  let last = ""
  await session.driver
    .wait(async () => {
      last = await pageSetupState(session)
      return last === want
    }, timeoutMs)
    .catch(async () => {
      const detail = await session.driver.executeScript(
        "return document.documentElement.getAttribute('data-bmxt-setup-error') || '';"
      )
      throw new Error(`setup page state ${want} not reached (last: ${last}, error: ${String(detail)})`)
    })
}

async function readExtensionStorage(session: BmxtSession, key: string): Promise<unknown> {
  return session.driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    chrome.storage.local
      .get(arguments[0])
      .then((data) => done(data[arguments[0]] === undefined ? null : data[arguments[0]]))
      .catch(() => done(null));
    `,
    key
  )
}

describe(
  "cli setup (daemon page → claim → SAS → join → settings push)",
  { skip: setupE2eEnabled ? false : "set BMXT_E2E_CLI_SETUP=1 for the bmxt setup e2e" },
  () => {
    let home: MeshHome | undefined
    let session: BmxtSession | undefined

    before(async () => {
      home = await createMeshHome()
      // EN: §35 — `bmxt exec` (the agent door) may not change CLI settings; the human edits them.
      writeCliUiSettings(home, { promptFire: true })
      await startMeshDaemon(home)
      const set = await runBmxt(home.homeDir, ["exec", "--", "setting -set prompt-fire off"])
      assert.notEqual(set.code, 0, "door refuses a local-scope settings write")
      session = await launchBmxtSession({ profileSegment: "cli-setup" })
      // EN: §36 — the claim needs an unlocked vault (no Family yet), as after `password -unlock`.
      await openBmxtPage(session)
      await injectExtensionVault(session.driver, await createMeshVault(null), null)
    })

    after(async () => {
      if (session) {
        await session.quit()
      }
      if (home) {
        await stopMeshDaemon(home)
        disposeMeshHome(home)
      }
    })

    it("setup routes are absent until setup begins", async () => {
      const res = await fetch("http://127.0.0.1:17653/setup")
      assert.equal(res.status, 404)
    })

    it("claims, joins, connects, and applies the pushed settings once", async () => {
      assert.ok(home && session)
      const begin = (await hubRpcOk(home, "setup_begin")) as { url: string }
      assert.match(begin.url, /^http:\/\/127\.0\.0\.1:17653\/setup#c=/)

      await session.driver.get(begin.url)
      await waitPageState(session, "sas")
      const currentUrl = await session.driver.getCurrentUrl()
      assert.ok(!currentUrl.includes("#c="), "content script removes the token from the URL")

      const sasLine = await snapshotFirst(session.driver, "#bmxt-setup-sas-code")
      assert.ok(sasLine, "setup page shows no SAS code")
      const pageSas = sasLine.text
      const pending = await setupStatus(home)
      assert.equal(pending.phase, "pending_approval")
      assert.equal(pending.sas, pageSas.trim())
      assert.ok(pending.extDeviceId, "claim carries the extension device id")
      const extDeviceId = pending.extDeviceId as string

      await hubRpcOk(home, "setup_approve", { accept: true })
      await waitPageState(session, "joined")

      await session.driver.findElement(By.id("bmxt-setup-open-prompt")).click()
      await waitPageState(session, "opened")
      // EN: chromedriver does not attach to windows opened by the extension, so the prompt popup is
      //     observed through the daemon (`list_connected`) and storage is read from our own tab.
      // JA: chromedriver は拡張が開いた窓に接続しないため、プロンプト窓は daemon 側
      //     （`list_connected`）で確認し、storage はテスト側のタブから読む。

      const deadline = Date.now() + 120_000
      let connected = false
      while (Date.now() < deadline) {
        const ids = await connectedDeviceIds(home)
        if (ids.includes(extDeviceId)) {
          connected = true
          break
        }
        await sleep(1_000)
      }
      assert.ok(connected, "prompt window connects to the daemon over WebRTC")

      const report = (await hubRpcOk(home, "setup_push_settings", {
        remote: extDeviceId,
        includeImages: false
      })) as { remote: string; bytes: number }
      assert.equal(report.remote, extDeviceId)
      assert.ok(report.bytes > 0)

      await session.driver.get(`${session.extensionOrigin}/bmxt.html`)
      let applied: unknown = null
      await session.driver.wait(async () => {
        applied = await readExtensionStorage(session!, "bmxt_ui_settings_v1")
        return (
          applied !== null &&
          typeof applied === "object" &&
          (applied as { promptFire?: unknown }).promptFire === true
        )
      }, 30_000, "pushed settings applied in the extension")
      const backup = await readExtensionStorage(session, "bmxt_ui_settings_pre_setup_backup_v1")
      assert.ok(backup !== null, "previous settings are backed up")

      const second = await hubRpc(home, "setup_push_settings", {
        remote: extDeviceId,
        includeImages: false
      })
      assert.equal(second.ok, false, "the setup session is single-use")

      await hubRpcOk(home, "setup_cancel")
    })
  }
)
