#!/usr/bin/env node
/**
 * EN: BMXT-WIRE/2 codegen — `shared/manifest/bmxt-sync-wire.json` → TS types + validators and
 *     Rust serde types + validate(). Imported by `run.mjs` (write) and `check-generated.mjs` (diff).
 * JA: BMXT-WIRE/2 codegen — マニフェストから TS（型・検証関数）と Rust（serde・validate）を生成する。
 */

import { readFileSync } from "node:fs"
import { dirname, join, posix } from "node:path"
import { fileURLToPath } from "node:url"

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..", "..")

export const SYNC_WIRE_MANIFEST_REL = posix.join("shared", "manifest", "bmxt-sync-wire.json")

const SCALARS = new Set(["string", "bool", "i64", "u32"])
const ROLES = new Set(["request", "response", "stream", "broadcast"])
/** EN: Receiver policy classes (§35). Order is the closed vocabulary emitted to TS / Rust. */
export const POLICY_CLASSES = ["read", "dom", "capture", "mutate", "setup"]
const POLICY_CLASS_SET = new Set(POLICY_CLASSES)

/**
 * @typedef {{ name: string, type: string, array?: boolean, nullable?: boolean, optional?: boolean,
 *   default?: unknown, maxBytes?: number, maxItems?: number, enum?: string[], min?: number, max?: number,
 *   doc?: string, rust?: string }} WireField
 */

export function loadSyncWireManifest(root = repoRoot) {
  const raw = readFileSync(join(root, SYNC_WIRE_MANIFEST_REL), "utf8")
  const m = JSON.parse(raw)
  validateSyncWireManifest(m)
  return m
}

function fail(msg) {
  throw new Error(`bmxt-sync-wire.json: ${msg}`)
}

export function validateSyncWireManifest(m) {
  if (m.spec !== "BMXT-WIRE/2") {
    fail(`unexpected spec ${m.spec}`)
  }
  const typeNames = new Set()
  for (const e of m.enums) typeNames.add(e.name)
  for (const s of m.structs) typeNames.add(s.name)
  for (const u of m.unions) typeNames.add(u.name)
  const checkFields = (owner, fields) => {
    const seen = new Set()
    for (const f of fields) {
      if (seen.has(f.name)) fail(`${owner}: duplicate field ${f.name}`)
      seen.add(f.name)
      if (!SCALARS.has(f.type) && !typeNames.has(f.type)) {
        fail(`${owner}.${f.name}: unknown type ${f.type}`)
      }
      if (f.enum && f.type !== "string") fail(`${owner}.${f.name}: enum requires string`)
      if (f.default !== undefined && f.nullable) fail(`${owner}.${f.name}: default + nullable`)
      if (f.default !== undefined && f.array) fail(`${owner}.${f.name}: default on array`)
    }
  }
  for (const s of m.structs) checkFields(s.name, s.fields)
  for (const u of m.unions) {
    const tags = new Set()
    for (const v of u.variants) {
      if (tags.has(v.tag)) fail(`${u.name}: duplicate tag ${v.tag}`)
      tags.add(v.tag)
      checkFields(`${u.name}.${v.tag}`, v.fields)
    }
  }
  const types = new Set()
  for (const msg of m.messages) {
    if (types.has(msg.type)) fail(`duplicate message ${msg.type}`)
    types.add(msg.type)
    if (!ROLES.has(msg.role)) fail(`${msg.type}: bad role ${msg.role}`)
    if (msg.role === "request" && typeof msg.idempotent !== "boolean") {
      fail(`${msg.type}: request must declare idempotent`)
    }
    if (msg.role === "request" && !POLICY_CLASS_SET.has(msg.policyClass)) {
      fail(`${msg.type}: request must declare policyClass (${POLICY_CLASSES.join(" | ")})`)
    }
    if (msg.role !== "request" && msg.policyClass !== undefined) {
      fail(`${msg.type}: policyClass is only valid on requests`)
    }
    checkFields(msg.type, msg.fields)
  }
  for (const msg of m.messages) {
    for (const ref of [msg.reply, msg.stream]) {
      if (ref !== undefined && !types.has(ref)) fail(`${msg.type}: unknown reply/stream ${ref}`)
    }
  }
  const featureSet = new Set(m.features)
  for (const u of m.unions) {
    for (const v of u.variants) {
      if (v.feature && !featureSet.has(v.feature)) fail(`${u.name}.${v.tag}: unknown feature ${v.feature}`)
      if (v.policyPassive !== undefined && v.policyPassive !== true) {
        fail(`${u.name}.${v.tag}: policyPassive must be true when present`)
      }
      if (v.destructive !== undefined && v.destructive !== true) {
        fail(`${u.name}.${v.tag}: destructive must be true when present`)
      }
      if (v.destructive && v.policyPassive) {
        fail(`${u.name}.${v.tag}: a destructive op is always held (not policyPassive)`)
      }
    }
  }
  const mutateUnions = new Set()
  for (const msg of m.messages.filter((x) => x.role === "request" && x.policyClass === "mutate")) {
    for (const f of msg.fields) mutateUnions.add(f.type)
  }
  for (const u of m.unions) {
    for (const v of u.variants) {
      if (v.destructive && !mutateUnions.has(u.name)) {
        fail(`${u.name}.${v.tag}: destructive ops must travel in a mutate-class request`)
      }
    }
  }
}

/** EN: Envelope fields per role (+ idempotencyKey on non-idempotent requests). */
function messageFields(msg) {
  /** @type {WireField[]} */
  const out = [{ name: "id", type: "string", nonEmpty: true }]
  if (msg.role === "response" || msg.role === "stream") {
    out.push({ name: "replyTo", type: "string" })
  }
  out.push({ name: "from", type: "string", nonEmpty: true })
  if ((msg.role === "response" || msg.role === "stream") && msg.type !== "ack") {
    out.push({ name: "ok", type: "bool" })
    out.push({ name: "detail", type: "string", nullable: true })
  }
  out.push(...msg.fields)
  if (msg.role === "request" && msg.policyClass === "mutate") {
    out.push({
      name: "reason",
      type: "string",
      optional: true,
      maxBytes: 900,
      doc: "Optional human-readable purpose shown on the receiver's hold prompt (feature security_grants)."
    })
    out.push({
      name: "waitExtends",
      type: "bool",
      optional: true,
      doc: "Sender extends its reply wait when the receiver answers `hold_notice` `paused` with `waitMs`."
    })
  }
  if (msg.role === "request" && msg.idempotent === false) {
    out.push({
      name: "idempotencyKey",
      type: "string",
      optional: true,
      maxBytes: 192,
      doc: "Receiver de-duplicates retries with the same key (feature idempotency_key)."
    })
  }
  return out
}

function snake(name) {
  return name.replace(/([A-Z])/g, "_$1").toLowerCase()
}

function header(commentPrefix) {
  return `${commentPrefix} @generated by scripts/codegen/sync-wire.mjs from shared/manifest/bmxt-sync-wire.json — do not edit.\n`
}

// ---------------------------------------------------------------------------
// TypeScript
// ---------------------------------------------------------------------------

function tsScalar(f) {
  if (f.type === "string") {
    return f.enum ? f.enum.map((v) => JSON.stringify(v)).join(" | ") : "string"
  }
  if (f.type === "bool") return "boolean"
  if (f.type === "i64" || f.type === "u32") return "number"
  return f.type
}

function tsFieldType(f) {
  let t = tsScalar(f)
  if (f.array) t = t.includes("|") ? `Array<${t}>` : `${t}[]`
  if (f.nullable) t = `${t} | null`
  return t
}

function tsDoc(doc, indent) {
  return doc ? `${indent}/** EN: ${doc} */\n` : ""
}

function tsFieldLines(fields, indent) {
  return fields
    .map((f) => `${tsDoc(f.doc, indent)}${indent}${f.name}${f.optional ? "?" : ""}: ${tsFieldType(f)}`)
    .join("\n")
}

function tsReaderExpr(f) {
  let r
  if (f.type === "string") {
    const opts = []
    if (f.maxBytes !== undefined) opts.push(`maxBytes: ${f.maxBytes}`)
    if (f.nonEmpty) opts.push("nonEmpty: true")
    if (f.enum) {
      r = `wireStrEnum([${f.enum.map((v) => JSON.stringify(v)).join(", ")}] as const)`
    } else {
      r = opts.length > 0 ? `wireStr({ ${opts.join(", ")} })` : "wireStr()"
    }
  } else if (f.type === "bool") {
    r = "wireBool"
  } else if (f.type === "i64") {
    r = "wireI64"
  } else if (f.type === "u32") {
    const opts = []
    if (f.min !== undefined) opts.push(`min: ${f.min}`)
    if (f.max !== undefined) opts.push(`max: ${f.max}`)
    r = opts.length > 0 ? `wireU32({ ${opts.join(", ")} })` : "wireU32()"
  } else {
    r = `read${f.type}`
  }
  if (f.array) {
    r = f.maxItems !== undefined ? `wireArr(${r}, ${f.maxItems})` : `wireArr(${r})`
  }
  return r
}

function tsFieldRead(f) {
  const r = tsReaderExpr(f)
  const key = JSON.stringify(f.name)
  if (f.default !== undefined) {
    return `wireDef(o, ${key}, p, ${r}, ${JSON.stringify(f.default)})`
  }
  if (f.optional && f.nullable) return `wireOptNul(o, ${key}, p, ${r})`
  if (f.optional) return `wireOpt(o, ${key}, p, ${r})`
  if (f.nullable) return `wireNul(o, ${key}, p, ${r})`
  return `wireReq(o, ${key}, p, ${r})`
}

function tsObjectLiteral(tagKey, tagValue, fields, indent) {
  const lines = [`${indent}  ${tagKey}: ${JSON.stringify(tagValue)}`]
  for (const f of fields) {
    lines.push(`${indent}  ${f.name}: ${tsFieldRead(f)}`)
  }
  return `{\n${lines.join(",\n")}\n${indent}}`
}

function emitTsWire(m) {
  const out = []
  out.push(header("//"))
  out.push(`/**
 * EN: BMXT-WIRE/2 types, constants, and inbound validators (normalizes legacy omissions).
 * JA: BMXT-WIRE/2 の型・定数・受信検証（旧 peer の欠落を正規化）。
 */

import {
  WireValidationError,
  wireArr,
  wireBool,
  wireDef,
  wireI64,
  wireNul,
  wireObj,
  wireOpt,
  wireOptNul,
  wireReq,
  wireStr,
  wireStrEnum,
  wireTag,
  wireU32
} from "./wire-runtime.ts"

export const BMXT_WIRE_SPEC = ${JSON.stringify(m.spec)}
`)
  for (const c of m.constants) {
    out.push(`/** EN: ${c.doc} */\nexport const ${c.name} = ${JSON.stringify(c.value)} as const\n`)
  }
  out.push(
    `/** EN: Closed feature vocabulary this build advertises. */\nexport const BMXT_COMPAT_FEATURES = [\n${m.features
      .map((f) => `  ${JSON.stringify(f)}`)
      .join(",\n")}\n] as const\n`
  )
  out.push(`export type BmxtCompatFeature = (typeof BMXT_COMPAT_FEATURES)[number]\n`)
  out.push(
    `/** EN: Closed capability vocabulary (peer_announce.capabilities). */\nexport const BMXT_CAPABILITIES = [\n${m.capabilities
      .map((c) => `  ${JSON.stringify(c.token)}`)
      .join(",\n")}\n] as const\n`
  )
  out.push(`export type BmxtCapability = (typeof BMXT_CAPABILITIES)[number]\n`)

  for (const e of m.enums) {
    out.push(
      `${tsDoc(e.doc, "")}export type ${e.name} =\n${e.values.map((v) => `  | ${JSON.stringify(v)}`).join("\n")}\n`
    )
  }
  for (const s of m.structs) {
    out.push(`${tsDoc(s.doc, "")}export type ${s.name} = {\n${tsFieldLines(s.fields, "  ")}\n}\n`)
  }
  for (const u of m.unions) {
    const variants = u.variants.map((v) => {
      const lines = [`      ${u.tag}: ${JSON.stringify(v.tag)}`]
      if (v.fields.length > 0) lines.push(tsFieldLines(v.fields, "      "))
      return `${tsDoc(v.doc, "  ")}  | {\n${lines.join("\n")}\n    }`
    })
    out.push(`${tsDoc(u.doc, "")}export type ${u.name} =\n${variants.join("\n")}\n`)
  }
  const msgVariants = m.messages.map((msg) => {
    const lines = [`      type: ${JSON.stringify(msg.type)}`, tsFieldLines(messageFields(msg), "      ")]
    return `${tsDoc(msg.doc, "  ")}  | {\n${lines.join("\n")}\n    }`
  })
  out.push(`export type SyncBusCommand =\n${msgVariants.join("\n")}\n`)
  out.push(`export type SyncBusCommandType = SyncBusCommand["type"]\n`)
  out.push(`export type SyncBusMessageRole = "request" | "response" | "stream" | "broadcast"

export const SYNC_BUS_POLICY_CLASSES = [${POLICY_CLASSES.map((c) => JSON.stringify(c)).join(", ")}] as const

export type SyncBusPolicyClass = (typeof SYNC_BUS_POLICY_CLASSES)[number]

export type SyncBusMessageMeta = {
  role: SyncBusMessageRole
  /** EN: Requests only — receiver policy class (§35); null for responses / streams / broadcasts. */
  policyClass: SyncBusPolicyClass | null
  /** EN: Final reply type for requests (null otherwise). */
  reply: SyncBusCommandType | null
  /** EN: Optional chunk stream type for requests. */
  stream: SyncBusCommandType | null
  /** EN: Requests only — safe to resend after reconnect. */
  idempotent: boolean
}
`)
  const metaLines = m.messages.map((msg) => {
    const reply = msg.reply ? JSON.stringify(msg.reply) : "null"
    const stream = msg.stream ? JSON.stringify(msg.stream) : "null"
    const idem = msg.role === "request" ? String(msg.idempotent) : "false"
    const policy = msg.role === "request" ? JSON.stringify(msg.policyClass) : "null"
    return `  ${msg.type}: { role: ${JSON.stringify(msg.role)}, policyClass: ${policy}, reply: ${reply}, stream: ${stream}, idempotent: ${idem} }`
  })
  out.push(
    `export const SYNC_BUS_MESSAGE_META: Readonly<Record<SyncBusCommandType, SyncBusMessageMeta>> = {\n${metaLines.join(",\n")}\n}\n`
  )
  const passiveTs = collectPassiveOps(m).map(([t, tag]) => `  [${JSON.stringify(t)}, ${JSON.stringify(tag)}]`)
  out.push(`/** EN: Mutate-class (request type, op tag) pairs that only steer an overlay (§35 policyPassive). */
export const SYNC_BUS_PASSIVE_OPS: readonly (readonly [SyncBusCommandType, string])[] = [
${passiveTs.join(",\n")}
]
`)
  const destructiveTs = collectDestructiveOps(m).map(([t, tag]) => `  [${JSON.stringify(t)}, ${JSON.stringify(tag)}]`)
  out.push(`/** EN: (request type, op tag) pairs that close / remove browser state (§9.1). Sent only on an explicit user declaration. */
export const SYNC_BUS_DESTRUCTIVE_OPS: readonly (readonly [SyncBusCommandType, string])[] = [
${destructiveTs.join(",\n")}
]
`)
  const gated = []
  for (const u of m.unions) {
    for (const v of u.variants) {
      if (v.feature) gated.push(`  ${JSON.stringify(`${u.name}.${v.tag}`)}: ${JSON.stringify(v.feature)}`)
    }
  }
  out.push(
    `/** EN: Union variants that may only be sent to peers advertising the feature. */\nexport const SYNC_WIRE_VARIANT_FEATURE: Readonly<Record<string, BmxtCompatFeature>> = {\n${gated.join(",\n")}\n}\n`
  )

  // EN: Readers.
  for (const e of m.enums) {
    out.push(
      `export function read${e.name}(v: unknown, p: string): ${e.name} {\n  return wireStrEnum([${e.values
        .map((x) => JSON.stringify(x))
        .join(", ")}] as const)(v, p)\n}\n`
    )
  }
  for (const s of m.structs) {
    const lines = s.fields.map((f) => `    ${f.name}: ${tsFieldRead(f)}`)
    out.push(
      `export function read${s.name}(v: unknown, p: string): ${s.name} {\n  const o = wireObj(v, p)\n  return {\n${lines.join(",\n")}\n  }\n}\n`
    )
  }
  for (const u of m.unions) {
    const cases = u.variants.map(
      (v) => `    case ${JSON.stringify(v.tag)}:\n      return ${tsObjectLiteral(u.tag, v.tag, v.fields, "      ")}`
    )
    out.push(`export function read${u.name}(v: unknown, p: string): ${u.name} {
  const o = wireObj(v, p)
  const tag = wireTag(o, ${JSON.stringify(u.tag)}, p)
  switch (tag) {
${cases.join("\n")}
    default:
      throw new WireValidationError(\`\${p}.${u.tag}\`, "unknown_variant")
  }
}
`)
  }
  const msgCases = m.messages.map(
    (msg) => `    case ${JSON.stringify(msg.type)}:\n      return ${tsObjectLiteral("type", msg.type, messageFields(msg), "      ")}`
  )
  out.push(`/** EN: Throws WireValidationError (code \`unknown_type\` for unknown message types). */
export function readSyncBusCommand(v: unknown, p = "$"): SyncBusCommand {
  const o = wireObj(v, p)
  const tag = wireTag(o, "type", p)
  switch (tag) {
${msgCases.join("\n")}
    default:
      throw new WireValidationError(\`\${p}.type\`, "unknown_type", tag)
  }
}
`)
  return out.join("\n")
}

// ---------------------------------------------------------------------------
// Rust
// ---------------------------------------------------------------------------

function rustScalar(f) {
  if (f.type === "string") return "String"
  if (f.type === "bool") return "bool"
  if (f.type === "i64") return "i64"
  if (f.type === "u32") return "u32"
  return f.type
}

function rustFieldType(f) {
  let t = rustScalar(f)
  if (f.array) t = `Vec<${t}>`
  if (f.default !== undefined) return t
  if (f.nullable || f.optional) t = `Option<${t}>`
  return t
}

function rustDefaultFnName(value) {
  if (value === true) return "default_true"
  if (typeof value === "string") return `default_str_${value.replace(/[^a-z0-9]/gi, "_")}`
  return null
}

function rustDoc(doc, indent) {
  return doc ? `${indent}/// EN: ${doc}\n` : ""
}

function rustFieldAttrs(f) {
  const attrs = []
  const ident = f.rust ?? snake(f.name)
  if (ident !== f.name) attrs.push(`rename = "${f.name}"`)
  if (f.default !== undefined) {
    const fn = rustDefaultFnName(f.default)
    attrs.push(fn ? `default = "${fn}"` : "default")
  } else if (f.optional) {
    attrs.push("default", `skip_serializing_if = "Option::is_none"`)
  }
  return attrs.length > 0 ? `#[serde(${attrs.join(", ")})]` : ""
}

function rustFieldDecl(f, indent, pub) {
  const ident = f.rust ?? snake(f.name)
  const attr = rustFieldAttrs(f)
  return `${rustDoc(f.doc, indent)}${attr ? `${indent}${attr}\n` : ""}${indent}${pub ? "pub " : ""}${ident}: ${rustFieldType(f)},`
}

function camelToPascal(s) {
  return s.charAt(0).toUpperCase() + s.slice(1)
}

/** EN: Rust validation statements for one field bound as `ident` (a reference). */
function rustFieldChecks(f, ident, m) {
  const lines = []
  const refKind = (name) =>
    m.unions.some((u) => u.name === name) || m.structs.some((s) => s.name === name) ? "validate" : null
  const scalarCheck = (expr) => {
    const out = []
    if (f.type === "string") {
      if (f.nonEmpty) out.push(`if ${expr}.is_empty() { return Err(WireError::Invalid); }`)
      if (f.maxBytes !== undefined) {
        out.push(`if ${expr}.len() > ${f.maxBytes} { return Err(WireError::TooLarge); }`)
      }
      if (f.enum) {
        out.push(
          `if ![${f.enum.map((v) => JSON.stringify(v)).join(", ")}].contains(&${expr}.as_str()) { return Err(WireError::Invalid); }`
        )
      }
    } else if (f.type === "u32") {
      if (f.min !== undefined) out.push(`if *${expr} < ${f.min} { return Err(WireError::Invalid); }`)
      if (f.max !== undefined) out.push(`if *${expr} > ${f.max} { return Err(WireError::Invalid); }`)
    } else if (refKind(f.type)) {
      out.push(`${expr}.validate()?;`)
    }
    return out
  }
  const elemChecks = (expr) => {
    const out = []
    if (f.maxItems !== undefined) out.push(`if ${expr}.len() > ${f.maxItems} { return Err(WireError::TooLarge); }`)
    const inner = scalarCheck("item")
    if (inner.length > 0) {
      out.push(`for item in ${expr}.iter() { ${inner.join(" ")} }`)
    }
    return out
  }
  const valueChecks = (expr) => (f.array ? elemChecks(expr) : scalarCheck(expr))
  const wrapped = f.default === undefined && (f.nullable || f.optional)
  if (wrapped) {
    const inner = valueChecks("value")
    if (inner.length > 0) lines.push(`if let Some(value) = ${ident} { ${inner.join(" ")} }`)
  } else {
    lines.push(...valueChecks(ident))
  }
  return lines
}

function rustVariantValidateArm(enumName, variantName, fields, m, indent, extra = []) {
  const checked = []
  for (const f of fields) {
    const ident = f.rust ?? snake(f.name)
    const checks = rustFieldChecks(f, ident, m)
    if (checks.length > 0) checked.push({ ident, checks })
  }
  if (fields.length === 0) {
    return `${indent}${enumName}::${variantName} => {}`
  }
  if (checked.length === 0 && extra.length === 0) {
    return `${indent}${enumName}::${variantName} { .. } => {}`
  }
  const binds = checked.map((c) => c.ident).join(", ")
  const body = checked.flatMap((c) => c.checks).map((l) => `${indent}    ${l}`)
  return `${indent}${enumName}::${variantName} { ${binds}, .. } => {\n${body.join("\n")}\n${indent}}`
}

function emitRustWire(m) {
  const out = []
  out.push(header("//"))
  out.push(`//! EN: BMXT-WIRE/2 serde types, constants, and structural validation.
//! JA: BMXT-WIRE/2 の serde 型・定数・構造検証。

#![allow(clippy::all)]

use serde::{Deserialize, Serialize};

use crate::WireError;

pub const BMXT_WIRE_SPEC: &str = ${JSON.stringify(m.spec)};
`)
  for (const c of m.constants) {
    const value = c.rust === "&str" ? JSON.stringify(c.value) : String(c.value).replace(/\B(?=(\d{3})+(?!\d))/g, "_")
    const ty = c.rust === "&str" ? "&str" : c.rust
    out.push(`/// EN: ${c.doc}\npub const ${c.name}: ${ty} = ${value};`)
  }
  out.push(
    `\n/// EN: Closed feature vocabulary advertised by this build.\npub const BMXT_COMPAT_FEATURES: &[&str] = &[\n${m.features
      .map((f) => `    ${JSON.stringify(f)},`)
      .join("\n")}\n];\n`
  )
  out.push(
    `/// EN: Closed capability vocabulary (peer_announce.capabilities).\npub const BMXT_CAPABILITIES: &[&str] = &[\n${m.capabilities
      .map((c) => `    ${JSON.stringify(c.token)},`)
      .join("\n")}\n];\n`
  )
  out.push(
    `/// EN: All message \`type\` tags (unknown tags are ignored by receivers).\npub const SYNC_BUS_MESSAGE_TYPES: &[&str] = &[\n${m.messages
      .map((msg) => `    ${JSON.stringify(msg.type)},`)
      .join("\n")}\n];\n`
  )
  out.push(
    `/// EN: Request types whose effects are idempotent (safe to resend after reconnect).\npub const SYNC_BUS_IDEMPOTENT_REQUESTS: &[&str] = &[\n${m.messages
      .filter((msg) => msg.role === "request" && msg.idempotent)
      .map((msg) => `    ${JSON.stringify(msg.type)},`)
      .join("\n")}\n];\n`
  )

  const defaults = new Map()
  const collectDefaults = (fields) => {
    for (const f of fields) {
      const fn = f.default !== undefined ? rustDefaultFnName(f.default) : null
      if (fn) defaults.set(fn, f)
    }
  }
  for (const s of m.structs) collectDefaults(s.fields)
  for (const u of m.unions) for (const v of u.variants) collectDefaults(v.fields)
  for (const msg of m.messages) collectDefaults(msg.fields)
  for (const [fn, f] of defaults) {
    const body = f.default === true ? "true" : `${JSON.stringify(f.default)}.to_string()`
    const ty = f.default === true ? "bool" : "String"
    out.push(`fn ${fn}() -> ${ty} {\n    ${body}\n}\n`)
  }

  const derive = "#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]"
  for (const e of m.enums) {
    out.push(
      `${rustDoc(e.doc, "")}${derive}\n#[serde(rename_all = "snake_case")]\npub enum ${e.name} {\n${e.values
        .map((v) => `    ${v.split("_").map(camelToPascal).join("")},`)
        .join("\n")}\n}\n`
    )
  }
  for (const s of m.structs) {
    out.push(
      `${rustDoc(s.doc, "")}${derive}\npub struct ${s.name} {\n${s.fields.map((f) => rustFieldDecl(f, "    ", true)).join("\n")}\n}\n`
    )
    const checked = s.fields
      .map((f) => ({ ident: f.rust ?? snake(f.name), checks: rustFieldChecks(f, f.rust ?? snake(f.name), m) }))
      .filter((c) => c.checks.length > 0)
    const body =
      checked.length === 0
        ? ""
        : `        let ${s.name} { ${checked.map((c) => c.ident).join(", ")}, .. } = self;\n${checked
            .flatMap((c) => c.checks)
            .map((l) => `        ${l}`)
            .join("\n")}\n`
    out.push(`impl ${s.name} {
    pub fn validate(&self) -> Result<(), WireError> {
${body}        Ok(())
    }
}
`)
  }
  for (const u of m.unions) {
    const variants = u.variants.map((v) => {
      const doc = rustDoc(v.doc, "    ")
      if (v.fields.length === 0) {
        return `${doc}    #[serde(rename = "${v.tag}")]\n    ${v.rust},`
      }
      return `${doc}    #[serde(rename = "${v.tag}")]\n    ${v.rust} {\n${v.fields
        .map((f) => rustFieldDecl(f, "        ", false))
        .join("\n")}\n    },`
    })
    out.push(`${rustDoc(u.doc, "")}${derive}\n#[serde(tag = "${u.tag}")]\npub enum ${u.name} {\n${variants.join("\n")}\n}\n`)
    const arms = u.variants.map((v) => rustVariantValidateArm(u.name, v.rust, v.fields, m, "            "))
    const tagArms = u.variants.map((v) =>
      v.fields.length === 0
        ? `            ${u.name}::${v.rust} => ${JSON.stringify(v.tag)},`
        : `            ${u.name}::${v.rust} { .. } => ${JSON.stringify(v.tag)},`
    )
    out.push(`impl ${u.name} {
    pub fn validate(&self) -> Result<(), WireError> {
        match self {
${arms.join("\n")}
        }
        Ok(())
    }

    pub fn tag(&self) -> &'static str {
        match self {
${tagArms.join("\n")}
        }
    }
}
`)
  }

  const msgVariants = m.messages.map((msg) => {
    const doc = rustDoc(msg.doc, "    ")
    return `${doc}    #[serde(rename = "${msg.type}")]\n    ${msg.rust} {\n${messageFields(msg)
      .map((f) => rustFieldDecl(f, "        ", false))
      .join("\n")}\n    },`
  })
  out.push(`${derive}\n#[serde(tag = "type")]\npub enum SyncBusCommand {\n${msgVariants.join("\n")}\n}\n`)

  const validateArms = m.messages.map((msg) =>
    rustVariantValidateArm("SyncBusCommand", msg.rust, messageFields(msg), m, "            ")
  )
  const simpleArms = (fn) =>
    m.messages.map((msg) => `            SyncBusCommand::${msg.rust} { ${fn}, .. } => ${fn},`).join("\n")
  const typeArms = m.messages
    .map((msg) => `            SyncBusCommand::${msg.rust} { .. } => ${JSON.stringify(msg.type)},`)
    .join("\n")
  const replyArms = m.messages
    .map((msg) =>
      msg.role === "response" || msg.role === "stream"
        ? `            SyncBusCommand::${msg.rust} { reply_to, .. } => Some(reply_to.as_str()),`
        : `            SyncBusCommand::${msg.rust} { .. } => None,`
    )
    .join("\n")
  const idemArms = m.messages
    .map((msg) =>
      msg.role === "request" && msg.idempotent === false
        ? `            SyncBusCommand::${msg.rust} { idempotency_key, .. } => idempotency_key.as_deref(),`
        : `            SyncBusCommand::${msg.rust} { .. } => None,`
    )
    .join("\n")
  const isMutateRequest = (msg) => msg.role === "request" && msg.policyClass === "mutate"
  const setWaitArms = m.messages
    .map((msg) =>
      isMutateRequest(msg)
        ? `            SyncBusCommand::${msg.rust} { wait_extends, .. } => *wait_extends = Some(value),`
        : `            SyncBusCommand::${msg.rust} { .. } => {}`
    )
    .join("\n")
  const getWaitArms = m.messages
    .map((msg) =>
      isMutateRequest(msg)
        ? `            SyncBusCommand::${msg.rust} { wait_extends, .. } => *wait_extends == Some(true),`
        : `            SyncBusCommand::${msg.rust} { .. } => false,`
    )
    .join("\n")
  const policyArms = m.messages
    .map((msg) =>
      msg.role === "request"
        ? `            SyncBusCommand::${msg.rust} { .. } => Some(${JSON.stringify(msg.policyClass)}),`
        : `            SyncBusCommand::${msg.rust} { .. } => None,`
    )
    .join("\n")
  out.push(`impl SyncBusCommand {
    /// EN: Structural validation from the manifest (lengths, enums, ranges, nested ops).
    pub fn validate_structure(&self) -> Result<(), WireError> {
        match self {
${validateArms.join("\n")}
        }
        Ok(())
    }

    pub fn id(&self) -> &str {
        match self {
${simpleArms("id")}
        }
    }

    pub fn from(&self) -> &str {
        match self {
${simpleArms("from")}
        }
    }

    pub fn type_name(&self) -> &'static str {
        match self {
${typeArms}
        }
    }

    pub fn reply_to(&self) -> Option<&str> {
        match self {
${replyArms}
        }
    }

    pub fn idempotency_key(&self) -> Option<&str> {
        match self {
${idemArms}
        }
    }

    /// EN: Receiver policy class for requests (§35); \`None\` for responses / streams / broadcasts.
    pub fn policy_class(&self) -> Option<&'static str> {
        match self {
${policyArms}
        }
    }

    /// EN: Mark a mutate request with \`waitExtends\` (no-op for other messages).
    pub fn set_wait_extends(&mut self, value: bool) {
        match self {
${setWaitArms}
        }
    }

    /// EN: \`true\` when a mutate request carries \`waitExtends: true\`.
    pub fn wait_extends(&self) -> bool {
        match self {
${getWaitArms}
        }
    }
}
`)
  return out.join("\n")
}

/** EN: [request type, op tag] for union variants marked `policyPassive` on mutate requests. */
function collectPassiveOps(m) {
  const unionByName = new Map(m.unions.map((u) => [u.name, u]))
  const pairs = []
  for (const msg of m.messages.filter((x) => x.role === "request" && x.policyClass === "mutate")) {
    for (const f of msg.fields) {
      const u = unionByName.get(f.type)
      if (!u) continue
      for (const v of u.variants) {
        if (v.policyPassive) pairs.push([msg.type, v.tag])
      }
    }
  }
  return pairs
}

/** EN: [request type, op tag] for union variants marked `destructive` (§9.1). */
function collectDestructiveOps(m) {
  const unionByName = new Map(m.unions.map((u) => [u.name, u]))
  const pairs = []
  for (const msg of m.messages.filter((x) => x.role === "request")) {
    for (const f of msg.fields) {
      const u = unionByName.get(f.type)
      if (!u) continue
      for (const v of u.variants) {
        if (v.destructive) pairs.push([msg.type, v.tag])
      }
    }
  }
  return pairs
}

function securityConstant(m, name) {
  const c = m.constants.find((x) => x.name === name)
  if (!c) fail(`missing constant ${name}`)
  return c
}

/** EN: Policy table + limits for `bmxt-security` (no dependency on bmxt-sync-wire, keeps WASM small). */
function emitRustSecurityTable(m) {
  const variant = (c) => c.charAt(0).toUpperCase() + c.slice(1)
  const rows = m.messages
    .filter((msg) => msg.role === "request")
    .map((msg) => `    (${JSON.stringify(msg.type)}, PolicyClass::${variant(msg.policyClass)}),`)
  const passThrough = m.messages
    .filter((msg) => msg.role !== "request")
    .map((msg) => `    ${JSON.stringify(msg.type)},`)
  const passiveOps = collectPassiveOps(m).map(([t, tag]) => `    (${JSON.stringify(t)}, ${JSON.stringify(tag)}),`)
  const destructiveOps = collectDestructiveOps(m).map(
    ([t, tag]) => `    (${JSON.stringify(t)}, ${JSON.stringify(tag)}),`
  )
  const consts = [
    "SECURITY_HOLD_TTL_MS",
    "SECURITY_HOLD_MAX",
    "SECURITY_HOLD_MAX_PER_SENDER",
    "SECURITY_REASON_MAX_BYTES",
    "SECURITY_HOLD_PAUSE_MAX_MS",
    "SECURITY_HOLD_NOTICE_WAIT_MAX_MS"
  ].map((name) => {
    const c = securityConstant(m, name)
    const value = String(c.value).replace(/\B(?=(\d{3})+(?!\d))/g, "_")
    return `/// EN: ${c.doc}\npub const ${name}: ${c.rust} = ${value};`
  })
  return `${header("//")}//! EN: Receiver policy table generated from the wire manifest (§35).
//! JA: ワイヤ manifest から生成した受信側ポリシー表（§35）。

use crate::PolicyClass;

${consts.join("\n")}

/// EN: Request \`type\` → policy class. Unknown request types are denied by \`evaluate\`.
pub const REQUEST_POLICY_TABLE: &[(&str, PolicyClass)] = &[
${rows.join("\n")}
];

/// EN: Mutate-class (request type, op tag) pairs that only steer an overlay and commit nothing.
pub const PASSIVE_OPS: &[(&str, &str)] = &[
${passiveOps.join("\n")}
];

/// EN: (request type, op tag) pairs that close / remove browser state (§9.1). Always held; never passive.
pub const DESTRUCTIVE_OPS: &[(&str, &str)] = &[
${destructiveOps.join("\n")}
];

/// EN: Non-request types (responses / streams / broadcasts) handled by existing bus logic.
pub const PASS_THROUGH_TYPES: &[&str] = &[
${passThrough.join("\n")}
];
`
}

/**
 * @returns {{ relPath: string, content: string }[]}
 */
export function collectSyncWireOutputs(m) {
  return [
    {
      relPath: posix.join("shared", "lib", "features", "sync", "wire", "wire.gen.ts"),
      content: emitTsWire(m)
    },
    {
      relPath: posix.join("shared", "crates", "bmxt-sync-wire", "src", "generated", "wire.rs"),
      content: emitRustWire(m)
    },
    {
      relPath: posix.join("shared", "crates", "bmxt-security", "src", "generated", "policy_table.rs"),
      content: emitRustSecurityTable(m)
    }
  ]
}
