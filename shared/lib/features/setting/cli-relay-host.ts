/**
 * EN: Announce this prompt page to the background and serve its CLI requests from here.
 * JA: このプロンプト頁の稼働を background に知らせ、CLI への依頼をここで処理する。
 */

import type { StoredFileRef } from "../file-transfer/transfer-options.ts"
import { startPromptLinkHost } from "../prompt-link/prompt-link-host.ts"
import { readInternalSnapshotBody } from "../snapshot/snapshot-internal-store.ts"
import { readSnapshotWatchCacheMarkdown } from "../snapshot/snapshot-watch-cache.ts"
import { serveCliRelay, type CliRelayDirect } from "./cli-relay.ts"
import {
  resolveSnapshotFileOpenPeerDirect,
  snapshotFileOpenOnCliDirect,
  snapshotFileStageOnCliDirect
} from "./snapshot-file-open-client.ts"
import {
  rememberedStorageBridgePeer,
  resolveStorageBridgePeerDirect,
  storageBridgeGetFileDirect,
  storageBridgeListFilesDirect,
  storageBridgePutFileDirect
} from "./storage-bridge-client.ts"

async function readStored(ref: StoredFileRef): Promise<Uint8Array | null> {
  const markdown =
    ref.kind === "snapshot"
      ? await readInternalSnapshotBody(ref.fileName)
      : await readSnapshotWatchCacheMarkdown(ref.fileName)
  return markdown === null ? null : new TextEncoder().encode(markdown)
}

const DIRECT_CLIENTS: CliRelayDirect = {
  localhostCliPeer: rememberedStorageBridgePeer,
  bridgeResolve: resolveStorageBridgePeerDirect,
  bridgePut: storageBridgePutFileDirect,
  bridgeGet: storageBridgeGetFileDirect,
  bridgeList: storageBridgeListFilesDirect,
  fileResolve: resolveSnapshotFileOpenPeerDirect,
  fileStage: snapshotFileStageOnCliDirect,
  fileOpen: snapshotFileOpenOnCliDirect,
  readStored
}

/** EN: Call after the `setting sync` gate is applied, so no relayed call can bypass it. */
export function startCliRelayHost(): void {
  startPromptLinkHost((body) => serveCliRelay(DIRECT_CLIENTS, body))
}
