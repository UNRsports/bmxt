import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  localDeviceId,
  rememberLocalDeviceId
} from "../../../../shared/lib/features/security/sender/local-device-id.ts"

describe("grant guidance local device", () => {
  it("remembers this device id for {localDevice}", () => {
    rememberLocalDeviceId("  ext-phone  ")
    assert.equal(localDeviceId(), "ext-phone")
  })
})
