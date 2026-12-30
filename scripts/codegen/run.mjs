/**
 * 中立マニフェスト `shared/manifest/bmxt-codegen.json` から TypeScript を生成する。
 * 単一出力: `pnpm run codegen`
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs"
import { dirname, join, posix, resolve } from "node:path"
import { fileURLToPath } from "node:url"
import { collectSnapshotSpecOutputs, loadSnapshotSpecManifest } from "./snapshot-spec.mjs"
import { collectSyncWireOutputs, loadSyncWireManifest } from "./sync-wire.mjs"

const __dirname = dirname(fileURLToPath(import.meta.url))
export const repoRoot = join(__dirname, "..", "..")
const root = repoRoot
const manifestPath = join(repoRoot, "shared", "manifest", "bmxt-codegen.json")

export function loadManifest() {
  const raw = readFileSync(manifestPath, "utf8")
  const m = JSON.parse(raw)
  if (m.schemaVersion !== 1) {
    throw new Error(`unsupported schemaVersion: ${m.schemaVersion}`)
  }
  if (!Array.isArray(m.commands) || !Array.isArray(m.effects)) {
    throw new Error("manifest must have commands[] and effects[]")
  }
  if (!Array.isArray(m.uiActions)) {
    throw new Error("manifest must have uiActions[]")
  }
  validateCommandsSubcommands(m.commands)
  validateUiActions(m.uiActions)
  validateAccess(m.effects, "effects")
  validateAccess(m.uiActions, "uiActions")
  return m
}

const ACCESS_VALUES = new Set(["read", "write"])
const SCOPE_VALUES = new Set(["peer", "local"])

/**
 * EN: Every effect / UI action declares `access` ("read" | "write"). Read-only exec (MCP default)
 *     refuses `write`, so an undeclared entry must fail codegen instead of defaulting to allowed.
 * JA: 全 effect / UI アクションに `access`（"read" | "write"）を必須とする。読み取り専用 exec（MCP 既定）は
 *     `write` を拒否するため、未宣言を許可扱いにせず codegen を失敗させる。
 */
function validateAccess(entries, label) {
  for (const entry of entries) {
    if (!ACCESS_VALUES.has(entry.access)) {
      throw new Error(`${label} kind=${entry.kind}: access must be "read" or "write"`)
    }
    // EN: `scope` (write only): "peer" = carried to a receiving browser (held there for approval);
    //     "local" = changes this host's own state — exec / MCP always refuse it (§35).
    if (entry.access === "write" && !SCOPE_VALUES.has(entry.scope)) {
      throw new Error(`${label} kind=${entry.kind}: write entries need scope "peer" or "local"`)
    }
    if (entry.access === "read" && entry.scope !== undefined) {
      throw new Error(`${label} kind=${entry.kind}: scope is only valid on write entries`)
    }
  }
}

function emitRustAccessImpl(typeName, entries) {
  const arms = [...entries]
    .sort((a, b) => a.kind.localeCompare(b.kind))
    .map((entry) => {
      const pattern = entry.shape === "unit" ? `Self::${entry.rustVariant}` : `Self::${entry.rustVariant} { .. }`
      const value = entry.access === "read" ? "Access::Read" : "Access::Write"
      return `            ${pattern} => ${value},`
    })
  const scopeArms = [...entries]
    .sort((a, b) => a.kind.localeCompare(b.kind))
    .map((entry) => {
      const pattern = entry.shape === "unit" ? `Self::${entry.rustVariant}` : `Self::${entry.rustVariant} { .. }`
      let value = "None"
      if (entry.access === "write") {
        value = entry.scope === "peer" ? "Some(Scope::Peer)" : "Some(Scope::Local)"
      }
      return `            ${pattern} => ${value},`
    })
  return `impl ${typeName} {
    /// EN: Declared access (\`access\` in the manifest); read-only exec refuses \`Write\`.
    pub fn access(&self) -> Access {
        match self {
${arms.join("\n")}
        }
    }

    /// EN: Declared write scope (\`scope\` in the manifest); \`None\` for read entries.
    pub fn scope(&self) -> Option<Scope> {
        match self {
${scopeArms.join("\n")}
        }
    }
}
`
}

function validateUiActions(uiActions) {
  const seen = new Set()
  for (const ua of uiActions) {
    if (!ua || typeof ua !== "object") {
      throw new Error("uiActions[] entry must be an object")
    }
    if (typeof ua.kind !== "string" || ua.kind.length === 0) {
      throw new Error("uiActions[] needs non-empty kind")
    }
    if (typeof ua.rustVariant !== "string" || ua.rustVariant.length === 0) {
      throw new Error(`uiActions kind=${ua.kind}: needs rustVariant`)
    }
    if (ua.shape !== "unit" && ua.shape !== "record") {
      throw new Error(`uiActions kind=${ua.kind}: shape must be unit|record`)
    }
    if (seen.has(ua.kind)) {
      throw new Error(`uiActions duplicate kind: ${ua.kind}`)
    }
    seen.add(ua.kind)
    if (ua.shape === "record") {
      if (!ua.fields || typeof ua.fields !== "object") {
        throw new Error(`uiActions kind=${ua.kind}: record needs fields`)
      }
      for (const [k, t] of Object.entries(ua.fields)) {
        if (isEnumFieldType(t)) {
          continue
        }
        if (t !== "string" && t !== "i32" && t !== "vec_i32") {
          throw new Error(`uiActions kind=${ua.kind} field ${k}: unsupported type ${JSON.stringify(t)}`)
        }
      }
    }
  }
}

const TAIL_KINDS = new Set(["none", "rest_http_url", "rest"])

/** `commands[].subcommands` — second token heads, optional third fixed tokens, optional tail kind. */
function validateCommandsSubcommands(commands) {
  for (const c of commands) {
    if (c.subcommands === undefined) {
      throw new Error(
        `commands[].module=${c.module}: missing "subcommands" (use [] if no second-token family)`
      )
    }
    if (!Array.isArray(c.subcommands)) {
      throw new Error(`commands[].module=${c.module}: "subcommands" must be an array`)
    }
    const seen = new Set()
    for (const br of c.subcommands) {
      if (!br || typeof br !== "object") {
        throw new Error(`commands[].module=${c.module}: invalid subcommand branch`)
      }
      // EN: Prefer `-list`-style heads; allow `help` and bare literals (`group new` / `group add`).
      const headOk =
        typeof br.head === "string" &&
        (br.head.startsWith("-") ||
          br.head === "help" ||
          /^[a-z][a-z0-9]*$/.test(br.head))
      if (!headOk) {
        throw new Error(
          `commands[].module=${c.module}: each subcommand needs string "head" starting with "-", literal "help", or bare [a-z][a-z0-9]* (got ${JSON.stringify(br?.head)})`
        )
      }
      const hl = br.head.toLowerCase()
      if (seen.has(hl)) {
        throw new Error(`commands[].module=${c.module}: duplicate subcommand head ${br.head}`)
      }
      seen.add(hl)
      if (br.trailingTokens !== undefined) {
        if (!Array.isArray(br.trailingTokens)) {
          throw new Error(`commands[].module=${c.module}: trailingTokens must be an array`)
        }
        for (const t of br.trailingTokens) {
          if (typeof t !== "string" || !t.startsWith("-")) {
            throw new Error(
              `commands[].module=${c.module}: trailingTokens entries must be strings starting with "-" (got ${JSON.stringify(t)})`
            )
          }
        }
      }
      const tail = br.tail ?? "none"
      if (!TAIL_KINDS.has(tail)) {
        throw new Error(
          `commands[].module=${c.module}: invalid tail ${JSON.stringify(tail)} (expected one of: none, rest_http_url, rest)`
        )
      }
    }
  }
}

function jsonValueToTsScalar(v) {
  if (v === null) return "null"
  if (typeof v === "boolean") return "boolean"
  if (typeof v === "number") return "number"
  if (typeof v === "string") return "string"
  if (Array.isArray(v)) {
    if (v.length === 0) return "number[]"
    return `${jsonValueToTsScalar(v[0])}[]`
  }
  if (typeof v === "object") return "Record<string, unknown>"
  return "unknown"
}

function buildEffectSampleObject(ef) {
  if (ef.shape === "unit") {
    return { kind: ef.kind }
  }
  const o = { kind: ef.kind }
  for (const [k, t] of Object.entries(ef.fields)) {
    if (t === "i32") o[k] = 0
    else if (t === "string") o[k] = ""
    else if (t === "vec_i32") o[k] = [0]
    else throw new Error(t)
  }
  return o
}

/** `{ "enum": ["a", "b"] }` — closed string values (TS literal union; Rust checks before send). */
function isEnumFieldType(t) {
  return (
    t !== null &&
    typeof t === "object" &&
    Array.isArray(t.enum) &&
    t.enum.length > 0 &&
    t.enum.every((v) => typeof v === "string" && v.length > 0)
  )
}

function tsFieldType(t) {
  if (isEnumFieldType(t)) {
    return [...t.enum].sort().map((v) => JSON.stringify(v)).join(" | ")
  }
  if (t === "i32") return "number"
  if (t === "vec_i32") return "number[]"
  return "string"
}

function emitRustEnumCheck(uiActions) {
  const arms = []
  for (const ua of [...uiActions].sort((a, b) => a.kind.localeCompare(b.kind))) {
    const fields = uiActionFields(ua)
    if (!fields) {
      continue
    }
    const checks = []
    const idents = []
    for (const [key, t] of Object.entries(fields).sort()) {
      if (!isEnumFieldType(t)) {
        continue
      }
      const ident = rustFieldIdent(key)
      idents.push(ident)
      const values = [...t.enum].sort().map((v) => JSON.stringify(v)).join(", ")
      checks.push(
        `            if ![${values}].contains(&${ident}.as_str()) {\n                return Some(${JSON.stringify(`${ua.kind}.${key}`)});\n            }`
      )
    }
    if (checks.length === 0) {
      continue
    }
    arms.push(
      `        UiAction::${ua.rustVariant} { ${idents.join(", ")}, .. } => {\n${checks.join("\n")}\n            None\n        }`
    )
  }
  return `/// Closed-value fields (manifest \`{ "enum": [...] }\`): \`Some("<kind>.<field>")\` when a value is outside its list.
pub fn ui_action_enum_violation(action: &UiAction) -> Option<&'static str> {
    match action {
${arms.join("\n")}
        _ => None,
    }
}
`
}

function uiActionFields(ua) {
  if (ua.shape === "unit") {
    return null
  }
  return ua.fields ?? null
}

function emitTsEffectTypes(effects, uiActions) {
  const members = []
  for (const ef of effects) {
    const sample = buildEffectSampleObject(ef)
    const sortedKeys = Object.keys(sample).sort()
    const parts = sortedKeys.map((k) => {
      const v = sample[k]
      if (k === "kind") {
        return `kind: ${JSON.stringify(v)}`
      }
      return `${k}: ${jsonValueToTsScalar(v)}`
    })
    members.push(`  | { ${parts.join("; ")} }`)
  }
  members.sort()

  const uiMembers = uiActions.map((ua) => {
    const parts = [`kind: ${JSON.stringify(ua.kind)}`]
    const fields = uiActionFields(ua)
    if (fields) {
      for (const [k, t] of Object.entries(fields).sort()) {
        parts.push(`${k}: ${tsFieldType(t)}`)
      }
    }
    return `  | { ${parts.join("; ")} }`
  })

  const header = `/**
 * @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json
 * Do not edit by hand; run \`pnpm run codegen\`.
 */

export type HostEffect =
${members.join("\n")}

export type DispatchMsg = { key: string; params?: Record<string, string> }

export type UiActionIR =
${uiMembers.join("\n")}

export type DispatchBundle = {
  ty: "lines" | "effects" | "ui" | "msgs"
  lines?: string[]
  effects?: HostEffect[]
  action?: UiActionIR
  msgs?: DispatchMsg[]
  /** EN: Optional prompt restore after msgs (Rust prompt semantic SoT). */
  promptPrefix?: string
  /** EN: Plan-time exit status from Rust (0 success; omitted when 0 on the wire). */
  exitStatus?: number
}
`
  return header.endsWith("\n") ? header : header + "\n"
}

function emitTsUiActionTypes(uiActions) {
  const uiMembers = uiActions.map((ua) => {
    const parts = [`kind: ${JSON.stringify(ua.kind)}`]
    const fields = uiActionFields(ua)
    if (fields) {
      for (const [k, t] of Object.entries(fields).sort()) {
        parts.push(`${k}: ${tsFieldType(t)}`)
      }
    }
    return `  | { ${parts.join("; ")} }`
  })
  return `/**
 * @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json uiActions[].
 * Do not edit by hand; run \`pnpm run codegen\`.
 */

export type UiActionIR =
${uiMembers.join("\n")}
`
}

function emitRustUiAction(uiActions) {
  const variants = []
  for (const ua of [...uiActions].sort((a, b) => a.kind.localeCompare(b.kind))) {
    if (ua.shape === "unit") {
      variants.push(`    #[serde(rename = ${JSON.stringify(ua.kind)})]\n    ${ua.rustVariant},`)
      continue
    }
    const fieldLines = []
    for (const [key, t] of Object.entries(ua.fields).sort()) {
      const ident = rustFieldIdent(key)
      fieldLines.push(`${rustSerdeRename(key)}    ${ident}: ${rustFieldType(t)},`)
    }
    variants.push(
      `    #[serde(rename = ${JSON.stringify(ua.kind)})]\n    ${ua.rustVariant} {\n${fieldLines.join("\n")}\n    },`
    )
  }
  return `//! @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json
//! Do not edit by hand; run \`pnpm run codegen\`.

use serde::{Deserialize, Serialize};

use super::host_effect::{Access, Scope};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind")]
pub enum UiAction {
${variants.join("\n")}
}

${emitRustAccessImpl("UiAction", uiActions)}
${emitRustEnumCheck(uiActions)}`
}

function emitTsApplyDispatch(effects) {
  const lines = [
    "/**",
    " * @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json",
    " * Do not edit by hand.",
    " */",
    "",
    'import type { HostEffect } from "../effect-types"',
    'import type { DispatchHostContext } from "../dispatch-context"'
  ]
  const sorted = [...effects].sort((a, b) => a.tsHandlerFile.localeCompare(b.tsHandlerFile))
  for (const ef of sorted) {
    const modPath = `./effects/${ef.tsHandlerFile}`
    lines.push(`import { ${ef.tsHandlerExport} } from "${modPath}"`)
  }
  lines.push("")
  lines.push(
    "export async function applyOne(",
    "  ctx: DispatchHostContext,",
    "  e: HostEffect",
    "): Promise<string[]> {"
  )
  lines.push("  switch (e.kind) {")
  for (const ef of [...effects].sort((a, b) => a.kind.localeCompare(b.kind))) {
    lines.push(`    case ${JSON.stringify(ef.kind)}:`)
    lines.push(`      return ${ef.tsHandlerExport}(ctx, e)`)
  }
  lines.push("    default: {")
  lines.push("      const _x: never = e")
  lines.push('      return [`internal: unknown effect ${JSON.stringify(_x)}`]')
  lines.push("    }")
  lines.push("  }")
  lines.push("}")
  lines.push("")
  return lines.join("\n")
}

function emitCompletionFallback(commands) {
  const set = new Set()
  for (const c of commands) {
    set.add(c.canonicalName)
  }
  const tokens = [...set].sort()
  const arr = tokens.map((t) => `  ${JSON.stringify(t)}`).join(",\n")
  return `/**
 * @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json
 * Do not edit by hand; run \`pnpm run codegen\`.
 */
export const FALLBACK_COMPLETION_CANDIDATES: string[] = [
${arr}
]
`
}

function normalizeBranch(br) {
  return {
    head: br.head,
    trailingTokens: Array.isArray(br.trailingTokens) ? br.trailingTokens : [],
    tail: br.tail ?? "none"
  }
}

function emitTsIsSecondToken(commands) {
  const arms = []
  for (const c of commands) {
    const heads = c.subcommands.map((b) => normalizeBranch(b).head.toLowerCase())
    if (heads.length === 0) {
      arms.push(`    case ${JSON.stringify(c.canonicalName)}:\n      return false`)
      continue
    }
    arms.push(
      `    case ${JSON.stringify(c.canonicalName)}: {\n      const lower = token.toLowerCase()\n      return ${heads.map((h) => `lower === ${JSON.stringify(h)}`).join(" || ")}\n    }`
    )
  }
  return `/** True when \`token\` is a manifest-declared second token (ASCII case-folding on \`token\`). */
export function isSecondToken(canonicalCmd: string, token: string): boolean {
  switch (canonicalCmd) {
${arms.join("\n")}
    default:
      return false
  }
}
`
}

function emitTsCommandSubcommands(commands) {
  const lines = []
  lines.push("/**")
  lines.push(" * @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json")
  lines.push(" * Do not edit by hand; run `pnpm run codegen`.")
  lines.push(" */")
  lines.push("")
  lines.push('export type SubcommandTailKind = "none" | "rest_http_url" | "rest"')
  lines.push("")
  lines.push("export type CommandSubcommandBranch = {")
  lines.push("  readonly head: string")
  lines.push("  readonly trailingTokens: readonly string[]")
  lines.push("  readonly tail: SubcommandTailKind")
  lines.push("}")
  lines.push("")
  lines.push("const EMPTY_BRANCHES: readonly CommandSubcommandBranch[] = []")
  lines.push("")
  const recordParts = []
  for (const c of commands) {
    const branches = c.subcommands.map(normalizeBranch)
    const objLit = branches
      .map((b) => {
        const tt = JSON.stringify(b.trailingTokens)
        return `    { head: ${JSON.stringify(b.head)}, trailingTokens: ${tt} as const, tail: ${JSON.stringify(b.tail)} }`
      })
      .join(",\n")
    const value =
      branches.length === 0 ? "[] as const" : `[\n${objLit}\n  ] as const`
    recordParts.push(`  ${JSON.stringify(c.canonicalName)}: ${value}`)
  }
  lines.push("/** canonicalName → declared second-token branches (from manifest `subcommands`). */")
  lines.push("export const COMMAND_SUBCOMMAND_BRANCHES: Record<string, readonly CommandSubcommandBranch[]> = {")
  lines.push(recordParts.join(",\n"))
  lines.push("}")
  lines.push("")
  lines.push("export function getSubcommandBranches(canonicalName: string): readonly CommandSubcommandBranch[] {")
  lines.push("  return COMMAND_SUBCOMMAND_BRANCHES[canonicalName] ?? EMPTY_BRANCHES")
  lines.push("}")
  lines.push("")
  lines.push("/** Tab completion: second token after `canonicalName ` (substring filter, canonical spelling). */")
  lines.push("export function listSecondTokenCandidatesByCommand(")
  lines.push("  canonicalName: string,")
  lines.push("  prefix: string")
  lines.push("): string[] {")
  lines.push("  const branches = getSubcommandBranches(canonicalName)")
  lines.push("  if (branches.length === 0) return []")
  lines.push("  const p = prefix.toLowerCase()")
  lines.push("  return branches.map((b) => b.head).filter((h) => h.toLowerCase().includes(p))")
  lines.push("}")
  lines.push("")
  lines.push("/** Optional third fixed tokens after `secondTokenLower` (e.g. `-u` after `tab -list`). */")
  lines.push("export function listThirdTokenCandidates(")
  lines.push("  canonicalName: string,")
  lines.push("  secondTokenLower: string,")
  lines.push("  prefix: string")
  lines.push("): string[] {")
  lines.push("  const branches = getSubcommandBranches(canonicalName)")
  lines.push("  const br = branches.find((b) => b.head.toLowerCase() === secondTokenLower)")
  lines.push("  if (!br?.trailingTokens?.length) return []")
  lines.push("  const p = prefix.toLowerCase()")
  lines.push("  return [...br.trailingTokens].filter((t) => t.toLowerCase().includes(p))")
  lines.push("}")
  lines.push("")
  lines.push("/** Enter with a single first token: restore `name ` when manifest declares subcommands. */")
  lines.push("export function continuationPromptAfterLoneFirstToken(trimmedSingleToken: string): string | null {")
  lines.push("  if (trimmedSingleToken.includes(\" \")) return null")
  lines.push("  const key = trimmedSingleToken.toLowerCase()")
  lines.push("  const branches = getSubcommandBranches(key)")
  lines.push("  if (!branches.length) return null")
  lines.push("  return `${key} `")
  lines.push("}")
  lines.push("")
  lines.push("export function secondTokenCandidatesAfterLoneFirstToken(trimmedSingleToken: string): string[] {")
  lines.push("  if (trimmedSingleToken.includes(\" \")) return []")
  lines.push("  const key = trimmedSingleToken.toLowerCase()")
  lines.push("  return listSecondTokenCandidatesByCommand(key, \"\")")
  lines.push("}")
  lines.push("")
  lines.push(emitTsIsSecondToken(commands))
  return lines.join("\n") + "\n"
}

function emitTsRegistryTable(commands) {
  const cmdEntries = commands
    .map(
      (c) => `  {
    name: ${JSON.stringify(c.canonicalName)},
    aliases: ${JSON.stringify(c.aliases)} as const,
    usagePrimary: ${JSON.stringify(c.usagePrimary)}
  }`
    )
    .join(",\n")
  return `/**
 * @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json
 * Do not edit by hand; run \`pnpm run codegen\`.
 */

import type { CmdMeta } from "../types"

export const COMMANDS: readonly CmdMeta[] = [
${cmdEntries}
]

export function cmdByName(name: string): CmdMeta | undefined {
  return COMMANDS.find((c) => c.name === name)
}
`
}

function rustFieldType(manifestType) {
  if (isEnumFieldType(manifestType)) return "String"
  if (manifestType === "i32") return "i64"
  if (manifestType === "string") return "String"
  if (manifestType === "vec_i32") return "Vec<i64>"
  throw new Error(`unknown rust field type: ${manifestType}`)
}

function rustFieldIdent(key) {
  if (key === "pickerMode") return "picker_mode"
  if (key === "showTag") return "show_tag"
  return key
}

function rustSerdeRename(key) {
  if (key === "pickerMode") return '\n    #[serde(rename = "pickerMode")]\n'
  if (key === "showTag") return '\n    #[serde(rename = "showTag")]\n'
  return ""
}

function emitRustHostEffect(effects) {
  const variants = []
  for (const ef of [...effects].sort((a, b) => a.kind.localeCompare(b.kind))) {
    if (ef.shape === "unit") {
      variants.push(`    #[serde(rename = ${JSON.stringify(ef.kind)})]\n    ${ef.rustVariant},`)
      continue
    }
    const fieldLines = []
    for (const [key, t] of Object.entries(ef.fields).sort()) {
      const ident = rustFieldIdent(key)
      fieldLines.push(`${rustSerdeRename(key)}    ${ident}: ${rustFieldType(t)},`)
    }
    variants.push(
      `    #[serde(rename = ${JSON.stringify(ef.kind)})]\n    ${ef.rustVariant} {\n${fieldLines.join("\n")}\n    },`
    )
  }
  return `//! @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json
//! Do not edit by hand; run \`pnpm run codegen\`.

use serde::{Deserialize, Serialize};

/// EN: Whether applying an effect / UI action only reads state or changes it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    Read,
    Write,
}

/// EN: Where a write lands: a receiving peer browser (held for approval) or this host.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Scope {
    Peer,
    Local,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind")]
pub enum HostEffect {
${variants.join("\n")}
}

${emitRustAccessImpl("HostEffect", effects)}`
}

function emitRustIsSecondTokenArm(c) {
  if (!c.subcommands?.length) {
    return `        ${JSON.stringify(c.canonicalName)} => false,`
  }
  const heads = c.subcommands.map((b) => b.head.toLowerCase())
  const matchArms = heads.map((h) => JSON.stringify(h)).join(" | ")
  return `        ${JSON.stringify(c.canonicalName)} => matches!(lower.as_str(), ${matchArms}),`
}

function emitRustSubcommandBranchesArm(c) {
  const branches = (c.subcommands ?? []).map(normalizeBranch)
  if (branches.length === 0) {
    return `        ${JSON.stringify(c.canonicalName)} => &[],`
  }
  const staticName = `BRANCHES_${c.canonicalName.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`
  return `        ${JSON.stringify(c.canonicalName)} => ${staticName},`
}

function emitRustSubcommandBranchConsts(commands) {
  const blocks = []
  for (const c of commands) {
    const branches = (c.subcommands ?? []).map(normalizeBranch)
    if (branches.length === 0) {
      continue
    }
    const staticName = `BRANCHES_${c.canonicalName.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`
    const entries = branches
      .map((b) => {
        const tokens = b.trailingTokens.map((t) => JSON.stringify(t)).join(", ")
        return `    SubcommandBranch {\n        head: ${JSON.stringify(b.head)},\n        trailing_tokens: &[${tokens}],\n    },`
      })
      .join("\n")
    blocks.push(`static ${staticName}: &[SubcommandBranch] = &[\n${entries}\n];`)
  }
  return blocks.join("\n\n")
}

function emitRustRegistryTable(commands) {
  const cmdEntries = commands
    .map(
      (c) => `    CmdMeta {
        name: ${JSON.stringify(c.canonicalName)},
        aliases: &${JSON.stringify(c.aliases)},
        usage_primary: ${JSON.stringify(c.usagePrimary)},
    },`
    )
    .join("\n")
  const secondTokenArms = commands.map(emitRustIsSecondTokenArm).join("\n")
  const branchConsts = emitRustSubcommandBranchConsts(commands)
  const branchArms = commands.map(emitRustSubcommandBranchesArm).join("\n")
  return `//! @generated by scripts/codegen/run.mjs from manifest/bmxt-codegen.json
//! Do not edit by hand; run \`pnpm run codegen\`.

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct CmdMeta {
    pub name: &'static str,
    pub aliases: &'static [&'static str],
    pub usage_primary: &'static str,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct SubcommandBranch {
    pub head: &'static str,
    pub trailing_tokens: &'static [&'static str],
}

pub const COMMANDS: &[CmdMeta] = &[
${cmdEntries}
];

${branchConsts}

pub fn all_command_metas() -> &'static [CmdMeta] {
    COMMANDS
}

pub fn resolve_canonical(cmd: &str) -> Option<&'static str> {
    let k = cmd.to_ascii_lowercase();
    for c in COMMANDS {
        if c.name == k {
            return Some(c.name);
        }
        for alias in c.aliases {
            if alias.to_ascii_lowercase() == k {
                return Some(c.name);
            }
        }
    }
    None
}

pub fn is_second_token(canonical: &str, token: &str) -> bool {
    let lower = token.to_ascii_lowercase();
    match canonical {
${secondTokenArms}
        _ => false,
    }
}

/** EN: Manifest \`subcommands\` branches for fixed-token completion (tiers 2–3). */
pub fn subcommand_branches(canonical: &str) -> &'static [SubcommandBranch] {
    match canonical {
${branchArms}
        _ => &[],
    }
}
`
}

function ensureDir(p) {
  if (!existsSync(p)) {
    mkdirSync(p, { recursive: true })
  }
}

/**
 * EN: Relative paths (from repo root) + expected file bodies from the manifest.
 * JA: リポジトリルートからの相対パスと、マニフェストから導いた期待本文。
 *
 * @param {ReturnType<typeof loadManifest>} m
 * @returns {{ relPath: string, content: string }[]}
 */
export function collectGeneratedOutputs(m) {
  return [
    {
      relPath: posix.join("shared", "lib", "features", "bmxt-core", "registry", "table.gen.ts"),
      content: emitTsRegistryTable(m.commands)
    },
    {
      relPath: posix.join(
        "shared",
        "lib",
        "features",
        "dispatch",
        "handlers",
        "apply-dispatch.gen.ts"
      ),
      content: emitTsApplyDispatch(m.effects)
    },
    {
      relPath: posix.join("shared", "lib", "features", "dispatch", "effect-types.ts"),
      content: emitTsEffectTypes(m.effects, m.uiActions)
    },
    {
      relPath: posix.join(
        "shared",
        "lib",
        "features",
        "builtin-commands",
        "completion-fallback.ts"
      ),
      content: emitCompletionFallback(m.commands)
    },
    {
      relPath: posix.join(
        "shared",
        "lib",
        "features",
        "builtin-commands",
        "command-subcommands.gen.ts"
      ),
      content: emitTsCommandSubcommands(m.commands)
    },
    {
      relPath: posix.join(
        "shared",
        "crates",
        "bmxt-core",
        "src",
        "generated",
        "host_effect.rs"
      ),
      content: emitRustHostEffect(m.effects)
    },
    {
      relPath: posix.join(
        "shared",
        "crates",
        "bmxt-core",
        "src",
        "generated",
        "ui_action.rs"
      ),
      content: emitRustUiAction(m.uiActions)
    },
    {
      relPath: posix.join(
        "shared",
        "crates",
        "bmxt-core",
        "src",
        "generated",
        "registry_table.rs"
      ),
      content: emitRustRegistryTable(m.commands)
    },
    {
      relPath: posix.join("shared", "lib", "features", "dispatch", "ui-action-types.ts"),
      content: emitTsUiActionTypes(m.uiActions)
    },
    ...collectSyncWireOutputs(loadSyncWireManifest(repoRoot)),
    ...collectSnapshotSpecOutputs(loadSnapshotSpecManifest(repoRoot))
  ]
}

/**
 * EN: Write all codegen outputs under `root` (default: repo root).
 * JA: 生成物を `root`（既定はリポジトリルート）へ書き込む。
 *
 * @param {{ relPath: string, content: string }[]} outputs
 * @param {string} [root]
 */
export function writeGeneratedOutputs(outputs, root = repoRoot) {
  for (const { relPath, content } of outputs) {
    const abs = join(root, relPath)
    ensureDir(dirname(abs))
    writeFileSync(abs, content, "utf8")
  }
}

function main() {
  const m = loadManifest()
  const outputs = collectGeneratedOutputs(m)
  writeGeneratedOutputs(outputs)
  console.log(
    "codegen ok: registry/table.gen.ts, effect-types, ui-action-types, apply-dispatch.gen, completion-fallback, command-subcommands.gen.ts, crates/bmxt-core/src/generated/{host_effect,ui_action,registry_table}.rs, sync/wire/wire.gen.ts, crates/bmxt-sync-wire/src/generated/wire.rs, crates/bmxt-security/src/generated/policy_table.rs, snapshot/snapshot-spec.gen.ts, crates/bmxt-core/src/generated/snapshot_spec.rs"
  )
}

const invokedAsCli =
  typeof process.argv[1] === "string" &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)

if (invokedAsCli) {
  main()
}
