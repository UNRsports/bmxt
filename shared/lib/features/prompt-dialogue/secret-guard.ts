/**
 * EN: Window-wide flag for secret input (todo §37). History / candidate MRU writers check it as a
 *     second line of defence so a future caller cannot record anything while a password is typed.
 * JA: 秘密入力中を示すウィンドウ単位のフラグ（todo §37）。履歴 · 候補 MRU の書き込み側が確認し、
 *     パスワード入力中は将来の呼び出し元からも何も記録されないようにする（多重防御）。
 */

let activeCount = 0

export function beginSecretInput(): () => void {
  activeCount += 1
  let released = false
  return () => {
    if (released) {
      return
    }
    released = true
    activeCount = Math.max(0, activeCount - 1)
  }
}

export function isSecretInputActive(): boolean {
  return activeCount > 0
}
