/**
 * EN: BMXt E2E harness — product UI helpers on top of webXdriver lifecycle.
 * JA: BMXt E2E ハーネス — webXdriver ライフサイクル上の製品 UI ヘルパー。
 */

import { existsSync, readFileSync } from "node:fs"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  By,
  Key,
  error as webdriverError,
  until,
  type WebDriver,
  type WebElement
} from "selenium-webdriver"
import {
  launchExtensionSession,
  openExtensionPage,
  readGeckoId,
  reloadExtensionPage,
  resolveE2eBrowser as resolveWebxBrowser,
  type E2eBrowser,
  type ExtensionSession
} from "webxdriver"
import { finishChromeCoverage, refreshChromeCoverage, startChromeCoverage } from "./helpers/chrome-coverage.ts"
import { readFieldValue } from "./helpers/dom-read.ts"

const PROMPT_IME_CSS = ".bmxt-prompt-ime"

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..")

export type { E2eBrowser }

/** EN: BMXt session is the webXdriver extension session (same shape + extensionPath). */
export type BmxtSession = ExtensionSession

/**
 * EN: Prefer `BMXT_E2E_BROWSER` for backward compatibility with existing scripts/CI.
 * JA: 既存スクリプト／CI 互換のため `BMXT_E2E_BROWSER` を優先する。
 */
export function resolveE2eBrowser(): E2eBrowser {
  return resolveWebxBrowser({
    envKey: "BMXT_E2E_BROWSER",
    defaultBrowser: "chrome"
  })
}

export function extensionOutputPath(browser: E2eBrowser): string {
  return join(root, ".output", browser === "firefox" ? "firefox-mv3" : "chrome-mv3")
}

export { readGeckoId }

function requireExtensionBuild(browser: E2eBrowser): string {
  const extensionPath = extensionOutputPath(browser)
  if (!existsSync(join(extensionPath, "manifest.json"))) {
    const script = browser === "firefox" ? "build:firefox" : "build:chrome"
    throw new Error(`Missing ${extensionPath}. Run \`pnpm run ${script}\` before e2e.`)
  }
  return extensionPath
}

export type LaunchBmxtSessionOptions = {
  browser?: E2eBrowser
  /**
   * EN: Extra path segment under `.output/e2e-profiles/` for dual-session peer tests.
   * JA: dual-session peer 用に `.output/e2e-profiles/` 配下の追加セグメント。
   */
  profileSegment?: string
}

/** EN: Launch headless browser with the unpacked host build loaded (via webXdriver). */
export async function launchBmxtSession(
  browserOrOpts: E2eBrowser | LaunchBmxtSessionOptions = resolveE2eBrowser()
): Promise<BmxtSession> {
  const opts: LaunchBmxtSessionOptions =
    typeof browserOrOpts === "string" ? { browser: browserOrOpts } : browserOrOpts
  const browser = opts.browser ?? resolveE2eBrowser()
  const extensionPath = requireExtensionBuild(browser)
  const pinnedChrome = JSON.parse(readFileSync(join(root, "scripts", "ci-env.json"), "utf8")) as {
    chromeForTesting?: unknown
  }
  const chromeVersion =
    process.env.BMXT_E2E_CHROME_VERSION?.trim() ||
    (typeof pinnedChrome.chromeForTesting === "string" ? pinnedChrome.chromeForTesting : "")
  const profileBase =
    opts.profileSegment !== undefined && opts.profileSegment.length > 0
      ? join(root, ".output", "e2e-profiles", opts.profileSegment)
      : join(root, ".output", "e2e-profiles")
  const options: {
    browser: E2eBrowser
    extensionPath: string
    profileBaseDir: string
    chromeVersion?: string
  } = {
    browser,
    extensionPath,
    profileBaseDir: profileBase
  }
  if (chromeVersion) {
    options.chromeVersion = chromeVersion
  }
  const session = await launchExtensionSession(options)
  if (session.browser !== "chrome" || (process.env.BMXT_E2E_COVERAGE_DIR?.trim() ?? "").length === 0) {
    return session
  }
  const quit = session.quit
  return {
    ...session,
    quit: async () => {
      try {
        await finishChromeCoverage(session.driver)
      } finally {
        await quit()
      }
    }
  }
}

/**
 * EN: Skip first-run tutorial coach so it does not steal keys / assert noise.
 *     Returns false on storage/script failure (caller falls back to UI skip).
 * JA: 初回チュートリアルのコーチ UI を閉じる。storage 失敗時は false（UI skip にフォールバック）。
 */
async function dismissFirstRunTutorial(driver: WebDriver): Promise<boolean> {
  try {
    const result = await driver.executeAsyncScript(`
      const done = arguments[arguments.length - 1];
      const payload = {
        bmxt_tutorial_progress_v1: {
          schemaVersion: 1,
          dismissedFirstRun: true,
          tutorials: {
            "tab-list-picker": { status: "skipped", stepIndex: 0 }
          }
        }
      };
      chrome.storage.local
        .set(payload)
        .then(() => done(true))
        .catch((err) => {
          done({ __error: String(err && err.message ? err.message : err) });
        });
    `)
    if (result && typeof result === "object" && "__error" in (result as object)) {
      return false
    }
    return true
  } catch {
    return false
  }
}

/** EN: Poll until storage shows first-run dismissed (condition wait, not fixed sleep). */
async function waitTutorialDismissedInStorage(
  driver: WebDriver,
  timeoutMs = 15_000
): Promise<boolean> {
  try {
    await driver.wait(async () => {
      const result = await driver.executeAsyncScript(`
        const done = arguments[arguments.length - 1];
        chrome.storage.local
          .get("bmxt_tutorial_progress_v1")
          .then((data) => {
            const progress = data && data.bmxt_tutorial_progress_v1;
            done(
              !!(
                progress &&
                typeof progress === "object" &&
                progress.dismissedFirstRun === true
              )
            );
          })
          .catch(() => done(false));
      `)
      return result === true
    }, timeoutMs)
    return true
  } catch {
    return false
  }
}

async function waitBmxtPromptReady(driver: WebDriver): Promise<void> {
  await driver.wait(until.elementLocated(By.css(PROMPT_IME_CSS)), 60_000)
}

async function navigateToBmxtShell(session: BmxtSession, pageUrl: string): Promise<void> {
  await openExtensionPage(session, pageUrl)
  await waitBmxtPromptReady(session.driver)
}

async function reloadBmxtShell(session: BmxtSession, pageUrl: string): Promise<void> {
  await reloadExtensionPage(session, pageUrl)
  await waitBmxtPromptReady(session.driver)
}

async function clickTutorialSkipIfPresent(driver: WebDriver): Promise<void> {
  const skips = await driver.findElements(By.css(".bmxt-tutorial-coach-skip"))
  if (skips.length === 0) {
    return
  }
  await skips[0]!.click()
  await driver.wait(async () => {
    const coaches = await driver.findElements(By.css(".bmxt-tutorial-coach"))
    return coaches.length === 0
  }, 15_000)
}

/** EN: Open the prompt once more in a prepared profile, without the tutorial-reset reload. */
export async function openBmxtPageAgain(session: BmxtSession): Promise<void> {
  if (session.browser !== "firefox") {
    await session.driver.switchTo().newWindow("tab")
  }
  await navigateToBmxtShell(session, `${session.extensionOrigin}/bmxt.html`)
  if (session.browser === "chrome") {
    await refreshChromeCoverage(session.driver)
  }
}

export async function openBmxtPage(session: BmxtSession): Promise<void> {
  const pageUrl = `${session.extensionOrigin}/bmxt.html`
  await navigateToBmxtShell(session, pageUrl)
  // EN: First-run auto-start may race and overwrite storage — write, wait for
  //     confirmed storage, write again (no fixed sleep), then reload.
  await dismissFirstRunTutorial(session.driver)
  await waitTutorialDismissedInStorage(session.driver)
  await dismissFirstRunTutorial(session.driver)
  try {
    await reloadBmxtShell(session, pageUrl)
  } catch {
    // EN: Marionette decode errors on reload — fall through to skip-button path.
    await navigateToBmxtShell(session, pageUrl)
  }
  await clickTutorialSkipIfPresent(session.driver)
  await session.driver.wait(async () => {
    const coaches = await session.driver.findElements(By.css(".bmxt-tutorial-coach"))
    return coaches.length === 0
  }, 30_000)
  if (session.browser === "chrome") {
    await startChromeCoverage(session.driver, session.extensionOrigin)
  }
}

/**
 * EN: Reload the BMXt shell and wait for the prompt (Family storage inject → door loop).
 * JA: BMXt シェルを再読込しプロンプト待ち（Family storage 注入 → door ループ）。
 */
export async function reloadBmxtPage(session: BmxtSession): Promise<void> {
  const pageUrl = `${session.extensionOrigin}/bmxt.html`
  try {
    await reloadBmxtShell(session, pageUrl)
  } catch {
    await navigateToBmxtShell(session, pageUrl)
  }
  await clickTutorialSkipIfPresent(session.driver)
}

/**
 * EN: Close tab/side pickers. Filter IME is `pointer-events: none` (not WebDriver-clickable);
 *     focus via script then Escape, or dispatch window keydown for capture listeners.
 * JA: 列ピッカーを閉じる。filter IME は pointer-events:none のため script で focus→Esc、
 *     または window の keydown（capture）を dispatch する。
 */
async function dismissOverlayPickers(driver: WebDriver): Promise<void> {
  for (let i = 0; i < 6; i += 1) {
    const open = await driver.findElements(
      By.css(".bmxt-tab-picker, .bmxt-side-picker, .bmxt-subcmd-picker")
    )
    if (open.length === 0) {
      return
    }
    await driver.executeScript(`
      const filter = document.querySelector(".bmxt-tab-picker-filter-ime");
      if (filter && typeof filter.focus === "function") {
        filter.focus({ preventScroll: true });
      }
      window.dispatchEvent(
        new KeyboardEvent("keydown", {
          key: "Escape",
          code: "Escape",
          keyCode: 27,
          which: 27,
          bubbles: true,
          cancelable: true
        })
      );
    `)
  }
}

/**
 * EN: Between shared-session tests — dismiss pickers and wipe the log so asserts stay isolated.
 *     Shared session is required: Firefox Marionette wedges under per-test relaunch.
 * JA: 共有セッションのテスト間で候補を閉じログをクリアし、アサートを隔離する。
 *     Firefox はテストごと再起動で Marionette が不安定なため共有必須。
 */
export async function resetShellBetweenTests(driver: WebDriver): Promise<void> {
  await dismissPromptPickers(driver)
  await dismissOverlayPickers(driver)
  try {
    await driver.wait(async () => {
      const open = await driver.findElements(
        By.css(".bmxt-tab-picker, .bmxt-side-picker, .bmxt-subcmd-picker")
      )
      return open.length === 0
    }, 5_000)
  } catch {
    /* EN: Best-effort — do not fail the suite on a stuck overlay alone. */
  }
  await runPromptLine(driver, "clear")
  await waitPromptIdle(driver)
  const line = await promptValue(driver)
  if (line !== "") {
    const ime = await focusPrompt(driver)
    await setPromptValueViaInputEvent(driver, ime, "")
  }
}

/** EN: True when WebDriver lost a DOM node to React remount / navigation. */
export function isStaleElementError(err: unknown): boolean {
  if (err instanceof webdriverError.StaleElementReferenceError) {
    return true
  }
  if (err && typeof err === "object") {
    const named = err as { name?: string; message?: string }
    if (named.name === "StaleElementReferenceError") {
      return true
    }
    if (typeof named.message === "string" && named.message.includes("stale element reference")) {
      return true
    }
  }
  return false
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/**
 * EN: Re-run a WebDriver action after React remounts the prompt (mesh reconnect, hub band).
 * JA: mesh 再接続やハブ帯でプロンプトが差し替わったあとに WebDriver 操作をやり直す。
 */
export async function withStaleElementRetry<T>(
  action: () => Promise<T>,
  opts?: { attempts?: number; pauseMs?: number }
): Promise<T> {
  const attempts = opts?.attempts ?? 6
  const pauseMs = opts?.pauseMs ?? 150
  let lastErr: unknown
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await action()
    } catch (err) {
      lastErr = err
      if (!isStaleElementError(err) || i === attempts - 1) {
        throw err
      }
      await sleepMs(pauseMs)
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

export async function promptIme(driver: WebDriver): Promise<WebElement> {
  return driver.findElement(By.css(PROMPT_IME_CSS))
}

export async function focusPrompt(driver: WebDriver): Promise<WebElement> {
  return withStaleElementRetry(async () => {
    const ime = await promptIme(driver)
    await ime.click()
    return ime
  })
}

async function setPromptValueViaInputEvent(driver: WebDriver, ime: WebElement, value: string): Promise<void> {
  // EN: Ctrl/Meta+A is unreliable on the IME field under WebDriver; use the native value setter + input.
  await driver.executeScript(
    `
    const el = arguments[0];
    const next = arguments[1];
    const proto =
      el.tagName === "TEXTAREA"
        ? window.HTMLTextAreaElement.prototype
        : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (!descriptor || typeof descriptor.set !== "function") {
      throw new Error("native value setter unavailable");
    }
    descriptor.set.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    `,
    ime,
    value
  )
}

/** EN: The prompt turned into its busy-lock field between the idle wait and the key input. */
class PromptLockedError extends Error {}

/** EN: True when input hit the busy-lock field (ChromeDriver reports it as not interactable). */
function isPromptLockError(err: unknown): boolean {
  if (err instanceof PromptLockedError || err instanceof webdriverError.ElementNotInteractableError) {
    return true
  }
  if (err && typeof err === "object") {
    const named = err as { name?: string }
    return named.name === "ElementNotInteractableError"
  }
  return false
}

async function assertPromptUnlocked(ime: WebElement): Promise<void> {
  const className = (await ime.getAttribute("class")) ?? ""
  if (className.includes("bmxt-prompt-ime--busy-lock")) {
    throw new PromptLockedError("prompt is locked")
  }
}

/**
 * EN: Run prompt input once the prompt is idle. A sync connection that starts after a reload
 *     locks the prompt for a moment, so input that meets that lock is redone from the start.
 * JA: プロンプトのロックが解けてから入力する。再読込後の同期接続で一時的にロックされるため、
 *     ロックに当たった入力は最初からやり直す。
 */
async function withPromptReadyRetry<T>(driver: WebDriver, action: () => Promise<T>): Promise<T> {
  const attempts = 6
  let lastErr: unknown
  for (let i = 0; i < attempts; i += 1) {
    await waitPromptIdle(driver)
    try {
      return await action()
    } catch (err) {
      lastErr = err
      const retryable = isStaleElementError(err) || isPromptLockError(err)
      if (!retryable || i === attempts - 1) {
        throw err
      }
      await sleepMs(150)
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr))
}

async function typePromptLine(driver: WebDriver, line: string): Promise<void> {
  const ime = await focusPrompt(driver)
  await assertPromptUnlocked(ime)
  await setPromptValueViaInputEvent(driver, ime, "")
  // EN: Character-by-character sendKeys exercises React onInput (same intent as Playwright type()).
  for (const ch of line) {
    await ime.sendKeys(ch)
  }
  // EN: Wait until the typed line is in the live field. React state can lag on a slow machine.
  // JA: 打った行が入力欄に入るまで待つ。遅い環境では React の値が遅れることがある。
  await driver.wait(async () => (await readFieldValue(driver, PROMPT_IME_CSS)) === line, 15_000)
}

export async function clearAndTypePrompt(driver: WebDriver, line: string): Promise<void> {
  await withPromptReadyRetry(driver, async () => {
    await typePromptLine(driver, line)
  })
}

export async function promptValue(driver: WebDriver): Promise<string> {
  return (await readFieldValue(driver, PROMPT_IME_CSS)) ?? ""
}

export async function pressPromptKey(driver: WebDriver, key: string): Promise<void> {
  await withStaleElementRetry(async () => {
    const ime = await promptIme(driver)
    await ime.sendKeys(key)
  })
}

export async function mirrorText(driver: WebDriver): Promise<string> {
  return withStaleElementRetry(async () => {
    const mirror = await driver.findElement(By.css(".bmxt-prompt-mirror"))
    return mirror.getText()
  })
}

/** EN: Dismiss token / session candidate menus so Enter submits the line. */
export async function dismissPromptPickers(driver: WebDriver): Promise<void> {
  await withStaleElementRetry(async () => {
    const ime = await promptIme(driver)
    for (let i = 0; i < 3; i += 1) {
      const open = await driver.findElements(
        By.css(".bmxt-subcmd-picker, .bmxt-session-candidate-panel, [id^='bmxt-session-candidate']")
      )
      if (open.length === 0) {
        break
      }
      await ime.sendKeys(Key.ESCAPE)
    }
  })
}

/** EN: Replace the controlled prompt line (React onInput), matching Playwright setPromptLine. */
export async function setPromptLine(driver: WebDriver, line: string): Promise<void> {
  await withPromptReadyRetry(driver, async () => {
    await replacePromptLine(driver, line)
  })
}

async function replacePromptLine(driver: WebDriver, line: string): Promise<void> {
  await focusPrompt(driver)
  await dismissPromptPickers(driver)
  await typePromptLine(driver, line)
}

/** EN: Wait until the prompt is not in the command-busy lock state. */
export async function waitPromptIdle(driver: WebDriver, timeoutMs = 60_000): Promise<void> {
  await driver.wait(async () => {
    try {
      const busy = await driver.findElements(By.css(".bmxt-prompt-line--busy"))
      if (busy.length > 0) {
        return false
      }
      const ime = await promptIme(driver)
      const className = (await ime.getAttribute("class")) ?? ""
      return !className.includes("bmxt-prompt-ime--busy-lock")
    } catch (err) {
      if (isStaleElementError(err)) {
        return false
      }
      throw err
    }
  }, timeoutMs)
}

/**
 * EN: Set line, dismiss pickers, press Enter, wait for busy to clear.
 * JA: 行をセットし候補を閉じてから Enter。busy 解除まで待つ。
 */
export async function runPromptLine(driver: WebDriver, line: string): Promise<void> {
  await withPromptReadyRetry(driver, async () => {
    await replacePromptLine(driver, line)
    await dismissPromptPickers(driver)
    await driver.wait(async () => (await readFieldValue(driver, PROMPT_IME_CSS)) === line, 15_000)
    const ime = await promptIme(driver)
    await assertPromptUnlocked(ime)
    await ime.sendKeys(Key.ENTER)
  })
  await waitPromptIdle(driver)
}

/** EN: Move caret left `steps` times without asserting line identity. */
export async function moveCaretLeft(driver: WebDriver, steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await pressPromptKey(driver, Key.ARROW_LEFT)
  }
}

/**
 * EN: Open an https page in the same browser session (content-script host).
 * JA: 同一ブラウザセッションで https ページを開く（CS 向け）。
 */
export async function seedHttpsTab(
  session: BmxtSession,
  url: string = "https://example.com/"
): Promise<void> {
  const bmxtHandle = await session.driver.getWindowHandle()
  await session.driver.switchTo().newWindow("tab")
  await session.driver.get(url)
  await session.driver.wait(async () => {
    const current = await session.driver.getCurrentUrl()
    return current.startsWith("http://") || current.startsWith("https://")
  }, 60_000)
  // EN: Best-effort title settle — picker defaults hide URL and show (Untitled) until then.
  // JA: title 確定を最善努力で待つ。ピッカー既定は URL 非表示で、未確定時は (無題) になる。
  try {
    await session.driver.wait(async () => {
      const title = (await session.driver.getTitle()).trim()
      return title.length > 0
    }, 15_000)
  } catch {
    /* EN: Continue — callers that need a needle should use -url or waitHttpTabsMatching. */
  }
  await session.driver.switchTo().window(bmxtHandle)
}
