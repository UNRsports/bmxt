/**
 * EN: Closed-set parser for `setting -set <key> <value>` (no storage / Chrome imports).
 * JA: `setting -set` の閉集合パーサ（ストレージ／Chrome 非依存）。
 */

import { wasmSettingSetPatch } from "../bmxt-core/wasm-host.ts"
import { LOG_LEVEL_TOKENS } from "./log-level.ts"
import { SEARCH_LEGEND_MODE_TOKENS } from "./search-legend-mode.ts"
import type { SettingDraftPatch } from "./setting-list-picker-state.ts"

/**
 * EN: Closed key tokens for `setting -set` IME candidates (order = menu order).
 * JA: `setting -set` IME 候補の閉集合キー（並び＝メニュー順）。
 */
export const SETTING_SET_KEY_TOKENS = [
  "locale",
  "edit-picker",
  "ime-candidate-help",
  "prompt-fire",
  "sync",
  "sync-auto-reconnect",
  "search-legend",
  "log-level",
  "fg",
  "bg-color",
  "size",
  "font",
  "search-hit-highlight",
  "search-jump-highlight",
  "sync-link-bg",
  "sync-link-fg",
  "picker-fg",
  "picker-bg-color",
  "picker-size",
  "picker-font",
  "sync-hold-ms",
  "cli-door-retry-ms",
  "bg-image",
  "picker-bg-image"
] as const

export type SettingSetKeyToken = (typeof SETTING_SET_KEY_TOKENS)[number]

const SETTING_SET_BOOL_VALUE_TOKENS = ["on", "off"] as const
const SETTING_SET_CLEAR_VALUE_TOKENS = ["default", "reset"] as const
const SETTING_SET_TIMING_VALUE_TOKENS = ["default"] as const
const SETTING_SET_LOG_LEVEL_VALUE_TOKENS = [...LOG_LEVEL_TOKENS, "default"] as const
const SETTING_SET_LOCALE_VALUE_TOKENS = ["ja", "en"] as const

/**
 * EN: Discrete value tokens for `setting -set <key> ` IME candidates.
 *     Free-form keys that accept clear tokens return default/reset only.
 * JA: `setting -set <key> ` の離散値候補。クリア可能な自由入力キーは default/reset のみ。
 */
export function settingSetValueCandidates(key: string): readonly string[] | null {
  const k = key.trim().toLowerCase()
  if (k === "locale") {
    return SETTING_SET_LOCALE_VALUE_TOKENS
  }
  if (
    k === "edit-picker" ||
    k === "ime-candidate-help" ||
    k === "prompt-fire" ||
    k === "sync" ||
    k === "sync-auto-reconnect"
  ) {
    return SETTING_SET_BOOL_VALUE_TOKENS
  }
  if (k === "search-legend") {
    return SEARCH_LEGEND_MODE_TOKENS
  }
  if (k === "log-level") {
    return SETTING_SET_LOG_LEVEL_VALUE_TOKENS
  }
  if (k === "sync-hold-ms" || k === "cli-door-retry-ms") {
    return SETTING_SET_TIMING_VALUE_TOKENS
  }
  if (
    k === "fg" ||
    k === "bg-color" ||
    k === "size" ||
    k === "font" ||
    k === "search-hit-highlight" ||
    k === "search-jump-highlight" ||
    k === "sync-link-bg" ||
    k === "sync-link-fg" ||
    k === "picker-fg" ||
    k === "picker-bg-color" ||
    k === "picker-size" ||
    k === "picker-font" ||
    k === "bg-image" ||
    k === "picker-bg-image"
  ) {
    return SETTING_SET_CLEAR_VALUE_TOKENS
  }
  return null
}

const SETTING_SET_PATCH_KEYS: ReadonlySet<string> = new Set([
  "locale",
  "editPicker",
  "imeCandidateHelp",
  "promptFire",
  "sync",
  "syncAutoReconnect",
  "searchLegendMode",
  "logLevel",
  "syncHoldIntervalMs",
  "cliDoorRetryMs",
  "appearance",
  "picker"
])

/**
 * EN: Map `setting -set <key> <value>` onto a settings patch. The key set and value rules are Rust
 *     (`bmxt_core::setting_set`, todo §38.K-6); `null` when Rust refuses the value.
 * JA: `setting -set <key> <value>` を設定の差分にする。キーと値の規則は Rust
 *     （`bmxt_core::setting_set`、todo §38.K-6）。Rust が値を断ると `null`。
 */
export function settingSetPatchFromArgs(
  key: string,
  value: string
): SettingDraftPatch | null {
  const parsed: unknown = JSON.parse(wasmSettingSetPatch(key, value))
  if (parsed === null) {
    return null
  }
  if (typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("setting_set_patch: unexpected reply")
  }
  for (const field of Object.keys(parsed)) {
    if (!SETTING_SET_PATCH_KEYS.has(field)) {
      throw new Error(`setting_set_patch: unexpected field ${field}`)
    }
  }
  return parsed as SettingDraftPatch
}
