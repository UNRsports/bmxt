/**
 * EN: Host origin patterns mirrored from `hosts/manifest-base.ts` — keep them in sync.
 * JA: `hosts/manifest-base.ts` と同一の host origin パターン。同期を保つこと。
 */

export const HTTPS_HOST_ORIGINS = ["https://*/*"] as const

/** EN: Local door (`bmxt` CLI); the `/setup` content script needs this grant. */
export const DOOR_HOST_ORIGINS = ["http://127.0.0.1:17653/*", "http://localhost:17653/*"] as const
