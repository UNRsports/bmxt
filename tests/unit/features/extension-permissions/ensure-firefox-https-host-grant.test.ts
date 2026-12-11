import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import {
  DOOR_HOST_ORIGINS,
  ensureFirefoxHttpsHostGrant
} from "../../../../shared/lib/features/extension-permissions/ensure-firefox-https-host-grant.ts"

type PermissionQuery = { origins?: string[] }

function installGeckoPermissionsMock(granted: Set<string>, requests: string[][]): void {
  const g = globalThis as typeof globalThis & { chrome?: unknown }
  g.chrome = {
    runtime: {
      getManifest: () => ({ browser_specific_settings: { gecko: {} } })
    },
    permissions: {
      contains: async (query: PermissionQuery): Promise<boolean> => {
        const origins = query.origins ?? []
        return origins.every((origin) => granted.has(origin))
      },
      request: async (query: PermissionQuery): Promise<boolean> => {
        const origins = query.origins ?? []
        requests.push(origins)
        for (const origin of origins) {
          granted.add(origin)
        }
        return true
      }
    }
  }
}

describe("ensureFirefoxHttpsHostGrant", () => {
  afterEach(() => {
    const g = globalThis as typeof globalThis & { chrome?: unknown }
    delete g.chrome
  })

  it("requests the local door origins when only https is granted (setup page detection)", async () => {
    const requests: string[][] = []
    installGeckoPermissionsMock(new Set(["https://*/*"]), requests)
    assert.equal(await ensureFirefoxHttpsHostGrant(), true)
    assert.deepEqual(requests, [[...DOOR_HOST_ORIGINS]])
  })

  it("requests https and door origins together after a temporary Reload", async () => {
    const requests: string[][] = []
    installGeckoPermissionsMock(new Set(), requests)
    assert.equal(await ensureFirefoxHttpsHostGrant(), true)
    assert.deepEqual(requests, [["https://*/*", ...DOOR_HOST_ORIGINS]])
  })

  it("does not prompt when every origin is already granted", async () => {
    const requests: string[][] = []
    installGeckoPermissionsMock(new Set(["https://*/*", ...DOOR_HOST_ORIGINS]), requests)
    assert.equal(await ensureFirefoxHttpsHostGrant(), true)
    assert.deepEqual(requests, [])
  })
})
