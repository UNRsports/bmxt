/**
 * EN: Runtime capabilities this host advertises in peer_announce (BMXT-WIRE/1 L4).
 *     Each browser keeps its own strengths: Chrome advertises built-in Translator pairs,
 *     a receiver advertises `nav_remote_accept` only while `sync -remote-nav` is on.
 * JA: peer_announce で広告する実行時 capability。ブラウザごとの持ち味をそのまま申告する。
 */

import { loadRemoteNavSettings } from "../bus/remote-nav-settings.ts"
import type { BmxtCapability } from "./constants.ts"
import { pairAvailability } from "../../translate/translator-service.ts"
import { TRANSLATION_PAIR_IDS, type TranslationPairId } from "../../translate/translation-pair.ts"

const PAIR_CAPABILITY: Record<TranslationPairId, BmxtCapability> = {
  "ja-en": "translator:ja-en",
  "en-ja": "translator:en-ja"
}

async function translatorPairUsable(pairId: TranslationPairId): Promise<boolean> {
  try {
    const availability = await pairAvailability(pairId)
    return availability === "available" || availability === "downloadable"
  } catch {
    return false
  }
}

export async function collectLocalCapabilities(): Promise<BmxtCapability[]> {
  const out: BmxtCapability[] = []
  for (const pairId of TRANSLATION_PAIR_IDS) {
    if (await translatorPairUsable(pairId)) {
      out.push(PAIR_CAPABILITY[pairId])
    }
  }
  try {
    const remoteNav = await loadRemoteNavSettings()
    if (remoteNav.accept) {
      out.push("nav_remote_accept")
    }
  } catch {
    /* EN: storage unavailable — omit the capability rather than claim it. */
  }
  out.sort()
  return out
}

export function peerHasCapability(
  capabilities: readonly string[] | null | undefined,
  capability: BmxtCapability
): boolean {
  if (capabilities === null || capabilities === undefined) {
    return false
  }
  return capabilities.includes(capability)
}
