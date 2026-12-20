/**
 * EN: BMXt-gate audit log (todo §38.C/G) over an in-memory chrome.storage and the product WASM:
 *     Rust writes the records (MAC, tamper restart, nothing while locked, re-MAC on password
 *     change); the TS host only stores them and formats them for `sync -audit`.
 * JA: BMXt-gate の監査記録（todo §38.C）。改ざん検知 · ロック中は書かない · 記号だけ（中身なし）·
 *     パスワード変更での MAC の付け直し。
 */

import assert from "node:assert/strict"
import { after, before, beforeEach, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { SECURITY_AUDIT_KEY } from "../../../../shared/lib/features/extension-storage/keys.ts"
import { loadAuditLog } from "../../../../shared/lib/features/security/audit/audit-store.ts"
import { runPeerGrantOp } from "../../../../shared/lib/features/security/host/security-ops.ts"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { formatAuditLines, type AuditFormatDeps } from "../../../../shared/lib/features/security/audit/format-audit.ts"
import {
  changeVaultPassword,
  createVault,
  lockVault,
  openApprovalSession,
  unlockVault
} from "../../../../shared/lib/features/security/vault/vault-actions.ts"
import { createFakeChromeStorage } from "./fake-chrome-storage.ts"

const PASSWORD = "correct horse battery"

const SECURITY_MESSAGES = JSON.parse(
  readFileSync(
    join(import.meta.dirname, "../../../../shared/lib/features/setting/i18n/namespaces/security.json"),
    "utf8"
  )
) as Record<string, { en: string; ja: string }>

function formatDeps(locale: "en" | "ja"): AuditFormatDeps {
  return {
    t: (key, params) => {
      let text = SECURITY_MESSAGES[key]?.[locale] ?? key
      for (const [name, value] of Object.entries(params ?? {})) {
        text = text.replaceAll(`{${name}}`, value)
      }
      return text
    },
    deviceLabel: async (id) => id
  }
}

const fake = createFakeChromeStorage()

describe("BMXt-gate audit log (todo §38.C/G)", () => {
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

  it("writes nothing while locked", async () => {
    await runPeerGrantOp("dev-a", "allow", "dom")
    assert.equal(fake.local.has(SECURITY_AUDIT_KEY), false)
    assert.deepEqual(await loadAuditLog(), { status: "locked" })
  })

  it("records tokens with the approval state and verifies them", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    await runPeerGrantOp("dev-a", "allow", "dom")
    assert.deepEqual(await openApprovalSession(PASSWORD, 5), { ok: true })
    await runPeerGrantOp("dev-a", "allow", "dom")
    const log = await loadAuditLog()
    assert.equal(log.status, "ok")
    if (log.status !== "ok") {
      return
    }
    assert.deepEqual(
      log.records.map((r) => [r.from, r.kind, r.verdict, r.approval, r.reason]),
      [
        ["dev-a", "peer_allow", "blocked", false, "approval_required"],
        ["dev-a", "peer_allow", "grant", true, "dom"]
      ]
    )
  })

  it("detects tampering and restarts the log with a tamper record", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    await runPeerGrantOp("dev-a", "deny", "dom")
    const doc = fake.local.get(SECURITY_AUDIT_KEY) as { records: { verdict: string }[] }
    const forged = structuredClone(doc)
    const first = forged.records[0]
    assert.ok(first)
    first.verdict = "allow"
    fake.local.set(SECURITY_AUDIT_KEY, forged)
    assert.deepEqual(await loadAuditLog(), { status: "tampered" })

    await runPeerGrantOp("dev-b", "deny", "capture")
    const log = await loadAuditLog()
    assert.equal(log.status, "ok")
    if (log.status !== "ok") {
      return
    }
    assert.deepEqual(
      log.records.map((r) => [r.from, r.verdict]),
      [
        ["local", "tamper"],
        ["dev-b", "revoke"]
      ]
    )
  })

  it("serializes concurrent writes", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    await Promise.all(
      Array.from({ length: 8 }, (_, i) => runPeerGrantOp(`dev-${String(i)}`, "deny", "dom"))
    )
    const log = await loadAuditLog()
    assert.equal(log.status === "ok" ? log.records.length : -1, 8)
  })

  it("keeps the log across a password change and locks with the vault", async () => {
    assert.deepEqual(await createVault(PASSWORD), { ok: true })
    await runPeerGrantOp("dev-a", "deny", "dom")
    const next = "another long passphrase"
    assert.deepEqual(await changeVaultPassword(PASSWORD, next), { ok: true })
    const log = await loadAuditLog()
    assert.equal(log.status === "ok" ? log.records.length : -1, 1)
    await lockVault()
    assert.deepEqual(await loadAuditLog(), { status: "locked" })
    assert.deepEqual(await unlockVault(next), { ok: true })
    assert.equal((await loadAuditLog()).status, "ok")
  })

  it("stores tokens and translates only when shown (sync -audit)", async () => {
    const record = {
      atMs: Date.UTC(2026, 11, 20, 3, 4, 5),
      from: "dev-a",
      kind: "dom_list",
      verdict: "deny" as const,
      approval: true,
      reason: "peer_grant_denied:dom"
    }
    const en = await formatAuditLines({ status: "ok", records: [record] }, formatDeps("en"))
    const ja = await formatAuditLines({ status: "ok", records: [record] }, formatDeps("ja"))
    assert.equal(en.length, 3)
    assert.ok(en[2]?.includes("denied") && en[2].includes("dom_list") && en[2].includes("peer_grant_denied:dom"))
    assert.ok(en[2]?.endsWith("!!!"))
    assert.ok(ja[2]?.includes("拒否") && ja[2].includes("dom_list"))
    assert.deepEqual(await formatAuditLines({ status: "ok", records: [] }, formatDeps("en")), [
      "BMXt-gate audit log: no records yet"
    ])
    assert.equal((await formatAuditLines({ status: "tampered" }, formatDeps("ja"))).length, 1)
  })
})
