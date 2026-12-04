import assert from "node:assert/strict"
import { describe, it } from "node:test"
import type { HostEffect } from "../../../../shared/lib/features/dispatch/effect-types.ts"
import {
  effectsRequirePromptWebRtc,
  hostEffectRequiresPromptWebRtc
} from "../../../../shared/lib/features/dispatch/prompt-webrtc-effects.ts"

describe("prompt-webrtc-effects", () => {
  it("routes probe_capabilities to the prompt window", () => {
    const effect: HostEffect = { kind: "probe_capabilities" }
    assert.equal(hostEffectRequiresPromptWebRtc(effect), true)
    assert.equal(effectsRequirePromptWebRtc([effect]), true)
  })

  it("routes non-empty device_id peer effects to the prompt window", () => {
    const closeRemote: HostEffect = {
      kind: "close_tab",
      tab_id: 42,
      device_id: "peer-abc"
    }
    const activateRemote: HostEffect = {
      kind: "tabs_activate",
      tab_id: 7,
      device_id: "peer-abc",
      focus: "true"
    }
    assert.equal(hostEffectRequiresPromptWebRtc(closeRemote), true)
    assert.equal(hostEffectRequiresPromptWebRtc(activateRemote), true)
    assert.equal(effectsRequirePromptWebRtc([closeRemote, activateRemote]), true)
  })

  it("keeps local empty device_id effects on the SW path", () => {
    const closeLocal: HostEffect = {
      kind: "close_tab",
      tab_id: 1,
      device_id: ""
    }
    const activateLocal: HostEffect = {
      kind: "tabs_activate",
      tab_id: 2,
      device_id: "   ",
      focus: "false"
    }
    assert.equal(hostEffectRequiresPromptWebRtc(closeLocal), false)
    assert.equal(hostEffectRequiresPromptWebRtc(activateLocal), false)
    assert.equal(effectsRequirePromptWebRtc([closeLocal, activateLocal]), false)
  })

  it("keeps effects without device_id on the SW path", () => {
    const open: HostEffect = { kind: "open_url_new_tab", url: "https://example.com/" }
    assert.equal(hostEffectRequiresPromptWebRtc(open), false)
    assert.equal(effectsRequirePromptWebRtc([open]), false)
  })

  it("routes the whole bundle when any effect needs prompt WebRTC", () => {
    const local: HostEffect = {
      kind: "close_tab",
      tab_id: 1,
      device_id: ""
    }
    const remote: HostEffect = {
      kind: "close_tab",
      tab_id: 2,
      device_id: "peer-x"
    }
    assert.equal(effectsRequirePromptWebRtc([local, remote]), true)
  })
})
