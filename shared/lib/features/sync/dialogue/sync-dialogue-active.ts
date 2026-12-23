/**
 * EN: Whether a `sync -setup` / `sync -connect` dialogue is running (todo §37). The handshake Copy
 *     bar hides while it is, because the dialogue offers copy / save itself.
 * JA: `sync -setup` / `sync -connect` の対話が進行中か（todo §37）。対話自身がコピー · 保存を
 *     案内するので、その間は握手のコピー帯を隠す。
 */

let active = false

const listeners = new Set<() => void>()

export function isSyncDialogueActive(): boolean {
  return active
}

export function setSyncDialogueActive(next: boolean): void {
  if (active === next) {
    return
  }
  active = next
  for (const listener of listeners) {
    listener()
  }
}

export function subscribeSyncDialogueActive(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
