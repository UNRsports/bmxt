#!/usr/bin/env node
/**
 * EN: Full verification gate — same checks as GitHub CI after setup/audit.
 * JA: 全体検証ゲート — GitHub CI のセットアップ／audit 以降と同じ検査。
 *
 * Usage: pnpm run verify
 *        pnpm run verify --gh   # local GitHub-CI equivalent (pinned Node on PATH)
 */

import { spawnSync } from "node:child_process"
import { existsSync, realpathSync } from "node:fs"
import { createConnection } from "node:net"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  assertVerifyEnv,
  loadCiEnv,
  parseNodeVersion,
  parseVerifyArgs,
  parseWasmPackVersion,
  pinnedFirefoxDir,
  pinnedNodeBin,
  pinnedNodeDir,
  prependPathDir
} from "./verify-env.mjs"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const verifyScript = fileURLToPath(import.meta.url)
/** EN: Same fixed door as hosts/cli door.rs / extension localhost handshake. */
const FAMILY_MESH_DOOR_PORT = 17653
const CI_ENV = loadCiEnv()

function readVerifyOptions() {
  try {
    return parseVerifyArgs(process.argv.slice(2))
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(`verify: ${message}`)
    console.error("usage: pnpm run verify [--gh]")
    process.exit(1)
  }
}

function captureVersion(command, args) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env: process.env,
    shell: false
  })
  const stdout = typeof result.stdout === "string" ? result.stdout : ""
  const stderr = typeof result.stderr === "string" ? result.stderr : ""
  return {
    status: result.status,
    text: `${stdout}${stderr}`
  }
}

/**
 * EN: Put the GitHub-CI Node pin first on PATH, installing it when this process is not that pin.
 *     Re-exec so later `node` / pnpm children use the same binary.
 * JA: GitHub CI の Node 固定を PATH の先頭に置く。今のプロセスがその版でなければ入れてから入れ直す。
 *     後続の `node` / pnpm も同じバイナリを使うよう、このスクリプトを再実行する。
 */
function sameExecutable(left, right) {
  try {
    return realpathSync(left) === realpathSync(right)
  } catch {
    return false
  }
}

function bootstrapGhNode() {
  const install = spawnSync("bash", ["scripts/install-verify-node.sh"], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    shell: false
  })
  if (install.status !== 0) {
    process.exit(install.status ?? 1)
  }

  const nodeBin = pinnedNodeBin(CI_ENV.node)
  if (!existsSync(nodeBin)) {
    console.error(`verify: pinned Node ${CI_ENV.node} is missing after install: ${nodeBin}`)
    process.exit(1)
  }

  process.env.PATH = prependPathDir(join(pinnedNodeDir(CI_ENV.node), "bin"))
  if (sameExecutable(process.execPath, nodeBin) && parseNodeVersion(process.version) === CI_ENV.node) {
    return
  }

  const child = spawnSync(nodeBin, [verifyScript, "--gh"], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    shell: false
  })
  process.exit(child.status ?? 1)
}

/**
 * EN: Match the wasm-pack pin GitHub CI installs before verify.
 * JA: GitHub CI が verify の前に入れる wasm-pack の固定版に合わせる。
 */
function bootstrapGhWasmPack() {
  const wasmPack = captureVersion("wasm-pack", ["--version"])
  const wasmPackVersion = parseWasmPackVersion(wasmPack.text)
  if (wasmPack.status === 0 && wasmPackVersion === CI_ENV.wasmPack) {
    return
  }
  const install = spawnSync("bash", ["scripts/install-wasm-pack.sh"], {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    shell: false
  })
  if (install.status !== 0) {
    process.exit(install.status ?? 1)
  }
}

function run(command, args, opts = {}) {
  console.log(`\n==> ${[command, ...args].join(" ")}`)
  const result = spawnSync(command, args, {
    cwd: root,
    stdio: "inherit",
    env: process.env,
    shell: false,
    ...opts
  })
  if (result.status !== 0) {
    process.exit(result.status ?? 1)
  }
}

function runPnpm(scriptArgs) {
  run("pnpm", ["run", ...scriptArgs])
}

/**
 * EN: True when nothing is listening on the Family mesh door (safe to start e2e daemon).
 * JA: Family mesh door が空いているとき真（e2e daemon を起動してよい）。
 */
function isFamilyMeshDoorFree() {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port: FAMILY_MESH_DOOR_PORT })
    socket.setTimeout(500)
    socket.once("connect", () => {
      socket.destroy()
      resolve(false)
    })
    socket.once("timeout", () => {
      socket.destroy()
      resolve(true)
    })
    socket.once("error", () => {
      resolve(true)
    })
  })
}

/** EN: Every Rust workspace member with tests (fuzz harness crates run via `fuzz:smoke`). */
const RUST_TEST_PACKAGES = [
  "bmxt-core",
  "bmxt-sync-wire",
  "bmxt-family",
  "bmxt-security",
  "bmxt-vault",
  "bmxt-gate",
  "bmxt-sync",
  "bmxt-ui-settings",
  "bmxt-peer-rtc",
  "bmxt-text",
  "bmxt-cli"
]

/**
 * EN: e2e suites that spawn `bmxt daemon` on the fixed door; they share the door-free condition.
 * JA: 固定 door で `bmxt daemon` を起動する e2e。door が空いているときだけ実行できる。
 */
const BRIDGE_RELAY_SUITE = {
  name: "e2e bridge-relay",
  env: { BMXT_E2E_BRIDGE_RELAY: "1" },
  files: ["tests/e2e/bridge-relay.test.ts"]
}

const DOOR_E2E_SUITES = [
  BRIDGE_RELAY_SUITE,
  { name: "test:e2e:family-mesh", env: { BMXT_E2E_FAMILY_MESH: "1" }, files: ["tests/e2e/family-mesh.test.ts"] },
  { name: "e2e picker-peer", env: { BMXT_E2E_PICKER_PEER: "1" }, files: ["tests/e2e/picker-peer.test.ts"] },
  { name: "test:e2e:cli-setup", env: { BMXT_E2E_CLI_SETUP: "1" }, files: ["tests/e2e/cli-setup.test.ts"] },
  { name: "e2e security-hold", env: { BMXT_E2E_SECURITY_HOLD: "1" }, files: ["tests/e2e/security-hold.test.ts"] }
]

const verifyOptions = readVerifyOptions()
if (verifyOptions.gh === true) {
  bootstrapGhNode()
  console.log(`verify: --gh GitHub CI equivalent (Node ${CI_ENV.node})`)
  bootstrapGhWasmPack()
}

run("bash", ["scripts/install-e2e-firefox.sh"])
process.env.PATH = `${pinnedFirefoxDir(CI_ENV.firefox)}:${process.env.PATH ?? ""}`
process.env.BMXT_E2E_CHROME_VERSION = CI_ENV.chromeForTesting

const doorFreeAtStart = await isFamilyMeshDoorFree()
assertVerifyEnv({ requireDoorFree: true, doorFree: doorFreeAtStart })

runPnpm(["verify:manifest"])
runPnpm(["check:no-fetch"])
runPnpm(["check:generated"])
runPnpm(["check:cli-command-io"])
runPnpm(["check:security-host-blind"])
runPnpm(["check:sync-host-blind"])
runPnpm(["check:dispatch-host-blind"])
runPnpm(["check:wire-destructive"])
runPnpm(["check:e2e-dom-reads"])
runPnpm(["check:command-surface"])
run("cargo", ["fmt", "--all", "--check"])
run("cargo", ["clippy", "--workspace", "--all-targets", "--", "-D", "warnings"])
run("cargo", ["test", ...RUST_TEST_PACKAGES.flatMap((name) => ["-p", name])])
runPnpm(["fuzz:smoke"])
runPnpm(["build:wasm"])
run("pnpm", ["exec", "tsc", "--noEmit"])
runPnpm(["test"])
runPnpm(["build:chrome"])
runPnpm(["test:e2e:chrome"])
if (!(await isFamilyMeshDoorFree())) {
  console.error(`verify: :${FAMILY_MESH_DOOR_PORT} is in use — stop the local bmxt daemon`)
  process.exit(1)
}
// EN: Door e2e spawns `bmxt daemon`; CI has no PATH install — build debug bin first.
// JA: door を使う e2e は `bmxt daemon` を spawn する。CI に PATH 導入はないため debug を先にビルド。
run("cargo", ["build", "-p", "bmxt-cli"])
// EN: Password typed in a pseudo-terminal → unlock → keys handed to `daemon run` (todo §39.F).
// JA: 疑似端末でパスワード入力 → 解錠 → `daemon run` へ鍵の受け渡し（todo §39.F）。
run("cargo", ["test", "-p", "bmxt-cli", "--test", "pty_password"], {
  env: { ...process.env, BMXT_E2E_CLI_PTY_DOOR: "1" }
})
const cargoTargetDir = process.env.CARGO_TARGET_DIR?.trim() || join(root, "target")
const bmxtDebugBin = join(cargoTargetDir, "debug", "bmxt")
for (const suite of DOOR_E2E_SUITES) {
  console.log(`\n==> ${suite.name}`)
  run(
    process.execPath,
    [
      "--experimental-strip-types",
      "--test-timeout=300000",
      "--test-concurrency=1",
      "--test",
      ...suite.files
    ],
    {
      env: {
        ...process.env,
        BMXT_E2E_BROWSER: "chrome",
        BMXT_E2E_BMXT_BIN: bmxtDebugBin,
        ...suite.env
      }
    }
  )
}
runPnpm(["build:firefox"])
runPnpm(["test:e2e:firefox"])
if (!(await isFamilyMeshDoorFree())) {
  console.error(`verify: :${FAMILY_MESH_DOOR_PORT} is in use — stop the local bmxt daemon`)
  process.exit(1)
}
// EN: The Firefox background page has RTCPeerConnection, so connection ownership is checked here too.
// JA: Firefox の background 頁には RTCPeerConnection があるため、ここでも接続の持ち主を確かめる。
console.log(`\n==> ${BRIDGE_RELAY_SUITE.name} (firefox)`)
run(
  process.execPath,
  ["--experimental-strip-types", "--test-timeout=300000", "--test-concurrency=1", "--test", ...BRIDGE_RELAY_SUITE.files],
  {
    env: {
      ...process.env,
      BMXT_E2E_BROWSER: "firefox",
      BMXT_E2E_BMXT_BIN: join(cargoTargetDir, "debug", "bmxt"),
      ...BRIDGE_RELAY_SUITE.env
    }
  }
)

console.log("\nverify: ok")
