/**
 * EN: todo §36 V6 / §38.G — persistent / time-limited grants carry a MAC under the vault grants
 *     key, checked by Rust: tampering or a locked vault means no grants (plus a notice for
 *     tampering), and a password change re-MACs. Exercised through the TS host and product WASM.
 * JA: todo §36 V6 / §38.G — 永続許可 · 期限付き許可に金庫の grants 鍵で MAC を付け、Rust が検証する。
 *     改ざんやロック中は許可なし（改ざんは警告付き）、パスワード変更では付け直す。
 */

import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import {
  SECURITY_GRANT_ALERT_KEY,
  SECURITY_PEER_GRANTS_KEY,
  SECURITY_WINDOW_GRANTS_KEY
} from "../../../../shared/lib/features/extension-storage/keys.ts"
import { clearGrantAlert, loadGrantAlert } from "../../../../shared/lib/features/security/grant-mac/grant-mac.ts"
import { runPeerGrantOp } from "../../../../shared/lib/features/security/host/security-ops.ts"
import { loadPeerGrants } from "../../../../shared/lib/features/security/peer-grants/peer-grants-store.ts"
import {
  changeVaultPassword,
  createVault,
  lockVault,
  openApprovalSession,
  unlockVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { loadTrustedUnlockedState } from "../../../../shared/lib/features/security/vault/vault-store.ts"
import { vaultGrantsMac } from "../../../../shared/lib/features/security/vault/vault-wasm.ts"
import {
  loadWindowGrants,
  revokeWindowGrant
} from "../../../../shared/lib/features/security/window-grant/window-grant-store.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

const PASSWORD = "correct horse battery"
const fake = createFakeChromeStorage()

type PeerDoc = { version: number; peers: Record<string, { dom: boolean; capture: boolean }>; mac: string }
type WindowGrants = Record<string, { expiresAtMs: number | null }>

async function storeWindowGrants(grants: WindowGrants): Promise<void> {
  const unlocked = await loadTrustedUnlockedState()
  assert.ok(unlocked !== null)
  const mac = await vaultGrantsMac(unlocked.keys.grants, "window", JSON.stringify(grants))
  assert.ok(mac.ok)
  if (mac.ok === false) {
    return
  }
  fake.session.set(SECURITY_WINDOW_GRANTS_KEY, { v: 2, grants, mac: mac.mac })
}

describe("grant MAC (todo §36 V6 / §38.G)", () => {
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
    assert.deepEqual(await openApprovalSession(PASSWORD, 5), { ok: true })
  })

  it("drops tampered persistent grants and raises a notice", async () => {
    await runPeerGrantOp("dev-a", "allow", "dom")
    const doc = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    fake.local.set(SECURITY_PEER_GRANTS_KEY, {
      ...doc,
      peers: { ...doc.peers, "dev-evil": { dom: true, capture: true } }
    })
    assert.deepEqual(await loadPeerGrants(), {})
    assert.deepEqual((await loadGrantAlert())?.scopes, ["peer"])
    await clearGrantAlert()
    assert.equal(fake.session.has(SECURITY_GRANT_ALERT_KEY), false)
  })

  it("drops grants written without a MAC or with extra fields", async () => {
    fake.local.set(SECURITY_PEER_GRANTS_KEY, { version: 2, peers: { "dev-a": { dom: true, capture: false } } })
    assert.deepEqual(await loadPeerGrants(), {})
    await runPeerGrantOp("dev-a", "allow", "dom")
    const doc = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    fake.local.set(SECURITY_PEER_GRANTS_KEY, {
      ...doc,
      peers: { "dev-a": { dom: true, capture: false, extra: true } }
    })
    assert.deepEqual(await loadPeerGrants(), {})
  })

  it("grants nothing while locked, refuses writes, and restores them on unlock", async () => {
    await runPeerGrantOp("dev-a", "allow", "capture")
    await lockVault()
    assert.deepEqual(await loadPeerGrants(), {})
    assert.deepEqual(await runPeerGrantOp("dev-b", "allow", "dom"), { status: "blocked", reason: "key_locked" })
    assert.equal(await loadGrantAlert(), null, "locked is not tampering")
    assert.deepEqual(await unlockVault(PASSWORD), { ok: true })
    assert.deepEqual(await loadPeerGrants(), { "dev-a": { dom: false, capture: true } })
  })

  it("verifies time-limited grants over the stored map, so expiry does not break the MAC", async () => {
    const now = Date.now()
    await storeWindowGrants({ "dev-a": { expiresAtMs: now - 10 }, "dev-b": { expiresAtMs: null } })
    assert.deepEqual(await loadWindowGrants(), { "dev-b": { expiresAtMs: null } })
    assert.equal(await loadGrantAlert(), null)

    const doc = fake.session.get(SECURITY_WINDOW_GRANTS_KEY) as { grants: WindowGrants }
    fake.session.set(SECURITY_WINDOW_GRANTS_KEY, {
      ...doc,
      grants: { ...doc.grants, "dev-a": { expiresAtMs: null } }
    })
    assert.deepEqual(await loadWindowGrants(), {})
    assert.deepEqual((await loadGrantAlert())?.scopes, ["window"])
  })

  it("revokes one grant, and clears every grant when revoking while locked", async () => {
    await storeWindowGrants({ "dev-a": { expiresAtMs: null }, "dev-b": { expiresAtMs: null } })
    await revokeWindowGrant("dev-a")
    assert.deepEqual(await loadWindowGrants(), { "dev-b": { expiresAtMs: null } })
    await lockVault()
    assert.deepEqual(await loadWindowGrants(), {})
    await revokeWindowGrant("dev-b")
    assert.equal(fake.session.has(SECURITY_WINDOW_GRANTS_KEY), false)
  })

  it("re-MACs grants after a password change", async () => {
    await runPeerGrantOp("dev-a", "allow", "dom")
    await storeWindowGrants({ "dev-a": { expiresAtMs: null } })
    const before = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    const nextPassword = "another long passphrase"
    assert.deepEqual(await changeVaultPassword(PASSWORD, nextPassword), { ok: true })
    const afterChange = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    assert.notEqual(afterChange.mac, before.mac)
    assert.deepEqual(await loadPeerGrants(), { "dev-a": { dom: true, capture: false } })
    assert.deepEqual(await loadWindowGrants(), { "dev-a": { expiresAtMs: null } })
    assert.equal(await loadGrantAlert(), null)
  })
})
