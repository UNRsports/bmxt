import type { ListResult } from "../../command-line/list-output/types.ts"
import { LIST_OUTPUT_SCHEMA } from "../../command-line/list-output/types.ts"
import type { DispatchHostContext } from "../../dispatch/dispatch-context.ts"
import { MAX_AGGREGATED_SEARCH_ENTRIES } from "../../search/limits.ts"
import { remoteSearchNoticeRecords } from "../../search/peer/remote-search-detail-notices.ts"
import { fetchSearchListResult } from "../../search/search-list-plain.ts"
import { searchListPatternFromLine } from "../../search/search-list-picker-parse.ts"
import { normalizeSearchPattern } from "../../search/search-format.ts"
import type { UiLocale } from "../../setting/locale.ts"
import { loadOrCreateDeviceIdentity } from "../device/device-identity.ts"
import { getRememberedLocalhostCliDeviceId } from "../localhost-cli-peer.ts"
import { getSyncService } from "../facade/sync-service.ts"
import type { DeviceListScope } from "./device-list-scope"
import { stripDeviceScopeFromSearchDispatchLine } from "./device-list-scope"
import type { CrossDeviceFetchMeta } from "./fetch-cross-device-tabs"
import { SYNC_REMOTE_QUERY_TIMEOUT_MS } from "./remote-query-limits"
import {
  mergeListResults,
  remoteSearchHitsToListRecords,
  tagListRecords,
  type DeviceTag
} from "./tag-list-records"

export type CrossDeviceSearchFetchOptions = {
  dispatchLine: string
  locale: UiLocale
  ctx: DispatchHostContext
  scope: DeviceListScope
  onProgress?: (message: string) => Promise<void>
}

async function localTaggedSearch(
  options: CrossDeviceSearchFetchOptions,
  peerLine: string,
  tag: DeviceTag
): Promise<ListResult> {
  const local = await fetchSearchListResult({
    dispatchLine: peerLine,
    ctx: options.ctx,
    locale: options.locale,
    onProgress: options.onProgress
  })
  return {
    ...local,
    records: tagListRecords(local.records, tag)
  }
}

function raceSearchRemote(
  searchRemote: (
    remoteId: string,
    peerLine: string
  ) => Promise<{ ok: boolean; detail: string | null; hits: import("../types.ts").SyncRemoteSearchHit[] }>,
  remoteId: string,
  peerLine: string
): Promise<{ ok: boolean; detail: string | null; hits: import("../types.ts").SyncRemoteSearchHit[] }> {
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) {
        return
      }
      settled = true
      resolve({ ok: false, detail: "peer_timeout", hits: [] })
    }, SYNC_REMOTE_QUERY_TIMEOUT_MS)
    void searchRemote(remoteId, peerLine).then((remote) => {
      if (settled) {
        return
      }
      settled = true
      clearTimeout(timer)
      resolve(remote)
    })
  })
}

function snapshotFileName(path: string): string {
  const trimmed = path.trim()
  if (trimmed.length === 0) {
    return ""
  }
  const parts = trimmed.split("/")
  return parts[parts.length - 1] ?? trimmed
}

function snapshotHitKey(record: {
  fields: { source?: unknown; path?: unknown; absolutePath?: unknown }
}): string {
  const source = String(record.fields.source ?? "")
  const sources = source.split(",").map((part) => part.trim())
  if (!sources.includes("snapshot")) {
    return ""
  }
  const path = String(record.fields.path ?? "").trim()
  const fileName = snapshotFileName(path)
  if (fileName.length > 0) {
    return `file:${fileName}`
  }
  const absolutePath = String(record.fields.absolutePath ?? "").trim()
  if (absolutePath.length > 0) {
    return `path:${absolutePath}`
  }
  return ""
}

/**
 * EN: Local snapshot search already includes this browser's CLI bridge copies.
 *     Drop the same snapshot files when the localhost CLI answers `--peers`.
 * JA: ローカル snapshot 検索は、このブラウザの CLI bridge 写しを既に含む。
 *     localhost CLI が `--peers` に答えた同じ snapshot ファイルは重ねない。
 */
function dropCliSnapshotsAlreadyFoundLocally(
  remoteId: string,
  records: ListResult["records"],
  localRecords: ListResult["records"]
): ListResult["records"] {
  const cliId = getRememberedLocalhostCliDeviceId()
  if (cliId === null || remoteId !== cliId) {
    return records
  }
  const localKeys = new Set<string>()
  for (const record of localRecords) {
    const key = snapshotHitKey(record)
    if (key.length > 0) {
      localKeys.add(key)
    }
  }
  return records.filter((record) => {
    const key = snapshotHitKey(record)
    if (key.length === 0) {
      return true
    }
    return !localKeys.has(key)
  })
}

function trimAggregatedResult(result: ListResult): { result: ListResult; truncated: boolean } {
  if (result.records.length <= MAX_AGGREGATED_SEARCH_ENTRIES) {
    return { result, truncated: false }
  }
  return {
    result: {
      ...result,
      records: result.records.slice(0, MAX_AGGREGATED_SEARCH_ENTRIES)
    },
    truncated: true
  }
}

/**
 * EN: Fetch search ListResult for local / one peer / local+connected peers.
 * JA: ローカル・単一ピア・接続ピア横断の search ListResult を取得する。
 */
export async function fetchCrossDeviceSearchList(
  options: CrossDeviceSearchFetchOptions
): Promise<{ result: ListResult; meta: CrossDeviceFetchMeta; notices: string[] }> {
  const peerLine = stripDeviceScopeFromSearchDispatchLine(options.dispatchLine)
  const device = await loadOrCreateDeviceIdentity()
  const localTag: DeviceTag = {
    deviceId: device.deviceId,
    deviceName: device.displayName,
    remote: false
  }
  const notices: string[] = []
  const devicesQueried: string[] = []
  const devicesFailed: string[] = []

  if (options.scope.kind === "local") {
    // EN: Preserve legacy search labels when no cross-device flag is set.
    const local = await fetchSearchListResult({
      dispatchLine: peerLine,
      ctx: options.ctx,
      locale: options.locale,
      onProgress: options.onProgress
    })
    devicesQueried.push(device.deviceId)
    return {
      result: local,
      meta: { devicesQueried, devicesFailed },
      notices
    }
  }

  const service = getSyncService()

  if (options.scope.kind === "device") {
    const remoteId = options.scope.deviceId
    devicesQueried.push(remoteId)
    const remote = await raceSearchRemote(
      (id, line) => service.searchRemote(id, line),
      remoteId,
      peerLine
    )
    if (!remote.ok) {
      devicesFailed.push(remoteId)
      notices.push(`sync.list.peerFailed:${remoteId}:${remote.detail ?? ""}`)
      return {
        result: {
          schema: LIST_OUTPUT_SCHEMA,
          command: "search",
          subcommand: "-list",
          records: [],
          meta: {
            devicesQueried: devicesQueried.join(","),
            devicesFailed: devicesFailed.join(","),
            syncNotices: notices.join("\n")
          }
        },
        meta: { devicesQueried, devicesFailed },
        notices
      }
    }
    const status = await service.status()
    const name =
      status.members.find((m) => m.deviceId === remoteId)?.displayName ?? remoteId
    const pattern = normalizeSearchPattern(searchListPatternFromLine(peerLine))
    const remoteNotices = remoteSearchNoticeRecords(remote.detail, pattern)
    const hitRecords = remoteSearchHitsToListRecords(remote.hits, {
      deviceId: remoteId,
      deviceName: name,
      remote: true
    })
    const trimmed = trimAggregatedResult({
      schema: LIST_OUTPUT_SCHEMA,
      command: "search",
      subcommand: "-list",
      records: [...remoteNotices, ...hitRecords],
      meta:
        notices.length > 0
          ? {
              devicesQueried: devicesQueried.join(","),
              devicesFailed: devicesFailed.join(","),
              syncNotices: notices.join("\n")
            }
          : {
              devicesQueried: devicesQueried.join(","),
              devicesFailed: devicesFailed.join(",")
            }
    })
    if (trimmed.truncated) {
      notices.push(`sync.list.aggregatedTruncated:${MAX_AGGREGATED_SEARCH_ENTRIES}`)
    }
    return {
      result: trimmed.result,
      meta: { devicesQueried, devicesFailed },
      notices
    }
  }

  const parts: ListResult[] = []
  const local = await localTaggedSearch(options, peerLine, localTag)
  parts.push(local)
  devicesQueried.push(device.deviceId)

  const status = await service.status()
  const memberNameById = new Map<string, string>()
  for (const member of status.members) {
    memberNameById.set(member.deviceId, member.displayName)
  }
  const connectedIds = status.connections
    .filter(
      (row) =>
        row.state === "connected" &&
        row.deviceId !== device.deviceId &&
        row.deviceId !== "pending-offer"
    )
    .map((row) => row.deviceId)

  const remoteSettled = await Promise.allSettled(
    connectedIds.map(async (remoteId) => {
      const remote = await raceSearchRemote(
        (id, line) => service.searchRemote(id, line),
        remoteId,
        peerLine
      )
      return { remoteId, remote }
    })
  )

  for (const settled of remoteSettled) {
    if (settled.status !== "fulfilled") {
      notices.push("sync.list.peerFailed:unknown:rejected")
      continue
    }
    const { remoteId, remote } = settled.value
    devicesQueried.push(remoteId)
    if (!remote.ok) {
      devicesFailed.push(remoteId)
      notices.push(`sync.list.peerFailed:${remoteId}:${remote.detail ?? ""}`)
      continue
    }
    const name = memberNameById.get(remoteId) ?? remoteId
    const pattern = normalizeSearchPattern(searchListPatternFromLine(peerLine))
    const remoteNotices = remoteSearchNoticeRecords(remote.detail, pattern)
    const remoteRecords = dropCliSnapshotsAlreadyFoundLocally(
      remoteId,
      remoteSearchHitsToListRecords(remote.hits, {
        deviceId: remoteId,
        deviceName: name,
        remote: true
      }),
      local.records
    )
    parts.push({
      schema: LIST_OUTPUT_SCHEMA,
      command: "search",
      subcommand: "-list",
      records: [...remoteNotices, ...remoteRecords]
    })
  }

  if (connectedIds.length === 0) {
    notices.push("sync.list.noConnectedPeers")
  }

  const merged = mergeListResults("search", "-list", parts, {
    devicesQueried: devicesQueried.join(","),
    devicesFailed: devicesFailed.join(","),
    syncNotices: notices.length > 0 ? notices.join("\n") : undefined
  })
  const noticesFirst = merged.records.filter((record) => record.fields.source === "notice")
  const hits = merged.records.filter((record) => record.fields.source !== "notice")
  hits.sort((a, b) => {
    const pathA = String(a.fields.absolutePath ?? a.fields.url ?? "")
    const pathB = String(b.fields.absolutePath ?? b.fields.url ?? "")
    const pathCmp = pathA.localeCompare(pathB)
    if (pathCmp !== 0) {
      return pathCmp
    }
    const channelCmp = String(a.fields.source ?? "").localeCompare(String(b.fields.source ?? ""))
    if (channelCmp !== 0) {
      return channelCmp
    }
    return String(a.fields.deviceId ?? "").localeCompare(String(b.fields.deviceId ?? ""))
  })
  merged.records = [...noticesFirst, ...hits]
  const trimmed = trimAggregatedResult(merged)
  if (trimmed.truncated) {
    notices.push(`sync.list.aggregatedTruncated:${MAX_AGGREGATED_SEARCH_ENTRIES}`)
    const meta = {
      ...(trimmed.result.meta ?? {}),
      syncNotices: notices.join("\n")
    }
    return {
      result: { ...trimmed.result, meta },
      meta: { devicesQueried, devicesFailed },
      notices
    }
  }

  return {
    result: trimmed.result,
    meta: { devicesQueried, devicesFailed },
    notices
  }
}
