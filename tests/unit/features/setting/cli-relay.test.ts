import assert from "node:assert/strict"
import { beforeEach, describe, it } from "node:test"
import {
  isPromptOpen,
  registerPromptLinkAccept,
  requestFromPrompt,
  resetPromptLinkForTests,
  subscribePromptPresence
} from "../../../../shared/lib/features/prompt-link/prompt-link-background.ts"
import { PROMPT_LINK_PORT_NAME } from "../../../../shared/lib/features/prompt-link/prompt-link-protocol.ts"
import { classifyExtensionRealm } from "../../../../shared/lib/features/prompt-link/prompt-realm.ts"
import {
  cancelTransferScope,
  createTransferScope,
  registerTransferScope,
  unregisterTransferScope,
  type TransferScope
} from "../../../../shared/lib/features/file-transfer/transfer-scope.ts"
import {
  RELAY_CHUNK_BYTES,
  parseCliRelayRequest,
  type CliRelayPeer
} from "../../../../shared/lib/features/setting/cli-relay-protocol.ts"
import {
  relayBridgeGet,
  relayBridgeList,
  relayBridgePut,
  relayBridgeResolve,
  relayFileOpen,
  relayFileResolve,
  relayFileStage,
  serveCliRelay,
  type CliRelayDirect
} from "../../../../shared/lib/features/setting/cli-relay.ts"

const PROMPT_URL = "moz-extension://uuid-1/bmxt.html"
const PEER: CliRelayPeer = { deviceId: "cliDevice123", browser: "firefox" }

type Listener = (value?: unknown) => void

function fakeEvent() {
  const listeners: Listener[] = []
  return {
    addListener: (listener: Listener) => listeners.push(listener),
    emit: (value?: unknown) => listeners.forEach((listener) => listener(value))
  }
}

let onConnect = fakeEvent()
let openDocuments: string[] = []

function connectPort(opts: { url?: string; serve?: (body: unknown) => Promise<unknown> } = {}) {
  const onMessage = fakeEvent()
  const onDisconnect = fakeEvent()
  const port = {
    name: PROMPT_LINK_PORT_NAME,
    sender: { id: "bmxt@example", url: opts.url ?? PROMPT_URL },
    onMessage,
    onDisconnect,
    rejected: false,
    requests: 0,
    disconnect() {
      port.rejected = true
    },
    postMessage(raw: { id: string; body: unknown }) {
      port.requests += 1
      // EN: Chrome messaging is JSON; round-trip to catch values that would not survive.
      const sent = JSON.parse(JSON.stringify(raw)) as { id: string; body: unknown }
      if (opts.serve) {
        void opts.serve(sent.body).then((body) => {
          onMessage.emit(JSON.parse(JSON.stringify({ id: sent.id, body })))
        })
      }
    }
  }
  onConnect.emit(port)
  return port
}

function fakeDirect(overrides: Partial<CliRelayDirect> = {}): CliRelayDirect {
  const files = new Map<string, Uint8Array>()
  return {
    localhostCliPeer: async () => PEER,
    bridgeResolve: async () => ({ ok: true, peer: PEER }),
    bridgePut: async (_peer, relPath, load) => {
      files.set(relPath, await load())
    },
    bridgeGet: async (_peer, relPath) => files.get(relPath) ?? null,
    bridgeList: async () => Array.from(files.keys()),
    fileResolve: async () => ({ ok: false, reason: "update_cli" }),
    fileStage: async () => ({ ok: true }),
    fileOpen: async (_peer, _store, path) => ({ ok: true, openedPath: `/home/u/${path}` }),
    readStored: async () => null,
    ...overrides
  }
}

beforeEach(() => {
  onConnect = fakeEvent()
  openDocuments = []
  ;(globalThis as { chrome?: unknown }).chrome = {
    runtime: {
      id: "bmxt@example",
      getURL: (path: string) => `moz-extension://uuid-1${path}`,
      getContexts: async () => openDocuments.map((documentUrl) => ({ documentUrl })),
      onConnect
    }
  }
  resetPromptLinkForTests(50)
  registerPromptLinkAccept()
})

describe("prompt realm", () => {
  it("treats only bmxt.html as the tunnel owner", () => {
    assert.equal(classifyExtensionRealm(`${PROMPT_URL}?a=1#b`), "prompt")
    assert.equal(classifyExtensionRealm("chrome-extension://abc/bmxt.html"), "prompt")
    assert.equal(classifyExtensionRealm("moz-extension://uuid-1/_generated_background_page.html"), "background")
    assert.equal(classifyExtensionRealm("chrome-extension://abc/background.js"), "background")
    assert.equal(classifyExtensionRealm(undefined), "outside")
  })
})

describe("prompt presence", () => {
  it("reports the first open and the last close", async () => {
    const seen: boolean[] = []
    subscribePromptPresence((open) => seen.push(open))
    assert.equal(await isPromptOpen(), false)
    const first = connectPort()
    const second = connectPort()
    assert.equal(await isPromptOpen(), true)
    first.onDisconnect.emit()
    second.onDisconnect.emit()
    assert.deepEqual(seen, [true, false])
  })

  it("refuses ports from other pages", async () => {
    const port = connectPort({ url: "https://example.com/bmxt.html" })
    assert.equal(port.rejected, true)
    assert.equal(await isPromptOpen(), false)
  })

  it("waits for a prompt that exists after a background restart", async () => {
    openDocuments = [PROMPT_URL]
    const presence = isPromptOpen()
    setTimeout(() => connectPort(), 5)
    assert.equal(await presence, true)
  })

  it("fails pending requests when the prompt closes", async () => {
    const port = connectPort()
    const pending = requestFromPrompt({})
    await new Promise((resolve) => setImmediate(resolve))
    port.onDisconnect.emit()
    await assert.rejects(pending, /closed/)
  })
})

describe("CLI relay", () => {
  it("carries bridge and snapshot file calls", async () => {
    const direct = fakeDirect()
    connectPort({ serve: (body) => serveCliRelay(direct, body) })
    assert.deepEqual(await relayBridgeResolve(), { ok: true, peer: PEER })
    const bytes = new Uint8Array([0, 1, 254, 255])
    await relayBridgePut(PEER, "snapshots/a.md", bytes)
    await relayBridgePut(PEER, "empty.png", new Uint8Array())
    assert.deepEqual(await relayBridgeGet(PEER, "snapshots/a.md"), bytes)
    assert.deepEqual(await relayBridgeGet(PEER, "empty.png"), new Uint8Array())
    assert.equal(await relayBridgeGet(PEER, "missing.md"), null)
    assert.deepEqual(await relayBridgeList(PEER), ["snapshots/a.md", "empty.png"])
    assert.deepEqual(await relayFileResolve(), { ok: false, reason: "update_cli" })
    assert.deepEqual(await relayFileStage(PEER, "a.md", bytes), { ok: true })
    assert.deepEqual(await relayFileOpen(PEER, "internal", "a.md"), { ok: true, openedPath: "/home/u/a.md" })
  })

  it("carries large payloads in chunks", async () => {
    const direct = fakeDirect()
    const ops: string[] = []
    connectPort({
      serve: (body) => {
        ops.push((body as { op: string }).op)
        return serveCliRelay(direct, body)
      }
    })
    const bytes = new Uint8Array(RELAY_CHUNK_BYTES * 2 + 17)
    bytes[0] = 7
    bytes[bytes.length - 1] = 9
    await relayBridgePut(PEER, "bg.png", bytes)
    assert.equal(ops.filter((op) => op === "stage_put").length, 3)
    assert.deepEqual(await relayBridgeGet(PEER, "bg.png"), bytes)
    assert.equal(ops.filter((op) => op === "stage_get").length, 3)
  })

  it("passes stored snapshots by reference", async () => {
    const stored = new Uint8Array([1, 2, 3])
    const direct = fakeDirect({ readStored: async (ref) => (ref.fileName === "a.md" ? stored : null) })
    connectPort({ serve: (body) => serveCliRelay(direct, body) })
    await relayBridgePut(PEER, "snapshots/a.md", new Uint8Array([0]), {
      stored: { kind: "snapshot", fileName: "a.md" }
    })
    assert.deepEqual(await relayBridgeGet(PEER, "snapshots/a.md"), stored)
  })

  it("keeps the foreground scope and refuses a cancelled one", async () => {
    const seen: TransferScope[] = []
    const direct = fakeDirect({
      bridgeList: async (_peer, scope) => {
        seen.push(scope)
        return []
      }
    })
    connectPort({ serve: (body) => serveCliRelay(direct, body) })
    const scope = createTransferScope("prompt")
    registerTransferScope(scope)
    await relayBridgeList(PEER, scope)
    assert.equal(seen[0], scope)
    const unknown = createTransferScope("prompt")
    await relayBridgeList(PEER, unknown)
    assert.equal(seen[1]?.origin, "idle")
    cancelTransferScope(scope)
    unregisterTransferScope(scope)
    const reply = await serveCliRelay(direct, {
      op: "bridge_list",
      peer: PEER,
      from: { id: scope.id, origin: "prompt", batch: null }
    })
    assert.deepEqual(reply, { ok: false, error: "transfer_cancelled" })
  })

  it("returns the failure reason to the caller", async () => {
    const direct = fakeDirect({
      bridgePut: async () => {
        throw new Error("disk full")
      }
    })
    connectPort({ serve: (body) => serveCliRelay(direct, body) })
    await assert.rejects(relayBridgePut(PEER, "settings.json", new Uint8Array([1])), /disk full/)
  })

  it("reports unavailable while no prompt is open", async () => {
    assert.equal((await relayBridgeResolve()).ok, false)
    assert.deepEqual(await relayFileResolve(), { ok: false, reason: "needs_cli" })
  })

  it("refuses malformed requests and foreign peers", async () => {
    const from = { id: "idle", origin: "idle", batch: null }
    const inline = { kind: "inline", data: "" }
    assert.notEqual(parseCliRelayRequest({ op: "bridge_get", peer: PEER, relPath: "a.md", from }), null)
    assert.equal(parseCliRelayRequest({ op: "unknown" }), null)
    assert.equal(parseCliRelayRequest({ op: "bridge_get", peer: PEER, relPath: "a.md" }), null)
    assert.equal(parseCliRelayRequest({ op: "bridge_get", peer: PEER, relPath: "../secret", from }), null)
    assert.equal(parseCliRelayRequest({ op: "bridge_get", peer: PEER, relPath: "a".repeat(193), from }), null)
    assert.equal(
      parseCliRelayRequest({ op: "bridge_put", peer: PEER, relPath: "a", payload: { kind: "inline", data: "!!" }, from }),
      null
    )
    assert.equal(
      parseCliRelayRequest({ op: "bridge_put", peer: PEER, relPath: "a", payload: { kind: "snapshot", fileName: "../a.md" }, from }),
      null
    )
    assert.equal(parseCliRelayRequest({ op: "file_stage", peer: PEER, fileName: "x/a.md", payload: inline, from }), null)
    assert.equal(parseCliRelayRequest({ op: "file_open", peer: PEER, store: "vault", path: "a.md" }), null)
    const reply = await serveCliRelay(fakeDirect(), {
      op: "bridge_list",
      peer: { deviceId: "otherPeer999", browser: "firefox" },
      from
    })
    assert.equal(reply.ok, false)
  })

  it("rejects malformed replies", async () => {
    connectPort({ serve: async () => ({ ok: true, value: [42] }) })
    await assert.rejects(relayBridgeList(PEER), /invalid CLI relay result/)
  })
})
