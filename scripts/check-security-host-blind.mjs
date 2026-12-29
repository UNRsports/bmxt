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
 *       6. composing or sealing a roster document in TS (the merge is Rust, todo §38.K),
 *       7. writing vault slots, calling low-level vault crypto, or deciding vault / password
 *          dialogue rules outside `vault-io.ts` (todo §38.K-2/3),
 *       8. approving / denying a held request, or checking its confirmation code, anywhere but
 *          the approval picker prompt runtime (todo §38.L),
 *       9. stepping the gate or keeping prompt session grants in TS (todo §49),
 *      10. assigning or comparing activity log levels in TS (todo §50).
 * JA: BMXt-gate ホストの「判断しない」原則（todo §38.I）。セキュリティの判断はすべて Rust で、
 *     TypeScript は保存値を読み、Rust を呼び、効果を実行するだけ。TS が再び判断を始めたら CI を落とす。
 *     名簿の結合も Rust（todo §38.K）で、TS で名簿を組み立てたり封印したりしたら CI を落とす。
 *     金庫の操作とパスワードの対話も Rust（todo §38.K-2/3）で、金庫の保存先への書き込み · 低水準の
 *     暗号呼び出し · 対話の規則を `vault-io.ts` の外に書いたら CI を落とす。
 *     保留要求の承認 · 拒否と確認用の符号の照合も Rust（todo §38.L）で、承認 picker のプロンプト処理の
 *     外から承認 · 拒否を呼んだり、TS で符号を比べたりしたら CI を落とす。
 *     プロンプト窓のあいだの許可（todo §49）も gate の状態だけが持つ。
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
const WASM_HOST = "shared/lib/features/bmxt-core/wasm-host.ts"
/** EN: Vault host I/O: the only writer of vault slots and caller of `vault_op` (todo §38.K-2). */
const VAULT_IO = "shared/lib/features/security/vault/vault-io.ts"
/** EN: Security runtime (defines the approve / deny entry points the picker prompt calls). */
const SECURITY_RUNTIME = "shared/lib/features/security/runtime.ts"
/** EN: Approval picker prompt runtime: the only caller of approve / deny (todo §38.L). */
const HOLD_PROMPT_RUNTIME = "shared/lib/features/security/hold-picker/hold-prompt-runtime.ts"
/** EN: Maps a status Rust already decided to a display token (no permission decision). */
const VAULT_GUIDANCE = "shared/lib/features/security/vault/vault-guidance.ts"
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
    applies: (rel) => rel !== SECURITY_OPS && rel !== WASM_HOST,
    re: /\b(sealAndStoreRoster|wasmSecurityGateRosterSeal|wasmSecurityGateRosterUpsert)\s*\(/,
    message: "roster writes go through upsertRosterMemberOp (Rust merges and seals)"
  },
  {
    id: "vault-slot-write",
    applies: (rel) => rel !== VAULT_IO,
    re: /\[\s*(SECURITY_VAULT_KEY|SECURITY_UNLOCKED_KEY|SECURITY_PENDING_JOIN_KEY)\s*\]\s*:|\.remove\(\s*\[?\s*(SECURITY_VAULT_KEY|SECURITY_UNLOCKED_KEY|SECURITY_PENDING_JOIN_KEY)\b/,
    message: "vault slots are written only from Rust vault effects (vault/vault-io.ts, todo §38.K-2)"
  },
  {
    id: "vault-low-level",
    applies: (rel) => rel !== WASM_HOST,
    re: /\bwasmVault(Open|Reseal|InviteSeal|InviteInspect|InviteOpen|ApprovalExpiry|ApprovalActive|ValidatePassword|KeyGeneration|CurrentGeneration)\s*\(/,
    message: "vault operations go through vault_op (Rust decides order and permissions, todo §38.K-2)"
  },
  {
    id: "vault-op-call",
    applies: (rel) => rel !== WASM_HOST && rel !== VAULT_IO,
    re: /\b(wasmVaultOp|wasmPasswordDialogueStep)\s*\(/,
    message: "vault_op / password_dialogue_step are called only from vault/vault-io.ts"
  },
  {
    id: "vault-ts-decision",
    applies: () => true,
    re: /\bfunction\s+(vaultErrorMessage|isRetryablePasswordError|tooLong|unlockedFrom|resealFamily|blockedByStatus|stateText|countFailure|retryPassword|retryNew|isPasswordOpName|parseMinutes|parseRecord|remainingParts|isLegacyPurgePending|removeSecurityData)\b/,
    message: "this vault / password-dialogue decision moved to Rust (todo §38.K-2/3); do not reintroduce it in TS"
  },
  {
    id: "vault-ts-constant",
    applies: () => true,
    re: /\b(PASSWORD_MAX_ATTEMPTS|PURGE_CONFIRM_WORD|RESET_CONFIRM_WORD|PENDING_JOIN_TTL_MS|LEGACY_PURGE_TARGETS|SECURITY_RESET_TARGETS)\b/,
    message: "dialogue / purge rules live in Rust (bmxt_vault::password_dialogue, ops)"
  },
  {
    id: "vault-status-branch",
    applies: (rel) =>
      (rel.startsWith("shared/lib/features/security/vault/") ||
        rel.startsWith("shared/lib/features/security/password-dialogue/")) &&
      rel !== VAULT_GUIDANCE,
    re: /\.kind\s*[!=]==\s*"(legacy|none|newer|locked|unlocked)"/,
    message: "which vault state allows what is decided by Rust (bmxt_vault::ops / password_dialogue)"
  },
  {
    id: "hold-approve-call",
    applies: (rel) => rel !== SECURITY_RUNTIME && rel !== HOLD_PROMPT_RUNTIME,
    re: /\b(approveHeldRequest|denyHeldRequest|engageHeldRequest|releaseHeldRequest)\s*\(/,
    message:
      "held requests are approved / denied (and their clock stopped / restarted) only from the approval picker prompt (Rust hold_prompt step)"
  },
  {
    id: "hold-ts-pause",
    applies: (rel) => !rel.endsWith(".gen.ts"),
    re: /\b(SECURITY_HOLD_PAUSE_MAX_MS|MAX_PASSWORD_ATTEMPTS)\b/,
    message: "how long a held request may pause and how many passwords are tried are decided by Rust (bmxt-security / hold_prompt)"
  },
  {
    id: "hold-prompt-step-call",
    applies: (rel) => rel !== WASM_HOST && rel !== HOLD_PROMPT_RUNTIME,
    re: /\b(wasmSecurityHoldPromptStep|wasmSecurityHoldPromptCandidates)\s*\(/,
    message: "the approval prompt step and its candidate menu are called only from hold-picker/hold-prompt-runtime.ts"
  },
  {
    id: "hold-ts-decision",
    applies: () => true,
    re: /confirmCode\s*[!=]==(?!\s*"(string|undefined)")|[!=]==\s*[\w.]*confirmCode\b|\b(HOLD_PROMPT_ARM_DELAY_MS|MAX_CODE_ATTEMPTS|CONFIRM_ALPHABET)\b/,
    message: "confirmation codes, attempts and the arm delay are decided by Rust (bmxt_gate::hold_prompt)"
  },
  {
    id: "gate-step-call",
    applies: (rel) => rel !== WASM_HOST && rel !== GATE_HOST,
    re: /\bwasmSecurityGateStep\s*\(|\.approve\s*\([^)]*["'](prompt_session|min15|hour1|browser_session)["']/,
    message: "held requests are approved only through gate/gate.ts and the approval picker prompt"
  },
  {
    id: "prompt-session-state",
    applies: (rel) => !rel.endsWith(".gen.ts"),
    re: /\b(promptSessions|prompt_sessions|promptSessionGrants|PROMPT_SESSION_MAX|DESTRUCTIVE_OPS|SYNC_BUS_DESTRUCTIVE_OPS)\b|["']security\.activity\./,
    message: "prompt session grants, destructive ops and activity entries are decided and kept by Rust (bmxt_gate, todo §49)"
  },
  {
    id: "activity-level",
    applies: (rel) =>
      rel.startsWith("shared/lib/features/security/activity/") ||
      rel.startsWith("shared/lib/features/bmxt-window/terminal-sessions/") ||
      rel === GATE_HOST,
    re: /["'](warn|info|debug|trace|autoPassed)["']|\b(LOG_LEVEL_TOKENS|runningLogs|RUNNING_LOG_MAX)\b/,
    message: "activity log levels and the threshold comparison are decided by Rust (bmxt_gate · bmxt_core::log_level, todo §50)"
  },
  {
    id: "activity-level-call",
    applies: (rel) => rel !== WASM_HOST && rel !== "shared/lib/features/bmxt-window/terminal-sessions/use-activity-log.ts",
    re: /\bwasmLogLevelVisible\b/,
    message: "the activity log threshold is asked only from terminal-sessions/use-activity-log.ts"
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
