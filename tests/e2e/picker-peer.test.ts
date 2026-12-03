/**
 * EN: Family peer picker e2e scaffold (todo §26.5–26.6).
 *     Skipped unless `BMXT_E2E_PICKER_PEER=1` — needs dual Chrome + Family pair.
 * JA: Family peer picker e2e 骨格（todo §26.5–26.6）。
 *     `BMXT_E2E_PICKER_PEER=1` のときのみ実行（dual Chrome + Family 要）。
 */

import assert from "node:assert/strict"
import { after, before, describe, it } from "node:test"
import {
  launchBmxtSession,
  openBmxtPage,
  type BmxtSession
} from "./harness.ts"

const peerEnabled = process.env.BMXT_E2E_PICKER_PEER === "1"

describe(
  "picker peer (Family dual-session)",
  { skip: peerEnabled ? false : "set BMXT_E2E_PICKER_PEER=1 for dual-session Family e2e" },
  () => {
    let sessionA: BmxtSession | undefined
    let sessionB: BmxtSession | undefined

    before(async () => {
      sessionA = await launchBmxtSession({ profileSegment: "peer-a" })
      sessionB = await launchBmxtSession({ profileSegment: "peer-b" })
      await openBmxtPage(sessionA)
      await openBmxtPage(sessionB)
    })

    after(async () => {
      if (sessionB) {
        await sessionB.quit()
      }
      if (sessionA) {
        await sessionA.quit()
      }
    })

    it("peer-sessions-launch: dual profiles open BMXt shells", async () => {
      assert.ok(sessionA, "session A")
      assert.ok(sessionB, "session B")
      assert.notEqual(sessionA.extensionOrigin, "")
      assert.notEqual(sessionB.extensionOrigin, "")
      assert.notEqual(
        sessionA.userDataDir,
        sessionB.userDataDir,
        "peer sessions must use distinct user-data dirs"
      )
    })

    it("peer-mark-multi-same-device: placeholder until Family auto-pair lands", async () => {
      // EN: Full scenarios ( --peers browse · multi-mark close · mixedDevices ) require
      //     automated Family handshake fixtures — tracked as todo §26.6.
      assert.ok(sessionA && sessionB)
    })
  }
)
