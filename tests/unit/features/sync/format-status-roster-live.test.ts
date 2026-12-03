/**
 * EN: sync -status separates local roster count from live peer count.
 * JA: sync -status はローカル名簿件数と live peer 件数を分離する。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { countLiveSyncPeers } from "../../../../shared/lib/features/sync/facade/count-live-peers.ts"

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..", "..")

describe("countLiveSyncPeers", () => {
  it("counts only connected rows", () => {
    assert.equal(
      countLiveSyncPeers([
        { deviceId: "a", state: "connected" },
        { deviceId: "b", state: "disconnected" },
        { deviceId: "c", state: "connected" },
        { deviceId: "d", state: "queued" }
      ]),
      2
    )
  })
})

describe("sync -status roster vs live copy", () => {
  it("documents roster as local book and exposes a live count key", () => {
    const cmd = JSON.parse(
      readFileSync(join(root, "shared/lib/features/setting/i18n/namespaces/cmd.json"), "utf8")
    ) as Record<string, { en: string; ja: string }>
    assert.match(cmd["cmd.sync.status.membersCount"]!.en, /roster:/)
    assert.match(cmd["cmd.sync.status.membersCount"]!.en, /local Family book/)
    assert.match(cmd["cmd.sync.status.membersCount"]!.ja, /roster:/)
    assert.equal(cmd["cmd.sync.status.livePeersCount"]!.en, "live: {count}")
    assert.equal(cmd["cmd.sync.status.livePeersCount"]!.ja, "live: {count}")

    const formatSource = readFileSync(
      join(root, "shared/lib/features/sync/facade/format-status.ts"),
      "utf8"
    )
    assert.match(formatSource, /countLiveSyncPeers/)
    assert.match(formatSource, /cmd\.sync\.status\.livePeersCount/)
  })
})
