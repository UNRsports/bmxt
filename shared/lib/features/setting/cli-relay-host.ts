/**
 * EN: Announce this prompt page to the background and serve its CLI requests from here.
 * JA: このプロンプト頁の稼働を background に知らせ、CLI への依頼をここで処理する。
 */

import { startPromptLinkHost } from "../prompt-link/prompt-link-host.ts"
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

const DIRECT_CLIENTS: CliRelayDirect = {
  localhostCliPeer: rememberedStorageBridgePeer,
  bridgeResolve: resolveStorageBridgePeerDirect,
  bridgePut: storageBridgePutFileDirect,
  bridgeGet: storageBridgeGetFileDirect,
  bridgeList: storageBridgeListFilesDirect,
  fileResolve: resolveSnapshotFileOpenPeerDirect,
  fileStage: snapshotFileStageOnCliDirect,
  fileOpen: snapshotFileOpenOnCliDirect
}

/** EN: Call after the `setting sync` gate is applied, so no relayed call can bypass it. */
export function startCliRelayHost(): void {
  startPromptLinkHost((body) => serveCliRelay(DIRECT_CLIENTS, body))
}
