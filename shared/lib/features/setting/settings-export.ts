import {
  BG_IMAGE_ALLOWED_MIME_TYPES,
  BG_IMAGE_MAX_BYTES,
  type UiAppearance,
  type UiAppearanceLayer
} from "./appearance.ts"
import { ensureBmxtCore, wasmSettingsImport } from "../bmxt-core/wasm-host.ts"
import type { UiLocale } from "./locale.ts"
import { isLogLevel, type LogLevel } from "./log-level.ts"
import { isSearchLegendMode, type SearchLegendMode } from "./search-legend-mode.ts"
import type { UiSettings } from "./settings.ts"
import { buildZipArchive, parseZipArchive } from "./zip-store.ts"
import {
  BG_IMAGE_BUNDLE_NAME,
  EXTERNAL_SETTINGS_BUNDLE_DIR,
  formatExternalSettingsBundleDisplayName,
  listKnownBundleImageFileNames,
  PICKER_BG_IMAGE_BUNDLE_NAME,
  SETTINGS_JSON_NAME
} from "./settings-bundle-layout.ts"

export {
  BG_IMAGE_BUNDLE_NAME as BG_IMAGE_ZIP_NAME,
  EXTERNAL_SETTINGS_BUNDLE_DIR,
  formatExternalSettingsBundleDisplayName,
  listKnownBundleImageFileNames,
  PICKER_BG_IMAGE_BUNDLE_NAME as PICKER_BG_IMAGE_ZIP_NAME,
  SETTINGS_JSON_NAME
} from "./settings-bundle-layout.ts"

type SettingsExportAppearanceV2 = {
  fg: string | null
  bgColor: string | null
  fontSize: string | null
  fontFamily: string | null
  bgImageFile: string | null
  searchHitHighlightBg: string | null
  searchJumpHighlightBg: string | null
  syncLinkBg: string | null
  syncLinkFg: string | null
  editPicker: boolean
  picker: {
    fg: string | null
    bgColor: string | null
    fontSize: string | null
    fontFamily: string | null
    bgImageFile: string | null
  }
}

export type SettingsExportJson = {
  version: 2
  exportedAt: string
  locale: UiLocale
  /** EN: Optional; missing → true (show IME candidate help). */
  imeCandidateHelp?: boolean
  /** EN: Optional; missing → false (prompt typing fire off). */
  promptFire?: boolean
  /** EN: Optional; missing → true (Family sync master on). */
  sync?: boolean
  /** EN: Optional; missing → true (background door reconnect on). */
  syncAutoReconnect?: boolean
  /** EN: Optional; missing → text (bracket text only). */
  searchLegendMode?: SearchLegendMode
  /** EN: Optional; missing → info (todo §50). */
  logLevel?: LogLevel
  /** EN: Optional; missing → default sync hold interval. */
  syncHoldIntervalMs?: number
  /** EN: Optional; missing → default CLI door retry interval. */
  cliDoorRetryMs?: number
  appearance: SettingsExportAppearanceV2
}

function mimeToExtension(mime: string): string {
  if (mime === "image/png") {
    return "png"
  }
  if (mime === "image/jpeg") {
    return "jpg"
  }
  if (mime === "image/webp") {
    return "webp"
  }
  return "bin"
}

function isAllowedMimeType(mime: string): mime is (typeof BG_IMAGE_ALLOWED_MIME_TYPES)[number] {
  for (const allowed of BG_IMAGE_ALLOWED_MIME_TYPES) {
    if (allowed === mime) {
      return true
    }
  }
  return false
}

/** EN: Decode a data URL into raw bytes and MIME type. */
export function dataUrlToBytes(
  dataUrl: string
): { mime: string; bytes: Uint8Array } | null {
  const m = /^data:([^;,]+)?(?:;base64)?,(.*)$/s.exec(dataUrl)
  if (!m) {
    return null
  }
  const mime = (m[1] ?? "application/octet-stream").toLowerCase()
  const payload = m[2] ?? ""
  const isBase64 = dataUrl.includes(";base64,")
  try {
    if (isBase64) {
      const binary = atob(payload)
      const bytes = new Uint8Array(binary.length)
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i)
      }
      return { mime, bytes }
    }
    const decoded = decodeURIComponent(payload)
    const bytes = new TextEncoder().encode(decoded)
    return { mime, bytes }
  } catch {
    return null
  }
}

function bgImageFileName(
  dataUrl: string | null,
  baseName: string
): string | null {
  if (!dataUrl) {
    return null
  }
  const decoded = dataUrlToBytes(dataUrl)
  if (decoded && isAllowedMimeType(decoded.mime)) {
    return `${baseName}.${mimeToExtension(decoded.mime)}`
  }
  return null
}

export function buildSettingsExportJson(settings: UiSettings): SettingsExportJson {
  const {
    locale,
    appearance,
    imeCandidateHelp,
    promptFire,
    sync,
    syncAutoReconnect,
    searchLegendMode,
    logLevel,
    syncHoldIntervalMs,
    cliDoorRetryMs
  } = settings
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    locale,
    imeCandidateHelp,
    promptFire,
    sync,
    syncAutoReconnect,
    searchLegendMode,
    logLevel,
    syncHoldIntervalMs,
    cliDoorRetryMs,
    appearance: {
      fg: appearance.fg,
      bgColor: appearance.bgColor,
      fontSize: appearance.fontSize,
      fontFamily: appearance.fontFamily,
      bgImageFile: bgImageFileName(appearance.bgImageDataUrl, BG_IMAGE_BUNDLE_NAME),
      searchHitHighlightBg: appearance.searchHitHighlightBg,
      searchJumpHighlightBg: appearance.searchJumpHighlightBg,
      syncLinkBg: appearance.syncLinkBg,
      syncLinkFg: appearance.syncLinkFg,
      editPicker: appearance.editPicker,
      picker: {
        fg: appearance.picker.fg,
        bgColor: appearance.picker.bgColor,
        fontSize: appearance.picker.fontSize,
        fontFamily: appearance.picker.fontFamily,
        bgImageFile: bgImageFileName(appearance.picker.bgImageDataUrl, PICKER_BG_IMAGE_BUNDLE_NAME)
      }
    }
  }
}

function exportZipFilename(): string {
  const d = new Date()
  const pad = (n: number) => String(n).padStart(2, "0")
  const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`
  return `bmxt-ui-settings-${stamp}.zip`
}

function downloadBlob(blob: Blob, filename: string): void {
  if (typeof document === "undefined") {
    throw new Error("download unavailable")
  }
  const url = URL.createObjectURL(blob)
  const a = document.createElement("a")
  a.href = url
  a.download = filename
  a.style.display = "none"
  document.body.appendChild(a)
  a.click()
  a.remove()
  URL.revokeObjectURL(url)
}

function bytesToDataUrl(mime: string, bytes: Uint8Array): string {
  let binary = ""
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]!)
  }
  const b64 = btoa(binary)
  return `data:${mime};base64,${b64}`
}

type ImportedImageRef = {
  file: string
  mime: (typeof BG_IMAGE_ALLOWED_MIME_TYPES)[number]
}

type ImportedLayer = {
  fg: string | null
  bgColor: string | null
  fontSize: string | null
  fontFamily: string | null
  bgImage: ImportedImageRef | null
}

class SettingsImportReplyError extends Error {
  constructor(detail: string) {
    super(`settings_import: unexpected reply (${detail})`)
    this.name = "SettingsImportReplyError"
  }
}

function asRecord(raw: unknown, field: string): Record<string, unknown> {
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    throw new SettingsImportReplyError(field)
  }
  return raw as Record<string, unknown>
}

function optionalText(raw: unknown, field: string): string | null {
  if (raw === null) {
    return null
  }
  if (typeof raw !== "string") {
    throw new SettingsImportReplyError(field)
  }
  return raw
}

function requiredBool(raw: unknown, field: string): boolean {
  if (typeof raw !== "boolean") {
    throw new SettingsImportReplyError(field)
  }
  return raw
}

function requiredNumber(raw: unknown, field: string): number {
  if (typeof raw !== "number" || !Number.isSafeInteger(raw)) {
    throw new SettingsImportReplyError(field)
  }
  return raw
}

function readImageRef(raw: unknown): ImportedImageRef | null {
  if (raw === null) {
    return null
  }
  const o = asRecord(raw, "bgImage")
  const file = optionalText(o.file, "bgImage.file")
  const mime = optionalText(o.mime, "bgImage.mime")
  if (file === null || mime === null || !isAllowedMimeType(mime)) {
    throw new SettingsImportReplyError("bgImage")
  }
  return { file, mime }
}

function readImportedLayer(raw: unknown, field: string): ImportedLayer {
  const o = asRecord(raw, field)
  return {
    fg: optionalText(o.fg, `${field}.fg`),
    bgColor: optionalText(o.bgColor, `${field}.bgColor`),
    fontSize: optionalText(o.fontSize, `${field}.fontSize`),
    fontFamily: optionalText(o.fontFamily, `${field}.fontFamily`),
    bgImage: readImageRef(o.bgImage)
  }
}

function loadBgImageFromZip(
  ref: ImportedImageRef | null,
  files: Map<string, Uint8Array>
): string | null {
  if (ref === null) {
    return null
  }
  const imgBytes = files.get(ref.file)
  if (!imgBytes) {
    return null
  }
  const dataUrl = bytesToDataUrl(ref.mime, imgBytes)
  const encodedLength = new TextEncoder().encode(dataUrl).length
  if (encodedLength > BG_IMAGE_MAX_BYTES * 2) {
    throw new Error("background image exceeds storage limit")
  }
  return dataUrl
}

function toAppearanceLayer(
  layer: ImportedLayer,
  files: Map<string, Uint8Array>
): UiAppearanceLayer {
  return {
    fg: layer.fg,
    bgColor: layer.bgColor,
    fontSize: layer.fontSize,
    fontFamily: layer.fontFamily,
    bgImageDataUrl: loadBgImageFromZip(layer.bgImage, files)
  }
}

async function importedSettingsRecord(rawText: string): Promise<Record<string, unknown>> {
  await ensureBmxtCore()
  const reply = asRecord(JSON.parse(wasmSettingsImport(rawText)) as unknown, "reply")
  if (reply.kind === "refuse") {
    const reason = optionalText(reply.reason, "reason")
    throw new Error(reason ?? "invalid settings.json")
  }
  if (reply.kind !== "settings") {
    throw new SettingsImportReplyError("kind")
  }
  return asRecord(reply.settings, "settings")
}

/**
 * EN: Parse and validate exported settings JSON from a zip import. Rust (`bmxt_core::settings_import`,
 *     todo §38.K-6) validates every value and names the image files; this only reads those files.
 * JA: zip などから取り込む settings.json を検証する。値の検証と画像ファイル名の決定は Rust
 *     （`bmxt_core::settings_import`、todo §38.K-6）。ここはそのファイルを読むだけ。
 */
export async function parseSettingsExportJson(
  rawText: string,
  files: Map<string, Uint8Array>
): Promise<UiSettings> {
  const o = await importedSettingsRecord(rawText)
  const appearanceRaw = asRecord(o.appearance, "appearance")
  const global = readImportedLayer(appearanceRaw, "appearance")
  const picker = readImportedLayer(appearanceRaw.picker, "appearance.picker")
  if (o.locale !== "ja" && o.locale !== "en") {
    throw new SettingsImportReplyError("locale")
  }
  const searchLegendMode = o.searchLegendMode
  if (!isSearchLegendMode(searchLegendMode)) {
    throw new SettingsImportReplyError("searchLegendMode")
  }
  const logLevel = o.logLevel
  if (!isLogLevel(logLevel)) {
    throw new SettingsImportReplyError("logLevel")
  }
  const appearance: UiAppearance = {
    ...toAppearanceLayer(global, files),
    editPicker: requiredBool(appearanceRaw.editPicker, "editPicker"),
    picker: toAppearanceLayer(picker, files),
    searchHitHighlightBg: optionalText(appearanceRaw.searchHitHighlightBg, "searchHitHighlightBg"),
    searchJumpHighlightBg: optionalText(
      appearanceRaw.searchJumpHighlightBg,
      "searchJumpHighlightBg"
    ),
    syncLinkBg: optionalText(appearanceRaw.syncLinkBg, "syncLinkBg"),
    syncLinkFg: optionalText(appearanceRaw.syncLinkFg, "syncLinkFg")
  }
  return {
    locale: o.locale,
    appearance,
    imeCandidateHelp: requiredBool(o.imeCandidateHelp, "imeCandidateHelp"),
    promptFire: requiredBool(o.promptFire, "promptFire"),
    sync: requiredBool(o.sync, "sync"),
    syncAutoReconnect: requiredBool(o.syncAutoReconnect, "syncAutoReconnect"),
    searchLegendMode,
    logLevel,
    syncHoldIntervalMs: requiredNumber(o.syncHoldIntervalMs, "syncHoldIntervalMs"),
    cliDoorRetryMs: requiredNumber(o.cliDoorRetryMs, "cliDoorRetryMs")
  }
}

export type SettingsImportImageFiles = {
  background: string | null
  picker: string | null
}

/**
 * EN: Bundle image files `settings.json` names (Rust-sanitized). Refuses like `parseSettingsExportJson`.
 * JA: `settings.json` が指す画像ファイル名（Rust で無害化済み）。拒否理由は `parseSettingsExportJson` と同じ。
 */
export async function settingsImportImageFiles(rawText: string): Promise<SettingsImportImageFiles> {
  const settings = await importedSettingsRecord(rawText)
  const appearance = asRecord(settings.appearance, "appearance")
  const global = readImportedLayer(appearance, "appearance")
  const picker = readImportedLayer(appearance.picker, "appearance.picker")
  return {
    background: global.bgImage === null ? null : global.bgImage.file,
    picker: picker.bgImage === null ? null : picker.bgImage.file
  }
}

/** EN: Package UI settings JSON + background image into a zip and save locally. */
export async function exportUiSettingsZip(settings: UiSettings): Promise<{ filename: string }> {
  const entries = buildUiSettingsStorageEntries(settings)
  const zipBytes = buildZipArchive(entries)
  const filename = exportZipFilename()
  const zipBlobPart = new Uint8Array(zipBytes)
  downloadBlob(new Blob([zipBlobPart], { type: "application/zip" }), filename)
  return { filename }
}

/** EN: Loose files written to an external directory (same layout as zip export). */
export function buildUiSettingsStorageEntries(
  settings: UiSettings
): { name: string; data: Uint8Array }[] {
  const json = buildSettingsExportJson(settings)
  const entries: { name: string; data: Uint8Array }[] = [
    {
      name: SETTINGS_JSON_NAME,
      data: new TextEncoder().encode(JSON.stringify(json, null, 2))
    }
  ]
  const pushImage = (fileName: string | null, dataUrl: string | null) => {
    if (!fileName || !dataUrl) {
      return
    }
    const decoded = dataUrlToBytes(dataUrl)
    if (decoded) {
      entries.push({ name: fileName, data: decoded.bytes })
    }
  }
  pushImage(json.appearance.bgImageFile, settings.appearance.bgImageDataUrl)
  pushImage(json.appearance.picker.bgImageFile, settings.appearance.picker.bgImageDataUrl)
  return entries
}

/** EN: Read a zip file from disk and return validated UI settings. */
export async function readUiSettingsFromZipFile(file: File): Promise<UiSettings> {
  const buf = new Uint8Array(await file.arrayBuffer())
  const entries = parseZipArchive(buf)
  const files = new Map<string, Uint8Array>()
  for (const entry of entries) {
    files.set(entry.name.replace(/\\/g, "/"), entry.data)
  }
  const jsonBytes = files.get(SETTINGS_JSON_NAME)
  if (!jsonBytes) {
    throw new Error("settings.json missing from zip")
  }
  const jsonText = new TextDecoder().decode(jsonBytes)
  return parseSettingsExportJson(jsonText, files)
}

export async function importUiSettingsZipFromFilePicker(): Promise<
  | { ok: true; settings: UiSettings }
  | { ok: false; cancelled: true }
  | { ok: false; cancelled?: false; error: string }
> {
  if (typeof document === "undefined") {
    return { ok: false, error: "file picker unavailable" }
  }
  return new Promise((resolve) => {
    const input = document.createElement("input")
    input.type = "file"
    input.accept = ".zip,application/zip"
    input.style.position = "fixed"
    input.style.left = "-9999px"
    input.style.opacity = "0"
    input.style.pointerEvents = "none"

    const cleanup = () => {
      input.remove()
    }

    input.addEventListener("change", () => {
      void (async () => {
        const file = input.files?.[0]
        cleanup()
        if (!file) {
          resolve({ ok: false, cancelled: true })
          return
        }
        try {
          const settings = await readUiSettingsFromZipFile(file)
          resolve({ ok: true, settings })
        } catch (e) {
          resolve({
            ok: false,
            error: e instanceof Error ? e.message : String(e)
          })
        }
      })()
    })

    document.body.appendChild(input)
    input.click()
  })
}
