/**
 * EN: Collect Chrome precise coverage for the extension page and service worker.
 *     Active only when `BMXT_E2E_COVERAGE_DIR` is set. Firefox is out of scope.
 *     A closed prompt window drops its CDP session; take what is still live and
 *     attach again when the prompt opens.
 * JA: 拡張ページと Service Worker の Chrome precise coverage を取る。
 *     `BMXT_E2E_COVERAGE_DIR` があるときだけ動く。Firefox は対象外。
 *     プロンプト窓を閉じると CDP セッションは消える。残っている対象から取り、
 *     プロンプトを開き直したら付け直す。
 */

import { mkdir, writeFile } from "node:fs/promises"
import { join } from "node:path"
import type { WebDriver } from "selenium-webdriver"

type CdpResult = {
  result?: unknown
  error?: { message?: string }
}

type TargetInfo = {
  targetId: string
  type: string
  url: string
}

type CoverageCollector = {
  origin: string
  client: CdpClient
  attached: Map<string, string>
  scripts: unknown[]
}

const sessions = new WeakMap<WebDriver, CoverageCollector>()

function coverageDir(): string | null {
  const dir = process.env.BMXT_E2E_COVERAGE_DIR?.trim() ?? ""
  return dir.length > 0 ? dir : null
}

function debuggerAddress(caps: { get(key: string): unknown }): string | null {
  const options = caps.get("goog:chromeOptions")
  if (options instanceof Map) {
    const address = options.get("debuggerAddress")
    return typeof address === "string" && address.length > 0 ? address : null
  }
  if (options !== null && typeof options === "object" && "debuggerAddress" in options) {
    const address = (options as { debuggerAddress?: unknown }).debuggerAddress
    return typeof address === "string" && address.length > 0 ? address : null
  }
  return null
}

function sessionGone(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error)
  return message.includes("Session with given id not found") || message.includes("No session with given id")
}

async function browserWsUrl(address: string): Promise<string> {
  const response = await fetch(`http://${address}/json/version`)
  if (!response.ok) {
    throw new Error(`chrome debugger version HTTP ${String(response.status)}`)
  }
  const body = (await response.json()) as { webSocketDebuggerUrl?: string }
  if (typeof body.webSocketDebuggerUrl !== "string") {
    throw new Error("chrome debugger URL is missing")
  }
  return body.webSocketDebuggerUrl.replace("localhost", "127.0.0.1")
}

class CdpClient {
  private readonly socket: WebSocket
  private nextId = 1
  private readonly pending = new Map<number, { resolve: (value: unknown) => void; reject: (err: Error) => void }>()

  private constructor(socket: WebSocket) {
    this.socket = socket
    this.socket.addEventListener("message", (event) => {
      const message = JSON.parse(String(event.data)) as CdpResult & { id?: number }
      if (typeof message.id !== "number") {
        return
      }
      const waiter = this.pending.get(message.id)
      if (waiter === undefined) {
        return
      }
      this.pending.delete(message.id)
      if (message.error !== undefined) {
        waiter.reject(new Error(message.error.message ?? "CDP error"))
        return
      }
      waiter.resolve(message.result)
    })
  }

  static async connect(url: string): Promise<CdpClient> {
    const socket = new WebSocket(url)
    await new Promise<void>((resolve, reject) => {
      socket.addEventListener("open", () => resolve())
      socket.addEventListener("error", () => reject(new Error("CDP socket failed")))
    })
    return new CdpClient(socket)
  }

  send(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<unknown> {
    const id = this.nextId
    this.nextId += 1
    const payload: Record<string, unknown> = { id, method, params }
    if (sessionId !== undefined) {
      payload.sessionId = sessionId
    }
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject })
      this.socket.send(JSON.stringify(payload))
    })
  }

  close(): void {
    this.socket.close()
  }
}

async function connectCollector(driver: WebDriver, extensionOrigin: string): Promise<CoverageCollector> {
  const caps = await driver.getCapabilities()
  const address = debuggerAddress(caps)
  if (address === null) {
    throw new Error("chrome debuggerAddress is missing")
  }
  const client = await CdpClient.connect(await browserWsUrl(address))
  return {
    origin: extensionOrigin,
    client,
    attached: new Map(),
    scripts: []
  }
}

async function takeAttached(collector: CoverageCollector): Promise<void> {
  const live = new Map<string, string>()
  for (const [targetId, sessionId] of collector.attached) {
    try {
      const taken = (await collector.client.send("Profiler.takePreciseCoverage", {}, sessionId)) as {
        result?: unknown[]
      }
      for (const script of taken.result ?? []) {
        collector.scripts.push(script)
      }
      live.set(targetId, sessionId)
    } catch (error) {
      if (!sessionGone(error)) {
        throw error
      }
    }
  }
  collector.attached = live
}

async function attachCurrent(collector: CoverageCollector): Promise<void> {
  const listed = (await collector.client.send("Target.getTargets")) as { targetInfos?: TargetInfo[] }
  const targets = (listed.targetInfos ?? []).filter((target) => {
    if (!target.url.startsWith(collector.origin)) {
      return false
    }
    return target.type === "page" || target.type === "service_worker" || target.type === "worker"
  })
  for (const target of targets) {
    if (collector.attached.has(target.targetId)) {
      continue
    }
    const attached = (await collector.client.send("Target.attachToTarget", {
      targetId: target.targetId,
      flatten: true
    })) as { sessionId?: string }
    if (typeof attached.sessionId !== "string") {
      continue
    }
    await collector.client.send("Profiler.enable", {}, attached.sessionId)
    await collector.client.send(
      "Profiler.startPreciseCoverage",
      { callCount: false, detailed: true },
      attached.sessionId
    )
    collector.attached.set(target.targetId, attached.sessionId)
  }
}

/** EN: Take coverage from live targets and attach any extension target that appeared later. */
export async function refreshChromeCoverage(driver: WebDriver): Promise<void> {
  if (coverageDir() === null) {
    return
  }
  const collector = sessions.get(driver)
  if (collector === undefined) {
    return
  }
  await takeAttached(collector)
  await attachCurrent(collector)
}

/** EN: Start coverage after the BMXt page is open. No-op unless the coverage dir is set. */
export async function startChromeCoverage(driver: WebDriver, extensionOrigin: string): Promise<void> {
  if (coverageDir() === null) {
    return
  }
  if (!sessions.has(driver)) {
    sessions.set(driver, await connectCollector(driver, extensionOrigin))
  }
  await refreshChromeCoverage(driver)
}

/** EN: Write raw coverage JSON, then let the caller quit the browser. */
export async function finishChromeCoverage(driver: WebDriver): Promise<void> {
  const dir = coverageDir()
  const collector = sessions.get(driver)
  if (dir === null || collector === undefined) {
    return
  }
  sessions.delete(driver)
  try {
    await takeAttached(collector)
    await mkdir(dir, { recursive: true })
    const name = `chrome-${String(Date.now())}-${String(Math.random()).slice(2)}.json`
    await writeFile(join(dir, name), `${JSON.stringify(collector.scripts)}\n`)
  } finally {
    collector.client.close()
  }
}
