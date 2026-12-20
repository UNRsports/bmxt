import { describe, it } from "node:test"
import assert from "node:assert/strict"
import {
  createPasswordDialogue,
  PASSWORD_MAX_ATTEMPTS,
  type PasswordServices,
  type PasswordText
} from "../../../../shared/lib/features/security/password-dialogue/password-dialogue.ts"
import type { DialogueTurn } from "../../../../shared/lib/features/prompt-dialogue/dialogue-types.ts"
import type { VaultStatus } from "../../../../shared/lib/features/security/vault/vault-types.ts"

const GOOD = "correct horse battery"

type Calls = {
  created: string[]
  unlocked: string[]
  changed: Array<[string, string]>
  sessions: Array<[string, number]>
  joined: string[]
  resets: number
  purges: number
  locks: number
}

function fakeServices(initial: VaultStatus, options: { pending?: boolean } = {}) {
  let status = initial
  const calls: Calls = {
    created: [],
    unlocked: [],
    changed: [],
    sessions: [],
    joined: [],
    resets: 0,
    purges: 0,
    locks: 0
  }
  const svc: PasswordServices = {
    loadStatus: async () => status,
    loadPendingJoin: async () => (options.pending === true ? { code: "bmxt-inv2.x", savedAtMs: 1 } : null),
    createVault: async (password) => {
      calls.created.push(password)
      if (password.length < 10) {
        return { ok: false, error: "password_too_short" }
      }
      status = { kind: "unlocked", familyId: null, approvalExpiresAtMs: null }
      return { ok: true }
    },
    unlockVault: async (password) => {
      calls.unlocked.push(password)
      return password === GOOD ? { ok: true } : { ok: false, error: "crypto" }
    },
    lockVault: async () => {
      calls.locks += 1
      status = { kind: "locked", familyId: null }
    },
    changeVaultPassword: async (current, next) => {
      calls.changed.push([current, next])
      return current === GOOD ? { ok: true } : { ok: false, error: "crypto" }
    },
    openApprovalSession: async (password, minutes) => {
      calls.sessions.push([password, minutes])
      return password === GOOD ? { ok: true } : { ok: false, error: "crypto" }
    },
    completePendingJoin: async (password) => {
      calls.joined.push(password)
      if (password !== GOOD) {
        return { ok: false, error: "crypto" }
      }
      return {
        ok: true,
        plain: { familyId: "fam12345", seedB64: "s", fromDeviceId: "d", fromDisplayName: "Lap\u0007top\n" }
      }
    },
    purgeLegacyData: async () => {
      calls.purges += 1
      return true
    },
    resetSecurityData: async () => {
      calls.resets += 1
      status = { kind: "none" }
    },
    nowMs: () => 1_000_000,
    legacyTargets: ["family", "roster"],
    legacyKept: ["device"],
    resetTargets: ["vault", "family"]
  }
  return { svc, calls }
}

const text: PasswordText = (key, params) =>
  params === undefined || Object.keys(params).length === 0 ? key : `${key} ${JSON.stringify(params)}`

function secretAsk(turn: DialogueTurn): string {
  assert.ok(turn.ask !== null, "expected a question")
  assert.equal(turn.ask.kind, "secret")
  return turn.ask.label
}

const answer = (value: string) => ({ kind: "answer" as const, value })

describe("password dialogue", () => {
  it("sets a password with two matching entries", async () => {
    const { svc, calls } = fakeServices({ kind: "none" })
    const flow = createPasswordDialogue("set", null, svc, text)
    assert.equal(secretAsk(await flow.start()), "security.password.ask.newPassword")
    assert.equal(secretAsk(await flow.reply(answer(GOOD))), "security.password.ask.repeat")
    const mismatch = await flow.reply(answer("other words here"))
    assert.ok(mismatch.lines.includes("security.password.mismatch"))
    assert.equal(secretAsk(mismatch), "security.password.ask.newPassword")
    await flow.reply(answer(GOOD))
    const done = await flow.reply(answer(GOOD))
    assert.equal(done.ask, null)
    assert.equal(done.ok, true)
    assert.deepEqual(calls.created, [GOOD])
    assert.ok(done.lines.includes("security.password.set.done"))
  })

  it("re-asks after a too-short password", async () => {
    const { svc, calls } = fakeServices({ kind: "none" })
    const flow = createPasswordDialogue("set", null, svc, text)
    await flow.start()
    await flow.reply(answer("short"))
    const turn = await flow.reply(answer("short"))
    assert.ok(turn.lines.includes("security.vault.password.password_too_short"))
    assert.equal(secretAsk(turn), "security.password.ask.newPassword")
    assert.deepEqual(calls.created, ["short"])
  })

  it("refuses set when a password exists", async () => {
    const { svc } = fakeServices({ kind: "locked", familyId: null })
    const turn = await createPasswordDialogue("set", null, svc, text).start()
    assert.equal(turn.ask, null)
    assert.equal(turn.ok, false)
    assert.ok(turn.lines.includes("security.vault.error.vault_exists"))
  })

  it("stops unlock after too many wrong passwords", async () => {
    const { svc, calls } = fakeServices({ kind: "locked", familyId: null })
    const flow = createPasswordDialogue("unlock", null, svc, text)
    secretAsk(await flow.start())
    let turn: DialogueTurn = await flow.reply(answer("wrong-1"))
    for (let i = 2; i <= PASSWORD_MAX_ATTEMPTS; i += 1) {
      assert.ok(turn.ask !== null)
      turn = await flow.reply(answer(`wrong-${i}`))
    }
    assert.equal(turn.ask, null)
    assert.ok(turn.lines.includes("security.password.tooManyAttempts"))
    assert.equal(calls.unlocked.length, PASSWORD_MAX_ATTEMPTS)
  })

  it("unlocks with the right password", async () => {
    const { svc } = fakeServices({ kind: "locked", familyId: "fam12345" })
    const flow = createPasswordDialogue("unlock", null, svc, text)
    await flow.start()
    const turn = await flow.reply(answer(GOOD))
    assert.ok(turn.lines.includes("security.password.unlock.done"))
  })

  it("changes the password and returns to the current one when it is wrong", async () => {
    const { svc, calls } = fakeServices({ kind: "unlocked", familyId: null, approvalExpiresAtMs: null })
    const flow = createPasswordDialogue("change", null, svc, text)
    assert.equal(secretAsk(await flow.start()), "security.password.ask.current")
    await flow.reply(answer("not the password"))
    await flow.reply(answer("new password 123"))
    const wrong = await flow.reply(answer("new password 123"))
    assert.equal(secretAsk(wrong), "security.password.ask.current")
    await flow.reply(answer(GOOD))
    await flow.reply(answer("new password 123"))
    const done = await flow.reply(answer("new password 123"))
    assert.ok(done.lines.includes("security.password.change.done"))
    assert.deepEqual(calls.changed.at(-1), [GOOD, "new password 123"])
  })

  it("opens a 15-minute approval session", async () => {
    const { svc, calls } = fakeServices({ kind: "locked", familyId: null })
    const flow = createPasswordDialogue("session", 15, svc, text)
    await flow.start()
    const done = await flow.reply(answer(GOOD))
    assert.deepEqual(calls.sessions, [[GOOD, 15]])
    assert.ok(done.lines.some((line) => line.startsWith("security.password.session.done")))
  })

  it("refuses join without a staged invite", async () => {
    const { svc } = fakeServices({ kind: "none" })
    const turn = await createPasswordDialogue("join", null, svc, text).start()
    assert.equal(turn.ask, null)
    assert.ok(turn.lines.includes("security.vault.error.no_pending"))
  })

  it("joins and sanitises the inviter name", async () => {
    const { svc } = fakeServices({ kind: "none" }, { pending: true })
    const flow = createPasswordDialogue("join", null, svc, text)
    assert.equal(secretAsk(await flow.start()), "security.password.ask.invitePassword")
    const done = await flow.reply(answer(GOOD))
    const line = done.lines.find((l) => l.startsWith("security.password.join.done")) ?? ""
    assert.ok(line.includes('"name":"Laptop"'), line)
  })

  it("does not reset unless the confirmation word is typed", async () => {
    const { svc, calls } = fakeServices({ kind: "locked", familyId: "fam12345" })
    const flow = createPasswordDialogue("reset", null, svc, text)
    const first = await flow.start()
    assert.ok(first.ask !== null && first.ask.kind === "text")
    const declined = await flow.reply(answer("yes"))
    assert.equal(declined.ask, null)
    assert.ok(declined.lines.includes("security.password.reset.declined"))
    assert.equal(calls.resets, 0)
  })

  it("resets and then sets a new password", async () => {
    const { svc, calls } = fakeServices({ kind: "locked", familyId: "fam12345" })
    const flow = createPasswordDialogue("reset", null, svc, text)
    await flow.start()
    const afterReset = await flow.reply(answer(" reset "))
    assert.equal(calls.resets, 1)
    assert.equal(secretAsk(afterReset), "security.password.ask.newPassword")
    await flow.reply(answer(GOOD))
    const done = await flow.reply(answer(GOOD))
    assert.deepEqual(calls.created, [GOOD])
    assert.ok(done.lines.includes("security.password.reset.after"))
  })

  it("purges only legacy data after the confirmation word", async () => {
    const legacy = fakeServices({ kind: "legacy" })
    const flow = createPasswordDialogue("purge_legacy", null, legacy.svc, text)
    await flow.start()
    const done = await flow.reply(answer("discard"))
    assert.equal(legacy.calls.purges, 1)
    assert.ok(done.lines.includes("security.legacy.done"))

    const current = fakeServices({ kind: "none" })
    const turn = await createPasswordDialogue("purge_legacy", null, current.svc, text).start()
    assert.ok(turn.lines.includes("security.password.purge.notNeeded"))
    assert.equal(current.calls.purges, 0)
  })

  it("cancels without calling the vault", async () => {
    const { svc, calls } = fakeServices({ kind: "locked", familyId: null })
    const flow = createPasswordDialogue("unlock", null, svc, text)
    await flow.start()
    const turn = await flow.reply({ kind: "cancel" })
    assert.equal(turn.ask, null)
    assert.equal(turn.ok, false)
    assert.deepEqual(calls.unlocked, [])
    flow.dispose()
  })

  it("reports status with the approval session time left", async () => {
    const { svc } = fakeServices({ kind: "unlocked", familyId: "fam12345", approvalExpiresAtMs: 1_000_000 + 125_000 })
    const turn = await createPasswordDialogue("status", null, svc, text).start()
    assert.equal(turn.ask, null)
    assert.ok(turn.lines.some((l) => l.includes('"minutes":"2","seconds":"05"')), turn.lines.join("\n"))
  })

  it("locks an unlocked vault", async () => {
    const { svc, calls } = fakeServices({ kind: "unlocked", familyId: null, approvalExpiresAtMs: null })
    const turn = await createPasswordDialogue("lock", null, svc, text).start()
    assert.equal(calls.locks, 1)
    assert.ok(turn.lines.includes("security.password.lock.done"))
  })
})
