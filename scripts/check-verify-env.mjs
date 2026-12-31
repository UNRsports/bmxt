#!/usr/bin/env node
/**
 * EN: Check that this machine matches the versions GitHub CI uses for verify.
 * JA: このマシンが GitHub CI の verify と同じ版かを確認する。
 *
 * Usage: pnpm run check:verify-env
 */

import { createConnection } from "node:net"
import { assertVerifyEnv } from "./verify-env.mjs"

function isDoorFree() {
  return new Promise((resolve) => {
    const socket = createConnection({ host: "127.0.0.1", port: 17653 })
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

const doorFree = await isDoorFree()
assertVerifyEnv({ requireDoorFree: true, doorFree })
