/**
 * EN: Live-mesh predicates — PC "connected" alone is not enough; DataChannel must be open.
 * JA: 生存メッシュ判定。PC の connected だけでは不十分。DataChannel open が必要。
 */

/**
 * EN: Peer is usable for mesh announce / hop relay / skip-offer.
 * JA: mesh 広告・中継・offer スキップに使える生存 peer。
 */
export function isLiveMeshPeer(args: {
  connectionState: string
  channelOpen: boolean
}): boolean {
  return args.connectionState === "connected" && args.channelOpen === true
}

/**
 * EN: Peer is mid-handshake or live — outbound directed offer should wait.
 * JA: 握手中または生存 — directed offer を出さず待つ。
 */
export function isBusyMeshPeer(args: {
  connectionState: string
  channelOpen: boolean
}): boolean {
  if (isLiveMeshPeer(args)) {
    return true
  }
  return args.connectionState === "connecting" || args.connectionState === "checking"
}
