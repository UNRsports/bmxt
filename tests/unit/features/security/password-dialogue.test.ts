/**
 * EN: `password` dialogues (todo §37 / §38.K-3) over an in-memory chrome.storage and the product
 *     WASM. The steps and messages are Rust (`bmxt_vault::password_dialogue`, unit tests there);
 *     these tests check that the host executes the product's effects: vault writes land in
 *     storage, secrets are held only between steps and never stored, lines are rendered.
 * JA: `password` の対話（todo §37 / §38.K-3）。メモリ上の chrome.storage と製品 WASM で検証する。
 *     手順と文言は Rust（単体テストはそちら）。ここではホストが製品の効果を正しく実行すること
 *     （金庫の書き込み · 秘密は手順の間だけ保持し保存しない · 行の描画）を確かめる。
 */

import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmPasswordDialogueAccepts } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import {
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY
} from "../../../../shared/lib/features/extension-storage/keys.ts"
import type { DialogueFlow, DialogueTurn } from "../../../../shared/lib/features/prompt-dialogue/dialogue-types.ts"
import {
  createPasswordDialogue,
  type PasswordDialogueHost
} from "../../../../shared/lib/features/security/password-dialogue/password-dialogue.ts"
import {
  createVault,
  ensureFamilyInVault,
  issueInviteCode,
  lockVault,
  openApprovalSession,
  stagePendingJoin,
  unlockVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { runPasswordDialogueStep, type JoinedPeer } from "../../../../shared/lib/features/security/vault/vault-io.ts"
import { loadVaultStatus } from "../../../../shared/lib/features/security/vault/vault-store.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

const GOOD = "correct horse battery"
const NEXT = "new password 123456"

const fake = createFakeChromeStorage()
const local = fake.local
const session = fake.session

function text(key: string, params: Record<string, string>): string {
  return Object.keys(params).length === 0 ? key : `${key} ${JSON.stringify(params)}`
}

type Harness = { host: PasswordDialogueHost; joined: JoinedPeer[]; stepped: string[] }

function harness(offsetMs = 0): Harness {
  const joined: JoinedPeer[] = []
  const stepped: string[] = []
  const host: PasswordDialogueHost = {
    text,
    step: async (stateJson, eventJson, secrets) => {
      const raw = await runPasswordDialogueStep(
        stateJson,
        eventJson,
        secrets,
        {
          onJoinedPeer: async (peer) => {
            joined.push(peer)
          }
        },
        Date.now() + offsetMs
      )
      stepped.push(raw)
      return raw
    }
  }
  return { host, joined, stepped }
}

function dialogue(op: string, minutes = "", h: Harness = harness()): DialogueFlow {
  return createPasswordDialogue(op, minutes, h.host)
}

function secretAsk(turn: DialogueTurn): string {
  assert.ok(turn.ask !== null, "expected a question")
  assert.equal(turn.ask.kind, "secret")
  return turn.ask.label
}

const answer = (value: string) => ({ kind: "answer" as const, value })

function storedText(): string {
  return JSON.stringify([...local.entries(), ...session.entries()])
}

describe("password dialogue over the product WASM", () => {
  before(async () => {
    await ensureBmxtCoreForTests()
    fake.install()
  })

  after(() => {
    fake.restore()
  })

  beforeEach(() => {
    fake.clear()
  })

  it("accepts only the ops and minutes Rust knows", () => {
    assert.equal(wasmPasswordDialogueAccepts("unlock", ""), true)
    assert.equal(wasmPasswordDialogueAccepts("session", "15"), true)
    assert.equal(wasmPasswordDialogueAccepts("session", "30"), false)
    assert.equal(wasmPasswordDialogueAccepts("sudo", ""), false)
  })

  it("sets a password with two matching entries and never stores or echoes it", async () => {
    const h = harness()
    const flow = dialogue("set", "", h)
    assert.equal(secretAsk(await flow.start()), "security.password.ask.newPassword")
    assert.equal(secretAsk(await flow.reply(answer(GOOD))), "security.password.ask.repeat")
    const mismatch = await flow.reply(answer("other words here"))
    assert.ok(mismatch.lines.includes("security.password.mismatch"))
    assert.equal(secretAsk(mismatch), "security.password.ask.newPassword")
    await flow.reply(answer(GOOD))
    const done = await flow.reply(answer(GOOD))
    assert.equal(done.ask, null)
    assert.equal(done.ok, true)
    assert.ok(done.lines.includes("security.password.set.done"))
    assert.equal((await loadVaultStatus()).kind, "unlocked")
    assert.ok(!storedText().includes(GOOD), "the password is not stored")
    for (const raw of h.stepped) {
      assert.ok(!raw.includes(GOOD), "the password never comes back from Rust")
    }
  })

  it("re-asks after a too-short password", async () => {
    const flow = dialogue("set")
    await flow.start()
    await flow.reply(answer("short"))
    const turn = await flow.reply(answer("short"))
    assert.ok(turn.lines.includes("security.vault.password.password_too_short"))
    assert.equal(secretAsk(turn), "security.password.ask.newPassword")
    assert.equal(local.has(SECURITY_VAULT_KEY), false)
  })

  it("refuses set when a password exists", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    const turn = await dialogue("set").start()
    assert.equal(turn.ask, null)
    assert.equal(turn.ok, false)
    assert.ok(turn.lines.includes("security.vault.error.vault_exists"))
  })

  it("stops unlock after three wrong passwords", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    await lockVault()
    const flow = dialogue("unlock")
    secretAsk(await flow.start())
    assert.ok((await flow.reply(answer("wrong-password-1"))).ask !== null)
    assert.ok((await flow.reply(answer("wrong-password-2"))).ask !== null)
    const turn = await flow.reply(answer("wrong-password-3"))
    assert.equal(turn.ask, null)
    assert.ok(turn.lines.includes("security.password.tooManyAttempts"))
    assert.equal(session.has(SECURITY_UNLOCKED_KEY), false)
  })

  it("unlocks with the right password", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    await lockVault()
    const flow = dialogue("unlock")
    await flow.start()
    const turn = await flow.reply(answer(GOOD))
    assert.ok(turn.lines.includes("security.password.unlock.done"))
    assert.equal((await loadVaultStatus()).kind, "unlocked")
  })

  it("changes the password and returns to the current one when it is wrong", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    const flow = dialogue("change")
    assert.equal(secretAsk(await flow.start()), "security.password.ask.current")
    await flow.reply(answer("not the password"))
    await flow.reply(answer(NEXT))
    const wrong = await flow.reply(answer(NEXT))
    assert.equal(secretAsk(wrong), "security.password.ask.current")
    await flow.reply(answer(GOOD))
    await flow.reply(answer(NEXT))
    const done = await flow.reply(answer(NEXT))
    assert.ok(done.lines.includes("security.password.change.done"))
    await lockVault()
    assert.equal((await unlockVault(GOOD)).ok, false)
    assert.deepEqual(await unlockVault(NEXT), { ok: true })
  })

  it("opens a 15-minute approval session", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    await lockVault()
    const flow = dialogue("session", "15")
    await flow.start()
    const done = await flow.reply(answer(GOOD))
    assert.ok(done.lines.includes('security.password.session.done {"minutes":"15"}'), done.lines.join("\n"))
    const status = await loadVaultStatus()
    assert.equal(status.kind, "unlocked")
  })

  it("refuses join without a staged invite", async () => {
    const turn = await dialogue("join").start()
    assert.equal(turn.ask, null)
    assert.ok(turn.lines.includes("security.vault.error.no_pending"))
  })

  it("joins with the shared password and records the inviting device", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const issued = await issueInviteCode({ deviceId: "ZGV2aWNlLWFhYS1ieXRlcyE", displayName: "desk" })
    assert.equal(issued.ok, true)
    if (issued.ok === false) {
      return
    }
    fake.clear()
    assert.deepEqual(await stagePendingJoin(issued.code), { ok: true })
    const h = harness()
    const flow = dialogue("join", "", h)
    assert.equal(secretAsk(await flow.start()), "security.password.ask.invitePassword")
    const done = await flow.reply(answer(GOOD))
    const line = done.lines.find((l) => l.startsWith("security.password.join.done")) ?? ""
    assert.ok(line.includes('"name":"desk"'), line)
    assert.deepEqual(
      h.joined.map((p) => p.fromDisplayName),
      ["desk"]
    )
    assert.equal((await loadVaultStatus()).kind, "unlocked")
  })

  it("does not reset unless the confirmation word is typed", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    const flow = dialogue("reset")
    const first = await flow.start()
    assert.ok(first.ask !== null && first.ask.kind === "text")
    assert.ok(first.lines.some((l) => l.startsWith("  - security.password.reset.target.")))
    const declined = await flow.reply(answer("yes"))
    assert.equal(declined.ask, null)
    assert.ok(declined.lines.includes("security.password.reset.declined"))
    assert.ok(local.has(SECURITY_VAULT_KEY))
  })

  it("resets and then sets a new password", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    await lockVault()
    const flow = dialogue("reset")
    await flow.start()
    const afterReset = await flow.reply(answer(" reset "))
    assert.equal((await loadVaultStatus()).kind, "none")
    assert.equal(secretAsk(afterReset), "security.password.ask.newPassword")
    await flow.reply(answer(NEXT))
    const done = await flow.reply(answer(NEXT))
    assert.ok(done.lines.includes("security.password.reset.after"))
    assert.equal((await loadVaultStatus()).kind, "unlocked")
  })

  it("purges only legacy data after the confirmation word", async () => {
    local.set(SYNC_FAMILY_MEMBERSHIP_KEY, { familyId: "QUFBQUFBQUFBQUFBQUFBQQ" })
    const flow = dialogue("purge_legacy")
    await flow.start()
    const done = await flow.reply(answer("discard"))
    assert.ok(done.lines.includes("security.legacy.done"))
    assert.equal(local.has(SYNC_FAMILY_MEMBERSHIP_KEY), false)

    assert.deepEqual(await createVault(GOOD), { ok: true })
    const turn = await dialogue("purge_legacy").start()
    assert.ok(turn.lines.includes("security.password.purge.notNeeded"))
    assert.ok(local.has(SECURITY_VAULT_KEY))
  })

  it("cancels without touching the vault", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    await lockVault()
    const flow = dialogue("unlock")
    await flow.start()
    const turn = await flow.reply({ kind: "cancel" })
    assert.equal(turn.ask, null)
    assert.equal(turn.ok, false)
    assert.ok(turn.lines.includes("security.password.cancelled"))
    assert.equal(session.has(SECURITY_UNLOCKED_KEY), false)
    flow.dispose()
  })

  it("reports status with the approval session time left and a nested state line", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    assert.deepEqual(await openApprovalSession(GOOD, 5), { ok: true })
    const turn = await dialogue("status", "", harness(175_000)).start()
    assert.equal(turn.ask, null)
    assert.ok(
      turn.lines.some((l) => /"minutes":"2","seconds":"0[0-5]"/.test(l)),
      turn.lines.join("\n")
    )
    assert.ok(turn.lines[0]?.includes("security.password.state.unlocked"), turn.lines.join("\n"))
  })

  it("locks an unlocked vault", async () => {
    assert.deepEqual(await createVault(GOOD), { ok: true })
    const turn = await dialogue("lock").start()
    assert.ok(turn.lines.includes("security.password.lock.done"))
    assert.equal(session.has(SECURITY_UNLOCKED_KEY), false)
  })

  it("fails closed when the host step breaks", async () => {
    const flow = createPasswordDialogue("unlock", "", {
      text,
      step: async () => "not json"
    })
    const turn = await flow.start()
    assert.equal(turn.ok, false)
    assert.equal(turn.ask, null)
  })
})
