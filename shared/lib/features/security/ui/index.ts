/**
 * EN: React surface of the security feature (window UI only; never imported by background code).
 * JA: セキュリティ機能の React 部品（ウィンドウ UI 専用。background からは import しない）。
 */

export { HoldRequestPanel, HOLD_PROMPT_ARM_DELAY_MS } from "./HoldRequestPanel.tsx"
export { WindowGrantBar } from "./WindowGrantBar.tsx"
export { VaultStatusBar } from "./VaultStatusBar.tsx"
export { useApprovalActive } from "./use-approval-active.ts"
