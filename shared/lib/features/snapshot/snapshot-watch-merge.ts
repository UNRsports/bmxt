import { ensureBmxtCore, isBmxtCoreReady, wasmSnapshotWatchMerge } from "../bmxt-core/wasm-host.ts"

export async function mergeSnapshotWatchArchive(input: {
  archive: string
  previous: string
  current: string
}): Promise<string> {
  if (!isBmxtCoreReady()) {
    await ensureBmxtCore()
  }
  return wasmSnapshotWatchMerge(
    JSON.stringify({
      archive: input.archive,
      previous: input.previous,
      current: input.current
    })
  )
}
