#!/usr/bin/env node
/**
 * EN: Command-execution host blindness (todo §38.K-6). What a command means is decided in Rust
 *     (`bmxt-core`); the TypeScript host runs the effects / UiActions Rust returns. This check
 *     fails CI when TS code starts deciding again:
 *       1. reading `tab -send` / `bookmark -send` payloads (URLs, group, parent, open / save),
 *       2. deciding which UiActions need Family sync ON,
 *       3. reading `history -delete-range` bounds as dates in TS,
 *       4. parsing pipe consumer arguments in TS (Rust `pipe_consumer` classifies; no TS fallback),
 *       5. validating `setting -set` values or imported `settings.json` in TS (Rust `setting_set` /
 *          `settings_import`),
 *       6. reading `<list> -list …` lines in TS (Rust `list_line` returns the match fields),
 *       7. re-checking closed UiAction mode / target strings in TS (manifest `enum`, Rust `ui()` checks),
 *       8. deciding the tab picker selection outcome in TS (Rust `tabs_picker::selection`),
 *       9. calling these Rust plans from anywhere but their one wrapper.
 * JA: コマンド実行ホストの「判断しない」原則（todo §38.K の 6 段目）。コマンドの意味は Rust
 *     （`bmxt-core`）が決め、TypeScript は Rust が返した効果 · UiAction を実行するだけ。
 *     TS が再び判断を始めたら CI を落とす。
 */
import { readdir, readFile } from "node:fs/promises"
import { dirname, join, relative } from "node:path"
import { fileURLToPath } from "node:url"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const sharedLib = join(root, "shared", "lib")

const WASM_HOST = "shared/lib/features/bmxt-core/wasm-host.ts"
const SEND_PLAN = "shared/lib/features/sync/decide/send-payload-plan.ts"
const APPLY_UI_ACTION = "shared/lib/features/bmxt-window/shell/apply-ui-action.ts"
const EFFECTS_DIR = "shared/lib/features/dispatch/handlers/effects/"
const SYNC_FACADE_DIR = "shared/lib/features/sync/facade/"
const PIPE_CONSUMERS_DIR = "shared/lib/features/command-line/pipe/consumers/"
const SETTINGS_IMPORT_FILES = new Set([
  "shared/lib/features/setting/settings-export.ts",
  "shared/lib/features/setting/settings-external-storage.ts"
])
const LIST_LINE_MATCH = "shared/lib/features/command-line/list-commands/list-line-match.ts"
const SETTING_CUI_OPS = "shared/lib/features/setting/setting-cui-ops.ts"
const PICKER_SELECTION_CORE = "shared/lib/features/tabs/picker-selection-core.ts"
const PICKER_SELECTION_FILES = new Set([
  "shared/lib/features/tabs/resolve-move-insert-slot.ts",
  "shared/lib/features/tabs/resolve-family-send-dest.ts",
  "shared/lib/features/tabs/remote-picker-ops.ts"
])
const SETTING_SET_ARGS = "shared/lib/features/setting/setting-set-args.ts"
const PIPE_CLASSIFY = "shared/lib/features/command-line/pipe/consumers/classify.ts"

const RULES = [
  {
    id: "send-payload-parse",
    applies: () => true,
    re: /\b(parseOpenPayload|parseBookmarkSendPayload)\b/,
    message: "send payloads are read by Rust (bmxt_core::send_payload); use sync/decide/send-payload-plan.ts"
  },
  {
    id: "send-payload-call",
    applies: (rel) => rel !== WASM_HOST && rel !== SEND_PLAN,
    re: /\bwasmSendPayloadPlan\s*\(/,
    message: "the send-payload plan is called only from sync/decide/send-payload-plan.ts"
  },
  {
    id: "send-mode-branch",
    applies: (rel) =>
      rel === APPLY_UI_ACTION || rel.startsWith(SYNC_FACADE_DIR) || rel.startsWith(PIPE_CONSUMERS_DIR),
    re: /\bmode\s*===\s*"(open|save|both)"/,
    message: "which of open / save a send does is decided by Rust (send_payload::bookmark_send_steps)"
  },
  {
    id: "sync-off-gate",
    applies: () => true,
    re: /["'`]cmd\.sync\.error\.syncOff["'`]|\b(refuseSyncOff|syncOffSegment)\b/,
    message: "which UiActions need Family sync ON is decided by Rust (bmxt_core::ui_gate)"
  },
  {
    id: "ui-refusal-call",
    applies: (rel) => rel !== WASM_HOST && rel !== APPLY_UI_ACTION,
    re: /\bwasmUiActionRefusal\s*\(/,
    message: "the UiAction gate is applied once, at the top of apply-ui-action.ts"
  },
  {
    id: "pipe-consumer-args",
    applies: (rel) => rel === PIPE_CLASSIFY,
    re: /\bparseTsFallbackConsumer\b|\bparts\[[^\]]+\]\s*[!=]==\s*"-/,
    message: "pipe consumer arguments are read by Rust (bmxt_core::pipe_consumer); classify.ts only reads its reply"
  },
  {
    id: "effect-date-parse",
    applies: (rel) => rel.startsWith(EFFECTS_DIR),
    re: /\bDate\.parse\s*\(|new Date\(\s*[a-zA-Z_]/,
    message: "time bounds are read by Rust (bmxt_core::time_bound); effects receive epoch ms"
  },
  {
    id: "setting-set-value",
    applies: (rel) => rel === SETTING_SET_ARGS,
    re: /\b(parseHexColor|parseFontSizePx|parseFontFamily|parseSyncTimingMsToken|parseBoolToken|isClearToken|normalizeSearchLegendMode|normalizeLogLevel)\b/,
    message: "setting -set values are decided by Rust (bmxt_core::setting_set)"
  },
  {
    id: "settings-import-value",
    applies: (rel) => SETTINGS_IMPORT_FILES.has(rel),
    re: /\b(parseHexColor|parseFontSizePx|parseFontFamily|normalizeSyncTimingMs|normalizeSearchLegendMode|normalizeLogLevel|sanitizeBundleBgImageFileName|safeBundleImageFileName|isSettingsExportVersion|isUiLocale|normalizeUiAppearance)\b|\.version\s*!==/,
    message: "settings.json import is validated by Rust (bmxt_core::settings_import)"
  },
  {
    id: "list-line-parse",
    applies: (rel) => rel !== LIST_LINE_MATCH,
    re: /\bfunction parse(Tabs|Dom|Search|Bookmark|History|Session|Setting)ListLine\b|\bbuild(Plain|Picker)ListMatch\b/,
    message: "-list lines are read by Rust (bmxt_core::list_line); use list-line-match.ts"
  },
  {
    id: "list-match-call",
    applies: (rel) => rel !== LIST_LINE_MATCH && rel !== WASM_HOST,
    re: /\bwasmListMatch\b|\blist_match\b/,
    message: "call Rust list_match only through list-line-match.ts"
  },
  {
    id: "ui-action-mode-string",
    applies: (rel) => rel === APPLY_UI_ACTION || rel === SETTING_CUI_OPS,
    re: /\b(modeRaw|featureId|targetRaw|mode|op|action)\s*:\s*string\b|\bparseNavConfirmCloseTarget\b|\bmode\.trim\(\)\.toLowerCase\(\)/,
    message: "UiAction mode / target fields are closed manifest enums checked by Rust (ui_action_enum_violation)"
  },
  {
    id: "picker-selection-rule",
    applies: (rel) => PICKER_SELECTION_FILES.has(rel),
    re: /\b(firstTabInGroup|lastTabInGroup|lastTabInWindow|nextTabAfterInWindow|rowIndexOfTab|deviceKeys)\b|new Set\(visibleRowIndices\)|row\.remote && row\.deviceId/,
    message: "tab picker selection (insert slot / movers / classify / Family dest) is decided by Rust (tabs_picker::selection)"
  },
  {
    id: "picker-selection-call",
    applies: (rel) => rel !== PICKER_SELECTION_CORE && rel !== WASM_HOST,
    re: /\bwasmTabsPickerSelection\b|\btabs_picker_selection\b/,
    message: "call Rust tabs_picker_selection only through picker-selection-core.ts"
  }
]

async function walkTsFiles(dir, out = []) {
  let entries
  try {
    entries = await readdir(dir, { withFileTypes: true })
  } catch {
    return out
  }
  for (const ent of entries) {
    const p = join(dir, ent.name)
    if (ent.isDirectory()) {
      if (ent.name === "node_modules" || ent.name === "wasm") {
        continue
      }
      await walkTsFiles(p, out)
    } else if (/\.(ts|tsx)$/.test(ent.name) && !/\.test\.tsx?$/.test(ent.name)) {
      out.push(p)
    }
  }
  return out
}

async function main() {
  const files = await walkTsFiles(sharedLib)
  const hits = []
  for (const abs of files) {
    const rel = relative(root, abs).replace(/\\/g, "/")
    const text = await readFile(abs, "utf8")
    const lines = text.split("\n")
    for (const rule of RULES) {
      if (!rule.applies(rel)) {
        continue
      }
      for (let i = 0; i < lines.length; i += 1) {
        if (rule.re.test(lines[i])) {
          hits.push(`${rel}:${String(i + 1)} [${rule.id}] ${rule.message}`)
        }
      }
    }
  }
  if (hits.length > 0) {
    console.error(
      "check-dispatch-host-blind: TypeScript is deciding command semantics again:\n  " +
        hits.join("\n  ")
    )
    process.exit(1)
  }
  console.log(`check-dispatch-host-blind: ok (${String(files.length)} files)`)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
