#!/usr/bin/env node
/**
 * EN: Sync host blindness (todo §38.K-4…6). Sync decisions are Rust (`bmxt-sync`); TypeScript only
 *     runs the calls Rust asks for (sync service, clipboard, files, WebRTC) and renders its lines.
 *     This check fails CI when TS code starts deciding again:
 *       1. calling the sync dialogue step outside its runtime wiring,
 *       2. choosing dialogue messages, steps or answer meanings inside `sync/dialogue/`,
 *       3. reading pasted codes / ticket files or vault states inside `sync/dialogue/`,
 *       4. calling the sync decision entry outside `sync/decide/sync-decide.ts`,
 *       5. bringing back mesh / connect rules (offer side, live / busy, retry budget, signal
 *          checks) or their refusal lines in the sync service and auto-mesh.
 * JA: 同期ホストの「判断しない」原則（todo §38.K の 4〜6 段目）。同期の判断は Rust（`bmxt-sync`）で、
 *     TypeScript は Rust が求める呼び出し（同期サービス · クリップボード · ファイル · WebRTC）を
 *     実行し、行を描くだけ。TS が再び判断を始めたら CI を落とす。
 */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const sharedLib = join(root, "shared", "lib")

const WASM_HOST = "shared/lib/features/bmxt-core/wasm-host.ts"
/** EN: Wires the dialogue to WASM, storage and the sync service (no decisions). */
const SYNC_DIALOGUE_RUNTIME = "shared/lib/features/sync/dialogue/sync-dialogue-runtime.ts"
const SYNC_DIALOGUE_DIR = "shared/lib/features/sync/dialogue/"
/** EN: Typed wrappers over `sync_decide` (no decisions). */
const SYNC_DECIDE = "shared/lib/features/sync/decide/sync-decide.ts"
const SYNC_SERVICE = "shared/lib/features/sync/facade/sync-service.ts"
const SYNC_MESH_DIR = "shared/lib/features/sync/mesh/"

/** EN: Files whose connect / mesh decisions moved to Rust (todo §38.K-5). */
function isServiceOrMesh(rel) {
  return rel === SYNC_SERVICE || rel.startsWith(SYNC_MESH_DIR)
}

const RULES = [
  {
    id: "sync-dialogue-call",
    applies: (rel) => rel !== WASM_HOST && rel !== SYNC_DIALOGUE_RUNTIME,
    re: /\bwasmSyncDialogueStep\s*\(/,
    message: "the sync dialogue step is called only from sync/dialogue/sync-dialogue-runtime.ts"
  },
  {
    id: "sync-dialogue-message",
    applies: (rel) => rel.startsWith(SYNC_DIALOGUE_DIR),
    re: /["'`](cmd\.sync\.|security\.vault\.)/,
    message: "dialogue messages are chosen by Rust (bmxt_sync::dialogue)"
  },
  {
    id: "sync-dialogue-decision",
    applies: (rel) => rel.startsWith(SYNC_DIALOGUE_DIR),
    re: /\bfunction\s+(blockedByStatus|needUnlocked|goBack|readRtc|fileProblemLine|invalidChoice|keyOf|onFamily|onInviteIn|onInviteOut|onRole|onOfferOut|onOfferIn|onAnswerOut|toFamily|toRole|toInviteIn|toOfferIn|toOfferOut|toAnswerOut|readInvitePaste|readInviteFile|readRtcPaste|readRtcFile)\b|\b(blockedByStatus|needUnlocked|goBack|readRtc|fileProblemLine|invalidChoice|keyOf|onFamily|onInviteIn|onInviteOut|onRole|onOfferOut|onOfferIn|onAnswerOut|toFamily|toRole|toInviteIn|toOfferIn|toOfferOut|toAnswerOut)\s*\(/,
    message: "dialogue steps and answer meanings moved to Rust (todo §38.K-4); do not reintroduce them in TS"
  },
  {
    id: "sync-dialogue-reading",
    applies: (rel) => rel.startsWith(SYNC_DIALOGUE_DIR),
    re: /\b(matchDialogueChoice|sanitizeDialogueName|isSyncSetupCancel|parseSyncSetupRtcPaste|parseSyncSetupInvitePaste|parseFamilyInviteFileText|parseRtcHandshakeFileText|scanInviteToken|loadVaultStatus|KEY_COPY|KEY_SAVE|KEY_OPEN|KEY_NEXT)\b/,
    message: "codes, ticket files, choices and vault states are read by Rust (bmxt_sync)"
  },
  {
    id: "sync-dialogue-status-branch",
    applies: (rel) => rel.startsWith(SYNC_DIALOGUE_DIR),
    re: /\.kind\s*[!=]==\s*"(legacy|none|newer|locked|unlocked)"/,
    message: "which vault state allows a sync step is decided by Rust"
  },
  {
    id: "sync-decide-call",
    applies: (rel) => rel !== WASM_HOST && rel !== SYNC_DECIDE,
    re: /\bwasmSyncDecide\s*\(/,
    message: "sync decisions are called only through sync/decide/sync-decide.ts"
  },
  {
    id: "sync-mesh-rule",
    applies: () => true,
    re: /\b(connectRoleForPeer|peersToOfferMesh|peersToAnnounce|isLiveMeshPeer|isBusyMeshPeer|shouldScheduleOfferRetry|validateMeshSignalShape)\b/,
    message: "mesh / connect rules moved to Rust (bmxt_sync::mesh, todo §38.K-5); do not reintroduce them in TS"
  },
  {
    id: "sync-mesh-limit",
    applies: isServiceOrMesh,
    re: /\b(MESH_OFFER_MAX_ATTEMPTS|MESH_OFFER_RETRY_MS|MESH_OFFER_BUSY_TTL_MS|MAX_MESH_PEERS|MAX_SDP_CHARS|MAX_ICE|MAX_ICE_ITEM)\b|\.slice\(0,\s*\d+\)/,
    message: "mesh limits and retry budget are Rust constants (bmxt_sync::mesh)"
  },
  {
    id: "sync-service-refusal",
    applies: isServiceOrMesh,
    re: /["'`]sync\.(rtc\.(invalidCode|familyMismatch|wrongAddressee|legacyCode|olderGenerationCode|newerGenerationCode|expiredCode|replayedCode)|connect\.(badDeviceId|unknownMember)|door\.(syncOff|noFamily|legacy|self))["'`]/,
    message: "connect / handshake / door refusals are chosen by Rust (bmxt_sync::service)"
  },
  {
    id: "sync-service-branch",
    applies: isServiceOrMesh,
    re: /\bplain\.role\s*[!=]==|toDeviceId\s*[!=]==|familyId\s*!==\s*\w|\b(row\.)?state\s*[!=]==\s*"(connected|signaling|queued|connecting|checking)"|\bconnectionState\s*[!=]==|status\.kind\s*[!=]==|\breason\s*===\s*"|\.status\s*===\s*40[13]|\.version\s*===\s*1\b|[!=]==\s*"pending-offer"|\bdeviceId\s*===\s*device\.deviceId|\.trim\(\)\.length\s*<\s*8/,
    message: "who may connect / relay and which peers count is decided by Rust (bmxt_sync::mesh / service)"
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
    const lines = text.split("\n")
    for (const rule of RULES) {
      if (!rule.applies(rel)) {
        continue
      }
      for (let i = 0; i < lines.length; i += 1) {
        if (rule.re.test(lines[i])) {
          hits.push(`${rel}:${String(i + 1)} [${rule.id}] ${rule.message}`)
        }
      }
    }
  }
  if (hits.length > 0) {
    console.error("check-sync-host-blind: TypeScript is deciding sync again:\n  " + hits.join("\n  "))
    process.exit(1)
  }
  console.log(`check-sync-host-blind: ok (${String(files.length)} files)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
