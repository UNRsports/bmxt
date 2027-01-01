/**
 * EN: BMXt-gate hold approval from the receiver's approval column (todo §38 / §39.A4). Browser A
 *     drives a tab on browser B without a window grant, so B holds the request: denying it never
 *     runs it; approving walks minutes → masked password (approval session) → confirmation code,
 *     where a wrong code runs nothing and only the shown code runs the request.
 *     Requests from the CLI may also be allowed until the prompt window closes (todo §49).
 *     Skipped unless `BMXT_E2E_SECURITY_HOLD=1`. Requires free :17653 and a `bmxt` binary.
 * JA: 受信側の承認の列から行う BMXt-gate の保留承認（todo §38 / §39.A4）。ブラウザ A が窓の許可なしに
 *     ブラウザ B のタブを操作し、B が要求を保留する。拒否すれば実行されない。承認は 分 → 伏せ字の
 *     パスワード（承認セッション）→ 確認用の符号 と進み、違う符号では何も実行せず、表示した符号でだけ実行する。
 *     `BMXT_E2E_SECURITY_HOLD=1` のときのみ。:17653 の空きと `bmxt` が必要。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { By, Key, type WebDriver, type WebElement } from "selenium-webdriver"
import {
  launchBmxtSession,
  openBmxtPage,
  pressPromptKey,
  reloadBmxtPage,
  resetShellBetweenTests,
  runPromptLine,
  seedHttpsTab,
  setPromptLine,
  waitPromptIdle,
  type BmxtSession
} from "./harness.ts"
import { queryExtensionTabs } from "./helpers/chrome-state.ts"
import { readFieldValue, readTexts, snapshotFirst } from "./helpers/dom-read.ts"
import {
  createMeshHome,
  disposeMeshHome,
  generateMeshDeviceIdentity,
  MESH_VAULT_PASSWORD,
  prepareMeshShell,
  runBmxt,
  startMeshDaemon,
  stopMeshDaemon,
  waitSyncPeerConnected,
  type MeshHome
} from "./helpers/family-mesh.ts"
import { countLogLinesWithAny, i18nVariants, waitLogContainsAny } from "./helpers/i18n.ts"

const holdE2eEnabled = process.env.BMXT_E2E_SECURITY_HOLD === "1"

/** EN: Same alphabet as `bmxt_gate::hold_prompt::CONFIRM_ALPHABET`. */
const CONFIRM_ALPHABET = "ACDEFHJKMNPRTUVWXY3479"
/** EN: A request cannot be approved sooner than `HOLD_PROMPT_ARM_DELAY_MS` (800) after arrival. */
const ARM_DELAY_MS = 1_200

const WATCH_CSS = ".bmxt-shell-root[data-bmxt-watch]"
const REVOKE_CSS = ".bmxt-security-window-entry button"
const HOLD_COLUMN_CSS = ".bmxt-side-picker"
const HOLD_INPUT_CSS = ".bmxt-side-picker .bmxt-picker-hidden-ime"
const HOLD_GLYPH_CSS = ".bmxt-side-picker .bmxt-subprompt-line .bmxt-prompt-glyph"
const HOLD_CODE_LINE_CSS = ".bmxt-side-picker .bmxt-subprompt-log--code"
const HOLD_SECRET_CSS = ".bmxt-side-picker .bmxt-prompt-secret-input"

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

async function isTabActive(driver: WebDriver, tabId: number): Promise<boolean> {
  const active = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    chrome.tabs
      .get(arguments[0])
      .then((tab) => done(!!(tab && tab.active === true)))
      .catch(() => done(false));
    `,
    tabId
  )
  return active === true
}

/** EN: Two https tabs on B; returns the first one, which the second leaves inactive. */
async function seedInactiveTarget(session: BmxtSession, marker: string): Promise<number> {
  await seedHttpsTab(session, `https://example.com/${marker}-target`)
  await seedHttpsTab(session, `https://example.com/${marker}-front`)
  const tabs = await queryExtensionTabs(session.driver)
  const target = tabs.find((tab) => tab.url.includes(`${marker}-target`))
  assert.ok(target && typeof target.id === "number", `B should have the ${marker} target tab`)
  assert.equal(await isTabActive(session.driver, target.id), false, "the target starts inactive")
  return target.id
}

/** EN: Send from A without waiting: A's prompt stays busy until B answers the hold. */
async function sendFromA(driver: WebDriver, line: string): Promise<void> {
  await setPromptLine(driver, line)
  await pressPromptKey(driver, Key.ENTER)
}

async function waitHoldShown(driver: WebDriver): Promise<void> {
  await driver.wait(async () => (await driver.findElements(By.css(HOLD_CODE_LINE_CSS))).length > 0, 60_000)
}

async function waitHoldClosed(driver: WebDriver): Promise<void> {
  await driver.wait(async () => (await driver.findElements(By.css(HOLD_COLUMN_CSS))).length === 0, 30_000)
}

async function focusHoldColumn(driver: WebDriver): Promise<WebElement> {
  const head = await driver.findElement(By.css(`${HOLD_COLUMN_CSS} .bmxt-tab-picker-head`))
  await head.click()
  return driver.findElement(By.css(HOLD_INPUT_CSS))
}

async function waitFieldEquals(driver: WebDriver, css: string, expected: string): Promise<void> {
  await driver.wait(async () => (await readFieldValue(driver, css)) === expected, 15_000)
}

async function typeHoldLine(driver: WebDriver, text: string): Promise<void> {
  const input = await focusHoldColumn(driver)
  for (const ch of text) {
    await input.sendKeys(ch)
  }
  await waitFieldEquals(driver, HOLD_INPUT_CSS, text)
  await input.sendKeys(Key.ENTER)
}

async function waitHoldAsk(driver: WebDriver, labels: readonly string[]): Promise<void> {
  let last = ""
  await driver
    .wait(async () => {
      const glyph = await snapshotFirst(driver, HOLD_GLYPH_CSS)
      if (glyph === null) {
        return false
      }
      last = glyph.text
      return labels.some((label) => last.includes(label))
    }, 30_000)
    .catch(() => {
      throw new Error(`approval column never asked ${JSON.stringify(labels)} (last: ${last})`)
    })
}

async function shownConfirmCode(driver: WebDriver): Promise<string> {
  const line = await snapshotFirst(driver, HOLD_CODE_LINE_CSS)
  assert.ok(line, "confirmation code line is not shown")
  const text = line.text
  const match = /([A-Z0-9]{4})\s*$/.exec(text.trim())
  assert.ok(match, `confirmation code line not understood: ${text}`)
  return match[1]!
}

function otherCode(code: string): string {
  let out = ""
  for (const ch of code) {
    const index = CONFIRM_ALPHABET.indexOf(ch)
    assert.ok(index >= 0, `unexpected code character ${ch}`)
    out += CONFIRM_ALPHABET[(index + 1) % CONFIRM_ALPHABET.length]
  }
  return out
}

type ExecResult = { code: number | null; stdout: string; stderr: string }

/** EN: Send from the CLI without waiting: `bmxt exec` returns only after the receiver answers. */
function sendFromCli(home: MeshHome, line: string): Promise<ExecResult> {
  return runBmxt(home.homeDir, ["exec", "--", line], 120_000).catch((err: unknown) => ({
    code: null,
    stdout: "",
    stderr: String(err)
  }))
}

async function expectExecOk(pending: Promise<ExecResult>): Promise<void> {
  const result = await pending
  assert.equal(result.code, 0, `bmxt exec failed (${String(result.code)}): ${result.stdout}\n${result.stderr}`)
}

/** EN: The longest text of each rendering that lies between placeholders. */
function fixedParts(namespace: string, key: string): string[] {
  return i18nVariants(namespace, key).map((text) => {
    let longest = ""
    for (const part of text.split(/\{[a-zA-Z]+\}/)) {
      if (part.trim().length > longest.length) {
        longest = part.trim()
      }
    }
    assert.ok(longest.length > 0, `${key} has no fixed text`)
    return longest
  })
}

async function isShown(driver: WebDriver, css: string): Promise<boolean> {
  return (await driver.findElements(By.css(css))).length > 0
}

async function peerBarText(driver: WebDriver): Promise<string> {
  return (await snapshotFirst(driver, ".bmxt-sync-link-status-body"))?.text ?? ""
}

/** EN: Approves the shown hold up to and including its confirmation code; returns the code. */
async function approveWithCode(driver: WebDriver): Promise<string> {
  await waitHoldShown(driver)
  const code = await shownConfirmCode(driver)
  await sleep(ARM_DELAY_MS)
  await typeHoldLine(driver, "approve")
  const minutesLabels = i18nVariants("security", "security.holdPrompt.ask.minutes")
  const codeLabels = i18nVariants("security", "security.holdPrompt.ask.code")
  await waitHoldAsk(driver, [...minutesLabels, ...codeLabels])
  const asked = (await snapshotFirst(driver, HOLD_GLYPH_CSS))?.text ?? ""
  if (minutesLabels.some((label) => asked.includes(label))) {
    await typeHoldLine(driver, "5")
    await driver.wait(async () => isShown(driver, HOLD_SECRET_CSS), 30_000)
    const secret = await driver.findElement(By.css(HOLD_SECRET_CSS))
    await secret.sendKeys(MESH_VAULT_PASSWORD)
    await waitFieldEquals(driver, HOLD_SECRET_CSS, MESH_VAULT_PASSWORD)
    await secret.sendKeys(Key.ENTER)
  }
  await waitHoldAsk(driver, codeLabels)
  await typeHoldLine(driver, code)
  return code
}

async function chooseForCli(driver: WebDriver, choice: "1" | "2"): Promise<string> {
  const code = await approveWithCode(driver)
  await waitHoldAsk(driver, i18nVariants("security", "security.holdPrompt.ask.sessionGrant"))
  await typeHoldLine(driver, choice)
  await driver
    .wait(async () => !(await isShown(driver, HOLD_COLUMN_CSS)), 30_000)
    .catch(async () => {
      const shown = await readTexts(driver, `${HOLD_COLUMN_CSS}, .bmxt-out-line`)
      throw new Error(`approval column stayed open after ${choice}: ${shown.join(" | ")}`)
    })
  return code
}

/** EN: Typing needs the BMXt tab in front, as for a person (a request may have switched away). */
async function showBmxtTab(driver: WebDriver): Promise<void> {
  await driver.executeAsyncScript(`
    const done = arguments[arguments.length - 1];
    chrome.tabs.getCurrent().then((tab) => chrome.tabs.update(tab.id, { active: true })).finally(() => done());
  `)
  await driver.switchTo().window(await driver.getWindowHandle())
}

async function denyForCli(driver: WebDriver): Promise<void> {
  await waitHoldShown(driver)
  await showBmxtTab(driver)
  await sleep(ARM_DELAY_MS)
  await typeHoldLine(driver, "deny")
  await waitHoldClosed(driver)
}

/** EN: Keeps the next downloaded blob in the page so the test can read it. */
async function captureNextDownload(driver: WebDriver): Promise<void> {
  await driver.executeScript(`
    window.__bmxtE2eDownload = null;
    const create = URL.createObjectURL.bind(URL);
    const blobs = new Map();
    URL.createObjectURL = (blob) => {
      const url = create(blob);
      blobs.set(url, blob);
      return url;
    };
    HTMLAnchorElement.prototype.click = function () {
      const blob = blobs.get(this.href);
      const filename = this.download;
      if (blob) {
        blob.text().then((text) => {
          window.__bmxtE2eDownload = { filename, text };
        });
      }
    };
  `)
}

describe(
  "BMXt-gate hold approval (approval column)",
  { skip: holdE2eEnabled ? false : "set BMXT_E2E_SECURITY_HOLD=1 for the hold approval e2e" },
  () => {
    let mesh: MeshHome | undefined
    let sessionA: BmxtSession | undefined
    let sessionB: BmxtSession | undefined
    let deviceA = generateMeshDeviceIdentity({ displayNamePrefix: "hold-a" })
    let deviceB = generateMeshDeviceIdentity({ displayNamePrefix: "hold-b" })

    before(async () => {
      mesh = await createMeshHome()
      deviceA = generateMeshDeviceIdentity({ displayNamePrefix: "hold-a" })
      deviceB = generateMeshDeviceIdentity({ displayNamePrefix: "hold-b" })
      await startMeshDaemon(mesh)
      sessionA = await launchBmxtSession({ profileSegment: "hold-a" })
      sessionB = await launchBmxtSession({ profileSegment: "hold-b" })
      await openBmxtPage(sessionA)
      await openBmxtPage(sessionB)
      await prepareMeshShell(sessionA, { family: mesh.family, vault: mesh.vault, device: deviceA })
      await prepareMeshShell(sessionB, { family: mesh.family, vault: mesh.vault, device: deviceB })
      await waitSyncPeerConnected(sessionA.driver, mesh.cliDevice.deviceId)
      await waitSyncPeerConnected(sessionB.driver, mesh.cliDevice.deviceId)
      await waitSyncPeerConnected(sessionA.driver, deviceB.deviceId)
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

    it("hold-deny: a denied request never runs on the receiver", async () => {
      assert.ok(sessionA && sessionB)
      await resetShellBetweenTests(sessionA.driver)
      const target = await seedInactiveTarget(sessionB, "hold-deny")

      await sendFromA(sessionA.driver, `tab -activate ${String(target)} --device ${deviceB.deviceId}`)
      await waitHoldShown(sessionB.driver)
      await typeHoldLine(sessionB.driver, "deny")
      await waitLogContainsAny(sessionB.driver, i18nVariants("security", "security.holdPrompt.denied"))
      await waitHoldClosed(sessionB.driver)
      await waitPromptIdle(sessionA.driver)
      assert.equal(await isTabActive(sessionB.driver, target), false, "a denied request must not run")
    })

    it("hold-approve: minutes → password → wrong code runs nothing → shown code runs it", async () => {
      assert.ok(sessionA && sessionB)
      await resetShellBetweenTests(sessionA.driver)
      const driverB = sessionB.driver
      const target = await seedInactiveTarget(sessionB, "hold-approve")

      await sendFromA(sessionA.driver, `tab -activate ${String(target)} --device ${deviceB.deviceId}`)
      await waitHoldShown(driverB)
      const code = await shownConfirmCode(driverB)
      await sleep(ARM_DELAY_MS)

      await typeHoldLine(driverB, "approve")
      await waitHoldAsk(driverB, i18nVariants("security", "security.holdPrompt.ask.minutes"))
      await typeHoldLine(driverB, "5")
      await driverB.wait(async () => (await driverB.findElements(By.css(HOLD_SECRET_CSS))).length > 0, 30_000)
      const secret = await driverB.findElement(By.css(HOLD_SECRET_CSS))
      await secret.sendKeys(MESH_VAULT_PASSWORD)
      await waitFieldEquals(driverB, HOLD_SECRET_CSS, MESH_VAULT_PASSWORD)
      await secret.sendKeys(Key.ENTER)
      await waitHoldAsk(driverB, i18nVariants("security", "security.holdPrompt.ask.code"))

      const wrongLines = i18nVariants("security", "security.holdPrompt.codeWrong", { left: "2" })
      await typeHoldLine(driverB, otherCode(code))
      await driverB.wait(async () => (await countLogLinesWithAny(driverB, wrongLines)) > 0, 30_000)
      assert.equal(await isTabActive(driverB, target), false, "a wrong code must not run the request")

      await typeHoldLine(driverB, code)
      const grantLabels = i18nVariants("security", "security.holdPrompt.ask.grant")
      const approvedLines = i18nVariants("security", "security.holdPrompt.approved")
      await driverB.wait(async () => {
        if ((await countLogLinesWithAny(driverB, approvedLines)) > 0) {
          return true
        }
        const glyph = await snapshotFirst(driverB, HOLD_GLYPH_CSS)
        if (glyph === null) {
          return false
        }
        if (grantLabels.some((grant) => glyph.text.includes(grant))) {
          await typeHoldLine(driverB, "1")
        }
        return false
      }, 30_000)

      await driverB.wait(async () => isTabActive(driverB, target), 30_000)
      await waitPromptIdle(sessionA.driver)
    })

    it("cli-session: once asks again; until-close auto-approves, holds destructive, ends on revoke", async () => {
      assert.ok(sessionB && mesh)
      const home = mesh
      const driverB = sessionB.driver
      // EN: A fresh page gives this test a log of its own.
      await reloadBmxtPage(sessionB)
      await waitSyncPeerConnected(driverB, home.cliDevice.deviceId)
      const activate = (tabId: number): string => `tab -activate ${String(tabId)} --device ${deviceB.deviceId}`

      const first = await seedInactiveTarget(sessionB, "cli-once")
      const once = sendFromCli(home, activate(first))
      await chooseForCli(driverB, "1")
      await expectExecOk(once)
      assert.equal(await isTabActive(driverB, first), true)
      assert.equal(await isShown(driverB, WATCH_CSS), false, "a one-time approval gives no standing allow")

      const second = await seedInactiveTarget(sessionB, "cli-grant")
      const grant = sendFromCli(home, activate(second))
      const code = await chooseForCli(driverB, "2")
      await expectExecOk(grant)
      await driverB.wait(async () => isShown(driverB, WATCH_CSS), 15_000)
      const border = await driverB.executeScript(
        `return getComputedStyle(document.querySelector(arguments[0]), "::after").borderTopWidth;`,
        WATCH_CSS
      )
      assert.equal(border, "3px")
      await driverB.wait(async () => (await peerBarText(driverB)).includes("*"), 15_000)
      assert.equal(await isShown(driverB, REVOKE_CSS), true)
      await waitLogContainsAny(driverB, fixedParts("security", "security.activity.sessionStarted"))

      const third = await seedInactiveTarget(sessionB, "cli-auto")
      await expectExecOk(sendFromCli(home, activate(third)))
      assert.equal(await isTabActive(driverB, third), true)
      await waitLogContainsAny(driverB, fixedParts("security", "security.activity.autoPassed"))

      const destructive = sendFromCli(home, `close --device ${deviceB.deviceId} --tab ${String(third)}`)
      await denyForCli(driverB)
      await destructive
      assert.ok((await queryExtensionTabs(driverB)).some((tab) => tab.id === third), "a denied close must not run")

      const revoke = await driverB.findElement(By.css(REVOKE_CSS))
      await revoke.click()
      await driverB.wait(async () => !(await isShown(driverB, WATCH_CSS)), 15_000)
      await driverB.wait(async () => !(await peerBarText(driverB)).includes("*"), 15_000)
      await waitLogContainsAny(driverB, fixedParts("security", "security.activity.sessionRevoked"))

      await runPromptLine(driverB, "clear")
      await captureNextDownload(driverB)
      await runPromptLine(driverB, "setting -log-export")
      await waitLogContainsAny(driverB, fixedParts("setting", "setting.logExport.done"))
      await driverB.wait(async () => (await driverB.executeScript("return window.__bmxtE2eDownload;")) !== null, 15_000)
      const saved = (await driverB.executeScript("return window.__bmxtE2eDownload;")) as {
        filename: string
        text: string
      }
      assert.match(saved.filename, /^bmxt-prompt-log-\d{8}-\d{6}\.txt$/)
      assert.ok(
        fixedParts("security", "security.activity.autoPassed").some((part) => saved.text.includes(part)),
        "lines cleared from the screen are still saved"
      )
      assert.equal(saved.text.includes(MESH_VAULT_PASSWORD), false)
      assert.equal(new RegExp(`(^|[^A-Za-z0-9])${code}([^A-Za-z0-9]|$)`).test(saved.text), false)

      const after = sendFromCli(home, activate(first))
      await denyForCli(driverB)
      await after
    })

    it("log-level: routine traffic is hidden by default, saved anyway, and shown at trace", async () => {
      assert.ok(sessionB && mesh)
      const home = mesh
      const driverB = sessionB.driver
      await showBmxtTab(driverB)
      await reloadBmxtPage(sessionB)
      await waitSyncPeerConnected(driverB, home.cliDevice.deviceId)
      const list = `tab -list --device ${deviceB.deviceId}`
      const routine = /\[sync\].*: (ping|ack|probe_capabilities|tabs_list|tabs_changed|mesh_peers|mesh_signal)\b/
      const shownRoutine = async (): Promise<string[]> =>
        (await readTexts(driverB, ".bmxt-out-line")).filter((line) => routine.test(line))

      await expectExecOk(sendFromCli(home, list))
      await captureNextDownload(driverB)
      await runPromptLine(driverB, "setting -log-export")
      await driverB.wait(async () => (await driverB.executeScript("return window.__bmxtE2eDownload;")) !== null, 15_000)
      const saved = (await driverB.executeScript("return window.__bmxtE2eDownload;")) as { text: string }
      assert.ok(saved.text.split("\n").some((line) => routine.test(line)), "hidden traffic is still saved")
      assert.deepEqual(await shownRoutine(), [], "routine traffic stays off the screen by default")

      await runPromptLine(driverB, "setting -set log-level trace")
      await expectExecOk(sendFromCli(home, list))
      await driverB.wait(async () => (await shownRoutine()).some((line) => line.includes("tabs_list")), 15_000)

      await reloadBmxtPage(sessionB)
      await waitSyncPeerConnected(driverB, home.cliDevice.deviceId)
      await expectExecOk(sendFromCli(home, list))
      await driverB.wait(async () => (await shownRoutine()).length > 0, 15_000)

      await runPromptLine(driverB, "setting -set log-level default")
      await runPromptLine(driverB, "clear")
      await expectExecOk(sendFromCli(home, list))
      await runPromptLine(driverB, "setting -list")
      await waitLogContainsAny(driverB, i18nVariants("setting", "setting.picker.main.logLevel", { value: "info" }))
      assert.deepEqual(await shownRoutine(), [], "default hides routine traffic again")
    })

    it("cli-session: reloading the window or losing the CLI ends the standing allow", async () => {
      assert.ok(sessionB && mesh)
      const home = mesh
      const driverB = sessionB.driver
      const activate = (tabId: number): string => `tab -activate ${String(tabId)} --device ${deviceB.deviceId}`

      const first = await seedInactiveTarget(sessionB, "cli-reload")
      const grant = sendFromCli(home, activate(first))
      await chooseForCli(driverB, "2")
      await expectExecOk(grant)
      await driverB.wait(async () => isShown(driverB, WATCH_CSS), 15_000)

      await showBmxtTab(driverB)
      await reloadBmxtPage(sessionB)
      await waitSyncPeerConnected(driverB, home.cliDevice.deviceId)
      assert.equal(await isShown(driverB, WATCH_CSS), false, "the allow does not survive a reload")

      const second = await seedInactiveTarget(sessionB, "cli-gone")
      const again = sendFromCli(home, activate(second))
      await chooseForCli(driverB, "2")
      await expectExecOk(again)
      await driverB.wait(async () => isShown(driverB, WATCH_CSS), 15_000)

      await stopMeshDaemon(home)
      await driverB.wait(async () => !(await isShown(driverB, WATCH_CSS)), 60_000)
      await waitLogContainsAny(driverB, fixedParts("security", "security.activity.sessionDisconnected"))
    })

  }
)
