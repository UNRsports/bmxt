/**
 * EN: Pinned verify environment shared by local `pnpm run verify` and GitHub CI.
 * JA: 手元の `pnpm run verify` と GitHub CI が共有する、固定した検証環境。
 */

import { spawnSync } from "node:child_process"
import { existsSync, readFileSync } from "node:fs"
import { homedir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")

export function repoRoot() {
  return root
}

export function loadCiEnv() {
  const raw = JSON.parse(readFileSync(join(root, "scripts", "ci-env.json"), "utf8"))
  const required = [
    "rustc",
    "node",
    "nodeSha256LinuxX64",
    "pnpm",
    "wasmPack",
    "firefox",
    "chromeForTesting",
    "ubuntu",
    "runnerImage"
  ]
  for (const key of required) {
    if (typeof raw[key] !== "string" || raw[key].trim() === "") {
      throw new Error(`scripts/ci-env.json: missing ${key}`)
    }
  }
  if (!/^[0-9a-f]{64}$/.test(raw.nodeSha256LinuxX64)) {
    throw new Error("scripts/ci-env.json: nodeSha256LinuxX64 must be a 64-character SHA-256 hex digest")
  }
  return raw
}

export function cacheRoot() {
  const xdg = process.env.XDG_CACHE_HOME
  if (typeof xdg === "string" && xdg.trim() !== "") {
    return xdg
  }
  return join(homedir(), ".cache")
}

export function pinnedNodeDir(version = loadCiEnv().node) {
  return join(cacheRoot(), "bmxt", "node", `v${version}`)
}

export function pinnedNodeBin(version = loadCiEnv().node) {
  return join(pinnedNodeDir(version), "bin", "node")
}

export function prependPathDir(dir, pathValue = process.env.PATH ?? "") {
  if (pathValue === dir || pathValue.startsWith(`${dir}:`)) {
    return pathValue
  }
  if (pathValue === "") {
    return dir
  }
  return `${dir}:${pathValue}`
}

/**
 * EN: Parse `pnpm run verify` arguments. `--gh` selects the GitHub-CI Node pin.
 * JA: `pnpm run verify` の引数を読む。`--gh` は GitHub CI と同じ Node 固定を選ぶ。
 */
export function parseVerifyArgs(argv) {
  const options = { gh: false }
  for (const arg of argv) {
    if (arg === "--") {
      continue
    }
    if (arg === "--gh") {
      options.gh = true
      continue
    }
    throw new Error(`unknown verify argument: ${arg}`)
  }
  return options
}

export function pinnedFirefoxBin(version = loadCiEnv().firefox) {
  return join(homedir(), ".cache", "bmxt", "firefox", version, "firefox", "firefox")
}

export function pinnedFirefoxDir(version = loadCiEnv().firefox) {
  return join(homedir(), ".cache", "bmxt", "firefox", version, "firefox")
}

export function parseRustcVersion(text) {
  const match = /^rustc ([0-9]+\.[0-9]+\.[0-9]+)/m.exec(text)
  return match === null ? "" : match[1]
}

export function parseNodeVersion(text) {
  const match = /^v?([0-9]+\.[0-9]+\.[0-9]+)/m.exec(text.trim())
  return match === null ? "" : match[1]
}

export function parseFirefoxVersion(text) {
  const match = /Mozilla Firefox ([0-9]+(?:\.[0-9]+)*)/m.exec(text)
  return match === null ? "" : match[1]
}

export function parseWasmPackVersion(text) {
  const match = /wasm-pack ([0-9]+\.[0-9]+\.[0-9]+)/m.exec(text)
  return match === null ? "" : match[1]
}

export function readRustToolchainChannel() {
  const text = readFileSync(join(root, "rust-toolchain.toml"), "utf8")
  const match = /^channel\s*=\s*"([^"]+)"/m.exec(text)
  return match === null ? "" : match[1]
}

function runCapture(command, args, env = process.env) {
  const result = spawnSync(command, args, {
    cwd: root,
    encoding: "utf8",
    env,
    shell: false
  })
  const stdout = typeof result.stdout === "string" ? result.stdout : ""
  const stderr = typeof result.stderr === "string" ? result.stderr : ""
  return {
    status: result.status,
    text: `${stdout}${stderr}`
  }
}

function fail(lines) {
  console.error("verify-env: pinned environment check failed")
  for (const line of lines) {
    console.error(`  - ${line}`)
  }
  process.exit(1)
}

/**
 * EN: Fail unless this machine matches the pins CI uses.
 * JA: CI が使う固定値と一致しないときは失敗させる。
 */
export function assertVerifyEnv(options = {}) {
  const pins = loadCiEnv()
  const problems = []
  const channel = readRustToolchainChannel()
  if (channel !== pins.rustc) {
    problems.push(`rust-toolchain.toml channel ${channel || "(missing)"} != ci-env rustc ${pins.rustc}`)
  }

  const rustc = runCapture("rustc", ["--version"])
  const rustcVersion = parseRustcVersion(rustc.text)
  if (rustc.status !== 0 || rustcVersion !== pins.rustc) {
    problems.push(
      `rustc ${rustcVersion || rustc.text.trim() || "(missing)"} != ${pins.rustc} (repo rust-toolchain.toml)`
    )
  }

  const clippy = runCapture("cargo", ["clippy", "--version"])
  if (clippy.status !== 0) {
    problems.push("cargo clippy is not available for the pinned toolchain")
  }

  const targets = runCapture("rustup", ["target", "list", "--installed"])
  if (targets.status !== 0 || !targets.text.split("\n").includes("wasm32-unknown-unknown")) {
    problems.push("wasm32-unknown-unknown is not installed for the pinned toolchain")
  }

  const nodeVersion = parseNodeVersion(process.version)
  if (nodeVersion !== pins.node) {
    problems.push(`node ${nodeVersion} != ${pins.node} (see .nvmrc)`)
  }

  const pnpm = runCapture("pnpm", ["--version"])
  const pnpmVersion = pnpm.text.trim()
  if (pnpm.status !== 0 || pnpmVersion !== pins.pnpm) {
    problems.push(`pnpm ${pnpmVersion || "(missing)"} != ${pins.pnpm}`)
  }

  const wasmPack = runCapture("wasm-pack", ["--version"])
  const wasmPackVersion = parseWasmPackVersion(wasmPack.text)
  if (wasmPack.status !== 0 || wasmPackVersion !== pins.wasmPack) {
    problems.push(`wasm-pack ${wasmPackVersion || "(missing)"} != ${pins.wasmPack}`)
  }

  const firefoxBin = pinnedFirefoxBin(pins.firefox)
  if (!existsSync(firefoxBin)) {
    problems.push(`pinned Firefox ${pins.firefox} is missing; run bash scripts/install-e2e-firefox.sh`)
  } else {
    const firefox = runCapture(firefoxBin, ["--version"])
    const firefoxVersion = parseFirefoxVersion(firefox.text)
    if (firefox.status !== 0 || firefoxVersion !== pins.firefox) {
      problems.push(`pinned Firefox ${firefoxVersion || "(unreadable)"} != ${pins.firefox}`)
    }
  }

  if (options.requireDoorFree === true && options.doorFree !== true) {
    problems.push("127.0.0.1:17653 is in use; stop the local bmxt daemon before verify")
  }

  if (problems.length > 0) {
    fail(problems)
  }

  console.log(
    `verify-env: ok rustc ${pins.rustc} node ${pins.node} pnpm ${pins.pnpm} wasm-pack ${pins.wasmPack} firefox ${pins.firefox} chrome-for-testing ${pins.chromeForTesting}`
  )
}
