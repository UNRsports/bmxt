/**
 * EN: BMXT-WIRE/2 conformance — shared fixtures (`shared/manifest/wire-fixtures/`) must be
 *     accepted / rejected identically by the TS reader and the Rust crate (tests/conformance.rs).
 * JA: BMXT-WIRE/2 適合テスト。共有 fixture を TS / Rust が同じ判定にすること。
 */

import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import {
  parseSyncBusCommandText,
  parseSyncBusCommandValue
} from "../../../../shared/lib/features/sync/wire/parse-bus-command.ts"
import { INBOUND_MESSAGE_MAX_BYTES } from "../../../../shared/lib/features/sync/wire/wire.gen.ts"

type FixtureCase = {
  name: string
  message: unknown
  unknownType?: boolean
  repeat?: { path: string[]; char: string; count: number }
}

const fixturesDir = join(
  dirname(fileURLToPath(import.meta.url)),
  "../../../../shared/manifest/wire-fixtures"
)

function loadCases(file: string): FixtureCase[] {
  const raw = JSON.parse(readFileSync(join(fixturesDir, file), "utf8")) as { cases: FixtureCase[] }
  return raw.cases.map(expandRepeat)
}

/** EN: `repeat` builds long strings so fixtures stay small on disk. */
function expandRepeat(c: FixtureCase): FixtureCase {
  if (c.repeat === undefined) {
    return c
  }
  const message = structuredClone(c.message) as Record<string, unknown>
  let cursor: Record<string, unknown> = message
  const path = c.repeat.path
  for (let i = 0; i < path.length - 1; i += 1) {
    cursor = cursor[path[i]!] as Record<string, unknown>
  }
  cursor[path[path.length - 1]!] = c.repeat.char.repeat(c.repeat.count)
  return { ...c, message }
}

describe("BMXT-WIRE/2 conformance fixtures", () => {
  for (const c of loadCases("valid.json")) {
    it(`accepts: ${c.name}`, () => {
      const parsed = parseSyncBusCommandText(JSON.stringify(c.message))
      assert.equal(parsed.ok, true, JSON.stringify(parsed))
    })
  }

  for (const c of loadCases("invalid.json")) {
    it(`rejects: ${c.name}`, () => {
      const parsed = parseSyncBusCommandValue(c.message)
      assert.equal(parsed.ok, false)
      if (parsed.ok === false) {
        assert.equal(parsed.code === "unknown_type", c.unknownType === true, parsed.code)
      }
    })
  }
})

describe("BMXT-WIRE/2 L2 frame", () => {
  it("rejects text over INBOUND_MESSAGE_MAX_BYTES before JSON.parse", () => {
    const parsed = parseSyncBusCommandText("x".repeat(INBOUND_MESSAGE_MAX_BYTES + 1))
    assert.equal(parsed.ok, false)
    if (parsed.ok === false) {
      assert.equal(parsed.code, "too_large")
    }
  })

  it("counts the frame cap in UTF-8 bytes, not UTF-16 units", () => {
    const kana = "あ".repeat(Math.floor(INBOUND_MESSAGE_MAX_BYTES / 3) + 1)
    assert.ok(kana.length < INBOUND_MESSAGE_MAX_BYTES)
    const parsed = parseSyncBusCommandText(kana)
    assert.equal(parsed.ok, false)
    if (parsed.ok === false) {
      assert.equal(parsed.code, "too_large")
    }
  })

  it("rejects malformed JSON", () => {
    const parsed = parseSyncBusCommandText("{not json")
    assert.equal(parsed.ok, false)
    if (parsed.ok === false) {
      assert.equal(parsed.code, "bad_json")
    }
  })

  it("applies defaults (focusWindow → true, first → tab)", () => {
    const activate = parseSyncBusCommandValue({
      type: "tabs_ops",
      id: "t",
      from: "d",
      op: { kind: "activate", tabId: 1, windowId: 2 }
    })
    assert.equal(activate.ok, true)
    if (activate.ok === true && activate.command.type === "tabs_ops") {
      assert.equal(activate.command.op.kind, "activate")
      if (activate.command.op.kind === "activate") {
        assert.equal(activate.command.op.focusWindow, true)
      }
    }
    const changed = parseSyncBusCommandValue({
      type: "tabs_changed",
      id: "c",
      from: "d",
      at: 1,
      reason: "open_tabs"
    })
    assert.equal(changed.ok, true)
    if (changed.ok === true && changed.command.type === "tabs_changed") {
      assert.equal(changed.command.first, "tab")
    }
  })
})
