/**
 * EN: Open the browser file chooser from a dialogue answer and read one text file (todo §37).
 *     The chooser needs transient user activation; the Enter key that submitted the answer gives
 *     it (HTML "activation-triggering input event"). Without activation the chooser would not open
 *     and no event would fire, so this returns `unavailable` instead of waiting forever.
 * JA: 対話の回答からブラウザのファイル選択を開き、テキストファイルを 1 つ読む（todo §37）。
 *     ファイル選択には一時的なユーザー操作（transient activation）が要る。回答を送った Enter キーが
 *     それに当たる（HTML の activation-triggering input event）。操作が無いと選択画面は開かず
 *     イベントも来ないため、待ち続けずに `unavailable` を返す。
 */

/** EN: Largest file read (ticket files are far smaller). */
export const PICK_TEXT_FILE_MAX_BYTES = 256 * 1024

export type PickedTextFile =
  | { kind: "text"; text: string }
  | { kind: "cancelled" }
  | { kind: "unavailable" }
  | { kind: "failed" }

const ACCEPT = "application/json,.json,text/plain,.txt"

function hasUserActivation(): boolean {
  const activation = navigator.userActivation
  if (activation === undefined || activation === null) {
    return true
  }
  return activation.isActive
}

export function pickTextFile(): Promise<PickedTextFile> {
  if (typeof document === "undefined" || typeof navigator === "undefined") {
    return Promise.resolve({ kind: "unavailable" })
  }
  if (!hasUserActivation()) {
    return Promise.resolve({ kind: "unavailable" })
  }
  const input = document.createElement("input")
  input.type = "file"
  input.accept = ACCEPT
  return new Promise<PickedTextFile>((resolve) => {
    let settled = false
    const finish = (result: PickedTextFile): void => {
      if (settled) {
        return
      }
      settled = true
      input.value = ""
      resolve(result)
    }
    input.addEventListener("cancel", () => {
      finish({ kind: "cancelled" })
    })
    input.addEventListener("change", () => {
      const file = input.files?.[0]
      if (file === undefined) {
        finish({ kind: "cancelled" })
        return
      }
      if (file.size > PICK_TEXT_FILE_MAX_BYTES) {
        finish({ kind: "failed" })
        return
      }
      file.text().then(
        (text) => {
          finish({ kind: "text", text })
        },
        () => {
          finish({ kind: "failed" })
        }
      )
    })
    try {
      input.click()
    } catch {
      finish({ kind: "unavailable" })
    }
  })
}
