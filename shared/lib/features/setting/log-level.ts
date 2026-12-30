/**
 * EN: Activity log threshold stored in UI settings (`setting -set log-level`, todo §50).
 *     Rust (`bmxt_core::log_level`) validates values and decides what is shown; this only
 *     normalizes the stored value, which is read before WASM may be ready.
 * JA: UI 設定に保存する活動ログの閾値（`setting -set log-level`、todo §50）。値の検証と表示の
 *     判断は Rust。ここは WASM の準備前にも読む保存値を正規化するだけ。
 */

export const LOG_LEVEL_TOKENS = ["warn", "info", "debug", "trace"] as const

export type LogLevel = (typeof LOG_LEVEL_TOKENS)[number]

export const DEFAULT_LOG_LEVEL: LogLevel = "info"

export function isLogLevel(raw: unknown): raw is LogLevel {
  return raw === "warn" || raw === "info" || raw === "debug" || raw === "trace"
}

/** EN: Missing or unknown values read as the default. */
export function normalizeLogLevel(raw: unknown): LogLevel {
  if (isLogLevel(raw)) {
    return raw
  }
  return DEFAULT_LOG_LEVEL
}
