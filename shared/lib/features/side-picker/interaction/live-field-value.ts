/**
 * EN: Keys run after the browser has already written the typed characters into the field.
 *     React state for that field can lag on a slow machine, so the field's current value is
 *     the source of truth. `fallback` is used only when the field is not mounted.
 * JA: キー処理の時点で、打った文字はすでに入力欄に入っている。遅い環境ではその欄の React の値が
 *     遅れることがあるため、入力欄の現在値を正本にする。欄が無いときだけ `fallback` を使う。
 */

export function liveFieldValue(
  field: HTMLTextAreaElement | HTMLInputElement | null,
  fallback: string
): string {
  if (field === null) {
    return fallback
  }
  return field.value
}
