/**
 * EN: Public surface of the security feature (todo §35). Import from here only.
 *     React components live in `./ui/index.ts` so background bundles stay React-free.
 * JA: セキュリティ機能の公開 API（§35）。外部からはここだけを import する。
 *     React 部品は `./ui/index.ts`（background バンドルに React を入れないため）。
 */

export {
  approveHeldRequest,
  denyHeldRequest,
  getHoldStore,
  subscribeSecurityActivity,
  installSecurityGate,
  type InstallSecurityGateDeps
} from "./runtime.ts"
export type { ActivityEntry } from "./activity/activity-log.ts"
export { takeAdmittedCommand } from "./gate/gate.ts"
export type {
  AdmittedCommand,
  GateDecision,
  HeldExecute,
  HoldNoticeState,
  SecurityGate
} from "./gate/gate.ts"
export {
  isHoldableRequest,
  outboundWireCommand,
  pausedReplyTimeoutMs,
  senderReplyTimeoutMs
} from "./sender/reply-timeout.ts"
export type { HeldField, HeldRequestView, HeldSummary, HeldViewStore } from "./hold/held-view.ts"
export {
  SECURITY_GRANT_DURATIONS,
  type SecurityGrantDuration,
  type SecuritySenderKind
} from "./policy/policy-glue.ts"
export { loadPeerGrants, type PeerGrantMap } from "./peer-grants/peer-grants-store.ts"
export {
  loadWindowGrants,
  revokeWindowGrant,
  subscribeWindowGrants,
  type WindowGrantMap
} from "./window-grant/window-grant-store.ts"
export {
  securityGuidanceKey,
  securityGuidanceToken,
  SECURITY_GUIDANCE_TOKEN_PREFIX
} from "./sender/guidance-keys.ts"
export { securityGuidanceText, expandSecurityGuidanceToken } from "./sender/guidance.ts"
export {
  peerGrantKindsToken,
  type PeerGrantAction,
  type PeerGrantKinds
} from "./peer-grants/peer-grant-change.ts"
export { formatPeerGrantColumn, runPeerGrantCommand } from "./peer-grants/run-peer-grant-command.ts"
export { runAuditCommand } from "./audit/run-audit-command.ts"
export { loadAuditLog } from "./audit/audit-store.ts"
export type { AuditLoad, AuditRecord, AuditVerdict } from "./audit/audit-store.ts"
export { loadSecurityView } from "./host/security-ops.ts"
export type { RosterMemberView, SecurityView } from "./host/security-view.ts"
export type { FamilySecret, VaultStatus } from "./vault/vault-types.ts"
export { loadVaultStatus, subscribeVaultChanges } from "./vault/vault-store.ts"
export {
  APPROVAL_SESSION_MINUTES,
  cancelPendingJoin,
  changeVaultPassword,
  closeApprovalSession,
  completePendingJoin,
  createVault,
  isApprovalSessionActive,
  joinFamilyInVault,
  loadPendingJoin,
  lockVault,
  openApprovalSession,
  purgeLegacyData,
  stagePendingJoin,
  unlockVault,
  type ApprovalSessionMinutes,
  type CompleteJoinResult,
  type StageJoinResult,
  type VaultActionError,
  type VaultActionResult
} from "./vault/vault-actions.ts"
export { subscribePendingJoin, type JoinedPeer } from "./vault/vault-io.ts"
export {
  vaultGuidanceToken,
  vaultStatusGuidanceCode,
  type VaultGuidanceCode
} from "./vault/vault-guidance.ts"
