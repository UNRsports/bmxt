import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { parsePreSetupBackup } from "../../../../shared/lib/features/cli-setup/pre-setup-backup.ts"

const base = {
  savedAt: "2026-12-10T12:00:00.000Z",
  fromDeviceId: "cli-1",
  storageMode: "external",
  settings: { locale: "ja" }
}

describe("parsePreSetupBackup", () => {
  it("accepts a well-formed record", () => {
    const parsed = parsePreSetupBackup(base)
    assert.ok(parsed !== null)
    assert.equal(parsed.storageMode, "external")
    assert.equal(parsed.fromDeviceId, "cli-1")
  })

  it("reads records without storageMode as internal", () => {
    const parsed = parsePreSetupBackup({ ...base, storageMode: undefined })
    assert.ok(parsed !== null)
    assert.equal(parsed.storageMode, "internal")
  })

  it("accepts bridge storageMode", () => {
    const parsed = parsePreSetupBackup({ ...base, storageMode: "bridge" })
    assert.ok(parsed !== null)
    assert.equal(parsed.storageMode, "bridge")
  })

  it("rejects malformed records", () => {
    assert.equal(parsePreSetupBackup(null), null)
    assert.equal(parsePreSetupBackup([]), null)
    assert.equal(parsePreSetupBackup({ ...base, savedAt: "not a date" }), null)
    assert.equal(parsePreSetupBackup({ ...base, savedAt: "x".repeat(200) }), null)
    assert.equal(parsePreSetupBackup({ ...base, settings: "nope" }), null)
    assert.equal(parsePreSetupBackup({ ...base, settings: [] }), null)
    assert.equal(parsePreSetupBackup({ ...base, fromDeviceId: 3 }), null)
  })
})
