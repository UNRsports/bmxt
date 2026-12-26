/**
 * EN: The BMXt prompt window owns the Family DataChannel to the localhost CLI.
 *     Background command handlers must not open a second door session.
 * JA: localhost CLI への Family DataChannel は BMXt プロンプト窓が持つ。
 *     背景のコマンド処理は door セッションを別に開いてはならない。
 */

type TunnelHostGlobal = typeof globalThis & {
  __bmxt_localhost_cli_tunnel_host__?: boolean
}

let tunnelQueue: Promise<void> = Promise.resolve()

export function markLocalhostCliTunnelHost(): void {
  const globalRef = globalThis as TunnelHostGlobal
  globalRef.__bmxt_localhost_cli_tunnel_host__ = true
}

export function clearLocalhostCliTunnelHost(): void {
  const globalRef = globalThis as TunnelHostGlobal
  globalRef.__bmxt_localhost_cli_tunnel_host__ = false
}

export function isLocalhostCliTunnelHost(): boolean {
  const globalRef = globalThis as TunnelHostGlobal
  return globalRef.__bmxt_localhost_cli_tunnel_host__ === true
}

/** EN: Run CLI tunnel operations one at a time on the prompt window. */
export function enqueueLocalhostCliTunnelOp<T>(task: () => Promise<T>): Promise<T> {
  const run = tunnelQueue.then(task, task)
  tunnelQueue = run.then(
    () => undefined,
    () => undefined
  )
  return run
}
