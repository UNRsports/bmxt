/**
 * EN: Extension vault flow (todo §36 V3/V4) over an in-memory chrome.storage and the product WASM:
 *     legacy detection + confirmed purge, create / unlock / lock, Family only while unlocked,
 *     invite v2 staging + join with the shared password, approval session.
 * JA: 拡張の金庫フロー（todo §36 V3/V4）。メモリ上の chrome.storage と製品 WASM で検証する。
 *     判断は Rust（todo §38.K-2）。ここでは製品 WASM の効果が正しく実行されることを確かめる。
 */

import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  SECURITY_PEER_GRANTS_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SECURITY_WINDOW_GRANTS_KEY,
  SYNC_DEVICE_IDENTITY_KEY,
  SYNC_FAMILY_MEMBERSHIP_KEY,
  SYNC_ROSTER_STORAGE_KEY,
  UI_SETTINGS_KEY
} from "../../../../shared/lib/features/extension-storage/keys.ts"
import { runPeerGrantOp } from "../../../../shared/lib/features/security/host/security-ops.ts"
import { loadPeerGrants } from "../../../../shared/lib/features/security/peer-grants/peer-grants-store.ts"
import {
  cancelPendingJoin,
  changeVaultPassword,
  closeApprovalSession,
  completePendingJoin,
  createVault,
  ensureFamilyInVault,
  isApprovalSessionActive,
  issueInviteCode,
  loadPendingJoin,
  lockVault,
  openApprovalSession,
  purgeLegacyData,
  resetSecurityData,
  stagePendingJoin,
  unlockVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { applyVaultEffects, type JoinedPeer } from "../../../../shared/lib/features/security/vault/vault-io.ts"
import {
  loadTrustedUnlockedState,
  loadVaultRecord,
  loadVaultStatus
} from "../../../../shared/lib/features/security/vault/vault-store.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

const PASSWORD = "correct horse battery"

const fake = createFakeChromeStorage()
const local = fake.local
const session = fake.session

function legacyMembership() {
  return {
    familyId: "QUFBQUFBQUFBQUFBQUFBQQ",
    seedB64: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA",
    createdAt: "2026-01-01T00:00:00.000Z",
    joinedAt: "2026-01-01T00:00:00.000Z"
  }
}

describe("extension vault flow (todo §36)", () => {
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

  it("detects legacy plain-text data and keeps everything until the purge is confirmed", async () => {
    local.set(SYNC_FAMILY_MEMBERSHIP_KEY, legacyMembership())
    local.set(SYNC_ROSTER_STORAGE_KEY, { familyId: "x", members: [] })
    local.set(SECURITY_PEER_GRANTS_KEY, { version: 1, grants: {} })
    local.set(SYNC_DEVICE_IDENTITY_KEY, { deviceId: "dev", displayName: "me" })
    local.set(UI_SETTINGS_KEY, { locale: "ja" })
    session.set(SECURITY_WINDOW_GRANTS_KEY, { dev: { expiresAtMs: null } })

    assert.equal((await loadVaultStatus()).kind, "legacy")
    const created = await createVault(PASSWORD)
    assert.deepEqual(created, { ok: false, error: "legacy_pending" })
    assert.ok(local.has(SYNC_FAMILY_MEMBERSHIP_KEY), "nothing removed before confirmation")
    assert.equal(await loadTrustedUnlockedState(), null, "no Family key while legacy data is pending")

    assert.equal(await purgeLegacyData(), true)
    assert.equal(local.has(SYNC_FAMILY_MEMBERSHIP_KEY), false)
    assert.equal(local.has(SYNC_ROSTER_STORAGE_KEY), false)
    assert.equal(local.has(SECURITY_PEER_GRANTS_KEY), false)
    assert.equal(session.has(SECURITY_WINDOW_GRANTS_KEY), false)
    assert.ok(local.has(SYNC_DEVICE_IDENTITY_KEY), "device identity kept")
    assert.ok(local.has(UI_SETTINGS_KEY), "UI settings kept")
    assert.equal((await loadVaultStatus()).kind, "none")
  })

  it("never purges a current-generation vault", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.equal(await purgeLegacyData(), false)
    assert.ok(local.has(SECURITY_VAULT_KEY))
  })

  it("treats an older-generation vault document as legacy", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    const record = local.get(SECURITY_VAULT_KEY) as { doc: Record<string, unknown> }
    local.set(SECURITY_VAULT_KEY, { ...record, doc: { ...record.doc, keyGen: 1 } })
    assert.equal((await loadVaultStatus()).kind, "legacy")
  })

  it("creates, locks and unlocks; the Family key exists only while unlocked", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const unlocked = await loadTrustedUnlockedState()
    assert.ok(unlocked !== null && unlocked.seedB64 !== null)
    const stored = JSON.stringify([...local.entries()])
    assert.ok(!stored.includes(unlocked.seedB64), "no plain-text seed in chrome.storage.local")

    await lockVault()
    assert.equal(session.has(SECURITY_UNLOCKED_KEY), false)
    assert.equal(await loadTrustedUnlockedState(), null)
    assert.equal((await loadVaultStatus()).kind, "locked")

    const wrong = await unlockVault("wrong password!!")
    assert.equal(wrong.ok, false)
    assert.deepEqual(await unlockVault(PASSWORD), { ok: true })
    const again = await loadTrustedUnlockedState()
    assert.equal(again?.seedB64, unlocked.seedB64)
  })

  it("ignores an unlocked state that does not belong to the stored vault", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const state = session.get(SECURITY_UNLOCKED_KEY) as Record<string, unknown>
    session.set(SECURITY_UNLOCKED_KEY, { ...state, familyId: "QkJCQkJCQkJCQkJCQkJCQg" })
    assert.equal(await loadTrustedUnlockedState(), null)
  })

  it("issues a bmxt-inv2. invite and joins another device with the shared password", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const issued = await issueInviteCode({ deviceId: "ZGV2aWNlLWFhYS1ieXRlcyE", displayName: "desk" })
    assert.equal(issued.ok, true)
    if (issued.ok === false) {
      return
    }
    assert.ok(issued.code.startsWith("bmxt-inv2."))
    const familyId = (await loadTrustedUnlockedState())?.familyId

    local.clear()
    session.clear()
    assert.deepEqual(await stagePendingJoin("bmxt1.eyJ2ZXJzaW9uIjoxfQ"), { ok: false, error: "legacy_invite" })
    assert.deepEqual(await stagePendingJoin(`sync -pair ${issued.code}`), { ok: true })
    assert.ok((await loadPendingJoin(Date.now())) !== null)

    const joinedPeers: JoinedPeer[] = []
    const record = {
      onJoinedPeer: async (peer: JoinedPeer) => {
        joinedPeers.push(peer)
      }
    }
    const wrong = await completePendingJoin("not the password", record)
    assert.equal(wrong.ok, false)
    assert.equal((await loadVaultStatus()).kind, "none", "a wrong password creates nothing")

    const joined = await completePendingJoin(PASSWORD, record)
    assert.equal(joined.ok, true)
    assert.equal(joinedPeers.length, 1)
    assert.equal(joinedPeers[0]?.fromDisplayName, "desk")
    assert.equal((await loadTrustedUnlockedState())?.familyId, familyId)
    assert.equal(await loadPendingJoin(Date.now()), null)
  })

  it("cancels a staged join", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const issued = await issueInviteCode({ deviceId: "ZGV2aWNlLWFhYS1ieXRlcyE", displayName: "desk" })
    assert.equal(issued.ok, true)
    if (issued.ok === false) {
      return
    }
    assert.deepEqual(await stagePendingJoin(issued.code), { ok: true })
    await cancelPendingJoin()
    assert.equal(await loadPendingJoin(Date.now()), null)
    const result = await completePendingJoin(PASSWORD, {})
    assert.deepEqual(result, { ok: false, error: "no_pending" })
  })

  it("opens the approval session only with the password and lets it expire", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    const now = Date.now()
    assert.equal(await isApprovalSessionActive(now), false)
    const wrong = await openApprovalSession("wrong password!!", 5)
    assert.equal(wrong.ok, false)
    assert.equal(await isApprovalSessionActive(now), false)
    assert.deepEqual(await openApprovalSession(PASSWORD, 5), { ok: true })
    assert.equal(await isApprovalSessionActive(Date.now()), true)
    assert.equal(await isApprovalSessionActive(Date.now() + 5 * 60 * 1000 + 1), false)
    await lockVault()
    assert.equal(await isApprovalSessionActive(Date.now()), false)
  })

  it("ends only the approval session when the prompt window closes (sudo ticket per terminal)", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    assert.deepEqual(await openApprovalSession(PASSWORD, 15), { ok: true })
    assert.equal(await isApprovalSessionActive(Date.now()), true)
    await closeApprovalSession()
    assert.equal(await isApprovalSessionActive(Date.now()), false)
    const unlocked = await loadTrustedUnlockedState()
    assert.ok(unlocked !== null && unlocked.seedB64 !== null, "the vault stays unlocked")
    assert.equal((await loadVaultStatus()).kind, "unlocked")
    await lockVault()
    await closeApprovalSession()
    assert.equal(session.has(SECURITY_UNLOCKED_KEY), false, "no unlocked state is created while locked")
  })

  it("BMXt-gate authorizes peer grants only with an open key and active approval (todo §38.A/G)", async () => {
    const PEER = "ZGV2aWNlLWFhYS1ieXRlcyE"
    assert.deepEqual(await runPeerGrantOp(PEER, "allow", "dom"), { status: "blocked", reason: "key_locked" })
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await runPeerGrantOp(PEER, "allow", "dom"), {
      status: "blocked",
      reason: "approval_required"
    })
    assert.deepEqual(await openApprovalSession(PASSWORD, 5), { ok: true })
    assert.deepEqual(await runPeerGrantOp(PEER, "allow", "dom"), { status: "done", dom: true, capture: false })
    assert.deepEqual(await loadPeerGrants(), { [PEER]: { dom: true, capture: false } })
    assert.deepEqual(await runPeerGrantOp(PEER, "sudo", "dom"), { status: "invalid" })
    await closeApprovalSession()
    assert.deepEqual(await runPeerGrantOp(PEER, "allow", "capture"), {
      status: "blocked",
      reason: "approval_required"
    })
    assert.deepEqual(await runPeerGrantOp(PEER, "deny", "dom"), { status: "done", dom: false, capture: false })
    await lockVault()
    assert.deepEqual(await runPeerGrantOp(PEER, "allow", "dom"), { status: "blocked", reason: "key_locked" })
    assert.deepEqual(await loadPeerGrants(), {}, "no grants are visible while locked")
  })

  it("keeps verified grants across a password change (Rust rekey)", async () => {
    const PEER = "ZGV2aWNlLWFhYS1ieXRlcyE"
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await openApprovalSession(PASSWORD, 5), { ok: true })
    assert.deepEqual(await runPeerGrantOp(PEER, "allow", "all"), { status: "done", dom: true, capture: true })
    const nextPassword = "another long passphrase"
    assert.deepEqual(await changeVaultPassword(PASSWORD, nextPassword), { ok: true })
    assert.deepEqual(await loadPeerGrants(), { [PEER]: { dom: true, capture: true } })
  })

  it("changes the password and keeps the Family", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    const before = await loadTrustedUnlockedState()
    const nextPassword = "another long passphrase"
    assert.deepEqual(await changeVaultPassword(PASSWORD, nextPassword), { ok: true })
    await lockVault()
    assert.equal((await unlockVault(PASSWORD)).ok, false)
    assert.deepEqual(await unlockVault(nextPassword), { ok: true })
    const afterChange = await loadTrustedUnlockedState()
    assert.equal(afterChange?.seedB64, before?.seedB64)
    assert.notEqual(afterChange?.keys.grants, before?.keys.grants)
    assert.equal((await loadVaultRecord())?.doc.keyGen, 2)
  })

  it("reset removes every security slot but keeps device, UI settings and history", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    assert.deepEqual(await ensureFamilyInVault(), { ok: true })
    local.set(SYNC_ROSTER_STORAGE_KEY, { familyId: "x", members: [] })
    local.set(SYNC_DEVICE_IDENTITY_KEY, { deviceId: "dev", displayName: "me" })
    local.set(UI_SETTINGS_KEY, { locale: "ja" })
    session.set(SECURITY_WINDOW_GRANTS_KEY, { dev: { expiresAtMs: null } })
    await resetSecurityData()
    assert.equal(local.has(SECURITY_VAULT_KEY), false)
    assert.equal(local.has(SYNC_ROSTER_STORAGE_KEY), false)
    assert.equal(session.has(SECURITY_UNLOCKED_KEY), false)
    assert.equal(session.has(SECURITY_WINDOW_GRANTS_KEY), false)
    assert.ok(local.has(SYNC_DEVICE_IDENTITY_KEY))
    assert.ok(local.has(UI_SETTINGS_KEY))
    assert.equal((await loadVaultStatus()).kind, "none")
  })

  it("refuses a vault effect that would give a BMXt-gate slot a value", async () => {
    await assert.rejects(
      applyVaultEffects([{ kind: "store", slot: "roster", value: { members: [] } }], {}),
      /BMXt-gate slot/
    )
    await assert.rejects(applyVaultEffects([{ kind: "sudo" }], {}), /unknown vault effect/)
    await assert.rejects(
      applyVaultEffects([{ kind: "store", slot: "setup_session", value: { x: 1 } }], {}),
      /remove-only/
    )
    assert.equal(local.has(SYNC_ROSTER_STORAGE_KEY), false)
  })
})
