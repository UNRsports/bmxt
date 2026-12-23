import { describe, it } from "node:test"
import assert from "node:assert/strict"
import { generateFamilySeed } from "../../../../shared/lib/features/sync/crypto/family-crypto.ts"
import {
  parseSetupClaimResult,
  runSetupClaimFlow,
  type SetupClaimFlowDeps,
  type SetupPageState
} from "../../../../shared/lib/features/cli-setup/setup-claim-flow.ts"
import {
  isDoorSetupPageUrl,
  isTrustedSetupPortSender,
  parseSetupPageState,
  parseSetupPortRequest
} from "../../../../shared/lib/features/cli-setup/setup-page-protocol.ts"
import { classifyDoorSetupError } from "../../../../shared/lib/features/sync/handshake/localhost/door-setup-claim.ts"

const TOKEN = "q".repeat(42) + "A"
const CLAIM_ID = "AAAAAAAAAAAAAAAAAAAAAA"
const SESSION_ID = "BBBBBBBBBBBBBBBBBBBBBA"
const NOW = 1_800_000_000_000

function validResult(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const { familyId, seedB64 } = generateFamilySeed()
  return {
    v: 1,
    keyGen: 2,
    familyId,
    seedB64,
    fromDeviceId: "cli-device",
    fromDisplayName: "terminal@cli",
    setupSessionId: SESSION_ID,
    sessionExpiresAtMs: NOW + 9 * 60 * 1000,
    cliVersion: "0.4.0",
    features: ["envelope_v2", "setup_session"],
    ...overrides
  }
}

function fakeDeps(overrides: Partial<SetupClaimFlowDeps> = {}): SetupClaimFlowDeps {
  let polls = 0
  const fakeKey = {} as CryptoKey
  return {
    claim: async () => ({ ok: true, accepted: { claimId: CLAIM_ID, daemonPublicB64: "daemon" } }),
    poll: async () => {
      polls += 1
      if (polls < 3) {
        return { ok: true, pending: true }
      }
      return { ok: true, pending: false, sealed: { ivB64: "iv", ciphertextB64: "ct" } }
    },
    generateEphemeral: async () => ({ privateKey: fakeKey, publicB64: "ext" }),
    deriveKeys: async () => ({ sas: "012345", key: fakeKey }),
    openResult: async () => validResult(),
    join: async () => true,
    sleep: async () => {},
    now: () => NOW,
    isCancelled: () => false,
    extVersion: "0.97.0",
    features: ["setup_session"],
    browser: "chrome",
    deviceId: "ext-device",
    settingsCustomized: false,
    ...overrides
  }
}

describe("setup-claim-flow", () => {
  it("emits claiming → sas → joined and returns the result", async () => {
    const states: SetupPageState[] = []
    const result = await runSetupClaimFlow(TOKEN, fakeDeps(), (s) => states.push(s))
    assert.ok(result)
    assert.equal(result!.setupSessionId, SESSION_ID)
    assert.deepEqual(
      states.map((s) => s.state),
      ["claiming", "sas", "joined"]
    )
    assert.deepEqual(states[1], { state: "sas", sas: "012345" })
  })

  it("rejects malformed tokens before any network call", async () => {
    let claimed = false
    const states: SetupPageState[] = []
    const result = await runSetupClaimFlow(
      "short",
      fakeDeps({
        claim: async () => {
          claimed = true
          return { ok: false, failure: "network" }
        }
      }),
      (s) => states.push(s)
    )
    assert.equal(result, null)
    assert.equal(claimed, false)
    assert.deepEqual(states, [{ state: "error", error: "invalid" }])
  })

  it("surfaces terminal rejection and expiry", async () => {
    const rejected: SetupPageState[] = []
    await runSetupClaimFlow(
      TOKEN,
      fakeDeps({ poll: async () => ({ ok: false, failure: "rejected" }) }),
      (s) => rejected.push(s)
    )
    assert.deepEqual(rejected.at(-1), { state: "error", error: "rejected" })

    let clock = NOW
    const expired: SetupPageState[] = []
    await runSetupClaimFlow(
      TOKEN,
      fakeDeps({
        poll: async () => ({ ok: true, pending: true }),
        now: () => clock,
        sleep: async () => {
          clock += 60_000
        }
      }),
      (s) => expired.push(s)
    )
    assert.deepEqual(expired.at(-1), { state: "error", error: "expired" })
  })

  it("does not join when the decrypted result is invalid", async () => {
    let joined = false
    const states: SetupPageState[] = []
    await runSetupClaimFlow(
      TOKEN,
      fakeDeps({
        openResult: async () => validResult({ seedB64: "bad" }),
        join: async () => {
          joined = true
          return true
        }
      }),
      (s) => states.push(s)
    )
    assert.equal(joined, false)
    assert.deepEqual(states.at(-1), { state: "error", error: "join_failed" })
  })

  it("refuses a hand-off from another key generation before joining (todo §36)", async () => {
    for (const keyGen of [1, 3, undefined]) {
      let joined = false
      const states: SetupPageState[] = []
      await runSetupClaimFlow(
        TOKEN,
        fakeDeps({
          openResult: async () => validResult({ keyGen }),
          join: async () => {
            joined = true
            return true
          }
        }),
        (s) => states.push(s)
      )
      assert.equal(joined, false)
      assert.deepEqual(states.at(-1), { state: "error", error: "key_generation" })
    }
  })

  it("validates result fields strictly", () => {
    assert.ok(parseSetupClaimResult(validResult(), NOW))
    assert.equal(parseSetupClaimResult(validResult({ v: 2 }), NOW), null)
    assert.equal(parseSetupClaimResult(validResult({ keyGen: 1 }), NOW), null)
    assert.equal(parseSetupClaimResult(validResult({ keyGen: "2" }), NOW), null)
    assert.equal(parseSetupClaimResult(validResult({ sessionExpiresAtMs: NOW - 1 }), NOW), null)
    assert.equal(parseSetupClaimResult(validResult({ sessionExpiresAtMs: NOW + 3_600_000 }), NOW), null)
    assert.equal(parseSetupClaimResult(validResult({ features: ["<b>"] }), NOW), null)
    assert.equal(parseSetupClaimResult(validResult({ setupSessionId: "x" }), NOW), null)
    assert.equal(parseSetupClaimResult(null, NOW), null)
  })
})

describe("setup-page-protocol", () => {
  it("accepts only the door /setup page URL", () => {
    assert.equal(isDoorSetupPageUrl("http://127.0.0.1:17653/setup"), true)
    assert.equal(isDoorSetupPageUrl("http://localhost:17653/setup#c=x"), true)
    assert.equal(isDoorSetupPageUrl("http://127.0.0.1:17653/setup/app.js"), false)
    assert.equal(isDoorSetupPageUrl("https://127.0.0.1:17653/setup"), false)
    assert.equal(isDoorSetupPageUrl("http://evil.example/setup"), false)
    assert.equal(isDoorSetupPageUrl(undefined), false)
  })

  it("parses port messages defensively", () => {
    assert.deepEqual(parseSetupPortRequest({ type: "claim", claimToken: "abc" }), {
      type: "claim",
      claimToken: "abc"
    })
    assert.equal(parseSetupPortRequest({ type: "claim", claimToken: 1 }), null)
    assert.equal(parseSetupPortRequest({ type: "claim", claimToken: "x".repeat(65) }), null)
    assert.deepEqual(parseSetupPortRequest({ type: "open_prompt" }), { type: "open_prompt" })
    assert.equal(parseSetupPortRequest("open_prompt"), null)
    assert.deepEqual(parseSetupPageState({ state: "sas", sas: "000123" }), { state: "sas", sas: "000123" })
    assert.equal(parseSetupPageState({ state: "sas", sas: "<img>" }), null)
    assert.equal(parseSetupPageState({ state: "error", error: "pwned" }), null)
  })

  it("trusts only this extension's top-frame CS on the setup page", () => {
    const sender = {
      id: "ext-id",
      frameId: 0,
      tab: { id: 7 } as chrome.tabs.Tab,
      url: "http://127.0.0.1:17653/setup"
    } as chrome.runtime.MessageSender
    assert.equal(isTrustedSetupPortSender(sender, "ext-id"), true)
    assert.equal(isTrustedSetupPortSender({ ...sender, id: "other" }, "ext-id"), false)
    assert.equal(isTrustedSetupPortSender({ ...sender, frameId: 3 }, "ext-id"), false)
    assert.equal(isTrustedSetupPortSender({ ...sender, url: "https://evil.example/setup" }, "ext-id"), false)
    assert.equal(isTrustedSetupPortSender({ ...sender, tab: undefined }, "ext-id"), false)
    assert.equal(isTrustedSetupPortSender(undefined, "ext-id"), false)
  })

  it("maps door statuses to closed failure kinds", () => {
    assert.equal(classifyDoorSetupError(404, "unavailable"), "unavailable")
    assert.equal(classifyDoorSetupError(410, "expired"), "expired")
    assert.equal(classifyDoorSetupError(409, "conflict"), "conflict")
    assert.equal(classifyDoorSetupError(403, "rejected"), "rejected")
    assert.equal(classifyDoorSetupError(403, "forbidden"), "forbidden")
    assert.equal(classifyDoorSetupError(500, null), "network")
  })
})
