/**
 * EN: React surface of the security feature (window UI only; never imported by background code).
 * JA: セキュリティ機能の React 部品（ウィンドウ UI 専用。background からは import しない）。
 */

export { WindowGrantBar } from "./WindowGrantBar.tsx"
export { VaultStatusBar } from "./VaultStatusBar.tsx"
export { useGrantedPeers, useSessionGrants } from "./use-granted-peers.ts"
export { useApprovalActive } from "./use-approval-active.ts"
