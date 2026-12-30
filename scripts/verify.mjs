#!/usr/bin/env node
/**
 * EN: Full verification gate — same checks as GitHub CI after setup/audit.
 * JA: 全体検証ゲート — GitHub CI のセットアップ／audit 以降と同じ検査。
 *
 * Usage: pnpm run verify
 */

import { spawnSync } from "node:child_process"
import { createConnection } from "node:net"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
/** EN: Same fixed door as hosts/cli door.rs / extension localhost handshake. */
const FAMILY_MESH_DOOR_PORT = 17653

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

const skipped = []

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
if (await isFamilyMeshDoorFree()) {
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
} else {
  skipped.push(`cli pty password (door) (:${FAMILY_MESH_DOOR_PORT} in use — stop the local bmxt daemon)`)
  for (const suite of DOOR_E2E_SUITES) {
    skipped.push(`${suite.name} (:${FAMILY_MESH_DOOR_PORT} in use — stop the local bmxt daemon)`)
  }
}
runPnpm(["build:firefox"])
runPnpm(["test:e2e:firefox"])
if (await isFamilyMeshDoorFree()) {
  // EN: The Firefox background page has RTCPeerConnection, so connection ownership is checked here too.
  // JA: Firefox の background 頁には RTCPeerConnection があるため、ここでも接続の持ち主を確かめる。
  console.log(`\n==> ${BRIDGE_RELAY_SUITE.name} (firefox)`)
  const cargoTargetDir = process.env.CARGO_TARGET_DIR?.trim() || join(root, "target")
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
} else {
  skipped.push(`${BRIDGE_RELAY_SUITE.name} (firefox) (:${FAMILY_MESH_DOOR_PORT} in use — stop the local bmxt daemon)`)
}

if (skipped.length > 0) {
  console.log("\n==> skipped:")
  for (const line of skipped) {
    console.log(`  - ${line}`)
  }
  // EN: CI always has the door free; a skip there means coverage silently dropped.
  // JA: CI では door は常に空いている。スキップは網羅の欠落なので失敗にする。
  if (process.env.CI === "true") {
    console.error("verify: e2e suites were skipped in CI")
    process.exit(1)
  }
}

console.log("\nverify: ok")
