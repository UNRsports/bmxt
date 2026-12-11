/**
 * EN: Wire protocol + closed feature vocabulary for CLI↔extension compat (§29).
 * JA: CLI↔拡張互換用ワイヤ版と閉じた機能語彙（§29）。
 */

/** EN: Integer wire protocol — bump only on breaking SyncBusCommand semantics. */
export const BMXT_WIRE_PROTOCOL = 1 as const

/**
 * EN: Features this build advertises / expects peers to support for full parity.
 * JA: 本ビルドが広告し、完全パリティ時に peer に期待する機能集合。
 */
export const BMXT_COMPAT_FEATURES: readonly string[] = [
  "tabs_list",
  "tabs_ops",
  "open_tabs",
  "search_query",
  "bookmarks_ops",
  "bookmarks_import",
  "dom_list",
  "nav_control",
  "probe_capabilities",
  "mesh_peers",
  "peer_announce",
  "tab_capture",
  "envelope_v2",
  "setup_session",
  "settings_apply"
] as const

/** EN: Allowlist used when parsing peer-advertised feature tokens. */
export const BMXT_COMPAT_FEATURE_ALLOWLIST: ReadonlySet<string> = new Set(
  BMXT_COMPAT_FEATURES
)
