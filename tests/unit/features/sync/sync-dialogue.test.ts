/**
 * EN: `sync -setup` / `sync -connect` dialogues (todo §37 / §38.K-4) over the product WASM step and
 *     an in-memory chrome.storage. Steps, code reading and messages are Rust
 *     (`bmxt_sync::dialogue`, unit tests there); these tests check that the host runs the calls
 *     Rust asks for, executes its effects, and renders its lines.
 * JA: `sync -setup` / `sync -connect` の対話（todo §37 / §38.K-4）。製品 WASM の手とメモリ上の
 *     chrome.storage で検証する。手順 · コードの読み取り · 文言は Rust（単体テストはそちら）。ここでは
 *     ホストが Rust の求める呼び出しを実行し、効果を実行し、行を描くことを確かめる。
 */

import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmSyncDialogueStep } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import { SYNC_FAMILY_MEMBERSHIP_KEY } from "../../../../shared/lib/features/extension-storage/keys.ts"
import {
  dialogueContinue,
  dialogueDone,
  dialogueFailed,
  type DialogueFlow,
  type DialogueTurn
} from "../../../../shared/lib/features/prompt-dialogue/dialogue-types.ts"
import type { PickedTextFile } from "../../../../shared/lib/features/prompt-dialogue/pick-text-file.ts"
import { createPasswordDialogue } from "../../../../shared/lib/features/security/password-dialogue/password-dialogue.ts"
import {
  createVault,
  ensureFamilyInVault,
  lockVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { readVaultStorage, runPasswordDialogueStep } from "../../../../shared/lib/features/security/vault/vault-io.ts"
import { loadVaultStatus } from "../../../../shared/lib/features/security/vault/vault-store.ts"
import {
  createSyncDialogue,
  type SyncDialogueMode,
  type SyncDialogueServices,
  type SyncDialogueText
} from "../../../../shared/lib/features/sync/dialogue/sync-dialogue.ts"
import { createFakeChromeStorage } from "../security/fake-chrome-storage.ts"

const GOOD = "correct horse battery"
const OFFER = "bmxt-rtc1.offer-code-0123456789"
const ANSWER = "bmxt-rtc1.answer-code-0123456789"
const INVITE = "bmxt-inv2.invite-code-0123456789"

const fake = createFakeChromeStorage()

type Log = {
  calls: string[]
  active: boolean[]
  cleared: number
  password: string[]
}

/** EN: A password sub-dialogue that asks once and succeeds for "pw" (for the join step). */
function fakePasswordFlow(op: string, log: Log): DialogueFlow {
  return {
    start: async () => dialogueContinue([`pw.${op}.lead`], { kind: "secret", label: `pw.${op}` }),
    reply: async (input) => {
      if (input.kind !== "answer") {
        return dialogueFailed(["pw.cancelled"])
      }
      log.password.push(`${op}:${input.value}`)
      return input.value === "pw" ? dialogueDone([`pw.${op}.done`]) : dialogueFailed(["pw.wrong"])
    },
    dispose: () => {}
  }
}

function render(key: string, params: Record<string, string>): string {
  return Object.keys(params).length === 0 ? key : `${key} ${JSON.stringify(params)}`
}

/** EN: The real `password` dialogue (product WASM) for set / unlock. */
function realPasswordFlow(op: string): DialogueFlow {
  return createPasswordDialogue(op, "", {
    text: render,
    step: (stateJson, eventJson, secrets) =>
      runPasswordDialogueStep(stateJson, eventJson, secrets, { onJoinedPeer: async () => {} })
  })
}

function fakeServices(
  options: {
    hasFamily?: boolean
    file?: PickedTextFile
    acceptSpent?: boolean
    connectRole?: "offer" | "answer"
  } = {}
) {
  const log: Log = { calls: [], active: [], cleared: 0, password: [] }
  let connectedResolve: ((ok: boolean) => void) | null = null
  const svc: SyncDialogueServices = {
    step: async (stateJson, eventJson) =>
      wasmSyncDialogueStep(stateJson, eventJson, JSON.stringify(await readVaultStorage())),
    hasFamily: async () => options.hasFamily === true,
    createInvite: async () => {
      log.calls.push("invite")
      return { ok: true, lines: ["sync.invite.lines"] }
    },
    stageInvite: async (code) => {
      log.calls.push(`stage:${code}`)
      return { ok: true, lines: [], pendingPassword: true }
    },
    createOffer: async () => {
      log.calls.push("offer")
      return { ok: true, lines: [] }
    },
    createAnswer: async (offer) => {
      log.calls.push(`answer:${offer}`)
      return { ok: true, lines: [], peerDeviceId: "peer-1" }
    },
    acceptAnswer: async (answer) => {
      log.calls.push(`accept:${answer}`)
      if (options.acceptSpent === true) {
        return { ok: false, lines: ["sync.accept.failed"], spent: true }
      }
      return { ok: true, lines: ["sync.accept.ok"], spent: false }
    },
    connect: async (deviceId) => {
      log.calls.push(`connect:${deviceId}`)
      return {
        ok: true,
        lines: ["sync.connect.lines"],
        alreadyConnected: false,
        session: {
          role: options.connectRole ?? "offer",
          peerDeviceId: deviceId,
          peerDisplayName: "Desk\u0000top"
        }
      }
    },
    waitConnected: (peer) => {
      log.calls.push(`wait:${peer}`)
      return new Promise<boolean>((resolve) => {
        connectedResolve = resolve
      })
    },
    clearPending: () => {
      log.cleared += 1
    },
    copyOutbound: async () => {
      log.calls.push("copy")
      return { ok: true, lines: ["copied"] }
    },
    saveOutboundFile: (kind) => {
      log.calls.push(`save:${kind}`)
      return { savedName: `bmxt-${kind}.json` }
    },
    pickTextFile: async () => {
      log.calls.push("pick")
      return options.file ?? { kind: "cancelled" }
    },
    passwordFlow: (op) => (op === "join" ? fakePasswordFlow(op, log) : realPasswordFlow(op)),
    setActive: (active) => {
      log.active.push(active)
    }
  }
  const connected = (ok: boolean): void => {
    assert.ok(connectedResolve !== null, "waitConnected was not called")
    connectedResolve(ok)
  }
  return { svc, log, connected }
}

const text: SyncDialogueText = (_ns, key, params) => render(key, params)

const answer = (value: string) => ({ kind: "answer" as const, value })

function flowFor(mode: SyncDialogueMode, svc: SyncDialogueServices): DialogueFlow {
  return createSyncDialogue(mode, svc, text)
}

function choiceKeys(turn: DialogueTurn): string[] {
  assert.ok(turn.ask !== null && turn.ask.kind === "text", "expected a text question")
  return turn.ask.choices.map((c) => c.key)
}

function rtcFile(role: "offer" | "answer", code: string): string {
  return JSON.stringify({ v: 1, kind: "bmxt-rtc-handshake", role, code })
}

async function unlockedVault(): Promise<void> {
  assert.deepEqual(await createVault(GOOD), { ok: true })
  assert.deepEqual(await ensureFamilyInVault(), { ok: true })
}

async function lockedVault(): Promise<void> {
  await unlockedVault()
  await lockVault()
}

describe("sync dialogue over the product WASM", () => {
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

  describe("setup", () => {
    it("offers continue only when a Family exists", async () => {
      await unlockedVault()
      const without = flowFor({ kind: "setup" }, fakeServices().svc)
      assert.deepEqual(choiceKeys(await without.start()), ["1", "2"])
      const withFamily = flowFor({ kind: "setup" }, fakeServices({ hasFamily: true }).svc)
      assert.deepEqual(choiceKeys(await withFamily.start()), ["1", "2", "3"])
    })

    it("refuses to start with legacy data", async () => {
      fake.local.set(SYNC_FAMILY_MEMBERSHIP_KEY, { familyId: "old" })
      const { svc, log } = fakeServices()
      const turn = await flowFor({ kind: "setup" }, svc).start()
      assert.equal(turn.ask, null)
      assert.equal(turn.ok, false)
      assert.deepEqual(turn.lines, ["security.vault.guidance.legacy"])
      assert.deepEqual(log.active, [true, false])
    })

    it("sets a password before creating a Family, then shows the invite", async () => {
      const { svc, log } = fakeServices()
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      const pw = await flow.reply(answer("1"))
      assert.ok(pw.ask !== null && pw.ask.kind === "secret")
      assert.ok(pw.lines.includes("cmd.sync.dialogue.passwordFirstSet"))
      await flow.reply(answer(GOOD))
      const invite = await flow.reply(answer(GOOD))
      assert.ok(invite.lines.includes("security.password.set.done"))
      assert.ok(invite.lines.includes("cmd.sync.dialogue.inviteReady"))
      assert.deepEqual(choiceKeys(invite), ["c", "s", "n"])
      assert.equal((await loadVaultStatus()).kind, "unlocked")
      assert.deepEqual(log.calls, ["invite"])
      const copied = await flow.reply(answer("c"))
      assert.deepEqual(copied.lines, ["copied"])
      const saved = await flow.reply(answer("s"))
      assert.deepEqual(saved.lines, ['cmd.sync.wizard.savedFile {"name":"bmxt-invite.json"}'])
      const role = await flow.reply(answer("n"))
      assert.deepEqual(choiceKeys(role), ["1", "2"])
      assert.deepEqual(log.calls, ["invite", "copy", "save:invite"])
    })

    it("accepts a choice typed as its label", async () => {
      const { svc } = fakeServices()
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      const turn = await flow.reply(answer("CMD.SYNC.WIZARD.CHOICEJOINFAMILY"))
      assert.ok(turn.lines.includes("cmd.sync.dialogue.pasteInvite"))
    })

    it("ends when the password sub-dialogue is cancelled", async () => {
      await lockedVault()
      const { svc } = fakeServices({ hasFamily: true })
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      const pw = await flow.reply(answer("3"))
      assert.ok(pw.lines.includes("cmd.sync.dialogue.passwordFirstUnlock"))
      const turn = await flow.reply({ kind: "cancel" })
      assert.equal(turn.ask, null)
      assert.equal(turn.ok, false)
      assert.equal(turn.lines.at(-1), "cmd.sync.setup.cancelled")
    })

    it("joins with a pasted invite and the invite password", async () => {
      const { svc, log } = fakeServices()
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      const ask = await flow.reply(answer("2"))
      assert.ok(ask.ask !== null && ask.ask.kind === "text" && ask.ask.echo === "code")
      const legacy = await flow.reply(answer("bmxt1.old"))
      assert.deepEqual(legacy.lines, ["security.vault.inviteLegacy"])
      const invalid = await flow.reply(answer("hello"))
      assert.deepEqual(invalid.lines, ["cmd.sync.wizard.invalidInvite"])
      const pw = await flow.reply(answer(`sync -pair ${INVITE}`))
      assert.ok(pw.ask !== null && pw.ask.kind === "secret")
      const role = await flow.reply(answer("pw"))
      assert.ok(role.lines.includes("cmd.sync.setup.familyReadyJoined"))
      assert.deepEqual(log.password, ["join:pw"])
      assert.deepEqual(log.calls, [`stage:${INVITE}`])
    })

    it("reads an invite ticket file chosen with o", async () => {
      const file = JSON.stringify({ v: 1, kind: "bmxt-family-invite", code: INVITE })
      const { svc, log } = fakeServices({ file: { kind: "text", text: file } })
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      await flow.reply(answer("2"))
      const pw = await flow.reply(answer("o"))
      assert.ok(pw.ask !== null && pw.ask.kind === "secret")
      assert.deepEqual(log.calls, ["pick", `stage:${INVITE}`])
    })

    it("keeps the question when the file chooser is cancelled or unavailable", async () => {
      for (const file of [{ kind: "cancelled" }, { kind: "unavailable" }] as const) {
        const { svc } = fakeServices({ file })
        const flow = flowFor({ kind: "setup" }, svc)
        await flow.start()
        await flow.reply(answer("2"))
        const turn = await flow.reply(answer("o"))
        assert.ok(turn.ask !== null)
        assert.deepEqual(turn.lines, [
          file.kind === "cancelled" ? "cmd.sync.dialogue.fileCancelled" : "cmd.sync.dialogue.fileUnavailable"
        ])
      }
    })

    it("offer side: creates the offer and finishes when the answer is accepted", async () => {
      await unlockedVault()
      const { svc, log } = fakeServices({ hasFamily: true })
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      await flow.reply(answer("3"))
      const offer = await flow.reply(answer("1"))
      assert.deepEqual(choiceKeys(offer), ["c", "s", "o"])
      const bad = await flow.reply(answer("not a code"))
      assert.deepEqual(bad.lines, ["cmd.sync.wizard.invalidRtcCode"])
      const done = await flow.reply(answer(ANSWER))
      assert.equal(done.ask, null)
      assert.equal(done.ok, true)
      assert.deepEqual(done.lines, ["sync.accept.ok", "cmd.sync.setup.done"])
      assert.deepEqual(log.calls, ["offer", `accept:${ANSWER}`])
      assert.equal(log.active.at(-1), false)
    })

    it("offer side: a spent answer ends with the retry hint", async () => {
      await unlockedVault()
      const { svc } = fakeServices({ hasFamily: true, acceptSpent: true })
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      await flow.reply(answer("3"))
      await flow.reply(answer("1"))
      const turn = await flow.reply(answer(ANSWER))
      assert.equal(turn.ok, false)
      assert.ok(turn.lines.includes("cmd.sync.setup.acceptRetryHint"))
    })

    it("answer side: a wrong-role file is refused, then the peer connection ends the dialogue", async () => {
      await unlockedVault()
      const { svc, log, connected } = fakeServices({
        hasFamily: true,
        file: { kind: "text", text: rtcFile("answer", OFFER) }
      })
      const flow = flowFor({ kind: "setup" }, svc)
      const pushed: DialogueTurn[] = []
      flow.setNotifier?.((turn) => {
        pushed.push(turn)
      })
      await flow.start()
      await flow.reply(answer("3"))
      await flow.reply(answer("2"))
      const wrong = await flow.reply(answer("o"))
      assert.deepEqual(wrong.lines, [
        'cmd.sync.wizard.wrongHandshakeFileRole {"actual":"answer","expected":"offer"}'
      ])
      const out = await flow.reply(answer(OFFER))
      assert.deepEqual(choiceKeys(out), ["c", "s", "n"])
      assert.deepEqual(log.calls.slice(-2), [`answer:${OFFER}`, "wait:peer-1"])
      connected(true)
      await new Promise((resolve) => setTimeout(resolve, 20))
      assert.equal(pushed.length, 1)
      assert.equal(pushed[0]?.ask, null)
      assert.deepEqual(pushed[0]?.lines, ["cmd.sync.setup.done"])
    })

    it("back leaves a handshake step and clears the outbound code", async () => {
      await unlockedVault()
      const { svc, log } = fakeServices({ hasFamily: true })
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      await flow.reply(answer("3"))
      await flow.reply(answer("1"))
      const before = log.cleared
      const role = await flow.reply({ kind: "back" })
      assert.deepEqual(choiceKeys(role), ["1", "2"])
      assert.ok(log.cleared > before)
      const family = await flow.reply({ kind: "back" })
      assert.deepEqual(choiceKeys(family), ["1", "2", "3"])
    })

    it("cancel ends the dialogue and marks it inactive", async () => {
      const { svc, log } = fakeServices()
      const flow = flowFor({ kind: "setup" }, svc)
      await flow.start()
      const turn = await flow.reply({ kind: "cancel" })
      assert.equal(turn.ask, null)
      assert.deepEqual(turn.lines, ["cmd.sync.setup.cancelled"])
      assert.equal(log.active.at(-1), false)
    })
  })

  describe("connect", () => {
    it("unlocks first, then shows the offer for the named peer", async () => {
      await lockedVault()
      const { svc, log } = fakeServices()
      const flow = flowFor({ kind: "connect", deviceId: "dev-9" }, svc)
      const pw = await flow.start()
      assert.ok(pw.ask !== null && pw.ask.kind === "secret")
      assert.ok(pw.lines.includes("cmd.sync.dialogue.passwordFirstUnlock"))
      const offer = await flow.reply(answer(GOOD))
      assert.ok(offer.lines.includes('cmd.sync.dialogue.offerReadyNamed {"name":"Desktop"}'))
      assert.ok(offer.ask !== null && offer.ask.kind === "text" && offer.ask.canGoBack === false)
      assert.deepEqual(log.calls, ["connect:dev-9"])
    })

    it("answer role asks for the offer and cannot go back to a role choice", async () => {
      await unlockedVault()
      const { svc } = fakeServices({ connectRole: "answer" })
      const flow = flowFor({ kind: "connect", deviceId: "dev-9" }, svc)
      const turn = await flow.start()
      assert.ok(turn.ask !== null && turn.ask.kind === "text")
      assert.equal(turn.ask.canGoBack, false)
      assert.deepEqual(choiceKeys(turn), ["o"])
    })

    it("refuses without a password vault", async () => {
      const { svc, log } = fakeServices()
      const turn = await flowFor({ kind: "connect", deviceId: "dev-9" }, svc).start()
      assert.equal(turn.ok, false)
      assert.deepEqual(turn.lines, ["security.vault.guidance.none"])
      assert.deepEqual(log.calls, [])
    })
  })
})
