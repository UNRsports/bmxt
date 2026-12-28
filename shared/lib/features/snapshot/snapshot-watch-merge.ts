import { ensureBmxtCore, isBmxtCoreReady, wasmSnapshotWatchMerge } from "../bmxt-core/wasm-host.ts"

export async function mergeSnapshotWatchArchive(input: {
  archive: string
  previous: string
  current: string
  captures?: readonly string[]
}): Promise<string> {
  if (!isBmxtCoreReady()) {
    await ensureBmxtCore()
  }
  const payload: {
    archive: string
    previous: string
    current: string
    captures?: readonly string[]
  } = {
    archive: input.archive,
    previous: input.previous,
    current: input.current
  }
  if (input.captures && input.captures.length > 0) {
    payload.captures = input.captures
  }
  return wasmSnapshotWatchMerge(JSON.stringify(payload))
}
