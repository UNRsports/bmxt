/**
 * EN: Lazy singleton loader for bmxt-core WASM (wasm-pack web target).
 * JA: bmxt-core WASM（wasm-pack web）の遅延シングルトンローダー。
 */

import init, {
  classify,
  classify_pipe_consumer,
  complete,
  completion_tokens,
  compound_segment_eligibility,
  initSync,
  parse_compound,
  parse_pipe,
  password_dialogue_accepts,
  password_dialogue_step,
  plan_compound,
  run,
  security_gate_peer_grant,
  security_gate_rekey,
  security_gate_roster_seal,
  security_gate_roster_upsert,
  security_gate_step,
  security_gate_view,
  security_gate_window_revoke,
  security_hold_prompt_candidates,
  security_hold_prompt_step,
  security_vault_state,
  send_payload_plan,
  setting_set_patch,
  log_level_visible,
  file_transfer,
  snapshot_remote,
  snapshot_rule,
  snapshot_watch_merge,
  list_match,
  settings_import,
  ui_action_refusal,
  sync_decide,
  sync_dialogue_step,
  tabs_picker_confirm_plan,
  tabs_picker_create_group_plan,
  tabs_picker_enter_intent,
  tabs_picker_move_plan,
  tabs_picker_selection,
  tabs_picker_reduce,
  tabs_picker_target,
  tabs_picker_validate_execute,
  vault_approval_active,
  vault_approval_expiry,
  vault_create,
  vault_current_generation,
  vault_grants_mac,
  vault_grants_verify,
  vault_invite_inspect,
  vault_invite_open,
  vault_invite_seal,
  vault_key_generation,
  vault_op,
  vault_open,
  vault_reseal,
  vault_validate_password,
  wire_idempotency_busy_reply
} from "../../wasm/bmxt-core/bmxt_core.js"
import {
  utf16OffsetToUtf8ByteOffset,
  utf8ByteOffsetToUtf16Offset
} from "./utf16-utf8-offset.ts"

let initialized = false
let initPromise: Promise<void> | null = null

function chromeWasmUrl(): string | undefined {
  if (typeof chrome !== "undefined" && typeof chrome.runtime?.getURL === "function") {
    return chrome.runtime.getURL("bmxt_core_bg.wasm")
  }
  return undefined
}

function assertReady(): void {
  if (!initialized) {
    throw new Error("BMXt core WASM not initialized; call ensureBmxtCore() first")
  }
}

/**
 * EN: Sync init from raw `.wasm` bytes (Node tests). Not used in extension bundles.
 * JA: 生 `.wasm` バイトからの同期初期化（Node テスト用。拡張バンドルでは使わない）。
 */
export function ensureBmxtCoreFromBytes(bytes: Uint8Array): void {
  if (initialized) {
    return
  }
  initSync({ module: bytes })
  initialized = true
}

/** Load and instantiate bmxt-core WASM once per JS realm (extension UI / SW). */
export async function ensureBmxtCore(): Promise<void> {
  if (initialized) {
    return
  }
  if (!initPromise) {
    initPromise = (async () => {
      const chromeUrl = chromeWasmUrl()
      if (!chromeUrl) {
        throw new Error(
          "BMXt core WASM: chrome.runtime.getURL unavailable (use ensureBmxtCoreFromBytes in Node tests)"
        )
      }
      await init({ module_or_path: chromeUrl })
      initialized = true
    })()
  }
  await initPromise
}

export function isBmxtCoreReady(): boolean {
  return initialized
}

export function wasmRun(line: string, locale: string): string {
  assertReady()
  return run(line, locale)
}

export function wasmClassify(line: string, locale: string): string {
  assertReady()
  return classify(line, locale)
}

export function wasmParsePipe(line: string): string {
  assertReady()
  return parse_pipe(line)
}

export function wasmParseCompound(line: string): string {
  assertReady()
  return parse_compound(line)
}

export function wasmPlanCompound(line: string): string {
  assertReady()
  return plan_compound(line)
}

export function wasmCompletionTokens(): string {
  assertReady()
  return completion_tokens()
}

/**
 * EN: Remap WASM `complete` hit offsets from UTF-8 bytes back to JS UTF-16 indices.
 * JA: WASM `complete` のヒットオフセットを UTF-8 バイトから JS の UTF-16 指数へ戻す。
 */
function remapCompleteHitJsonToUtf16(line: string, raw: string): string {
  if (raw === "null" || raw.length === 0) {
    return raw
  }
  try {
    const parsed: unknown = JSON.parse(raw)
    if (parsed === null || typeof parsed !== "object") {
      return raw
    }
    const o = parsed as Record<string, unknown>
    if (typeof o.tokenStart !== "number" || typeof o.tokenEnd !== "number") {
      return raw
    }
    o.tokenStart = utf8ByteOffsetToUtf16Offset(line, o.tokenStart)
    o.tokenEnd = utf8ByteOffsetToUtf16Offset(line, o.tokenEnd)
    return JSON.stringify(o)
  } catch {
    return "null"
  }
}

/**
 * EN: Fixed-token complete — `cursor` is a JS UTF-16 offset (converted to UTF-8 for Rust).
 * JA: 固定トークン補完 — `cursor` は JS の UTF-16 オフセット（Rust 向けに UTF-8 へ変換）。
 */
export function wasmComplete(line: string, cursor: number): string {
  assertReady()
  try {
    const byteCursor = utf16OffsetToUtf8ByteOffset(line, cursor)
    const raw = complete(line, byteCursor)
    return remapCompleteHitJsonToUtf16(line, raw)
  } catch {
    // EN: Never let a WASM panic tear down prompt editing (e.g. mid-CJK caret).
    return "null"
  }
}

export function wasmCompoundSegmentEligibility(segment: string): string {
  assertReady()
  return compound_segment_eligibility(segment)
}

/** EN: Pipe RHS consumer classification JSON, or `"null"`. */
export function wasmClassifyPipeConsumer(segment: string): string {
  assertReady()
  return classify_pipe_consumer(segment)
}

export function wasmTabsPickerReduce(stateJson: string, eventJson: string): string {
  assertReady()
  return tabs_picker_reduce(stateJson, eventJson)
}

export function wasmTabsPickerConfirmPlan(contextJson: string): string {
  assertReady()
  return tabs_picker_confirm_plan(contextJson)
}

/** EN: Tab picker selection decision JSON (Rust `tabs_picker::selection`). */
export function wasmTabsPickerSelection(rowsJson: string, requestJson: string): string {
  assertReady()
  return tabs_picker_selection(rowsJson, requestJson)
}

export function wasmTabsPickerMovePlan(contextJson: string): string {
  assertReady()
  return tabs_picker_move_plan(contextJson)
}

export function wasmTabsPickerCreateGroupPlan(contextJson: string): string {
  assertReady()
  return tabs_picker_create_group_plan(contextJson)
}

export function wasmTabsPickerValidateExecute(contextJson: string): string {
  assertReady()
  return tabs_picker_validate_execute(contextJson)
}

export function wasmTabsPickerEnterIntent(contextJson: string): string {
  assertReady()
  return tabs_picker_enter_intent(contextJson)
}

export function wasmTabsPickerTarget(contextJson: string): string {
  assertReady()
  return tabs_picker_target(contextJson)
}

/*
 * EN: BMXt-gate (todo §38.E–H). Every decision is Rust (`bmxt-gate`); the host passes raw stored
 *     values and executes the returned effects. Replies are JSON strings.
 * JA: BMXt-gate（todo §38.E–H）。判断はすべて Rust。ホストは保存値を渡し、返った効果を実行する。
 */

export function wasmSecurityGateStep(
  stateJson: string,
  eventJson: string,
  snapshotJson: string,
  entropyB64: string,
  nowMs: number
): string {
  assertReady()
  return security_gate_step(stateJson, eventJson, snapshotJson, entropyB64, nowMs)
}

export function wasmSecurityHoldPromptStep(
  stateJson: string,
  eventJson: string,
  contextJson: string,
  nowMs: number
): string {
  assertReady()
  return security_hold_prompt_step(stateJson, eventJson, contextJson, nowMs)
}

export function wasmSecurityHoldPromptCandidates(stateJson: string): string {
  assertReady()
  return security_hold_prompt_candidates(stateJson)
}

/** EN: BMXT-WIRE/2 §4.2 `busy` reply JSON for `requestJson`, or `"null"` (not a known request). */
export function wasmWireIdempotencyBusyReply(requestJson: string, selfId: string, replyId: string): string {
  assertReady()
  return wire_idempotency_busy_reply(requestJson, selfId, replyId)
}

export function wasmSecurityGateView(snapshotJson: string, nowMs: number): string {
  assertReady()
  return security_gate_view(snapshotJson, nowMs)
}

export function wasmSecurityGatePeerGrant(
  snapshotJson: string,
  deviceId: string,
  action: string,
  kinds: string,
  nowMs: number
): string {
  assertReady()
  return security_gate_peer_grant(snapshotJson, deviceId, action, kinds, nowMs)
}

export function wasmSecurityGateWindowRevoke(snapshotJson: string, deviceId: string, nowMs: number): string {
  assertReady()
  return security_gate_window_revoke(snapshotJson, deviceId, nowMs)
}

export function wasmSecurityGateRosterSeal(snapshotJson: string, docJson: string, nowMs: number): string {
  assertReady()
  return security_gate_roster_seal(snapshotJson, docJson, nowMs)
}

export function wasmSecurityGateRosterUpsert(
  snapshotJson: string,
  selfJson: string,
  memberJson: string,
  nowMs: number
): string {
  assertReady()
  return security_gate_roster_upsert(snapshotJson, selfJson, memberJson, nowMs)
}

export function wasmSecurityGateRekey(
  snapshotJson: string,
  previousKey: string,
  nextKey: string,
  nowMs: number
): string {
  assertReady()
  return security_gate_rekey(snapshotJson, previousKey, nextKey, nowMs)
}

export function wasmSecurityVaultState(legacyPresent: boolean, recordJson: string, unlockedJson: string): string {
  assertReady()
  return security_vault_state(legacyPresent, recordJson, unlockedJson)
}

/*
 * EN: Password vault (todo §36). Replies are JSON strings; parse them with the typed decoders in
 *     `security/vault/`. `randomB64` / `nonceB64` come from `crypto.getRandomValues`.
 * JA: パスワード金庫（todo §36）。返り値は JSON 文字列で、`security/vault/` の型付きデコーダで読む。
 */

export function wasmVaultCreate(password: string, familyJson: string, randomB64: string): string {
  assertReady()
  return vault_create(password, familyJson, randomB64)
}

export function wasmVaultOpen(password: string, docJson: string): string {
  assertReady()
  return vault_open(password, docJson)
}

export function wasmVaultReseal(keysJson: string, docJson: string, familyJson: string, nonceB64: string): string {
  assertReady()
  return vault_reseal(keysJson, docJson, familyJson, nonceB64)
}

export function wasmVaultKeyGeneration(recordJson: string): number {
  assertReady()
  return vault_key_generation(recordJson)
}

export function wasmVaultCurrentGeneration(): number {
  assertReady()
  return vault_current_generation()
}

export function wasmVaultInviteSeal(keysJson: string, docJson: string, plainJson: string, nonceB64: string): string {
  assertReady()
  return vault_invite_seal(keysJson, docJson, plainJson, nonceB64)
}

export function wasmVaultInviteInspect(raw: string): string {
  assertReady()
  return vault_invite_inspect(raw)
}

export function wasmVaultInviteOpen(password: string, raw: string): string {
  assertReady()
  return vault_invite_open(password, raw)
}

export function wasmVaultGrantsMac(grantsKeyB64: string, scope: "peer" | "window" | "audit" | "roster", grantsJson: string): string {
  assertReady()
  return vault_grants_mac(grantsKeyB64, scope, grantsJson)
}

export function wasmVaultGrantsVerify(
  grantsKeyB64: string,
  scope: "peer" | "window" | "audit" | "roster",
  grantsJson: string,
  macB64: string
): boolean {
  assertReady()
  return vault_grants_verify(grantsKeyB64, scope, grantsJson, macB64)
}

export function wasmVaultApprovalExpiry(minutes: number, nowMs: number): string {
  assertReady()
  return vault_approval_expiry(minutes, nowMs)
}

export function wasmVaultApprovalActive(expiresAtMs: number, nowMs: number): boolean {
  assertReady()
  return vault_approval_active(expiresAtMs, nowMs)
}

export function wasmVaultValidatePassword(password: string): string {
  assertReady()
  return vault_validate_password(password)
}

/**
 * EN: Vault operation (todo §38.K-2). `secretA` / `secretB` are typed passwords for this call
 *     only (`""` when unused); `entropyB64` = 96 bytes from `crypto.getRandomValues`.
 * JA: 金庫の操作（todo §38.K-2）。`secretA` / `secretB` はこの呼び出しだけのパスワード（不要なら `""`）。
 */
export function wasmVaultOp(
  storageJson: string,
  opJson: string,
  secretA: string,
  secretB: string,
  entropyB64: string,
  nowMs: number
): string {
  assertReady()
  return vault_op(storageJson, opJson, secretA, secretB, entropyB64, nowMs)
}

/**
 * EN: One `password -…` dialogue step (todo §38.K-3). Secrets are arguments only.
 * JA: `password -…` の対話の 1 手（todo §38.K-3）。秘密は引数でだけ渡す。
 */
export function wasmPasswordDialogueStep(
  stateJson: string,
  eventJson: string,
  storageJson: string,
  secrets: { answer: string; heldCurrent: string; heldFirst: string },
  entropyB64: string,
  nowMs: number
): string {
  assertReady()
  return password_dialogue_step(
    stateJson,
    eventJson,
    storageJson,
    secrets.answer,
    secrets.heldCurrent,
    secrets.heldFirst,
    entropyB64,
    nowMs
  )
}

export function wasmPasswordDialogueAccepts(op: string, minutes: string): boolean {
  assertReady()
  return password_dialogue_accepts(op, minutes)
}

/**
 * EN: One `sync -setup` / `sync -connect` dialogue step (todo §38.K-4): state + event + vault storage.
 * JA: `sync -setup` / `sync -connect` の対話の 1 手（todo §38.K-4）。状態 · 事象 · 金庫の保存値。
 */
export function wasmSyncDialogueStep(stateJson: string, eventJson: string, storageJson: string): string {
  assertReady()
  return sync_dialogue_step(stateJson, eventJson, storageJson)
}

export function wasmSyncDecide(kind: string, inputJson: string): string {
  assertReady()
  return sync_decide(kind, inputJson)
}

/** EN: i18n key when the host must refuse a UiAction kind, or `null` to run it (Rust `ui_gate`). */
export function wasmUiActionRefusal(kind: string, syncEnabled: boolean): string | null {
  assertReady()
  const key = ui_action_refusal(kind, syncEnabled)
  return key === "" ? null : key
}

/** EN: File transfer progress and queue decisions (Rust `file_transfer`). */
export function wasmFileTransfer(payloadJson: string): string {
  assertReady()
  return file_transfer(payloadJson)
}

/** EN: Local effect for a peer snapshot request (Rust `snapshot_remote`). */
export function wasmSnapshotRemote(payloadJson: string): string {
  assertReady()
  return snapshot_remote(payloadJson)
}

/** EN: Snapshot rule validation and matching (Rust `snapshot_rule`). */
export function wasmSnapshotRule(payloadJson: string): string {
  assertReady()
  return snapshot_rule(payloadJson)
}

/** EN: Multi-capture order assembly of watch archive and cache texts (Rust `snapshot_watch_merge`). */
export function wasmSnapshotWatchMerge(payloadJson: string): string {
  assertReady()
  return snapshot_watch_merge(payloadJson)
}

/** EN: `setting -set` patch JSON (Rust `setting_set`), `"null"` when refused. */
export function wasmSettingSetPatch(key: string, value: string): string {
  assertReady()
  return setting_set_patch(key, value)
}

/** EN: Whether an activity entry reaches the `log-level` threshold (Rust `log_level`). */
export function wasmLogLevelVisible(level: string, threshold: string): boolean {
  assertReady()
  return log_level_visible(level, threshold)
}

/** EN: `settings.json` import decision JSON (Rust `settings_import`). */
export function wasmSettingsImport(rawText: string): string {
  assertReady()
  return settings_import(rawText)
}

/** EN: List match fields JSON for a `-list` line (Rust `list_line`), `"null"` when it does not parse. */
export function wasmListMatch(
  listId: string,
  line: string,
  mode: "plain" | "picker",
  showUrl: boolean
): string {
  assertReady()
  return list_match(listId, line, mode, showUrl)
}

export function wasmSendPayloadPlan(kind: string, mode: string, payload: string): string {
  assertReady()
  return send_payload_plan(kind, mode, payload)
}
