/**
 * EN: Multi-subscriber inbound command dispatch (auto-mesh + peer-compat coexistence).
 * JA: 受信コマンドの複数購読 fan-out（auto-mesh と peer-compat の共存）。
 */

import type { SyncBusCommand } from "../types.ts"

export type BusCommandHandler = (command: SyncBusCommand) => void | Promise<void>

export type CommandHandlerFanout = {
  onCommand(handler: BusCommandHandler): () => void
  dispatch(command: SyncBusCommand): Promise<void>
}

/**
 * EN: Create a Set-backed fan-out that never replaces prior handlers on subscribe.
 * JA: 購読時に既存ハンドラを上書きしない Set ベース fan-out を作る。
 */
export function createCommandHandlerFanout(): CommandHandlerFanout {
  const handlers = new Set<BusCommandHandler>()
  return {
    onCommand(handler) {
      handlers.add(handler)
      return () => {
        handlers.delete(handler)
      }
    },
    async dispatch(command) {
      for (const handler of [...handlers]) {
        await handler(command)
      }
    }
  }
}
