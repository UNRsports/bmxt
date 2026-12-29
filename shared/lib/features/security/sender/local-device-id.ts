/**
 * EN: This browser's device id for grant guidance (`{localDevice}`).
 * JA: 許可案内の `{localDevice}` に入れる、このブラウザの device id。
 */

let rememberedLocalDeviceId = ""

/** EN: Remember this browser's device id so grant guidance can name it. */
export function rememberLocalDeviceId(deviceId: string): void {
  const trimmed = deviceId.trim()
  if (trimmed.length > 0) {
    rememberedLocalDeviceId = trimmed
  }
}

/** EN: Remembered id, or `?` before identity is loaded. */
export function localDeviceId(): string {
  return rememberedLocalDeviceId.length > 0 ? rememberedLocalDeviceId : "?"
}
