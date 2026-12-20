#!/usr/bin/env node
/**
 * EN: BMXt-gate host blindness (todo §38.I). Every security decision is Rust (`bmxt-gate`,
 *     `bmxt-vault`); TypeScript only reads storage, calls Rust and carries out its effects. This
 *     check fails CI when TS code starts deciding again:
 *       1. request classification from wire metadata inside the security feature,
 *       2. computing or verifying grant MACs outside the WASM wrapper,
 *       3. writing a protected slot (grants, audit, roster, alert) outside the host executor,
 *       4. reintroducing the removed TS decision functions,
 *       5. minting an `AdmittedCommand` anywhere but the gate host,
 *       6. composing or sealing a roster document in TS (the merge is Rust, todo §38.K).
 * JA: BMXt-gate ホストの「判断しない」原則（todo §38.I）。セキュリティの判断はすべて Rust で、
 *     TypeScript は保存値を読み、Rust を呼び、効果を実行するだけ。TS が再び判断を始めたら CI を落とす。
 *     名簿の結合も Rust（todo §38.K）で、TS で名簿を組み立てたり封印したりしたら CI を落とす。
 */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const sharedLib = join(root, "shared", "lib")
const securityDir = "shared/lib/features/security/"

/** EN: Only this file may name protected slots in a storage write. */
const STORAGE_EXECUTOR = "shared/lib/features/security/host/storage-io.ts"
/** EN: Thin typed wrappers over the Rust MAC exports (tests and e2e seeding use them). */
const MAC_WRAPPERS = new Set([
  "shared/lib/features/bmxt-core/wasm-host.ts",
  "shared/lib/features/security/vault/vault-wasm.ts"
])
const GATE_HOST = "shared/lib/features/security/gate/gate.ts"
/** EN: Only the op wrappers call the Rust roster seal / merge. */
const SECURITY_OPS = "shared/lib/features/security/host/security-ops.ts"
/**
 * EN: Sender-side wait time only (how long this browser waits for a reply), not a gate decision.
 * JA: 送信側の待ち時間だけで、gate の判断ではない。
 */
const WIRE_META_ALLOWED = new Set(["shared/lib/features/security/sender/reply-timeout.ts"])

const RULES = [
  {
    id: "wire-classification",
    applies: (rel) => rel.startsWith(securityDir) && !WIRE_META_ALLOWED.has(rel),
    re: /\bSYNC_BUS_(MESSAGE_META|PASSIVE_OPS)\b/,
    message: "request classification belongs to Rust (bmxt-gate)"
  },
  {
    id: "grant-mac",
    applies: (rel) => !MAC_WRAPPERS.has(rel),
    re: /\b(vaultGrantsMac|vaultGrantsVerify|wasmVaultGrantsMac|wasmVaultGrantsVerify)\s*\(/,
    message: "grant / audit / roster MACs are computed and verified by Rust"
  },
  {
    id: "protected-slot-write",
    applies: (rel) => rel !== STORAGE_EXECUTOR,
    re: /\[\s*(SECURITY_PEER_GRANTS_KEY|SECURITY_WINDOW_GRANTS_KEY|SECURITY_AUDIT_KEY|SECURITY_GRANT_ALERT_KEY|SYNC_ROSTER_STORAGE_KEY)\s*\]\s*:/,
    message: "protected slots are written only from Rust store effects (host/storage-io.ts)"
  },
  {
    id: "ts-decision",
    applies: () => true,
    re: /\bfunction\s+(isRequest|opKindOf|resolveSenderInfo|deriveVaultStatus|parseUnlockedState|parseVaultRecord|normalizePeerGrants|normalizeWindowGrants|verifyStoredGrants|reportGrantMismatch|summarizeHeldCommand|buildFailureReply|authorizeGateAction|updatePeerGrant|recordAuditEvent)\b/,
    message: "this decision moved to Rust (todo §38.E–H); do not reintroduce it in TS"
  },
  {
    id: "admission",
    applies: (rel) => rel !== GATE_HOST,
    re: /\badmitCommand\s*\(|as\s+AdmittedCommand\b/,
    message: "an AdmittedCommand is minted only from a Rust run effect in gate/gate.ts"
  },
  {
    id: "roster-compose",
    applies: () => true,
    re: /:\s*(SyncRosterDocument|SyncRosterMember)\s*=\s*\{|\bfunction\s+(saveLocalRoster|mergeRoster\w*)\b/,
    message: "the roster merge (carried-over kinds, Family id, self entry) is decided by Rust (bmxt-gate roster_upsert)"
  },
  {
    id: "roster-seal",
    applies: (rel) => rel !== SECURITY_OPS && rel !== "shared/lib/features/bmxt-core/wasm-host.ts",
    re: /\b(sealAndStoreRoster|wasmSecurityGateRosterSeal|wasmSecurityGateRosterUpsert)\s*\(/,
    message: "roster writes go through upsertRosterMemberOp (Rust merges and seals)"
  }
]

async function walkTsFiles(dir, out = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) {
      if (ent.name === "node_modules" || ent.name === "wasm") {
        continue
      }
      await walkTsFiles(p, out)
    } else if (/\.(ts|tsx)$/.test(ent.name) && !/\.test\.tsx?$/.test(ent.name)) {
      out.push(p)
    }
  }
  return out
}

async function main() {
  const files = await walkTsFiles(sharedLib)
  const hits = []
  for (const abs of files) {
    const rel = relative(root, abs).replace(/\\/g, "/")
    const text = await readFile(abs, "utf8")
    for (const rule of RULES) {
      if (!rule.applies(rel)) {
        continue
      }
      const lines = text.split("\n")
      for (let i = 0; i < lines.length; i += 1) {
        if (rule.re.test(lines[i])) {
          hits.push(`${rel}:${String(i + 1)} [${rule.id}] ${rule.message}`)
        }
      }
    }
  }
  if (hits.length > 0) {
    console.error("check-security-host-blind: TypeScript is deciding security again:\n  " + hits.join("\n  "))
    process.exit(1)
  }
  console.log(`check-security-host-blind: ok (${String(files.length)} files)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
