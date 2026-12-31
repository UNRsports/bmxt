/** EN: Version parsers for the pinned verify environment. */
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  loadCiEnv,
  parseFirefoxVersion,
  parseNodeVersion,
  parseRustcVersion,
  parseVerifyArgs,
  parseWasmPackVersion,
  pinnedNodeBin,
  pinnedNodeDir,
  prependPathDir,
  readRustToolchainChannel
} from "../../../scripts/verify-env.mjs"

describe("verify-env parsers", () => {
  it("reads the pinned rustc, node, Firefox, and wasm-pack versions", () => {
    const pins = loadCiEnv()
    assert.equal(readRustToolchainChannel(), pins.rustc)
    assert.equal(parseRustcVersion("rustc 1.101.0 (4fe83d837 2026-12-22)\n"), "1.101.0")
    assert.equal(parseNodeVersion("v24.24.0\n"), "24.24.0")
    assert.equal(parseFirefoxVersion("Mozilla Firefox 162.0\n"), "162.0")
    assert.equal(parseFirefoxVersion("Mozilla Firefox 162.0.2\n"), "162.0.2")
    assert.equal(parseWasmPackVersion("wasm-pack 0.15.2\n"), "0.15.2")
    assert.equal(pins.nodeSha256LinuxX64.length, 64)
  })
})

describe("verify --gh arguments", () => {
  it("treats a missing flag as a normal verify run", () => {
    assert.deepEqual(parseVerifyArgs([]), { gh: false })
    assert.deepEqual(parseVerifyArgs(["--"]), { gh: false })
  })

  it("accepts --gh with or without a pnpm separator", () => {
    assert.deepEqual(parseVerifyArgs(["--gh"]), { gh: true })
    assert.deepEqual(parseVerifyArgs(["--", "--gh"]), { gh: true })
  })

  it("rejects unknown arguments", () => {
    assert.throws(() => parseVerifyArgs(["--local"]), /unknown verify argument: --local/)
  })

  it("points the pinned Node cache at the versioned directory", () => {
    const pins = loadCiEnv()
    assert.equal(pinnedNodeDir(pins.node).endsWith(`/bmxt/node/v${pins.node}`), true)
    assert.equal(pinnedNodeBin(pins.node).endsWith(`/bmxt/node/v${pins.node}/bin/node`), true)
  })

  it("puts a directory first on PATH once", () => {
    assert.equal(prependPathDir("/pin/bin", "/usr/bin"), "/pin/bin:/usr/bin")
    assert.equal(prependPathDir("/pin/bin", "/pin/bin:/usr/bin"), "/pin/bin:/usr/bin")
    assert.equal(prependPathDir("/pin/bin", ""), "/pin/bin")
  })
})
