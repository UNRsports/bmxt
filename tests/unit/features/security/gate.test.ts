/**
 * EN: Receiver gate host (todo §38.H) over the product WASM and an in-memory chrome.storage:
 *     hold → click → exact command runs; deny / expire / reject replies; only a sealed-roster
 *     browser gets a window grant; approvals need the vault key and an approval session; the
 *     audit log is written by Rust with tokens only. Decision details are covered by the Rust
 *     `bmxt-gate` tests; this file checks that the TS host carries out the effects faithfully.
 * JA: 受信側 gate のホスト（todo §38.H）を製品 WASM とメモリ上の chrome.storage で検証する。
 *     判断の詳細は Rust `bmxt-gate` のテストが受け持ち、ここは TS ホストが効果を忠実に実行するかを見る。
 */

import assert from "node:assert/strict"
import { after, afterEach, before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  SECURITY_WINDOW_GRANTS_KEY,
  SYNC_ROSTER_STORAGE_KEY
} from "../../../../shared/lib/features/extension-storage/keys.ts"
import { loadAuditLog } from "../../../../shared/lib/features/security/audit/audit-store.ts"
import {
  createSecurityGate,
  takeAdmittedCommand,
  type AdmittedCommand,
  type SecurityGate
} from "../../../../shared/lib/features/security/gate/gate.ts"
import {
  createSessionGrantStore,
  type SessionGrantStore
} from "../../../../shared/lib/features/security/hold/session-grant-view.ts"
import {
  createHeldViewStore,
  type HeldViewStore
} from "../../../../shared/lib/features/security/hold/held-view.ts"
import { loadWindowGrants } from "../../../../shared/lib/features/security/window-grant/window-grant-store.ts"
import { loadTrustedUnlockedState } from "../../../../shared/lib/features/security/vault/vault-store.ts"
import {
  closeApprovalSession,
  createVault,
  ensureFamilyInVault,
  lockVault,
  openApprovalSession
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import {
  sealAndStoreRoster,
  upsertRosterMemberOp
} from "../../../../shared/lib/features/security/host/security-ops.ts"
import type { SyncBusCommand } from "../../../../shared/lib/features/sync/types.ts"
import { SECURITY_HOLD_TTL_MS } from "../../../../shared/lib/features/sync/wire/wire.gen.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

const PASSWORD = "correct horse battery"
const PEER = "peer-a"

type Sent = { to: string; command: SyncBusCommand }

type Harness = {
  gate: SecurityGate
  views: HeldViewStore
  sessions: SessionGrantStore
  logs: { key: string; from: string }[]
  replies: Sent[]
  notices: Sent[]
  executed: SyncBusCommand[]
  clock: { now: number }
}

const fake = createFakeChromeStorage()
const gates: SecurityGate[] = []

function harness(): Harness {
  const views = createHeldViewStore()
  const sessions = createSessionGrantStore()
  const logs: { key: string; from: string }[] = []
  const replies: Sent[] = []
  const notices: Sent[] = []
  const executed: SyncBusCommand[] = []
  const clock = { now: Date.now() }
  let state = ""
  const gate = createSecurityGate({
    selfId: async () => "self-device",
    reply: async (to, command) => {
      replies.push({ to, command })
    },
    notify: async (to, command) => {
      notices.push({ to, command })
    },
    execute: async (admitted: AdmittedCommand) => {
      const command = takeAdmittedCommand(admitted)
      assert.ok(command !== null, "held execution receives a BMXt-gate admitted command")
      executed.push(command)
    },
    onView: (holds) => views.publish(holds),
    onSessions: (grants, watch) => sessions.publish(grants, watch),
    onLog: (entry) => {
      logs.push(entry as { key: string; from: string })
    },
    state: {
      get: () => state,
      set: (next) => {
        state = next
      }
    },
    now: () => clock.now
  })
  gates.push(gate)
  return { gate, views, sessions, logs, replies, notices, executed, clock }
}

async function sealRoster(browser: string, familyId = "fam"): Promise<void> {
  await sealAndStoreRoster({
    version: 1,
    familyId,
    members: [
      {
        deviceId: PEER,
        displayName: "desk",
        browser,
        familyId,
        updatedAt: "2026-01-01T00:00:00.000Z",
        endpointHint: null
      }
    ],
    updatedAt: "2026-01-01T00:00:00.000Z"
  })
}

function openTabs(id: string, extra: Record<string, unknown> = {}): SyncBusCommand {
  return {
    type: "open_tabs",
    id,
    from: PEER,
    urls: ["https://example.com/"],
    groupTitle: null,
    windowId: null,
    ...extra
  } as SyncBusCommand
}

function detailOf(sent: Sent | undefined): unknown {
  const command = sent?.command
  return command !== undefined && "detail" in command ? command.detail : null
}

describe("security gate host (todo §38.H)", () => {
  before(async () => {
    await ensureBmxtCoreForTests()
    fake.install()
  })

  after(() => {
    fake.restore()
  })

  beforeEach(async () => {
    fake.clear()
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await openApprovalSession(PASSWORD, 15), { ok: true })
  })

  afterEach(() => {
    for (const gate of gates.splice(0)) {
      gate.dispose()
    }
  })

  it("runs non-requests immediately and as a single-use admission (todo §38.B)", async () => {
    const h = harness()
    const ping: SyncBusCommand = { type: "ping", id: "p1", from: PEER, at: 1 }
    const decision = await h.gate.admit(ping)
    assert.equal(decision.kind, "run")
    if (decision.kind !== "run") {
      return
    }
    assert.deepEqual(takeAdmittedCommand(decision.admitted), ping)
    assert.equal(takeAdmittedCommand(decision.admitted), null, "an admission is single-use")
    const forged = { ...ping } as unknown as AdmittedCommand
    assert.equal(takeAdmittedCommand(forged), null, "a cast object is not an admission")
    assert.equal(h.replies.length, 0)
  })

  it("denies dom_list without a grant and tells the sender why", async () => {
    const h = harness()
    const dom = {
      type: "dom_list",
      id: "d1",
      from: PEER,
      tabId: 1,
      scope: "page",
      flavor: "plain",
      showTag: false,
      pattern: "secret text"
    } as unknown as SyncBusCommand
    assert.equal((await h.gate.admit(dom)).kind, "handled")
    assert.equal(h.replies[0]?.command.type, "dom_list_result")
    assert.equal(detailOf(h.replies[0]), "peer_grant_denied:dom")
  })

  it("holds a mutation, then runs exactly the held command on approve", async () => {
    const h = harness()
    const original = openTabs("o1", { reason: "Open docs" })
    assert.equal((await h.gate.admit(original)).kind, "handled")
    const view = h.views.list()[0]
    assert.ok(view)
    assert.equal(view.senderKind, "unknown", "no sealed roster → unknown sender")
    assert.equal(view.offersWindowGrant, false)
    assert.equal(view.reason, "Open docs")
    assert.ok(view.summary.fields.some((f) => f.path === "urls[0]" && f.value === '"https://example.com/"'))
    assert.ok(!view.summary.fields.some((f) => f.path === "reason" || f.path === "id"))
    assert.equal(h.notices[0]?.command.type, "hold_notice")
    assert.ok([...h.notices, ...h.replies].every((sent) => sent.to === PEER))

    // EN: Mutating the caller's object after the hold must not change what runs.
    ;(original as { urls: string[] }).urls.push("https://evil.example/")

    assert.equal(await h.gate.approve(view.holdId, "hour1", view.confirmCode), true)
    assert.equal(h.executed.length, 1)
    assert.deepEqual((h.executed[0] as { urls: string[] }).urls, ["https://example.com/"])
    assert.deepEqual(await loadWindowGrants(), {}, "an unknown sender never receives a window grant")
    assert.equal(h.views.list().length, 0)
    assert.equal(await h.gate.approve(view.holdId, null, view.confirmCode), false, "second click is a no-op")
    assert.equal(h.executed.length, 1)
  })

  it("carries out prompt session grants and their activity log (todo §49)", async () => {
    const h = harness()
    const grant = async (id: string): Promise<void> => {
      assert.equal((await h.gate.admit(openTabs(id))).kind, "handled")
      const view = h.views.list()[0]
      assert.ok(view)
      assert.equal(view.offersPromptSession, true)
      assert.equal(h.sessions.get().watch, false)
      assert.equal(await h.gate.approve(view.holdId, "prompt_session", view.confirmCode), true)
      assert.equal(h.sessions.get().watch, true)
      assert.deepEqual(h.sessions.get().grants.map((g) => g.deviceId), [PEER])
    }
    await grant("s1")
    await h.gate.vaultChanged()
    assert.equal((await h.gate.admit(openTabs("s2"))).kind, "run")
    await h.gate.recordReply(PEER, {
      type: "open_tabs_result",
      id: "r1",
      replyTo: "s2",
      from: "self-device",
      ok: true,
      detail: null,
      openedUrls: []
    } as SyncBusCommand)
    await h.gate.peerGone(PEER)
    assert.equal(h.sessions.get().watch, false)
    assert.deepEqual(
      h.logs.map((l) => l.key.replace("security.activity.", "")),
      ["held", "sessionStarted", "approved", "autoPassed", "resultOk", "sessionDisconnected"]
    )
    assert.ok(h.logs.every((l) => l.from === PEER))

    await grant("s3")
    await h.gate.revokeSession(PEER)
    assert.equal(h.sessions.get().watch, false)
    await grant("s4")
    await closeApprovalSession()
    await h.gate.vaultChanged()
    assert.equal(h.sessions.get().watch, true, "approval is needed only to grant")
    await lockVault()
    await h.gate.vaultChanged()
    assert.equal(h.sessions.get().watch, false)
  })

  it("refuses an approval whose confirmation code does not match (todo §38.L)", async () => {
    const h = harness()
    await h.gate.admit(openTabs("c1"))
    const view = h.views.list()[0]
    assert.ok(view)
    assert.match(view.confirmCode, /^[A-Z0-9]{4}$/)
    assert.ok(
      [...h.notices, ...h.replies].every((sent) => !JSON.stringify(sent.command).includes(view.confirmCode)),
      "the code never leaves this browser"
    )
    assert.equal(await h.gate.approve(view.holdId, null, ""), false)
    const wrong = view.confirmCode === "AAAA" ? "CCCC" : "AAAA"
    assert.equal(await h.gate.approve(view.holdId, null, wrong), false)
    assert.equal(h.executed.length, 0)
    assert.equal(h.views.list().length, 1, "a wrong code keeps the request pending")
    assert.equal(await h.gate.approve(view.holdId, null, view.confirmCode.toLowerCase()), true)
    assert.equal(h.executed.length, 1)
  })

  it("offers a window grant only to a browser named in the sealed roster (todo §38.F)", async () => {
    await sealRoster("chrome")
    const h = harness()
    await h.gate.admit(openTabs("o2"))
    const view = h.views.list()[0]
    assert.ok(view)
    assert.equal(view.senderKind, "browser")
    assert.equal(view.offersWindowGrant, true)
    assert.equal(view.senderLabel.startsWith("desk"), true)
    assert.equal(await h.gate.approve(view.holdId, "min15", view.confirmCode), true)
    const grants = await loadWindowGrants()
    assert.equal(grants[PEER]?.expiresAtMs, h.clock.now + 15 * 60 * 1000)
    assert.ok(fake.session.has(SECURITY_WINDOW_GRANTS_KEY))
  })

  it("keeps a sealed browser kind when a mesh announce merges `unknown` (todo §38.K)", async () => {
    const familyId = (await loadTrustedUnlockedState())?.familyId ?? "fam"
    await sealRoster("chrome", familyId)
    const status = await upsertRosterMemberOp(
      { deviceId: "self-device", displayName: "self", browser: "firefox" },
      {
        deviceId: PEER,
        displayName: "desk",
        browser: "unknown",
        familyId,
        updatedAt: "",
        endpointHint: null
      }
    )
    assert.equal(status, "done")
    const stored = fake.local.get(SYNC_ROSTER_STORAGE_KEY) as { members: { deviceId: string }[] }
    assert.deepEqual(
      stored.members.map((m) => m.deviceId),
      [PEER, "self-device"]
    )
    const h = harness()
    await h.gate.admit(openTabs("o2b"))
    assert.equal(h.views.list()[0]?.senderKind, "browser")
    assert.equal(h.views.list()[0]?.offersWindowGrant, true)
  })

  it("a peer_announce kind and name make the sender a named browser (todo §38.K)", async () => {
    const noFamily = await upsertRosterMemberOp(
      { deviceId: "self-device", displayName: "self", browser: "firefox" },
      { deviceId: PEER, browser: "chrome", displayName: "Living room" }
    )
    assert.equal(noFamily, "invalid", "nothing is recorded without a Family in the vault")
    assert.equal((await ensureFamilyInVault()).ok, true)
    const status = await upsertRosterMemberOp(
      { deviceId: "self-device", displayName: "self", browser: "firefox" },
      { deviceId: PEER, browser: "chrome", displayName: "Living room" }
    )
    assert.equal(status, "done")
    const h = harness()
    await h.gate.admit(openTabs("o2c"))
    const view = h.views.list()[0]
    assert.equal(view?.senderKind, "browser")
    assert.equal(view?.offersWindowGrant, true)
    assert.equal(view?.senderLabel.startsWith("Living room"), true)
  })

  it("treats a tampered roster as unknown senders", async () => {
    await sealRoster("chrome")
    const stored = fake.local.get(SYNC_ROSTER_STORAGE_KEY) as { members: { browser: string }[] }
    const tampered = structuredClone(stored)
    tampered.members.push({ ...tampered.members[0], deviceId: "intruder" } as { browser: string })
    fake.local.set(SYNC_ROSTER_STORAGE_KEY, tampered)
    const h = harness()
    await h.gate.admit(openTabs("o3"))
    assert.equal(h.views.list()[0]?.senderKind, "unknown")
  })

  it("deny replies hold_denied and never executes", async () => {
    const h = harness()
    await h.gate.admit(openTabs("o4"))
    const view = h.views.list()[0]
    assert.ok(view)
    assert.equal(await h.gate.deny(view.holdId), true)
    assert.equal(h.executed.length, 0)
    assert.equal(h.replies.at(-1)?.command.type, "open_tabs_result")
    assert.equal(detailOf(h.replies.at(-1)), "hold_denied")
  })

  it("a click after the TTL does not run the command", async () => {
    const h = harness()
    await h.gate.admit(openTabs("o5"))
    const view = h.views.list()[0]
    assert.ok(view)
    h.clock.now += SECURITY_HOLD_TTL_MS
    assert.equal(await h.gate.approve(view.holdId, null, view.confirmCode), false)
    assert.equal(h.executed.length, 0)
    assert.equal(detailOf(h.replies.at(-1)), "hold_expired")
  })

  it("rejects an invalid reason and holds beyond the per-sender cap", async () => {
    const h = harness()
    await h.gate.admit(openTabs("r1", { reason: "line1\nline2" }))
    assert.equal(h.views.list().length, 0)
    assert.equal(detailOf(h.replies.at(-1)), "security_invalid_reason")
    for (let i = 0; i < 6; i += 1) {
      await h.gate.admit(openTabs(`c${String(i)}`))
    }
    assert.equal(h.views.list().length, 5)
    assert.equal(detailOf(h.replies.at(-1)), "hold_rejected")
  })

  it("refuses approve without an approval session and keeps the hold (todo §38.A)", async () => {
    const h = harness()
    await h.gate.admit(openTabs("o6"))
    const view = h.views.list()[0]
    assert.ok(view)
    await closeApprovalSession()
    assert.equal(await h.gate.approve(view.holdId, null, view.confirmCode), false)
    assert.equal(h.executed.length, 0)
    assert.equal(h.views.list().length, 1, "the hold stays for a later approval")
    assert.equal(await h.gate.deny(view.holdId), true, "refusing never needs approval")
    const log = await loadAuditLog()
    assert.equal(log.status, "ok")
    if (log.status !== "ok") {
      return
    }
    assert.deepEqual(
      log.records.map((r) => [r.kind, r.verdict, r.reason]),
      [
        ["open_tabs", "hold", null],
        ["open_tabs", "blocked", "approval_required"],
        ["open_tabs", "refuse", null]
      ]
    )
  })

  it("audits with tokens only and writes nothing while locked (todo §38.C)", async () => {
    const h = harness()
    await h.gate.admit({ type: "ping", id: "p3", from: PEER, at: 1 })
    await h.gate.admit(openTabs("o7", { reason: "Open docs" }))
    const view = h.views.list()[0]
    assert.ok(view)
    await h.gate.approve(view.holdId, null, view.confirmCode)
    const log = await loadAuditLog()
    assert.equal(log.status, "ok")
    if (log.status !== "ok") {
      return
    }
    assert.deepEqual(
      log.records.map((r) => [r.kind, r.verdict]),
      [
        ["open_tabs", "hold"],
        ["open_tabs", "approve"]
      ]
    )
    const text = JSON.stringify([...fake.local.entries()])
    assert.ok(!text.includes("example.com") && !text.includes("Open docs"))

    await lockVault()
    await h.gate.admit(openTabs("o8"))
    assert.deepEqual(await loadAuditLog(), { status: "locked" })
  })
})
