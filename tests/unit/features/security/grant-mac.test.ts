/**
 * EN: todo §36 V6 — persistent / time-limited grants carry a MAC under the vault grants key:
 *     tampering or a locked vault means no grants (plus a notice), and a password change re-MACs.
 * JA: todo §36 V6 — 永続許可 · 期限付き許可に金庫の grants 鍵で MAC を付ける。改ざんやロック中は許可なし
 *     （警告付き）、パスワード変更では MAC を付け直す。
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
import { loadPeerGrants, updatePeerGrant } from "../../../../shared/lib/features/security/peer-grants/peer-grants-store.ts"
import {
  changeVaultPassword,
  createVault,
  lockVault,
  unlockVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import {
  loadWindowGrants,
  revokeWindowGrant,
  setWindowGrant
} from "../../../../shared/lib/features/security/window-grant/window-grant-store.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

const PASSWORD = "correct horse battery"
const fake = createFakeChromeStorage()

type PeerDoc = { version: number; peers: Record<string, { dom: boolean; capture: boolean }>; mac: string }
type WindowDoc = { v: number; grants: Record<string, { expiresAtMs: number | null }>; mac: string }

describe("grant MAC (todo §36 V6)", () => {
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
  })

  it("drops tampered persistent grants and raises a notice", async () => {
    await updatePeerGrant("dev-a", { dom: true })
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
    await updatePeerGrant("dev-a", { dom: true })
    const doc = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    fake.local.set(SECURITY_PEER_GRANTS_KEY, {
      ...doc,
      peers: { "dev-a": { dom: true, capture: false, extra: true } }
    })
    assert.deepEqual(await loadPeerGrants(), {})
  })

  it("grants nothing while locked, refuses writes, and restores them on unlock", async () => {
    await updatePeerGrant("dev-a", { capture: true })
    await lockVault()
    assert.deepEqual(await loadPeerGrants(), {})
    assert.equal(await updatePeerGrant("dev-b", { dom: true }), null)
    assert.equal(await loadGrantAlert(), null, "locked is not tampering")
    assert.deepEqual(await unlockVault(PASSWORD), { ok: true })
    assert.deepEqual(await loadPeerGrants(), { "dev-a": { dom: false, capture: true } })
  })

  it("verifies time-limited grants over the stored map, so expiry does not break the MAC", async () => {
    const now = 1_000_000
    assert.equal(await setWindowGrant("dev-a", { expiresAtMs: now + 10 }, now), true)
    assert.equal(await setWindowGrant("dev-b", { expiresAtMs: null }, now), true)
    assert.deepEqual(await loadWindowGrants(now + 20), { "dev-b": { expiresAtMs: null } })
    assert.equal(await loadGrantAlert(), null)

    const doc = fake.session.get(SECURITY_WINDOW_GRANTS_KEY) as WindowDoc
    fake.session.set(SECURITY_WINDOW_GRANTS_KEY, {
      ...doc,
      grants: { ...doc.grants, "dev-a": { expiresAtMs: null } }
    })
    assert.deepEqual(await loadWindowGrants(now + 20), {})
    assert.deepEqual((await loadGrantAlert())?.scopes, ["window"])
  })

  it("refuses time-limited grants while locked and clears them on revoke", async () => {
    const now = 1_000_000
    await setWindowGrant("dev-a", { expiresAtMs: null }, now)
    await lockVault()
    assert.equal(await setWindowGrant("dev-b", { expiresAtMs: null }, now), false)
    assert.deepEqual(await loadWindowGrants(now), {})
    await revokeWindowGrant("dev-a", now)
    assert.equal(fake.session.has(SECURITY_WINDOW_GRANTS_KEY), false)
  })

  it("re-MACs grants after a password change", async () => {
    const now = Date.now()
    await updatePeerGrant("dev-a", { dom: true })
    await setWindowGrant("dev-a", { expiresAtMs: null }, now)
    const before = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    const nextPassword = "another long passphrase"
    assert.deepEqual(await changeVaultPassword(PASSWORD, nextPassword), { ok: true })
    const afterChange = fake.local.get(SECURITY_PEER_GRANTS_KEY) as PeerDoc
    assert.notEqual(afterChange.mac, before.mac)
    assert.deepEqual(await loadPeerGrants(), { "dev-a": { dom: true, capture: false } })
    assert.deepEqual(await loadWindowGrants(now), { "dev-a": { expiresAtMs: null } })
    assert.equal(await loadGrantAlert(), null)
  })
})
