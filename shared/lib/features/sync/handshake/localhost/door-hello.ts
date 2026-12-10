/**
 * EN: Unseal / validate CLI localhost hello (Family membership — ignore unrelated localhost).
 * JA: CLI localhost hello の Family 認証（無関係な localhost は無視）。
 */

import {
  isEnvelopeExpired,
  unsealJsonPayload
} from "../../crypto/family-crypto.ts"
import { inboundEnvelopeReplayGuard } from "../../crypto/envelope-replay-guard.ts"
import type { SyncSealedEnvelope } from "../../types.ts"
import { advertFromOptionalFields } from "../../compat/evaluate-compat.ts"
import type { CompatAdvert } from "../../compat/types.ts"
import { LOCALHOST_DOOR_PORT } from "./door-constants.ts"

export type LocalhostDoorHello = {
  v: number
  kind: string
  familyId: string
  deviceId: string
  displayName: string
  port: number
  /** EN: §29 additive — absent on legacy CLI. */
  wireProtocol?: number
  cliVersion?: string
  features?: string[]
}

export async function unsealDoorHello(
  envelope: SyncSealedEnvelope,
  seedB64: string,
  expectedFamilyId: string
): Promise<LocalhostDoorHello | null> {
  if (envelope.kind !== "signal") {
    return null
  }
  if (envelope.familyId !== expectedFamilyId) {
    return null
  }
  if (isEnvelopeExpired(envelope)) {
    return null
  }
  const plain = await unsealJsonPayload<LocalhostDoorHello>(envelope, seedB64)
  if (plain === null) {
    return null
  }
  if (!inboundEnvelopeReplayGuard.checkAndRemember(envelope)) {
    return null
  }
  if (plain.v !== 1 || plain.kind !== "localhost-door") {
    return null
  }
  if (plain.familyId !== expectedFamilyId) {
    return null
  }
  if (typeof plain.deviceId !== "string" || plain.deviceId.trim().length < 8) {
    return null
  }
  if (plain.port !== LOCALHOST_DOOR_PORT) {
    return null
  }
  return plain
}

/**
 * EN: Extract §29 compat advert from a validated door hello (legacy → null fields).
 * JA: 検証済み door hello から §29 互換広告を取り出す（旧 CLI は null 欄）。
 */
export function compatAdvertFromDoorHello(hello: LocalhostDoorHello): CompatAdvert {
  return advertFromOptionalFields({
    wireProtocol: hello.wireProtocol,
    productVersion: hello.cliVersion,
    features: hello.features
  })
}
