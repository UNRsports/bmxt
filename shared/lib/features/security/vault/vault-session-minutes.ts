/**
 * EN: Approval session lengths (`password -session 5|15`). No imports, so WASM-free modules and
 *     Node tests can use them.
 * JA: 承認セッションの長さ（`password -session 5|15`）。import なしで、WASM を読まないモジュールや
 *     Node のテストからも使える。
 */
export const APPROVAL_SESSION_MINUTES = [5, 15] as const
export type ApprovalSessionMinutes = (typeof APPROVAL_SESSION_MINUTES)[number]
