import assert from "node:assert/strict"
import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  downloadFile,
  sha256Hex,
  uploadFile,
  type TransferPeer,
  type TransferTransport
} from "../../../../shared/lib/features/file-transfer/file-transfer-client.ts"
import {
  countTransferLines,
  readShownBytes,
  remoteShownBytes,
  searchMatchLimit
} from "../../../../shared/lib/features/file-transfer/file-transfer-core.ts"
import { watchTransferProgress } from "../../../../shared/lib/features/file-transfer/transfer-progress.ts"
import { createTransferQueue } from "../../../../shared/lib/features/file-transfer/transfer-queue.ts"
import {
  IDLE_TRANSFER_SCOPE,
  WATCH_TRANSFER_SCOPE,
  cancelTransferScope,
  createTransferScope
} from "../../../../shared/lib/features/file-transfer/transfer-scope.ts"
import { buildSnapshotSaveCommandLine } from "../../../../shared/lib/features/picker/build-picker-command-line.ts"
import { base64UrlToBytes, bytesToBase64Url } from "../../../../shared/lib/features/sync/crypto/bytes.ts"
import type { PeerSendOutcome } from "../../../../shared/lib/features/sync/peer/send-outcome.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"
import {
  DATA_CHANNEL_FRAME_MAX_BYTES,
  FILE_TRANSFER_CHUNK_RAW_BYTES,
  FILE_TRANSFER_WINDOW
} from "../../../../shared/lib/features/sync/wire/wire.gen.ts"

const PEER: TransferPeer = { deviceId: "cliDevice123", browser: "firefox" }

before(() => {
  ensureBmxtCoreForTests()
})

function sample(size: number): Uint8Array {
  const bytes = new Uint8Array(size)
  for (let i = 0; i < size; i += 1) {
    bytes[i] = (i * 31) % 251
  }
  return bytes
}

type FakeCli = {
  transport: TransferTransport
  files: Map<string, Uint8Array>
  sent: SyncBusCommand[]
  maxInFlight: number
  holdAcks: boolean
  corrupt: boolean
  nextOutcome: PeerSendOutcome | null
  onChunk: ((seq: number) => void) | null
}

function fakeCli(): FakeCli {
  const listeners = new Set<(command: SyncBusCommand) => void>()
  const emit = (command: SyncBusCommand) => {
    setImmediate(() => {
      for (const listener of listeners) {
        listener(command)
      }
    })
  }
  let upload: { path: string; total: number; parts: Uint8Array[] } | null = null
  let inFlight = 0
  const cli: FakeCli = {
    files: new Map(),
    sent: [],
    maxInFlight: 0,
    holdAcks: false,
    corrupt: false,
    nextOutcome: null,
    onChunk: null,
    transport: {
      selfId: "browser12345",
      idleTimeoutMs: 200,
      isOpen: () => true,
      waitForBudget: async () => true,
      listen: (handler) => {
        listeners.add(handler)
        return () => listeners.delete(handler)
      },
      send: async (command) => {
        if (cli.nextOutcome !== null) {
          const outcome = cli.nextOutcome
          cli.nextOutcome = null
          return outcome
        }
        cli.sent.push(command)
        const head = { id: `r${cli.sent.length}`, replyTo: command.id, from: PEER.deviceId, ok: true, detail: null }
        if (command.type === "file_transfer_begin") {
          upload = { path: command.path, total: command.total, parts: [] }
          if (command.total === 0) {
            cli.files.set(command.path, new Uint8Array())
          }
          emit({ type: "file_transfer_begin_result", ...head, written: command.total === 0 })
        } else if (command.type === "file_transfer_chunk" && upload !== null) {
          inFlight += 1
          cli.maxInFlight = Math.max(cli.maxInFlight, inFlight)
          upload.parts.push(base64UrlToBytes(command.data)!)
          const received = upload.parts.length
          const written = received === upload.total
          if (written) {
            cli.files.set(upload.path, new Uint8Array(Buffer.concat(upload.parts)))
          }
          cli.onChunk?.(command.seq)
          if (!cli.holdAcks) {
            setImmediate(() => {
              inFlight -= 1
            })
            emit({ type: "file_transfer_chunk_result", ...head, received, written })
          }
        } else if (command.type === "file_transfer_get") {
          const file = cli.files.get(command.path)
          if (file === undefined) {
            emit({ type: "file_transfer_get_result", ...head, present: false, size: 0, sha256: "", total: 0 })
            return { ok: true }
          }
          const total = Math.ceil(file.length / FILE_TRANSFER_CHUNK_RAW_BYTES)
          const sha256 = cli.corrupt ? "0".repeat(64) : await sha256Hex(file)
          for (let seq = total - 1; seq >= 0; seq -= 1) {
            const start = seq * FILE_TRANSFER_CHUNK_RAW_BYTES
            emit({
              type: "file_transfer_get_chunk",
              ...head,
              id: `c${seq}`,
              seq,
              eof: seq === total - 1,
              data: bytesToBase64Url(file.subarray(start, start + FILE_TRANSFER_CHUNK_RAW_BYTES))
            })
          }
          emit({ type: "file_transfer_get_result", ...head, present: true, size: file.length, sha256, total })
        }
        return { ok: true }
      }
    }
  }
  return cli
}

describe("file transfer client", () => {
  it("round-trips a file larger than one DataChannel message", async () => {
    const cli = fakeCli()
    const bytes = sample(FILE_TRANSFER_CHUNK_RAW_BYTES * 20 + 5)
    const scope = createTransferScope("prompt")
    const seen: number[] = []
    const stop = watchTransferProgress(scope.id, (progress) => seen.push(progress.done))
    await uploadFile(cli.transport, PEER, "bridge", "snapshots/a.md", bytes, scope)
    stop()
    assert.deepEqual(cli.files.get("snapshots/a.md"), bytes)
    assert.ok(cli.maxInFlight <= FILE_TRANSFER_WINDOW)
    assert.equal(seen.at(-1), bytes.length)
    for (const command of cli.sent) {
      assert.ok(Buffer.byteLength(JSON.stringify(command)) <= DATA_CHANNEL_FRAME_MAX_BYTES)
    }
    assert.deepEqual(await downloadFile(cli.transport, PEER, "file", "snapshots/a.md", scope), bytes)
    assert.equal(await downloadFile(cli.transport, PEER, "file", "missing.md", scope), null)
  })

  it("writes and reads an empty file", async () => {
    const cli = fakeCli()
    await uploadFile(cli.transport, PEER, "bridge", "a.png", new Uint8Array(), IDLE_TRANSFER_SCOPE)
    assert.deepEqual(await downloadFile(cli.transport, PEER, "file", "a.png", IDLE_TRANSFER_SCOPE), new Uint8Array())
  })

  it("aborts a cancelled upload before the file is committed", async () => {
    const cli = fakeCli()
    const scope = createTransferScope("prompt")
    cli.onChunk = (seq) => {
      if (seq === 2) {
        cancelTransferScope(scope)
      }
    }
    const bytes = sample(FILE_TRANSFER_CHUNK_RAW_BYTES * 10)
    await assert.rejects(uploadFile(cli.transport, PEER, "bridge", "a.md", bytes, scope), /transfer_cancelled/)
    assert.equal(cli.files.has("a.md"), false)
    assert.equal(cli.sent.at(-1)?.type, "file_transfer_abort")
  })

  it("treats a cancel after the last chunk as committed", async () => {
    const cli = fakeCli()
    const scope = createTransferScope("prompt")
    cli.onChunk = (seq) => {
      if (seq === 1) {
        cancelTransferScope(scope)
      }
    }
    const bytes = sample(FILE_TRANSFER_CHUNK_RAW_BYTES * 2)
    await uploadFile(cli.transport, PEER, "bridge", "a.md", bytes, scope)
    assert.equal(cli.files.has("a.md"), true)
  })

  it("reports send failures, timeouts and corrupt reads", async () => {
    const cli = fakeCli()
    cli.nextOutcome = { ok: false, reason: "too_large" }
    await assert.rejects(uploadFile(cli.transport, PEER, "bridge", "a.md", sample(10), IDLE_TRANSFER_SCOPE), /too_large/)
    cli.nextOutcome = { ok: false, reason: "buffer_full" }
    await uploadFile(cli.transport, PEER, "bridge", "a.md", sample(10), IDLE_TRANSFER_SCOPE)
    cli.corrupt = true
    await assert.rejects(downloadFile(cli.transport, PEER, "file", "a.md", IDLE_TRANSFER_SCOPE), /digest_mismatch/)
    cli.holdAcks = true
    await assert.rejects(uploadFile(cli.transport, PEER, "bridge", "b.md", sample(10), IDLE_TRANSFER_SCOPE), /timeout/)
  })
})

describe("file transfer queue", () => {
  it("runs foreground work first and coalesces waiting background writes", async () => {
    const queue = createTransferQueue()
    const order: string[] = []
    let release = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const first = queue.write(WATCH_TRANSFER_SCOPE, "x", async () => {
      order.push("first")
      await gate
    })
    const old = queue.write(WATCH_TRANSFER_SCOPE, "y", async () => {
      order.push("old")
    })
    const fresh = queue.write(WATCH_TRANSFER_SCOPE, "y", async () => {
      order.push("fresh")
    })
    const front = queue.write(createTransferScope("prompt"), "z", async () => {
      order.push("front")
    })
    await new Promise((resolve) => setImmediate(resolve))
    release()
    await Promise.all([first, old, fresh, front])
    assert.deepEqual(order, ["first", "front", "fresh"])
  })

  it("drops a waiting transfer that was cancelled", async () => {
    const queue = createTransferQueue()
    let release = () => {}
    const running = queue.read(IDLE_TRANSFER_SCOPE, () => new Promise<void>((resolve) => (release = resolve)))
    const scope = createTransferScope("prompt")
    const waiting = queue.read(scope, async () => 1)
    await new Promise((resolve) => setImmediate(resolve))
    cancelTransferScope(scope)
    await assert.rejects(waiting, /transfer_cancelled/)
    release()
    await running
  })
})

describe("file transfer decisions", () => {
  it("limits shown text and search matches", () => {
    assert.deepEqual(readShownBytes(10), { ok: true, value: { shown: 10, truncated: false } })
    assert.deepEqual(readShownBytes(3_000_000), { ok: true, value: { shown: 2_000_000, truncated: true } })
    assert.deepEqual(remoteShownBytes(100, 50, 10), { ok: true, value: { shown: 40, truncated: true } })
    assert.deepEqual(searchMatchLimit(true), { ok: true, value: { limit: 3 } })
    assert.deepEqual(searchMatchLimit(false), { ok: true, value: { limit: 100 } })
  })

  it("finds commands that move files", () => {
    const reply = countTransferLines([
      "snapshot -save 1",
      "snapshot -watch 1",
      "snapshot -scan 1 --down",
      "setting -reload",
      "setting -storage bridge",
      "tab -list"
    ])
    assert.deepEqual(reply, { ok: true, value: { count: 5 } })
  })

})

describe("snapshot save from the tab picker", () => {
  it("builds one snapshot -save per tab", () => {
    assert.equal(buildSnapshotSaveCommandLine([3]), "snapshot -save 3")
    assert.equal(buildSnapshotSaveCommandLine([3, 4, 3, 0]), "snapshot -save 3 ; snapshot -save 4")
    assert.equal(buildSnapshotSaveCommandLine([]), null)
  })
})
