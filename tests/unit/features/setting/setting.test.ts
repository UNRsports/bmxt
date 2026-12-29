import { before, describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import assert from "node:assert/strict"
import { parseAppearanceResetConfirmAnswer } from "../../../../shared/lib/features/setting/parse-appearance-reset-confirm.ts"
import { parseHexColor, previewHexColor } from "../../../../shared/lib/features/setting/validate-color.ts"
import { parseUiLocaleSettingToken, settingTokenForUiLocale } from "../../../../shared/lib/features/setting/locale.ts"
import { parseFontSizePx } from "../../../../shared/lib/features/setting/validate-size.ts"
import {
  parseSettingExitListLine,
  parseSettingIncompleteLine,
  parseSettingListLine
} from "../../../../shared/lib/features/setting/setting-list-picker-input.ts"
import {
  applySettingDraftPatchToSettings,
  createSettingListPickerState,
  settingPickerApplyDraftToMain,
  settingPickerUpdateDraft
} from "../../../../shared/lib/features/setting/setting-list-picker-state.ts"
import {
  SETTING_SET_KEY_TOKENS,
  settingSetPatchFromArgs,
  settingSetValueCandidates
} from "../../../../shared/lib/features/setting/setting-set-args.ts"
import { settingMainRowTargetView } from "../../../../shared/lib/features/setting/setting-picker-nav.ts"
import { buildZipArchive, parseZipArchive } from "../../../../shared/lib/features/setting/zip-store.ts"
import {
  EXTERNAL_SETTINGS_BUNDLE_DIR,
  formatExternalSettingsBundleDisplayName,
  listKnownBundleImageFileNames
} from "../../../../shared/lib/features/setting/settings-bundle-layout.ts"
import {
  normalizeUiSettingsStorageConfig,
  type UiSettingsStorageConfig
} from "../../../../shared/lib/features/setting/settings-storage-mode.ts"
import type { UiAppearance } from "../../../../shared/lib/features/setting/appearance.ts"
import {
  buildSettingsExportJson,
  parseSettingsExportJson
} from "../../../../shared/lib/features/setting/settings-export.ts"
import {
  DEFAULT_CLI_DOOR_RETRY_MS,
  DEFAULT_SYNC_HOLD_INTERVAL_MS
} from "../../../../shared/lib/features/setting/sync-timing.ts"
import type { UiSettings } from "../../../../shared/lib/features/setting/settings.ts"
import { DEFAULT_LOG_LEVEL, LOG_LEVEL_TOKENS, normalizeLogLevel } from "../../../../shared/lib/features/setting/log-level.ts"
import { isSettingListSubView } from "../../../../shared/lib/features/setting/setting-picker-nav.ts"
import { buildSettingPickerRowCommandLine } from "../../../../shared/lib/features/picker/build-setting-command-line.ts"

before(() => {
  ensureBmxtCoreForTests()
})

function testAppearance(patch: Partial<UiAppearance> | null = null): UiAppearance {
  return {
    fg: patch?.fg ?? null,
    bgColor: patch?.bgColor ?? null,
    fontSize: patch?.fontSize ?? null,
    fontFamily: patch?.fontFamily ?? null,
    bgImageDataUrl: patch?.bgImageDataUrl ?? null,
    editPicker: patch?.editPicker ?? false,
    searchHitHighlightBg: patch?.searchHitHighlightBg ?? null,
    searchJumpHighlightBg: patch?.searchJumpHighlightBg ?? null,
    syncLinkBg: patch?.syncLinkBg ?? null,
    syncLinkFg: patch?.syncLinkFg ?? null,
    picker: {
      fg: patch?.picker?.fg ?? null,
      bgColor: patch?.picker?.bgColor ?? null,
      fontSize: patch?.picker?.fontSize ?? null,
      fontFamily: patch?.picker?.fontFamily ?? null,
      bgImageDataUrl: patch?.picker?.bgImageDataUrl ?? null
    }
  }
}

function testSettings(patch: Partial<UiSettings> = {}): UiSettings {
  return {
    locale: patch.locale ?? "ja",
    imeCandidateHelp: patch.imeCandidateHelp ?? true,
    promptFire: patch.promptFire ?? false,
    sync: patch.sync ?? true,
    syncAutoReconnect: patch.syncAutoReconnect ?? true,
    searchLegendMode: patch.searchLegendMode ?? "text",
    logLevel: patch.logLevel ?? DEFAULT_LOG_LEVEL,
    syncHoldIntervalMs: patch.syncHoldIntervalMs ?? DEFAULT_SYNC_HOLD_INTERVAL_MS,
    cliDoorRetryMs: patch.cliDoorRetryMs ?? DEFAULT_CLI_DOOR_RETRY_MS,
    appearance: patch.appearance ?? testAppearance(null)
  }
}

const SETTINGS_JSON_NAME = "settings.json"

describe("parseAppearanceResetConfirmAnswer", () => {
  it("accepts y and n", () => {
    assert.equal(parseAppearanceResetConfirmAnswer("y"), "yes")
    assert.equal(parseAppearanceResetConfirmAnswer("N"), "no")
  })

  it("rejects other input", () => {
    assert.equal(parseAppearanceResetConfirmAnswer("maybe"), "invalid")
  })
})

describe("previewHexColor", () => {
  it("previews partial hex while typing", () => {
    assert.equal(previewHexColor("#c9d1d9"), "#c9d1d9")
    assert.equal(previewHexColor("#c9d"), "#cc99dd")
    assert.equal(previewHexColor("#c9"), "#c90000")
    assert.equal(previewHexColor("red"), null)
  })
})

describe("parseHexColor", () => {
  it("accepts #rrggbb", () => {
    assert.equal(parseHexColor("#C9D1D9"), "#c9d1d9")
  })

  it("expands #rgb", () => {
    assert.equal(parseHexColor("#abc"), "#aabbcc")
  })

  it("rejects non-hex", () => {
    assert.equal(parseHexColor("red"), null)
    assert.equal(parseHexColor("#gggggg"), null)
  })
})

describe("parseSettingsExportJson search highlight colors", () => {
  it("validates highlight colors from zip JSON", async () => {
    const json = JSON.stringify({
      version: 2,
      locale: "en",
      appearance: {
        fg: null,
        bgColor: null,
        fontSize: null,
        fontFamily: null,
        bgImageFile: null,
        searchHitHighlightBg: "#ffc9dd",
        searchJumpHighlightBg: '#fff;}body{background:red}/*',
        syncLinkBg: "#1f6feb",
        syncLinkFg: "not-a-color",
        editPicker: false,
        picker: {
          fg: null,
          bgColor: null,
          fontSize: null,
          fontFamily: null,
          bgImageFile: null
        }
      }
    })
    const settings = await parseSettingsExportJson(json, new Map())
    assert.equal(settings.appearance.searchHitHighlightBg, "#ffc9dd")
    assert.equal(settings.appearance.searchJumpHighlightBg, null)
    assert.equal(settings.appearance.syncLinkBg, "#1f6feb")
    assert.equal(settings.appearance.syncLinkFg, null)
  })

  it("rejects invalid highlight colors on storage-shaped normalize path", async () => {
    const json = JSON.stringify({
      version: 2,
      locale: "ja",
      appearance: {
        fg: null,
        bgColor: null,
        fontSize: null,
        fontFamily: null,
        bgImageFile: null,
        searchHitHighlightBg: "red",
        searchJumpHighlightBg: "#abc",
        syncLinkBg: "#abc",
        syncLinkFg: "red",
        editPicker: false,
        picker: {
          fg: null,
          bgColor: null,
          fontSize: null,
          fontFamily: null,
          bgImageFile: null
        }
      }
    })
    const settings = await parseSettingsExportJson(json, new Map())
    assert.equal(settings.appearance.searchHitHighlightBg, null)
    assert.equal(settings.appearance.searchJumpHighlightBg, "#aabbcc")
    assert.equal(settings.appearance.syncLinkBg, "#aabbcc")
    assert.equal(settings.appearance.syncLinkFg, null)
  })
})

describe("retired host-ui settings compatibility", () => {
  it("imports leftover hostUiMode / extraKeysMode without failing", async () => {
    const json = JSON.stringify({
      version: 2,
      locale: "en",
      hostUiMode: "mobile",
      extraKeysMode: "on",
      appearance: {
        fg: null,
        bgColor: null,
        fontSize: null,
        fontFamily: null,
        bgImageFile: null,
        searchHitHighlightBg: null,
        searchJumpHighlightBg: null,
        syncLinkBg: null,
        syncLinkFg: null,
        editPicker: false,
        picker: {
          fg: null,
          bgColor: null,
          fontSize: null,
          fontFamily: null,
          bgImageFile: null
        }
      }
    })
    const settings = await parseSettingsExportJson(json, new Map())
    assert.equal(settings.locale, "en")
    assert.equal("hostUiMode" in settings, false)
  })

  it("omits hostUiMode from new exports", () => {
    const exported = buildSettingsExportJson(testSettings({ locale: "en" }))
    assert.equal("hostUiMode" in exported, false)
    assert.equal("extraKeysMode" in exported, false)
  })
})

describe("locale setting tokens", () => {
  it("maps --japanese and --english", () => {
    assert.equal(parseUiLocaleSettingToken("--japanese"), "ja")
    assert.equal(parseUiLocaleSettingToken("--english"), "en")
    assert.equal(settingTokenForUiLocale("ja"), "--japanese")
    assert.equal(settingTokenForUiLocale("en"), "--english")
  })
})

describe("parseFontSizePx", () => {
  it("normalizes size", () => {
    assert.equal(parseFontSizePx("12"), "12px")
    assert.equal(parseFontSizePx("12px"), "12px")
    assert.equal(parseFontSizePx("40"), null)
  })
})

describe("setting list picker draft", () => {
  it("creates draft from committed settings", () => {
    const state = createSettingListPickerState(
      testSettings({
        locale: "en",
        appearance: testAppearance({
          fg: "#ffffff",
          fontSize: "14px"
        })
      })
    )
    assert.equal(state.draft.locale, "en")
    assert.equal(state.draft.imeCandidateHelp, true)
    assert.equal(state.draft.promptFire, false)
    assert.equal(state.draft.sync, true)
    assert.equal(state.draft.syncAutoReconnect, true)
    assert.equal(state.draft.searchLegendMode, "text")
    assert.equal(state.draft.appearance.fg, "#ffffff")
    assert.equal(state.draft.appearance.fontSize, "14px")
  })

  it("updates draft without touching view", () => {
    const base = createSettingListPickerState(testSettings())
    const next = settingPickerUpdateDraft(
      { ...base, view: "language" },
      { locale: "en", appearance: { fg: "#112233" } }
    )
    assert.equal(next.view, "language")
    assert.equal(next.draft.locale, "en")
    assert.equal(next.draft.appearance.fg, "#112233")
  })

  it("applies draft and returns to main atomically", () => {
    const base = createSettingListPickerState(testSettings({ locale: "en" }))
    const next = settingPickerApplyDraftToMain(
      { ...base, view: "language", editing: true, editDraft: "#ff0000" },
      {
        locale: "ja",
        imeCandidateHelp: false,
        promptFire: true,
        sync: false,
        syncAutoReconnect: false,
        searchLegendMode: "text_emoji",
        appearance: { fg: "#aabbcc" }
      }
    )
    assert.equal(next.view, "main")
    assert.equal(next.editing, false)
    assert.equal(next.editDraft, "")
    assert.equal(next.draft.locale, "ja")
    assert.equal(next.draft.imeCandidateHelp, false)
    assert.equal(next.draft.promptFire, true)
    assert.equal(next.draft.sync, false)
    assert.equal(next.draft.syncAutoReconnect, false)
    assert.equal(next.draft.searchLegendMode, "text_emoji")
    assert.equal(next.draft.appearance.fg, "#aabbcc")
  })
  it("maps reset-default to confirm view", () => {
    assert.equal(settingMainRowTargetView("reset-default"), "resetConfirm")
  })
  it("treats retired host-ui as an unknown setting -set key", () => {
    assert.equal(settingMainRowTargetView("host-ui"), null)
    assert.equal(settingSetPatchFromArgs("host-ui", "auto"), null)
    assert.equal(settingSetPatchFromArgs("host-ui", "desktop"), null)
    assert.equal(settingSetPatchFromArgs("host-ui", "mobile"), null)
    assert.equal(SETTING_SET_KEY_TOKENS.includes("host-ui"), false)
    assert.equal(settingSetValueCandidates("host-ui"), null)
  })
  it("maps ime-candidate-help to imeCandidateHelp view", () => {
    assert.equal(settingMainRowTargetView("ime-candidate-help"), "imeCandidateHelp")
  })
  it("maps prompt-fire to promptFire view", () => {
    assert.equal(settingMainRowTargetView("prompt-fire"), "promptFire")
  })
  it("setting -set prompt-fire accepts on/off", () => {
    assert.deepEqual(settingSetPatchFromArgs("prompt-fire", "on"), { promptFire: true })
    assert.deepEqual(settingSetPatchFromArgs("prompt-fire", "off"), { promptFire: false })
    assert.equal(settingSetPatchFromArgs("prompt-fire", "maybe"), null)
  })
  it("maps sync gates to views and setting -set on/off", () => {
    assert.equal(settingMainRowTargetView("sync-enabled"), "syncEnabled")
    assert.equal(settingMainRowTargetView("sync-auto-reconnect"), "syncAutoReconnect")
    assert.deepEqual(settingSetPatchFromArgs("sync", "on"), { sync: true })
    assert.deepEqual(settingSetPatchFromArgs("sync", "off"), { sync: false })
    assert.deepEqual(settingSetPatchFromArgs("sync-auto-reconnect", "off"), {
      syncAutoReconnect: false
    })
    assert.equal(settingSetPatchFromArgs("sync", "maybe"), null)
  })
  it("lists closed setting -set key tokens and discrete value candidates", () => {
    assert.ok(SETTING_SET_KEY_TOKENS.includes("locale"))
    assert.ok(SETTING_SET_KEY_TOKENS.includes("prompt-fire"))
    assert.ok(SETTING_SET_KEY_TOKENS.includes("sync"))
    assert.ok(SETTING_SET_KEY_TOKENS.includes("sync-auto-reconnect"))
    assert.deepEqual(settingSetValueCandidates("locale"), ["ja", "en"])
    assert.deepEqual(settingSetValueCandidates("prompt-fire"), ["on", "off"])
    assert.deepEqual(settingSetValueCandidates("sync"), ["on", "off"])
    assert.deepEqual(settingSetValueCandidates("sync-auto-reconnect"), ["on", "off"])
    assert.deepEqual(settingSetValueCandidates("search-legend"), [
      "text",
      "emoji",
      "text_emoji"
    ])
    assert.deepEqual(settingSetValueCandidates("fg"), ["default", "reset"])
    assert.deepEqual(settingSetValueCandidates("sync-hold-ms"), ["default"])
    assert.equal(settingSetValueCandidates("unknown-key"), null)
  })
  it("setting -set appearance scalars validate and clear", () => {
    assert.deepEqual(settingSetPatchFromArgs("fg", "#abc"), { appearance: { fg: "#aabbcc" } })
    assert.deepEqual(settingSetPatchFromArgs("bg-color", "default"), {
      appearance: { bgColor: null }
    })
    assert.deepEqual(settingSetPatchFromArgs("size", "14"), {
      appearance: { fontSize: "14px" }
    })
    assert.deepEqual(settingSetPatchFromArgs("picker-fg", "#112233"), {
      picker: { fg: "#112233" }
    })
    assert.deepEqual(settingSetPatchFromArgs("sync-link-bg", "#1f6feb"), {
      appearance: { syncLinkBg: "#1f6feb" }
    })
    assert.deepEqual(settingSetPatchFromArgs("sync-link-fg", "default"), {
      appearance: { syncLinkFg: null }
    })
    assert.equal(settingSetPatchFromArgs("fg", "red"), null)
    assert.equal(settingSetPatchFromArgs("size", "99"), null)
  })
  it("applySettingDraftPatchToSettings merges appearance without mutating input", () => {
    const committed = testSettings({
      appearance: testAppearance({ fg: "#111111" })
    })
    const next = applySettingDraftPatchToSettings(committed, {
      appearance: {
        fg: "#abcdef",
        searchHitHighlightBg: "#ffc9dd",
        syncLinkBg: "#161b22",
        syncLinkFg: "#ffffff"
      }
    })
    assert.equal(committed.appearance.fg, "#111111")
    assert.equal(next.appearance.fg, "#abcdef")
    assert.equal(next.appearance.searchHitHighlightBg, "#ffc9dd")
    assert.equal(next.appearance.syncLinkBg, "#161b22")
    assert.equal(next.appearance.syncLinkFg, "#ffffff")
  })
  it("maps search-legend to searchLegend view", () => {
    assert.equal(settingMainRowTargetView("search-legend"), "searchLegend")
  })
  it("maps sync rows to syncPanel / device name / guide action", () => {
    assert.equal(settingMainRowTargetView("sync"), "syncPanel")
    assert.equal(settingMainRowTargetView("sync-device-name"), "syncDeviceName")
    assert.equal(settingMainRowTargetView("sync-setup-guide"), null)
  })
})

describe("setting list input", () => {
  it("parses -list and -exit -list", () => {
    assert.equal(parseSettingIncompleteLine("setting"), true)
    assert.deepEqual(parseSettingListLine("setting -list"), {})
    assert.equal(parseSettingListLine("setting -list --picker"), null)
    assert.equal(parseSettingExitListLine("setting -exit -list"), true)
    assert.equal(parseSettingListLine("setting -language"), null)
  })
})

describe("ui settings storage config", () => {
  it("normalizes storage mode", () => {
    assert.deepEqual(normalizeUiSettingsStorageConfig(null), {
      mode: "internal",
      directoryName: null
    })
    assert.deepEqual(
      normalizeUiSettingsStorageConfig({ mode: "external", directoryName: "bmxt-config" }),
      { mode: "external", directoryName: "bmxt-config" } satisfies UiSettingsStorageConfig
    )
    assert.deepEqual(normalizeUiSettingsStorageConfig({ mode: "bogus" as "internal" }), {
      mode: "internal",
      directoryName: null
    })
    assert.deepEqual(
      normalizeUiSettingsStorageConfig({ mode: "bridge", directoryName: "ignored" }),
      { mode: "bridge", directoryName: null } satisfies UiSettingsStorageConfig
    )
  })
})

describe("external settings bundle", () => {
  it("formats nested bundle display name", () => {
    assert.equal(
      formatExternalSettingsBundleDisplayName("Documents"),
      `Documents/${EXTERNAL_SETTINGS_BUNDLE_DIR}`
    )
  })

  it("lists known background image file names", () => {
    const names = listKnownBundleImageFileNames()
    assert.ok(names.includes("background-image.png"))
    assert.ok(names.includes("picker-background-image.webp"))
    assert.equal(names.length, 8)
  })
})

describe("zip store", () => {
  it("round-trips file entries", () => {
    const json = JSON.stringify({ version: 1, locale: "ja" })
    const zip = buildZipArchive([
      { name: SETTINGS_JSON_NAME, data: new TextEncoder().encode(json) },
      { name: "background-image.png", data: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }
    ])
    const entries = parseZipArchive(zip)
    assert.equal(entries.length, 2)
    assert.equal(entries[0]!.name, SETTINGS_JSON_NAME)
    assert.equal(new TextDecoder().decode(entries[0]!.data), json)
    assert.equal(entries[1]!.name, "background-image.png")
  })
})

describe("log-level setting (todo §50)", () => {
  it("sets, resets and refuses values through Rust", () => {
    assert.deepEqual(settingSetPatchFromArgs("log-level", "debug"), { logLevel: "debug" })
    assert.deepEqual(settingSetPatchFromArgs("log-level", "default"), { logLevel: "info" })
    assert.equal(settingSetPatchFromArgs("log-level", "off"), null)
    assert.deepEqual(settingSetValueCandidates("log-level"), [...LOG_LEVEL_TOKENS, "default"])
    assert.equal(normalizeLogLevel(undefined), "info")
    assert.equal(normalizeLogLevel("loud"), "info")
    assert.equal(normalizeLogLevel("trace"), "trace")
  })

  it("keeps the level in the picker draft and the settings bundle", async () => {
    const patched = applySettingDraftPatchToSettings(testSettings(), { logLevel: "trace" })
    assert.equal(createSettingListPickerState(patched).draft.logLevel, "trace")
    const exported = buildSettingsExportJson(patched)
    assert.equal(exported.logLevel, "trace")
    const imported = await parseSettingsExportJson(JSON.stringify(exported), new Map())
    assert.equal(imported.logLevel, "trace")
    const { logLevel: _dropped, ...older } = exported
    const legacy = await parseSettingsExportJson(JSON.stringify(older), new Map())
    assert.equal(legacy.logLevel, "info")
  })

  it("picker rows only build the setting line", () => {
    assert.equal(settingMainRowTargetView("log-level"), "logLevel")
    assert.equal(isSettingListSubView("logLevel"), true)
    for (const level of LOG_LEVEL_TOKENS) {
      assert.equal(
        buildSettingPickerRowCommandLine(`log-level-${level}`, "logLevel", 0),
        `setting -set log-level ${level}`
      )
    }
  })
})
