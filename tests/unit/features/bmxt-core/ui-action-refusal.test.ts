import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmUiActionRefusal } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import { readFileSync } from "node:fs"

const cmdKeys: Record<string, unknown> = JSON.parse(
  readFileSync(
    new URL("../../../../shared/lib/features/setting/i18n/namespaces/cmd.json", import.meta.url),
    "utf8"
  )
)

before(() => {
  ensureBmxtCoreForTests()
})

describe("wasmUiActionRefusal (Rust ui_gate)", () => {
  it("refuses sync UiActions only while Family sync is OFF", () => {
    for (const kind of ["sync_setup", "sync_open", "sync_bookmark_send", "sync_peer_grant"]) {
      const key = wasmUiActionRefusal(kind, false)
      assert.equal(key, "cmd.sync.error.syncOff")
      assert.equal(key !== null && Object.hasOwn(cmdKeys, key), true)
      assert.equal(wasmUiActionRefusal(kind, true), null)
    }
  })

  it("runs the local audit log and non-sync actions with sync OFF", () => {
    assert.equal(wasmUiActionRefusal("sync_audit", false), null)
    assert.equal(wasmUiActionRefusal("setting_set", false), null)
    assert.equal(wasmUiActionRefusal("password_op", false), null)
  })
})
