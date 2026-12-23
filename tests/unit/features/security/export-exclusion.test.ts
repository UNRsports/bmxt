/**
 * EN: §35 F — grants and held requests never enter settings export / import / `settings_apply`.
 *     Settings persistence only touches the UI settings keys; security state lives under its own
 *     storage keys that the setting feature must not reference.
 * JA: §35 F — 許可情報と保留キューは設定の書き出し · 読み込み · `settings_apply` に入らない。
 */
import assert from "node:assert/strict"
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, it } from "node:test"
import {
  SECURITY_AUDIT_KEY,
  SECURITY_GRANT_ALERT_KEY,
  SECURITY_PEER_GRANTS_KEY,
  SECURITY_PENDING_JOIN_KEY,
  SECURITY_UNLOCKED_KEY,
  SECURITY_VAULT_KEY,
  SECURITY_WINDOW_GRANTS_KEY,
  UI_SETTINGS_KEY
} from "../../../../shared/lib/features/extension-storage/keys.ts"

const root = join(import.meta.dirname, "..", "..", "..", "..")

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full))
    } else if (/\.(ts|tsx)$/.test(name)) {
      out.push(full)
    }
  }
  return out
}

describe("security state is excluded from settings export", () => {
  it("uses storage keys distinct from UI settings", () => {
    const securityKeys = [
      SECURITY_PEER_GRANTS_KEY,
      SECURITY_WINDOW_GRANTS_KEY,
      SECURITY_VAULT_KEY,
      SECURITY_UNLOCKED_KEY,
      SECURITY_PENDING_JOIN_KEY,
      SECURITY_GRANT_ALERT_KEY,
      SECURITY_AUDIT_KEY
    ]
    for (const key of securityKeys) {
      assert.notEqual(key, UI_SETTINGS_KEY)
      assert.ok(!key.startsWith(UI_SETTINGS_KEY))
      assert.ok(key.startsWith("bmxt_security_"), key)
    }
  })

  it("setting / setup code never references security storage", () => {
    const dirs = [
      join(root, "shared/lib/features/setting"),
      join(root, "shared/lib/features/sync/setup")
    ]
    const offenders: string[] = []
    for (const dir of dirs) {
      let files: string[] = []
      try {
        files = sourceFiles(dir)
      } catch {
        continue
      }
      for (const file of files) {
        const text = readFileSync(file, "utf8")
        if (
          /\bSECURITY_[A-Z_]+_KEY\b/.test(text) ||
          text.includes("bmxt_security_") ||
          text.includes("features/security/")
        ) {
          offenders.push(relative(root, file))
        }
      }
    }
    assert.deepEqual(offenders, [])
  })

  it("held requests live in window memory only", () => {
    for (const path of [
      "shared/lib/features/security/hold/held-view.ts",
      "shared/lib/features/security/runtime.ts"
    ]) {
      const text = readFileSync(join(root, path), "utf8")
      assert.ok(!text.includes("chrome.storage"), `${path}: hold queue must not be persisted`)
    }
    const io = readFileSync(join(root, "shared/lib/features/security/host/storage-io.ts"), "utf8")
    assert.ok(!/\bheld\b|\bhold\b/.test(io), "no storage slot for held requests")
  })
})
