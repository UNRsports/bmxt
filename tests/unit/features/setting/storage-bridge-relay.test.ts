import assert from "node:assert/strict"
import { describe, it } from "node:test"
import {
  isStorageBridgeRelaySender,
  parseStorageBridgeRelayRequest,
  parseStorageBridgeRelayResponse
} from "../../../../shared/lib/features/setting/storage-bridge-relay.ts"
import { parseSnapshotFileOpenRelayRequest } from "../../../../shared/lib/features/setting/snapshot-file-open-relay.ts"

describe("storage bridge relay", () => {
  it("accepts a resolve request and a snapshot put", () => {
    assert.deepEqual(
      parseStorageBridgeRelayRequest({ channel: "bmxt.storageBridge", op: "resolve" }),
      { channel: "bmxt.storageBridge", op: "resolve" }
    )
    const put = parseStorageBridgeRelayRequest({
      channel: "bmxt.storageBridge",
      op: "put",
      deviceId: "cli-1",
      browser: "firefox",
      relPath: "snapshots/watch-gemini-google-com-9cbd6af2.md",
      data: "IyB3YXRjaAo"
    })
    assert.equal(put?.op, "put")
  })

  it("accepts an empty put used to delete a bridge file", () => {
    const put = parseStorageBridgeRelayRequest({
      channel: "bmxt.storageBridge",
      op: "put",
      deviceId: "cli-1",
      browser: "firefox",
      relPath: "snapshots/watch-cache/9cbd6af2/watchfrag-9cbd6af2-20261226143304510.md",
      data: ""
    })
    assert.equal(put?.op, "put")
  })

  it("rejects a path that leaves the bridge jail", () => {
    assert.equal(
      parseStorageBridgeRelayRequest({
        channel: "bmxt.storageBridge",
        op: "get",
        deviceId: "cli-1",
        browser: "firefox",
        relPath: "snapshots/../settings.json"
      }),
      null
    )
  })

  it("rejects a response that is not a closed success or failure", () => {
    assert.equal(parseStorageBridgeRelayResponse({ ok: true, files: ["../x"] }), null)
    assert.deepEqual(parseStorageBridgeRelayResponse({ ok: false, message: "send failed" }), {
      ok: false,
      message: "send failed"
    })
  })

  it("accepts a Firefox background sender and rejects a content-script page", () => {
    const runtime = {
      id: "bmxt@unrsports",
      getURL: (path: string) => `moz-extension://28d479bf-b167-4e1b-bf33-f28c8971ed6d${path}`
    }
    const previous = (globalThis as { chrome?: unknown }).chrome
    ;(globalThis as { chrome?: unknown }).chrome = { runtime }
    try {
      assert.equal(
        isStorageBridgeRelaySender({
          id: "bmxt@unrsports",
          url: "moz-extension://28d479bf-b167-4e1b-bf33-f28c8971ed6d/_generated_background_page.html"
        }),
        true
      )
      assert.equal(
        isStorageBridgeRelaySender({
          url: "moz-extension://28d479bf-b167-4e1b-bf33-f28c8971ed6d/_generated_background_page.html",
          tab: { id: 4 } as chrome.tabs.Tab
        }),
        true
      )
      assert.equal(
        isStorageBridgeRelaySender({
          id: "bmxt@unrsports",
          url: "https://gemini.google.com/app",
          tab: { id: 4 } as chrome.tabs.Tab
        }),
        false
      )
    } finally {
      ;(globalThis as { chrome?: unknown }).chrome = previous
    }
  })

  it("accepts a snapshot file stage only for a markdown name", () => {
    assert.equal(
      parseSnapshotFileOpenRelayRequest({
        channel: "bmxt.snapshotFileOpen",
        op: "stage",
        deviceId: "cli-1",
        browser: "firefox",
        fileName: "watch-gemini-google-com-9cbd6af2.md",
        data: "IyB3YXRjaAo"
      })?.op,
      "stage"
    )
    assert.equal(
      parseSnapshotFileOpenRelayRequest({
        channel: "bmxt.snapshotFileOpen",
        op: "stage",
        deviceId: "cli-1",
        browser: "firefox",
        fileName: "../secret.md",
        data: "IyB3YXRjaAo"
      }),
      null
    )
  })
})
