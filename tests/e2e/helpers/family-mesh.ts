/**
 * EN: Family mesh e2e helpers — isolated HOME CLI config, vault inject, daemon door (todo §27, §36).
 *     The Family lives only inside password vaults (§36): the CLI `config.json` holds the vault
 *     document, the daemon receives the unlocked keys over its stdin pipe (the same one-shot hand-off
 *     `daemon -start` uses), and the extension gets the vault record plus an unlocked session.
 * JA: Family mesh e2e ヘルパー — 一時 HOME・金庫の投入・daemon door（todo §27, §36）。Family は
 *     パスワード金庫の中だけにある（§36）。CLI は `config.json` に金庫文書を置き、daemon には
 *     `daemon -start` と同じ stdin パイプで解錠済みの鍵を一度だけ渡し、拡張には金庫と解錠状態を投入する。
 */

import { spawn } from "node:child_process"
import { randomBytes } from "node:crypto"
import {
  closeSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync
} from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { fileURLToPath } from "node:url"
import type { WebDriver } from "selenium-webdriver"
import {
  isStaleElementError,
  reloadBmxtPage,
  runPromptLine,
  type BmxtSession
} from "../harness.ts"
import { readOutLineTexts } from "./log.ts"
import { ensureBmxtCoreForTests } from "../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import type { VaultDoc, VaultKeys } from "../../../shared/lib/features/security/vault/vault-types.ts"
import { vaultCreate, vaultGrantsMac, type MacScope } from "../../../shared/lib/features/security/vault/vault-wasm.ts"

const root = join(fileURLToPath(new URL(".", import.meta.url)), "..", "..", "..")

const DOOR_HELLO_URL = "http://127.0.0.1:17653/v1/hello"
let lastDaemonLogPath = ""
const SECURITY_VAULT_KEY = "bmxt_security_vault_v1"
const SECURITY_UNLOCKED_KEY = "bmxt_security_unlocked_v1"
const SYNC_DEVICE_KEY = "bmxt_sync_device_v1"
const UI_SETTINGS_KEY = "bmxt_ui_settings_v1"

/** EN: Fast door retry for e2e (product min clamp is 2000). */
const E2E_CLI_DOOR_RETRY_MS = 2_000

export type MeshFamilySeed = {
  familyId: string
  seedB64: string
}

export type MeshDeviceIdentity = {
  deviceId: string
  displayName: string
  browser: "chrome" | "firefox" | "brave" | "unknown"
  createdAt: string
  updatedAt: string
}

/** EN: One vault shared by the CLI and the test browsers (same password → same doc and keys). */
export type MeshVault = {
  doc: VaultDoc
  keys: VaultKeys
}

export type MeshHome = {
  homeDir: string
  family: MeshFamilySeed
  cliDevice: MeshDeviceIdentity
  vault: MeshVault
}

/**
 * EN: Test-only vault password (never passed to the CLI; only the derived keys are). Exported for
 *     e2e that type it into the extension's masked field (approval session).
 */
export const MESH_VAULT_PASSWORD = "bmxt e2e mesh vault password"

/**
 * EN: Create a vault (product WASM) holding `family`, or an empty one when `family` is null.
 * JA: 製品の WASM で金庫を作る（`family` が null なら Family なし）。
 */
export async function createMeshVault(family: MeshFamilySeed | null): Promise<MeshVault> {
  ensureBmxtCoreForTests()
  const created = await vaultCreate(MESH_VAULT_PASSWORD, family)
  if (created.ok === false) {
    throw new Error(`createMeshVault failed: ${created.error}`)
  }
  return { doc: created.doc, keys: created.keys }
}

async function macFor(vault: MeshVault, scope: MacScope, grants: Record<string, unknown>): Promise<string> {
  const result = await vaultGrantsMac(vault.keys.grants, scope, JSON.stringify(grants))
  if (result.ok === false) {
    throw new Error(`grant MAC failed: ${result.error}`)
  }
  return result.mac
}

function b64url(buf: Buffer): string {
  return buf
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "")
}

function isoNow(): string {
  return new Date().toISOString()
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms)
  })
}

/** EN: 16-byte id / 32-byte seed as base64url (matches CLI + extension Family crypto). */
export function generateMeshFamilySeed(): MeshFamilySeed {
  return {
    familyId: b64url(randomBytes(16)),
    seedB64: b64url(randomBytes(32))
  }
}

export function generateMeshDeviceIdentity(opts: {
  displayNamePrefix: string
  browser?: MeshDeviceIdentity["browser"]
}): MeshDeviceIdentity {
  let deviceId = b64url(randomBytes(16))
  for (let attempt = 0; attempt < 8; attempt += 1) {
    if (!deviceId.startsWith("-")) {
      break
    }
    deviceId = b64url(randomBytes(16))
  }
  const short = deviceId.slice(0, 6)
  const now = isoNow()
  return {
    deviceId,
    displayName: `${opts.displayNamePrefix}@${short}`,
    browser: opts.browser ?? "chrome",
    createdAt: now,
    updatedAt: now
  }
}

/**
 * EN: Prefer `BMXT_E2E_BMXT_BIN`, then PATH `bmxt`, then debug/release builds.
 *     Do not prefer a stale `target/release/bmxt` over a newer PATH install.
 * JA: `BMXT_E2E_BMXT_BIN` → PATH `bmxt` → debug/release。古い release を PATH より優先しない。
 */
export function resolveBmxtBin(): string {
  const fromEnv = process.env.BMXT_E2E_BMXT_BIN?.trim()
  if (fromEnv !== undefined && fromEnv.length > 0) {
    return fromEnv
  }
  const pathDirs = (process.env.PATH ?? "").split(":").filter((p) => p.length > 0)
  for (const dir of pathDirs) {
    const candidate = join(dir, "bmxt")
    if (existsSync(candidate)) {
      return candidate
    }
  }
  const debug = join(root, "target", "debug", "bmxt")
  if (existsSync(debug)) {
    return debug
  }
  const release = join(root, "target", "release", "bmxt")
  if (existsSync(release)) {
    return release
  }
  throw new Error(
    "bmxt binary not found (set BMXT_E2E_BMXT_BIN, install on PATH, or `cargo build -p bmxt-cli`)"
  )
}

/**
 * EN: Create an isolated HOME with CLI `config.json` (vault holding the Family) for daemon.
 * JA: daemon 用に Family を収めた金庫入りの `config.json` を持つ一時 HOME を作る。
 */
export async function createMeshHome(seed?: MeshFamilySeed): Promise<MeshHome> {
  const family = seed ?? generateMeshFamilySeed()
  const vault = await createMeshVault(family)
  const homeDir = mkdtempSync(join(tmpdir(), "bmxt-mesh-"))
  const configDir = join(homeDir, ".config", "bmxt")
  mkdirSync(configDir, { recursive: true })
  const cliDevice = generateMeshDeviceIdentity({
    displayNamePrefix: "terminal",
    browser: "unknown"
  })
  const now = isoNow()
  const cfg = {
    deviceId: cliDevice.deviceId,
    displayName: cliDevice.displayName,
    vault: vault.doc,
    createdAt: now,
    updatedAt: now
  }
  writeFileSync(join(configDir, "config.json"), `${JSON.stringify(cfg, null, 2)}\n`, "utf8")
  return { homeDir, family, cliDevice, vault }
}

export function disposeMeshHome(home: MeshHome): void {
  try {
    rmSync(home.homeDir, { recursive: true, force: true })
  } catch {
    /* EN: Best-effort cleanup. */
  }
}

/**
 * EN: Isolate CLI config for mesh e2e. `dirs::config_dir` prefers `XDG_CONFIG_HOME`
 *     over `HOME/.config` — CI runners often set XDG_*, so HOME alone is not enough.
 * JA: mesh e2e 用に CLI config を隔離。`dirs::config_dir` は `HOME/.config` より
 *     `XDG_CONFIG_HOME` を優先する。CI は XDG_* を持つことがあり HOME だけでは足りない。
 */
function meshCliEnv(homeDir: string): NodeJS.ProcessEnv {
  const xdgConfigHome = join(homeDir, ".config")
  return {
    ...process.env,
    HOME: homeDir,
    XDG_CONFIG_HOME: xdgConfigHome
  }
}

export async function runBmxt(
  homeDir: string,
  args: readonly string[],
  timeoutMs = 30_000
): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const bin = resolveBmxtBin()
  return new Promise((resolve, reject) => {
    const child = spawn(bin, [...args], {
      env: meshCliEnv(homeDir),
      stdio: ["ignore", "pipe", "pipe"]
    })
    let stdout = ""
    let stderr = ""
    const timer = setTimeout(() => {
      child.kill("SIGKILL")
      reject(new Error(`bmxt ${args.join(" ")} timed out after ${timeoutMs}ms`))
    }, timeoutMs)
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString("utf8")
    })
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString("utf8")
    })
    child.on("error", (err) => {
      clearTimeout(timer)
      reject(err)
    })
    child.on("close", (code) => {
      clearTimeout(timer)
      resolve({ code, stdout, stderr })
    })
  })
}

export async function isDoorReachable(timeoutMs = 1_500): Promise<boolean> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(DOOR_HELLO_URL, {
      method: "GET",
      signal: controller.signal
    })
    return res.ok
  } catch {
    return false
  } finally {
    clearTimeout(timer)
  }
}

export async function waitDoorHello(timeoutMs = 20_000): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (await isDoorReachable(800)) {
      return
    }
    await sleep(200)
  }
  throw new Error(`door hello not reachable within ${timeoutMs}ms at ${DOOR_HELLO_URL}`)
}

/**
 * EN: Start `bmxt daemon run` under isolated HOME and hand it the unlocked keys over its stdin
 *     pipe — what `daemon -start` does after the password was typed on a terminal (e2e has none).
 *     Requires free :17653.
 * JA: 一時 HOME で `bmxt daemon run` を起動し、解錠済みの鍵を stdin パイプで渡す。端末でパスワードを
 *     入力した後に `daemon -start` が行うのと同じ（e2e には端末がない）。:17653 が空いていること。
 */
export async function startMeshDaemon(home: MeshHome): Promise<void> {
  if (await isDoorReachable()) {
    throw new Error(
      "localhost door :17653 is already in use — stop the other bmxt daemon/REPL before Family mesh e2e"
    )
  }
  const bin = resolveBmxtBin()
  const logPath = join(home.homeDir, ".config", "bmxt", "daemon.log")
  lastDaemonLogPath = logPath
  const logFd = openSync(logPath, "a")
  const child = spawn(bin, ["daemon", "run"], {
    env: meshCliEnv(home.homeDir),
    stdio: ["pipe", logFd, logFd],
    detached: true
  })
  closeSync(logFd)
  const logText = (): string => {
    try {
      return readFileSync(logPath, "utf8").trim()
    } catch {
      return ""
    }
  }
  let exited: string | null = null
  child.on("exit", (code, signal) => {
    exited = `code=${String(code)} signal=${String(signal)}`
  })
  child.on("error", (err) => {
    exited = `spawn error: ${String(err)}`
  })
  const keysLine = `${JSON.stringify({ v: 1, keys: home.vault.keys })}\n`
  child.stdin?.end(keysLine)
  child.unref()

  const deadline = Date.now() + 20_000
  while (Date.now() < deadline) {
    if (exited !== null) {
      throw new Error(`bmxt daemon run exited (bin=${bin}, ${exited}): ${logText()}`)
    }
    if (await isDoorReachable(800)) {
      return
    }
    await sleep(200)
  }
  throw new Error(`door hello not reachable within 20000ms at ${DOOR_HELLO_URL}: ${logText()}`)
}

export async function stopMeshDaemon(home: MeshHome): Promise<void> {
  try {
    await runBmxt(home.homeDir, ["daemon", "-close"], 20_000)
  } catch {
    /* EN: Still try to clear a stuck door below. */
  }
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    if (!(await isDoorReachable(500))) {
      return
    }
    await sleep(200)
  }
}

export type InjectFamilyMeshOptions = {
  family: MeshFamilySeed
  vault: MeshVault
  device: MeshDeviceIdentity
  /** EN: Override door retry ms (default 2000 for faster e2e). */
  cliDoorRetryMs?: number
}

/**
 * EN: Write the vault record (local) and its unlocked state (session) as `password -unlock` would
 *     after a successful unlock. `family` null = vault without a Family yet.
 * JA: `password -unlock` で解錠した後と同じく、金庫（local）と解錠状態（session）を書く。
 */
export async function injectExtensionVault(
  driver: WebDriver,
  vault: MeshVault,
  family: MeshFamilySeed | null
): Promise<void> {
  const record = { version: 1, doc: vault.doc, joinedAt: isoNow() }
  const unlocked = {
    v: 1,
    keyGen: 2,
    familyId: family === null ? null : family.familyId,
    seedB64: family === null ? null : family.seedB64,
    keys: vault.keys,
    approvalExpiresAtMs: null,
    unlockedAt: Date.now()
  }
  const result = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    const [vaultKey, unlockedKey, record, unlocked] = arguments;
    (async () => {
      await chrome.storage.local.set({ [vaultKey]: record });
      await chrome.storage.session.set({ [unlockedKey]: unlocked });
    })()
      .then(() => done(true))
      .catch((err) => done({ __error: String(err && err.message ? err.message : err) }));
    `,
    SECURITY_VAULT_KEY,
    SECURITY_UNLOCKED_KEY,
    record,
    unlocked
  )
  if (result && typeof result === "object" && "__error" in (result as object)) {
    throw new Error(`injectExtensionVault failed: ${(result as { __error: string }).__error}`)
  }
}

/**
 * EN: Write the unlocked vault (Family inside) + device + short door-retry UiSettings.
 * JA: 解錠済みの金庫（Family 入り）・device・短い door リトライ UiSettings を拡張 storage へ書く。
 */
export async function injectFamilyMeshState(
  driver: WebDriver,
  opts: InjectFamilyMeshOptions
): Promise<void> {
  await injectExtensionVault(driver, opts.vault, opts.family)
  const cliDoorRetryMs =
    typeof opts.cliDoorRetryMs === "number" && Number.isFinite(opts.cliDoorRetryMs)
      ? Math.round(opts.cliDoorRetryMs)
      : E2E_CLI_DOOR_RETRY_MS
  const payload = {
    [SYNC_DEVICE_KEY]: opts.device,
    [UI_SETTINGS_KEY]: {
      sync: true,
      syncAutoReconnect: true,
      cliDoorRetryMs
    }
  }
  const result = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    const payload = arguments[0];
    chrome.storage.local
      .set(payload)
      .then(() => done(true))
      .catch((err) => {
        done({ __error: String(err && err.message ? err.message : err) });
      });
    `,
    payload
  )
  if (result && typeof result === "object" && "__error" in (result as object)) {
    throw new Error(
      `injectFamilyMeshState failed: ${(result as { __error: string }).__error}`
    )
  }
}

/**
 * EN: Inject Family state then reload so door reconnect loop sees membership.
 * JA: Family を注入して再読込し、door 再接続ループが membership を見るようにする。
 */
export async function prepareMeshShell(
  session: BmxtSession,
  opts: InjectFamilyMeshOptions
): Promise<void> {
  await injectFamilyMeshState(session.driver, opts)
  await reloadBmxtPage(session)
}

/**
 * EN: Poll `sync -status` until a connection line shows peerDeviceId → connected.
 * JA: `sync -status` をポーリングし peerDeviceId → connected が出るまで待つ。
 */
export async function waitSyncPeerConnected(
  driver: WebDriver,
  peerDeviceId: string,
  timeoutMs = 120_000
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  let lastJoin = ""
  const connectionPrefix = `connection: ${peerDeviceId}`
  while (Date.now() < deadline) {
    try {
      await runPromptLine(driver, "clear")
      await runPromptLine(driver, "sync -status")
      // EN: `sync -status` finishes asynchronously. `runPromptLine` can return while the
      //     log still shows `(log cleared)` from `clear`; the next poll would wipe a late
      //     dump. Wait until the locale-stable `device:` / `family:` / `connection:` lines
      //     are on screen before judging the peer state.
      // JA: `sync -status` の出力は非同期。`runPromptLine` が戻った時点では `clear` の
      //     `(log cleared)` のままのことがあり、次の poll の `clear` が遅れて出た dump を
      //     消す。peer 状態を見る前に locale 安定な `device:` / `family:` / `connection:`
      //     が出るまで待つ。
      const statusWaitDeadline = Math.min(deadline, Date.now() + 10_000)
      const texts = await waitForSyncStatusLines(driver, statusWaitDeadline)
      const joined = texts.join(" | ")
      const sawStatus = syncStatusLinesVisible(texts)
      if (sawStatus || lastJoin.length === 0) {
        lastJoin = joined
      }
      const connected = texts.some(
        (line) =>
          line.startsWith(connectionPrefix) &&
          line.includes("connected") &&
          !line.includes("connecting")
      )
      if (connected) {
        return
      }
    } catch (err) {
      // EN: Hub-band remounts during door/mesh connect — keep polling until deadline.
      // JA: door／mesh 接続中のハブ帯リマウントでは期限までポーリングを続ける。
      if (!isStaleElementError(err)) {
        throw err
      }
      lastJoin = `stale-element during sync -status poll: ${String(err)}`
    }
    await sleep(1_500)
  }
  let daemonTail = ""
  if (lastDaemonLogPath.length > 0) {
    try {
      const daemonLog = readFileSync(lastDaemonLogPath, "utf8").trim()
      daemonTail = daemonLog.length > 0 ? daemonLog.split("\n").slice(-20).join(" | ") : "(empty daemon.log)"
    } catch {
      daemonTail = "(daemon.log unreadable)"
    }
  }
  throw new Error(
    `waitSyncPeerConnected timeout for ${peerDeviceId} (${timeoutMs}ms). last log: ${lastJoin}. daemon: ${daemonTail}`
  )
}

function syncStatusLinesVisible(texts: readonly string[]): boolean {
  return texts.some(
    (line) =>
      line.startsWith("device:") ||
      line.startsWith("family:") ||
      line.startsWith("connection:")
  )
}

async function waitForSyncStatusLines(
  driver: WebDriver,
  deadline: number
): Promise<string[]> {
  let texts = await readOutLineTexts(driver)
  while (!syncStatusLinesVisible(texts) && Date.now() < deadline) {
    await sleep(100)
    texts = await readOutLineTexts(driver)
  }
  return texts
}

/**
 * EN: Run `sync -ping <peerDeviceId>` and require locale-stable `ok=true` in the log.
 * JA: `sync -ping` を実行し、ログに locale 安定な `ok=true` があることを要求。
 */
export async function expectSyncPingOk(
  driver: WebDriver,
  peerDeviceId: string,
  timeoutMs = 30_000
): Promise<void> {
  await runPromptLine(driver, "clear")
  await runPromptLine(driver, `sync -ping ${peerDeviceId}`)
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const texts = await readOutLineTexts(driver)
    if (texts.some((line) => line.includes("ok=true"))) {
      return
    }
    await sleep(500)
  }
  const texts = await readOutLineTexts(driver)
  throw new Error(
    `sync -ping ${peerDeviceId} did not report ok=true. log: ${texts.join(" | ")}`
  )
}

const SYNC_ROSTER_KEY = "bmxt_sync_roster_v1"
const SECURITY_WINDOW_GRANTS_KEY = "bmxt_security_window_grants_v1"
const SECURITY_PEER_GRANTS_KEY = "bmxt_security_peer_grants_v1"

export type SeedSecurityGrantsOptions = {
  familyId: string
  /** EN: Vault whose grants key MACs the seeded grants (todo §36 V6). */
  vault: MeshVault
  /** EN: Browser peers whose changes run without the hold prompt (window grant, browser session). */
  windowGrantPeers: MeshDeviceIdentity[]
  /** EN: Peers allowed to read DOM / capture this browser's tabs. */
  peerGrants?: Array<{ deviceId: string; dom: boolean; capture: boolean }>
}

/**
 * EN: §35 e2e setup — the receiver holds every peer change until a human clicks approve. Tests
 *     that send changes between browsers stand in for that click by seeding what the click would
 *     create: a browser-session window grant (plus a sealed roster row naming the peer's browser).
 * JA: §35 e2e 準備。受信側は人の承認まで変更を保留するため、ブラウザ間で変更を送るテストでは
 *     承認クリックが作るもの（ブラウザ終了までの期限付き許可 · 名簿の行）を事前に投入する。
 */
export async function seedSecurityGrants(
  driver: WebDriver,
  opts: SeedSecurityGrantsOptions
): Promise<void> {
  const windowGrants: Record<string, { expiresAtMs: null }> = {}
  for (const peer of opts.windowGrantPeers) {
    windowGrants[peer.deviceId] = { expiresAtMs: null }
  }
  const peerGrants: Record<string, { dom: boolean; capture: boolean }> = {}
  for (const g of opts.peerGrants ?? []) {
    peerGrants[g.deviceId] = { dom: g.dom, capture: g.capture }
  }
  const windowDoc = { v: 2, grants: windowGrants, mac: await macFor(opts.vault, "window", windowGrants) }
  const peerDoc = { version: 2, peers: peerGrants, mac: await macFor(opts.vault, "peer", peerGrants) }
  const rosterRows = opts.windowGrantPeers.map((peer) => ({
    deviceId: peer.deviceId,
    displayName: peer.displayName,
    browser: peer.browser,
    familyId: opts.familyId,
    updatedAt: isoNow(),
    endpointHint: null
  }))
  const merged = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    const [rosterKey, familyId, rows] = arguments;
    (async () => {
      const stored = await chrome.storage.local.get(rosterKey);
      const prev = stored[rosterKey];
      const members =
        prev && prev.version === 1 && prev.familyId === familyId && Array.isArray(prev.members)
          ? prev.members.slice()
          : [];
      for (const row of rows) {
        const at = members.findIndex((m) => m.deviceId === row.deviceId);
        if (at >= 0) {
          members[at] = { ...members[at], browser: row.browser };
        } else {
          members.push(row);
        }
      }
      return members;
    })()
      .then((members) => done(members))
      .catch((err) => done({ __error: String(err && err.message ? err.message : err) }));
    `,
    SYNC_ROSTER_KEY,
    opts.familyId,
    rosterRows
  )
  if (!Array.isArray(merged)) {
    throw new Error(`seedSecurityGrants failed: ${(merged as { __error?: string }).__error ?? "roster read"}`)
  }
  const members = merged as Array<{ deviceId: string; browser?: unknown }>
  // EN: Same sender-kind tokens BMXt-gate seals (todo §38.F): a known browser → `browser`.
  const kinds: Record<string, string> = {}
  for (const member of members) {
    const browser = typeof member.browser === "string" ? member.browser : ""
    kinds[member.deviceId] = ["chrome", "brave", "firefox"].includes(browser) ? "browser" : "unknown"
  }
  const rosterDoc = {
    version: 1,
    familyId: opts.familyId,
    members,
    updatedAt: isoNow(),
    mac: await macFor(opts.vault, "roster", kinds)
  }
  const result = await driver.executeAsyncScript(
    `
    const done = arguments[arguments.length - 1];
    const [rosterKey, windowKey, peerKey, rosterDoc, windowDoc, peerDoc] = arguments;
    (async () => {
      await chrome.storage.local.set({ [rosterKey]: rosterDoc, [peerKey]: peerDoc });
      await chrome.storage.session.set({ [windowKey]: windowDoc });
    })()
      .then(() => done(true))
      .catch((err) => done({ __error: String(err && err.message ? err.message : err) }));
    `,
    SYNC_ROSTER_KEY,
    SECURITY_WINDOW_GRANTS_KEY,
    SECURITY_PEER_GRANTS_KEY,
    rosterDoc,
    windowDoc,
    peerDoc
  )
  if (result && typeof result === "object" && "__error" in (result as object)) {
    throw new Error(`seedSecurityGrants failed: ${(result as { __error: string }).__error}`)
  }
}

/**
 * EN: Write the CLI `settings.json` (v2) as a human editing the file would, before the resident starts.
 * JA: resident 起動前に、人が編集するのと同じく CLI の `settings.json`（v2）を書く。
 */
export function writeCliUiSettings(
  home: MeshHome,
  fields: { promptFire?: boolean; locale?: "en" | "ja" }
): void {
  const dir = join(home.homeDir, ".config", "bmxt", "bmxt-cli-ui-settings")
  mkdirSync(dir, { recursive: true })
  const doc: Record<string, unknown> = {
    version: 2,
    exportedAt: isoNow(),
    locale: fields.locale ?? "en"
  }
  if (typeof fields.promptFire === "boolean") {
    doc.promptFire = fields.promptFire
  }
  writeFileSync(join(dir, "settings.json"), `${JSON.stringify(doc, null, 2)}\n`, "utf8")
}
