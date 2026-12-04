/**
 * EN: Side-picker helpers for extension E2E (focus hidden IME, mark, colon commands).
 * JA: 拡張 E2E 用 side-picker ヘルパー（hidden IME focus · mark · `:` コマンド）。
 */

import { By, Key, until, type WebDriver, type WebElement } from "selenium-webdriver"

export const PICKER_ROOT_CSS = ".bmxt-tab-picker.bmxt-side-picker, .bmxt-tab-picker, .bmxt-side-picker"
export const PICKER_FILTER_IME_CSS = ".bmxt-tab-picker-filter-ime"
export const PICKER_ROW_HI_CSS = ".bmxt-tab-picker-row--hi"
export const PICKER_ROW_MARKED_CSS = ".bmxt-tab-picker-row--marked"
export const PICKER_TAB_ROW_CSS = ".bmxt-tab-picker-row--tab"
export const PICKER_TAB_ROW_HI_CSS = ".bmxt-tab-picker-row--tab.bmxt-tab-picker-row--hi"

type DispatchKeySpec = {
  key: string
  code: string
  keyCode: number
  shiftKey?: boolean
  ctrlKey?: boolean
  altKey?: boolean
  metaKey?: boolean
}

/**
 * EN: Map WebDriver Key / chord strings to a KeyboardEvent init.
 *     Tab/Esc must be script-dispatched — sendKeys(Tab) steals focus.
 * JA: WebDriver Key を KeyboardEvent 初期化に写す。
 *     Tab/Esc は script dispatch（sendKeys(Tab) はフォーカスを奪う）。
 */
function resolveDispatchSpec(key: string): DispatchKeySpec | null {
  if (key === Key.TAB || key === "\uE004") {
    return { key: "Tab", code: "Tab", keyCode: 9 }
  }
  if (key === Key.ESCAPE || key === "\uE00C") {
    return { key: "Escape", code: "Escape", keyCode: 27 }
  }
  if (key === Key.ENTER || key === "\uE007") {
    return { key: "Enter", code: "Enter", keyCode: 13 }
  }
  if (key === Key.ARROW_DOWN || key === "\uE015") {
    return { key: "ArrowDown", code: "ArrowDown", keyCode: 40 }
  }
  if (key === Key.ARROW_UP || key === "\uE013") {
    return { key: "ArrowUp", code: "ArrowUp", keyCode: 38 }
  }
  if (key === Key.ARROW_LEFT || key === "\uE012") {
    return { key: "ArrowLeft", code: "ArrowLeft", keyCode: 37 }
  }
  if (key === Key.ARROW_RIGHT || key === "\uE014") {
    return { key: "ArrowRight", code: "ArrowRight", keyCode: 39 }
  }
  if (key === Key.SPACE || key === " ") {
    return { key: " ", code: "Space", keyCode: 32 }
  }
  if (key === ":" || key === "/") {
    return {
      key,
      code: key === ":" ? "Semicolon" : "Slash",
      keyCode: key === ":" ? 186 : 191
    }
  }
  // EN: Key.chord(SHIFT, ARROW_DOWN) → string with shift + arrow code units.
  if (key.includes(Key.SHIFT) && (key.includes(Key.ARROW_DOWN) || key.includes("\uE015"))) {
    return { key: "ArrowDown", code: "ArrowDown", keyCode: 40, shiftKey: true }
  }
  if (key.includes(Key.SHIFT) && (key.includes(Key.ARROW_UP) || key.includes("\uE013"))) {
    return { key: "ArrowUp", code: "ArrowUp", keyCode: 38, shiftKey: true }
  }
  return null
}

/** EN: Dispatch a cancelable keydown on the filter IME and window (capture listeners). */
async function dispatchPickerKeydown(driver: WebDriver, spec: DispatchKeySpec): Promise<void> {
  await driver.executeScript(
    `
    const filterSel = arguments[0];
    const spec = arguments[1];
    const filter = document.querySelector(filterSel);
    if (!filter) {
      throw new Error("picker filter IME not found");
    }
    if (typeof filter.focus === "function") {
      filter.focus({ preventScroll: true });
    }
    const init = {
      key: spec.key,
      code: spec.code,
      keyCode: spec.keyCode,
      which: spec.keyCode,
      bubbles: true,
      cancelable: true,
      shiftKey: !!spec.shiftKey,
      ctrlKey: !!spec.ctrlKey,
      altKey: !!spec.altKey,
      metaKey: !!spec.metaKey,
      view: window
    };
    const ev = new KeyboardEvent("keydown", init);
    filter.dispatchEvent(ev);
    window.dispatchEvent(new KeyboardEvent("keydown", init));
    `,
    PICKER_FILTER_IME_CSS,
    spec
  )
}

/** EN: Wait until a side picker column is present. */
export async function waitPickerOpen(driver: WebDriver, timeoutMs = 30_000): Promise<WebElement> {
  return driver.wait(until.elementLocated(By.css(PICKER_ROOT_CSS)), timeoutMs)
}

/** EN: Wait until no side / subcmd picker remains. */
export async function waitPickerClosed(driver: WebDriver, timeoutMs = 15_000): Promise<void> {
  await driver.wait(async () => {
    const open = await driver.findElements(
      By.css(".bmxt-tab-picker, .bmxt-side-picker, .bmxt-subcmd-picker")
    )
    return open.length === 0
  }, timeoutMs)
}

/**
 * EN: Focus the hidden filter IME (pointer-events:none — not clickable).
 * JA: hidden filter IME に focus（pointer-events:none のため script focus）。
 */
export async function focusPickerList(driver: WebDriver): Promise<WebElement> {
  await waitPickerOpen(driver)
  await driver.executeScript(`
    const filter = document.querySelector(${JSON.stringify(PICKER_FILTER_IME_CSS)});
    if (!filter || typeof filter.focus !== "function") {
      throw new Error("picker filter IME not found");
    }
    filter.focus({ preventScroll: true });
  `)
  return driver.findElement(By.css(PICKER_FILTER_IME_CSS))
}

/**
 * EN: Send a key to the picker. Special keys use script keydown (Tab-safe).
 *     Printable characters use WebDriver sendKeys on the filter IME.
 * JA: 特殊キーは script keydown（Tab 安全）。印字可能は sendKeys。
 */
export async function sendPickerKey(driver: WebDriver, key: string): Promise<void> {
  const spec = resolveDispatchSpec(key)
  if (spec !== null) {
    await focusPickerList(driver)
    await dispatchPickerKeydown(driver, spec)
    return
  }
  const ime = await focusPickerList(driver)
  await ime.sendKeys(key)
}

/**
 * EN: Set the controlled filter IME value (commandBuffer / search) via native setter + input.
 * JA: 制御コンポーネントの filter 値を native setter + input でセット。
 */
export async function setPickerInputValue(driver: WebDriver, value: string): Promise<void> {
  const ime = await focusPickerList(driver)
  await driver.executeScript(
    `
    const el = arguments[0];
    const next = arguments[1];
    const proto = window.HTMLTextAreaElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (!descriptor || typeof descriptor.set !== "function") {
      throw new Error("native textarea value setter unavailable");
    }
    descriptor.set.call(el, next);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    `,
    ime,
    value
  )
}

/** EN: Type a string into the picker filter IME (command / search buffer via onChange). */
export async function typePickerText(driver: WebDriver, text: string): Promise<void> {
  await setPickerInputValue(driver, text)
}

/** EN: Count rows with `--marked`. */
export async function countMarked(driver: WebDriver): Promise<number> {
  const els = await driver.findElements(By.css(PICKER_ROW_MARKED_CSS))
  return els.length
}

/** EN: Count highlighted rows (`--hi`). */
export async function countHighlighted(driver: WebDriver): Promise<number> {
  const els = await driver.findElements(By.css(PICKER_ROW_HI_CSS))
  return els.length
}

/** EN: Wait until at least one `--hi` row exists. */
export async function waitRowHi(driver: WebDriver, timeoutMs = 15_000): Promise<void> {
  await driver.wait(async () => (await countHighlighted(driver)) > 0, timeoutMs)
}

/** EN: Wait until marked row count reaches `minCount`. */
export async function waitMarkedCount(
  driver: WebDriver,
  minCount: number,
  timeoutMs = 15_000
): Promise<void> {
  await driver.wait(async () => (await countMarked(driver)) >= minCount, timeoutMs)
}

/**
 * EN: ArrowDown until a tab row is highlighted (skip window/group headers).
 * JA: tab 行がハイライトされるまで ↓（window/group ヘッダをスキップ）。
 */
export async function highlightFirstTabRow(
  driver: WebDriver,
  maxSteps = 40
): Promise<void> {
  await waitRowHi(driver)
  for (let i = 0; i < maxSteps; i += 1) {
    const tabHi = await driver.findElements(By.css(PICKER_TAB_ROW_HI_CSS))
    if (tabHi.length > 0) {
      return
    }
    await sendPickerKey(driver, Key.ARROW_DOWN)
  }
  throw new Error("timed out waiting for a highlighted tab row")
}

/** EN: Toggle mark on the current row (`Tab` — tabs picker contract). */
export async function markCurrentTabRow(driver: WebDriver): Promise<void> {
  await sendPickerKey(driver, Key.TAB)
}

/** EN: Text of the highlighted row (title / label). */
export async function highlightedRowText(driver: WebDriver): Promise<string> {
  const els = await driver.findElements(By.css(PICKER_ROW_HI_CSS))
  if (els.length === 0) {
    return ""
  }
  return (await els[0]!.getText()) ?? ""
}

/**
 * EN: Arrow to a tab row whose label contains `needle` (case-insensitive).
 *     When `opts.fromStart`, first jumps to the first tab row; otherwise continues from hi.
 * JA: ラベルに needle を含む tab 行へ移動。fromStart で先頭の tab から探す。
 */
export async function highlightTabRowContaining(
  driver: WebDriver,
  needle: string,
  opts?: { fromStart?: boolean; maxSteps?: number; skipMarked?: boolean }
): Promise<void> {
  const lower = needle.toLowerCase()
  const maxSteps = opts?.maxSteps ?? 60
  const skipMarked = opts?.skipMarked === true
  if (opts?.fromStart !== false) {
    await highlightFirstTabRow(driver)
  }
  for (let i = 0; i < maxSteps; i += 1) {
    const tabHi = await driver.findElements(By.css(PICKER_TAB_ROW_HI_CSS))
    if (tabHi.length > 0) {
      const el = tabHi[0]!
      const text = ((await el.getText()) ?? "").toLowerCase()
      const className = (await el.getAttribute("class")) ?? ""
      const isMarked = className.includes("bmxt-tab-picker-row--marked")
      if (text.includes(lower) && !(skipMarked && isMarked)) {
        return
      }
    }
    await sendPickerKey(driver, Key.ARROW_DOWN)
  }
  throw new Error(`no tab row containing ${JSON.stringify(needle)}`)
}

/**
 * EN: From current hi, Shift+ArrowDown `steps` times (range mark).
 * JA: 現在 hi から Shift+↓ を steps 回（範囲 mark）。
 */
export async function markRangeDown(driver: WebDriver, steps: number): Promise<void> {
  for (let i = 0; i < steps; i += 1) {
    await sendPickerKey(driver, Key.chord(Key.SHIFT, Key.ARROW_DOWN))
  }
}

/**
 * EN: Enter `:` command mode, set body, confirm with Enter (sets bulkSubMode).
 * JA: `:` モードに入り body をセットして Enter（bulkSubMode 設定）。
 */
export async function runColonCommand(driver: WebDriver, body: string): Promise<void> {
  await sendPickerKey(driver, ":")
  await setPickerInputValue(driver, body)
  await sendPickerKey(driver, Key.ENTER)
}

/**
 * EN: Confirm bulk action after `:` set bulkSubMode (second Enter).
 * JA: `:` で bulkSubMode 設定後の確定 Enter。
 */
export async function confirmBulkEnter(driver: WebDriver): Promise<void> {
  await sendPickerKey(driver, Key.ENTER)
}

/**
 * EN: Best-effort Esc (returns focus toward prompt; column may stay mounted).
 * JA: Esc でプロンプトへ戻す（列 DOM は残ることがある）。
 */
export async function dismissSidePicker(driver: WebDriver): Promise<void> {
  for (let i = 0; i < 4; i += 1) {
    await dispatchPickerKeydown(driver, { key: "Escape", code: "Escape", keyCode: 27 })
  }
}

/**
 * EN: Close a list picker column via `*-exit -list` (Esc alone may only move focus).
 * JA: `*-exit -list` で列を閉じる（Esc はフォーカス移動のみのことがある）。
 */
export async function closePickerViaExitCommand(
  driver: WebDriver,
  runLine: (driver: WebDriver, line: string) => Promise<void>,
  first: "tab" | "search" | "dom" | "setting" | "bookmark" | "history" = "tab"
): Promise<void> {
  await dismissSidePicker(driver)
  await runLine(driver, `${first} -exit -list`)
  try {
    await waitPickerClosed(driver, 10_000)
  } catch {
    /* EN: Best-effort — resetShellBetweenTests also dismisses between cases. */
  }
}

/**
 * EN: Open `tab -list | browse` (optional `-url` so row text includes the URL).
 * JA: `tab -list | browse` を開く（任意 `-url` で行テキストに URL を含める）。
 */
export async function openTabsPickerFromPrompt(
  driver: WebDriver,
  runLine: (driver: WebDriver, line: string) => Promise<void>,
  opts?: { showUrl?: boolean }
): Promise<void> {
  const line = opts?.showUrl === true ? "tab -list -url | browse" : "tab -list | browse"
  await runLine(driver, line)
  await waitPickerOpen(driver)
  await focusPickerList(driver)
  await waitRowHi(driver)
}
