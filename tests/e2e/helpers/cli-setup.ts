/**
 * EN: `bmxt setup` e2e helpers — hub rpc over the door with the isolated HOME door token (todo §33.9).
 * JA: `bmxt setup` e2e ヘルパー — 一時 HOME の door トークンで door 経由の hub rpc（todo §33.9）。
 */

import { readFileSync } from "node:fs"
import { join } from "node:path"
import type { MeshHome } from "./family-mesh.ts"

const DOOR_HUB_RPC_URL = "http://127.0.0.1:17653/v1/hub/rpc"

export type HubRpcResult = {
  ok: boolean
  result?: unknown
  error?: string
}

function readDoorToken(home: MeshHome): string {
  return readFileSync(join(home.homeDir, ".config", "bmxt", "door-token"), "utf8").trim()
}

/** EN: One hub rpc call (same channel the wizard uses when a daemon owns the door). */
export async function hubRpc(
  home: MeshHome,
  method: string,
  params: Record<string, unknown> = {}
): Promise<HubRpcResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 130_000)
  try {
    const res = await fetch(DOOR_HUB_RPC_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${readDoorToken(home)}`
      },
      body: JSON.stringify({ method, params }),
      signal: controller.signal
    })
    const body = (await res.json()) as HubRpcResult
    return body
  } finally {
    clearTimeout(timer)
  }
}

export async function hubRpcOk(
  home: MeshHome,
  method: string,
  params: Record<string, unknown> = {}
): Promise<unknown> {
  const response = await hubRpc(home, method, params)
  if (response.ok !== true) {
    throw new Error(`hub rpc ${method} failed: ${response.error ?? "unknown"}`)
  }
  return response.result
}

export type SetupStatusView = {
  phase: string
  sas?: string | null
  extDeviceId?: string | null
  extFeatures?: string[]
}

export async function setupStatus(home: MeshHome): Promise<SetupStatusView> {
  return (await hubRpcOk(home, "setup_status")) as SetupStatusView
}

export async function connectedDeviceIds(home: MeshHome): Promise<string[]> {
  const rows = (await hubRpcOk(home, "list_connected")) as Array<{ deviceId?: string }>
  const ids: string[] = []
  for (const row of rows) {
    if (typeof row.deviceId === "string") {
      ids.push(row.deviceId)
    }
  }
  return ids
}
