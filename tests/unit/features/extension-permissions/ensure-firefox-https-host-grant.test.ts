import assert from "node:assert/strict"
import { afterEach, describe, it } from "node:test"
import {
  DOOR_HOST_ORIGINS,
  beginFirefoxHttpsHostGrantFromGesture,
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

  it("starts the host request synchronously from the user-action handler", async () => {
    const requests: string[][] = []
    installGeckoPermissionsMock(new Set(), requests)
    beginFirefoxHttpsHostGrantFromGesture()
    assert.deepEqual(requests, [["https://*/*", ...DOOR_HOST_ORIGINS]])
    assert.equal(await ensureFirefoxHttpsHostGrant(), true)
  })

  it("does not open a second prompt while the first gesture request is open", async () => {
    const requests: string[][] = []
    installGeckoPermissionsMock(new Set(), requests)
    beginFirefoxHttpsHostGrantFromGesture()
    beginFirefoxHttpsHostGrantFromGesture()
    assert.equal(requests.length, 1)
    assert.equal(await ensureFirefoxHttpsHostGrant(), true)
  })

  it("reports the current grant when no gesture request was started", async () => {
    const requests: string[][] = []
    installGeckoPermissionsMock(new Set(["https://*/*", ...DOOR_HOST_ORIGINS]), requests)
    assert.equal(await ensureFirefoxHttpsHostGrant(), true)
    assert.deepEqual(requests, [])
  })

  it("reports missing hosts when the gesture request was refused", async () => {
    const requests: string[][] = []
    const g = globalThis as typeof globalThis & { chrome?: unknown }
    g.chrome = {
      runtime: {
        getManifest: () => ({ browser_specific_settings: { gecko: {} } })
      },
      permissions: {
        contains: async (): Promise<boolean> => false,
        request: async (query: PermissionQuery): Promise<boolean> => {
          requests.push(query.origins ?? [])
          return false
        }
      }
    }
    beginFirefoxHttpsHostGrantFromGesture()
    assert.equal(await ensureFirefoxHttpsHostGrant(), false)
    assert.equal(requests.length, 1)
  })
})
