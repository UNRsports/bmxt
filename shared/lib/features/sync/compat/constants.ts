/**
 * EN: Wire protocol + closed feature / capability vocabulary (§29, §34). Generated from
 *     `shared/manifest/bmxt-sync-wire.json` — this file only re-exports.
 * JA: ワイヤ版と閉じた機能・能力語彙（§29・§34）。正本はマニフェスト、本ファイルは再エクスポートのみ。
 */

import { BMXT_CAPABILITIES, BMXT_COMPAT_FEATURES } from "../wire/wire.gen.ts"

export {
  BMXT_CAPABILITIES,
  BMXT_COMPAT_FEATURES,
  BMXT_WIRE_PROTOCOL,
  type BmxtCapability,
  type BmxtCompatFeature
} from "../wire/wire.gen.ts"

/** EN: Allowlist used when parsing peer-advertised feature tokens. */
export const BMXT_COMPAT_FEATURE_ALLOWLIST: ReadonlySet<string> = new Set<string>(
  BMXT_COMPAT_FEATURES
)

/** EN: Allowlist used when parsing peer-advertised capability tokens. */
export const BMXT_CAPABILITY_ALLOWLIST: ReadonlySet<string> = new Set<string>(BMXT_CAPABILITIES)
