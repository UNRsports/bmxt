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

runPnpm(["verify:manifest"])
runPnpm(["check:no-fetch"])
runPnpm(["check:generated"])
runPnpm(["check:cli-command-io"])
runPnpm(["check:security-host-blind"])
runPnpm(["check:sync-host-blind"])
runPnpm(["check:dispatch-host-blind"])
runPnpm(["check:wire-destructive"])
run("cargo", [
  "test",
  "-p",
  "bmxt-core",
  "-p",
  "bmxt-sync-wire",
  "-p",
  "bmxt-family",
  "-p",
  "bmxt-security",
  "-p",
  "bmxt-vault",
  "-p",
  "bmxt-gate",
  "-p",
  "bmxt-sync"
])
runPnpm(["fuzz:smoke"])
runPnpm(["build:wasm"])
run("pnpm", ["exec", "tsc", "--noEmit"])
runPnpm(["test"])
runPnpm(["build:chrome"])
runPnpm(["test:e2e:chrome"])
if (await isFamilyMeshDoorFree()) {
  // EN: Family mesh e2e spawns `bmxt daemon`; CI has no PATH install — build debug bin first.
  // JA: Family mesh e2e は `bmxt daemon` を spawn する。CI に PATH 導入はないため debug を先にビルド。
  run("cargo", ["build", "-p", "bmxt-cli"])
  const cargoTargetDir = process.env.CARGO_TARGET_DIR?.trim() || join(root, "target")
  const bmxtDebugBin = join(cargoTargetDir, "debug", "bmxt")
  run("pnpm", ["run", "test:e2e:family-mesh"], {
    env: { ...process.env, BMXT_E2E_BMXT_BIN: bmxtDebugBin }
  })
} else {
  console.log(
    `\n==> skip test:e2e:family-mesh (:${FAMILY_MESH_DOOR_PORT} in use — stop local bmxt daemon to run A↔B mesh e2e)`
  )
}
runPnpm(["build:firefox"])
runPnpm(["test:e2e:firefox"])

console.log("\nverify: ok")
