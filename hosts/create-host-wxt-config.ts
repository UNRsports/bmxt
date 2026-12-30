/**
 * EN: Factory for per-browser WXT configs.
 * WXT `root` is always `shared/` (entrypoints/public/lib). Host dirs only hold config + AMO kit.
 * JA: ブラウザ別 WXT 設定。WXT root は常に `shared/`。hosts は設定と AMO キットのみ。
 */

import { readFileSync } from "node:fs"
import { defineConfig } from "wxt"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import {
  FIREFOX_GECKO_ID,
  FIREFOX_STORE_PACKAGE_ENV,
  FIREFOX_STRICT_MIN_VERSION,
  firefoxHostPermissionManifestExtras,
  HOST_ORIGIN_PERMISSIONS,
  hostCommands,
  hostContentSecurityPolicy,
  hostIcons,
  hostPermissionsList,
  type HostBrowser
} from "./manifest-base"

const hostsDir = dirname(fileURLToPath(import.meta.url))
const repoRoot = join(hostsDir, "..")
const sharedDir = join(repoRoot, "shared")
const nodeEmptyShim = join(sharedDir, "lib/shims/node-empty.ts")

type ModuleGraphLookup = (id: string) => { readonly importedIds: readonly string[] } | null

function normalizeModuleId(id: string): string {
  return id.replace(/\\/g, "/")
}

function isBrowserFeatureModule(normalized: string): boolean {
  return (
    normalized.includes("/lib/features/sync/") ||
    normalized.includes("/lib/features/tabs/") ||
    normalized.includes("/lib/features/side-picker/") ||
    normalized.includes("/lib/features/search/")
  )
}

/** EN: i18n modules and every module they statically import (node_modules excluded). JA: i18n とその静的 import 先（node_modules 除く）。 */
function collectI18nClosure(allIds: readonly string[], getModuleInfo: ModuleGraphLookup): Set<string> {
  const closure = new Set<string>()
  const queue: string[] = []
  for (const id of allIds) {
    if (normalizeModuleId(id).includes("/lib/features/setting/i18n/")) {
      closure.add(id)
      queue.push(id)
    }
  }
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === undefined) {
      break
    }
    const info = getModuleInfo(current)
    if (info === null) {
      continue
    }
    for (const imported of info.importedIds) {
      if (closure.has(imported) || normalizeModuleId(imported).includes("/node_modules/")) {
        continue
      }
      closure.add(imported)
      queue.push(imported)
    }
  }
  return closure
}

/** EN: Modules that reach sync/tabs/search/side-picker through static imports (reverse BFS). JA: 静的 import で browser 系 feature に到達するモジュール（逆向き BFS）。 */
function collectModulesReachingBrowser(allIds: readonly string[], getModuleInfo: ModuleGraphLookup): Set<string> {
  const importers = new Map<string, string[]>()
  for (const id of allIds) {
    const info = getModuleInfo(id)
    if (info === null) {
      continue
    }
    for (const imported of info.importedIds) {
      const list = importers.get(imported)
      if (list === undefined) {
        importers.set(imported, [id])
      } else {
        list.push(id)
      }
    }
  }
  const reached = new Set<string>()
  const queue: string[] = []
  for (const id of allIds) {
    if (isBrowserFeatureModule(normalizeModuleId(id))) {
      reached.add(id)
      queue.push(id)
    }
  }
  while (queue.length > 0) {
    const current = queue.shift()
    if (current === undefined) {
      break
    }
    const list = importers.get(current)
    if (list === undefined) {
      continue
    }
    for (const importer of list) {
      if (!reached.has(importer)) {
        reached.add(importer)
        queue.push(importer)
      }
    }
  }
  return reached
}

function readExtensionVersion(): string {
  const raw = readFileSync(join(repoRoot, "package.json"), "utf8")
  const pkg = JSON.parse(raw) as { version?: unknown }
  if (typeof pkg.version === "string" && pkg.version.length > 0) {
    return pkg.version
  }
  return "0.0.0"
}

export function createHostWxtConfig(browser: HostBrowser) {
  const extensionVersion = readExtensionVersion()
  const firefoxStorePackage = process.env[FIREFOX_STORE_PACKAGE_ENV] === "1"
  // EN: AMO requires gecko.data_collection_permissions for new extensions
  //     (Nov 2025+). BMXt keeps data local (storage / UI memory) and does not
  //     transmit outside the extension — declare required: ["none"].
  //     Key name is data_collection_permissions (AMO UI may say "policy").
  // JA: 新規拡張は data_collection_permissions 必須。BMXt は外部送信なし → none。
  const manifestExtra =
    browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: FIREFOX_GECKO_ID,
              strict_min_version: FIREFOX_STRICT_MIN_VERSION,
              data_collection_permissions: {
                required: ["none"]
              }
            }
          },
          ...firefoxHostPermissionManifestExtras(firefoxStorePackage)
        }
      : {}

  return defineConfig({
    modules: ["@wxt-dev/module-react"],
    // Entrypoints must live under WXT root — use shared/ as the extension source root.
    root: sharedDir,
    outDir: join(repoRoot, ".output"),
    // EN: Stable zip names — `.output/bmxt-<version>-chrome.zip` / `…-firefox.zip`
    //     (not package.json `bmxt_demo` → bmxtdemo).
    zip: {
      name: "bmxt",
      artifactTemplate: "{{name}}-{{version}}-{{browser}}.zip",
      // EN: Do not emit WXT's incomplete Firefox sources.zip — `package:firefox`
      //     writes a full AMO tarball via hosts/firefox/scripts/package-amo-source.mjs.
      // JA: WXT の不完全な sources.zip は出さない。審査用は package:firefox 側で作る。
      zipSources: false
    },
    // Firefox defaults to MV2 unless forced; both store targets are MV3.
    manifestVersion: 3,
    vite: () => ({
      server: {
        fs: {
          allow: [repoRoot]
        }
      },
      resolve: {
        alias: {
          fs: nodeEmptyShim,
          path: nodeEmptyShim,
          crypto: nodeEmptyShim
        }
      },
      plugins: [
        {
          // EN: WXT background builds set inlineDynamicImports (no manualChunks).
          //     Apply feature splits only to multi-chunk UI / content builds.
          // JA: background は inlineDynamicImports のため manualChunks 不可。
          //     UI など複数 chunk ビルドにだけ feature 分割を適用する。
          name: "bmxt-split-large-feature-chunks",
          outputOptions(options) {
            if (options.inlineDynamicImports) {
              return options
            }
            // EN: Static-import closures, computed once per output from Rollup's module graph.
            // JA: 静的 import の到達集合。出力ごとに Rollup のモジュールグラフから一度だけ計算する。
            let i18nClosure: Set<string> | null = null
            let reachesBrowser: Set<string> | null = null
            return {
              ...options,
              manualChunks(id, meta) {
                const normalized = normalizeModuleId(id)
                if (normalized.includes("/node_modules/")) {
                  if (
                    normalized.includes("/react-dom/") ||
                    normalized.includes("/scheduler/") ||
                    /\/react\//.test(normalized)
                  ) {
                    return "vendor-react"
                  }
                  return "vendor"
                }
                if (i18nClosure === null || reachesBrowser === null) {
                  const allIds = Array.from(meta.getModuleIds())
                  i18nClosure = collectI18nClosure(allIds, meta.getModuleInfo)
                  reachesBrowser = collectModulesReachingBrowser(allIds, meta.getModuleInfo)
                }
                // EN: i18n plus everything it imports (e.g. translate/translation-pair). Pinning the
                //     closure here keeps those modules out of feature-browser, which imports i18n
                //     (otherwise feature-browser ↔ feature-i18n cycle).
                // JA: i18n とその import 先すべて（translate/translation-pair など）。到達集合ごと固定し、
                //     i18n を import する feature-browser へ入って循環するのを防ぐ。
                if (i18nClosure.has(id)) {
                  return "feature-i18n"
                }
                // EN: sync/tabs/search/side-picker cross-import; one chunk avoids circular splits.
                // JA: sync/tabs/search/side-picker は相互 import するため同一 chunk にまとめる。
                if (isBrowserFeatureModule(normalized)) {
                  return "feature-browser"
                }
                // EN: Other shared/lib modules that never reach the browser features (formatters,
                //     command-line, WASM glue, …). Their imports stay inside this set, i18n or vendor,
                //     so this chunk cannot form a cycle and keeps feature-browser under the warning limit.
                // JA: browser 系 feature に到達しないその他の shared/lib モジュール（整形・コマンド行・
                //     WASM glue など）。import 先はこの集合・i18n・vendor に閉じるため循環せず、
                //     feature-browser を警告閾値未満に保つ。
                if (normalized.includes("/shared/lib/") && !reachesBrowser.has(id)) {
                  return "feature-common"
                }
                return undefined
              }
            }
          }
        }
      ],
      build: {
        // EN: Keep the Rollup size warning; feature chunks above keep each file under it.
        // JA: サイズ警告閾値は維持。上記 feature 分割で各ファイルを閾値未満に保つ。
        chunkSizeWarningLimit: 700,
        // EN: Source maps only for `pnpm run coverage -- e2e`. Normal builds stay unmapped.
        // JA: ソースマップは `pnpm run coverage -- e2e` のときだけ出す。通常ビルドでは出さない。
        sourcemap: process.env.BMXT_COVERAGE_SOURCEMAP === "1"
      }
    }),
    manifest: {
      name: "__MSG_extensionName__",
      description: "__MSG_extensionDescription__",
      version: extensionVersion,
      default_locale: "en",
      permissions: hostPermissionsList(browser),
      // EN: https for in-page scripting; loopback door port for CLI sealed handshake only (todo §11).
      host_permissions: [...HOST_ORIGIN_PERMISSIONS],
      content_security_policy: hostContentSecurityPolicy(browser),
      commands: hostCommands(browser),
      action: {
        default_icon: hostIcons
      },
      icons: hostIcons,
      ...manifestExtra
    }
  })
}
