/**
 * EN: Display label for a sender: the self-declared name (controls and bidi removed, capped) plus
 *     a short device id. Pure, display only.
 * JA: 送信元の表示ラベル（自己申告の名前から制御文字 · 双方向制御を除き上限で切り、短い端末 ID を添える）。
 *     純粋関数で表示専用。
 */

const LABEL_MAX_CHARS = 64

function stripControls(text: string): string {
  let out = ""
  for (const ch of text) {
    const code = ch.codePointAt(0) ?? 0
    const isControl = code < 0x20 || (code >= 0x7f && code <= 0x9f)
    const isBidi = (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
    if (!isControl && !isBidi) {
      out += ch
    }
  }
  return out
}

export function senderLabelOf(displayName: string | null, deviceId: string): string {
  const name = displayName === null ? "" : stripControls(displayName).trim().slice(0, LABEL_MAX_CHARS)
  const shortId = stripControls(deviceId).slice(0, 12)
  if (name.length === 0) {
    return shortId
  }
  return `${name} (${shortId})`
}
