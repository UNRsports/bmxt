/**
 * EN: `password` dialogues driven from the prompt (todo §37 / §39.A4): the masked field replaces the
 *     prompt line, the typed password never reaches the command history, the terminal log or the
 *     prompt mirror, a wrong password re-asks, and Esc cancels. Single browser, no daemon.
 * JA: プロンプトから操作する `password` の対話（todo §37 / §39.A4）。伏せ字欄がプロンプト行に代わり、
 *     入力したパスワードは履歴 · ログ · mirror に出ない。誤ったパスワードは聞き直し、Esc で中止。
 *     ブラウザ 1 つ、daemon なし。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import { By, Key, type WebDriver, type WebElement } from "selenium-webdriver"
import {
  launchBmxtSession,
  openBmxtPage,
  pressPromptKey,
  resetShellBetweenTests,
  setPromptLine,
  waitPromptIdle,
  type BmxtSession
} from "./harness.ts"
import { countLogLinesWithAny, i18nVariants, waitLogContainsAny } from "./helpers/i18n.ts"
import { readFieldValue, readTexts, snapshotFirst } from "./helpers/dom-read.ts"
import { readOutLineTexts } from "./helpers/log.ts"
import {
  CMD_HISTORY_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY
} from "../../shared/lib/features/extension-storage/keys.ts"

const GOOD = "e2e correct horse battery"
const WRONG = "e2e not the password"

const SECRET_INPUT_CSS = ".bmxt-prompt-secret-input"
const SECRET_LABEL_CSS = ".bmxt-prompt-secret-label"

async function clearVaultStorage(driver: WebDriver): Promise<void> {
  const result = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    const [vaultKey, unlockedKey] = arguments;
    (async () => {
      await chrome.storage.local.remove(vaultKey);
      await chrome.storage.session.remove(unlockedKey);
    })()
      .then(() => done(true))
      .catch((err) => done({ __error: String(err && err.message ? err.message : err) }));
    `,
    SECURITY_VAULT_KEY,
    SECURITY_UNLOCKED_KEY
  )
  if (result !== true) {
    throw new Error(`clearVaultStorage failed: ${JSON.stringify(result)}`)
  }
}

async function readStorageText(driver: WebDriver, key: string): Promise<string> {
  const value = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    const key = arguments[0];
    Promise.all([chrome.storage.local.get(key), chrome.storage.session.get(key)])
      .then(([local, session]) => done(JSON.stringify([local[key] ?? null, session[key] ?? null])))
      .catch((err) => done("error:" + String(err && err.message ? err.message : err)));
    `,
    key
  )
  return typeof value === "string" ? value : ""
}

/** EN: Type a prompt line and press Enter without waiting for idle (the masked field takes over). */
async function submitDialogueCommand(driver: WebDriver, line: string): Promise<void> {
  await setPromptLine(driver, line)
  await pressPromptKey(driver, Key.ENTER)
}

async function waitSecretAsk(driver: WebDriver, labels: readonly string[]): Promise<WebElement> {
  let lastLabel = ""
  await driver
    .wait(async () => {
      const label = await snapshotFirst(driver, SECRET_LABEL_CSS)
      if (label === null) {
        return false
      }
      lastLabel = label.text
      return labels.some((label) => lastLabel.includes(label))
    }, 30_000)
    .catch(() => {
      throw new Error(`masked field never asked ${JSON.stringify(labels)} (last label: ${lastLabel})`)
    })
  return driver.findElement(By.css(SECRET_INPUT_CSS))
}

async function answerSecret(driver: WebDriver, labels: readonly string[], value: string): Promise<void> {
  const input = await waitSecretAsk(driver, labels)
  await input.sendKeys(value)
  await driver.wait(async () => (await readFieldValue(driver, SECRET_INPUT_CSS)) === value, 15_000)
  await input.sendKeys(Key.ENTER)
}

async function waitSecretClosed(driver: WebDriver): Promise<void> {
  await driver.wait(async () => (await driver.findElements(By.css(SECRET_INPUT_CSS))).length === 0, 60_000)
  await waitPromptIdle(driver)
}

async function expectPasswordNowhere(driver: WebDriver, password: string): Promise<void> {
  const history = await readStorageText(driver, CMD_HISTORY_KEY)
  assert.equal(history.includes(password), false, "the password reached the command history")
  const lines = await readOutLineTexts(driver)
  assert.equal(
    lines.some((line) => line.includes(password)),
    false,
    "the password reached the terminal log"
  )
  for (const mirror of await readTexts(driver, ".bmxt-prompt-mirror")) {
    assert.equal(mirror.includes(password), false, "the password reached the prompt mirror")
  }
}

describe("password dialogues (masked prompt field)", () => {
  let session: BmxtSession | undefined

  const askNew = i18nVariants("security", "security.password.ask.newPassword")
  const askRepeat = i18nVariants("security", "security.password.ask.repeat")
  const askPassword = i18nVariants("security", "security.password.ask.password")

  before(async () => {
    session = await launchBmxtSession()
    await openBmxtPage(session)
    await clearVaultStorage(session.driver)
  })

  after(async () => {
    if (session) {
      await session.quit()
    }
  })

  it("password-set: two masked entries set the password and it is never echoed", async () => {
    assert.ok(session)
    const driver = session.driver
    await resetShellBetweenTests(driver)
    await submitDialogueCommand(driver, "password -set")
    await answerSecret(driver, askNew, GOOD)
    await answerSecret(driver, askRepeat, GOOD)
    await waitLogContainsAny(driver, i18nVariants("security", "security.password.set.done"), 60_000)
    await waitSecretClosed(driver)
    await expectPasswordNowhere(driver, GOOD)
  })

  it("password-unlock: a wrong password re-asks, the right one opens the key", async () => {
    assert.ok(session)
    const driver = session.driver
    await resetShellBetweenTests(driver)
    await submitDialogueCommand(driver, "password -lock")
    await waitLogContainsAny(driver, i18nVariants("security", "security.password.lock.done"))
    await waitPromptIdle(driver)

    const wrongLines = i18nVariants("security", "security.vault.wrongPassword")
    const wrongBefore = await countLogLinesWithAny(driver, wrongLines)
    await submitDialogueCommand(driver, "password -unlock")
    await answerSecret(driver, askPassword, WRONG)
    await driver.wait(async () => (await countLogLinesWithAny(driver, wrongLines)) > wrongBefore, 60_000)
    await answerSecret(driver, askPassword, GOOD)
    await waitLogContainsAny(driver, i18nVariants("security", "security.password.unlock.done"), 60_000)
    await waitSecretClosed(driver)
    await expectPasswordNowhere(driver, GOOD)
    await expectPasswordNowhere(driver, WRONG)
  })

  it("password-cancel: Esc in the masked field cancels and returns to the prompt", async () => {
    assert.ok(session)
    const driver = session.driver
    await resetShellBetweenTests(driver)
    await submitDialogueCommand(driver, "password -lock")
    await waitLogContainsAny(driver, i18nVariants("security", "security.password.lock.done"))
    await waitPromptIdle(driver)

    await submitDialogueCommand(driver, "password -unlock")
    const input = await waitSecretAsk(driver, askPassword)
    await input.sendKeys("typed then abandoned")
    await driver.wait(
      async () => (await readFieldValue(driver, SECRET_INPUT_CSS)) === "typed then abandoned",
      15_000
    )
    await input.sendKeys(Key.ESCAPE)
    await waitLogContainsAny(driver, i18nVariants("security", "security.password.cancelled"))
    await waitSecretClosed(driver)
    await expectPasswordNowhere(driver, "typed then abandoned")
    const unlocked = await readStorageText(driver, SECURITY_UNLOCKED_KEY)
    assert.equal(unlocked, JSON.stringify([null, null]), "cancel must leave the key locked")
  })
})
