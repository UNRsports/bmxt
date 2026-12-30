/**
 * EN: Generate TS / Rust constants for BMXT-SNAPSHOT from `shared/manifest/bmxt-snapshot.json`.
 * JA: `shared/manifest/bmxt-snapshot.json` から BMXT-SNAPSHOT の TS / Rust 定数を生成する。
 */

import { readFileSync } from "node:fs"
import { join, posix } from "node:path"

function fail(message) {
  throw new Error(`bmxt-snapshot.json: ${message}`)
}

function requirePositiveInt(value, label) {
  if (!Number.isSafeInteger(value) || value <= 0) {
    fail(`${label} must be a positive integer`)
  }
}

function requireString(value, label) {
  if (typeof value !== "string" || value.length === 0) {
    fail(`${label} must be a non-empty string`)
  }
}

function requireStringList(value, label) {
  if (!Array.isArray(value) || value.length === 0) {
    fail(`${label} must be a non-empty array`)
  }
  for (const item of value) {
    requireString(item, label)
  }
}

export function loadSnapshotSpecManifest(repoRoot) {
  const raw = readFileSync(join(repoRoot, "shared", "manifest", "bmxt-snapshot.json"), "utf8")
  const m = JSON.parse(raw)
  if (m.schemaVersion !== 1) {
    fail(`unsupported schemaVersion ${m.schemaVersion}`)
  }
  requirePositiveInt(m.specVersion, "specVersion")
  requirePositiveInt(m.storeVersion, "storeVersion")
  for (const key of ["common", "watch", "cache", "rule"]) {
    requireStringList(m.frontmatter?.[key], `frontmatter.${key}`)
  }
  for (const key of ["source", "cacheSource", "watchKind"]) {
    requireString(m.frontmatter?.[key], `frontmatter.${key}`)
  }
  for (const key of [
    "snapshotsDir",
    "cacheDir",
    "rulesDir",
    "indexFile",
    "watchPrefix",
    "cachePrefix",
    "idPrefix",
    "gapLine"
  ]) {
    requireString(m.layout?.[key], `layout.${key}`)
  }
  if (!Array.isArray(m.captures) || m.captures.length === 0) {
    fail("captures must be a non-empty array")
  }
  const seenCaptures = new Set()
  for (const capture of m.captures) {
    if (typeof capture.value !== "string" || !/^[a-z0-9]{1,16}$/.test(capture.value)) {
      fail(`capture value ${JSON.stringify(capture.value)} must match [a-z0-9]{1,16}`)
    }
    if (seenCaptures.has(capture.value)) {
      fail(`duplicate capture ${capture.value}`)
    }
    seenCaptures.add(capture.value)
  }
  if (m.captures.filter((capture) => capture.default === true).length !== 1) {
    fail("exactly one capture must be the default")
  }
  requirePositiveInt(m.rules?.version, "rules.version")
  if (!seenCaptures.has(m.rules.capture)) {
    fail("rules.capture must be a declared capture")
  }
  requireStringList(m.rules.scopes, "rules.scopes")
  if (!m.rules.scopes.includes(m.rules.defaultScope)) {
    fail("rules.defaultScope must be one of rules.scopes")
  }
  if (!Array.isArray(m.limits) || m.limits.length === 0) {
    fail("limits must be a non-empty array")
  }
  const limits = new Map()
  for (const limit of m.limits) {
    if (typeof limit.name !== "string" || !/^[A-Z][A-Z0-9_]*$/.test(limit.name)) {
      fail(`bad limit name ${JSON.stringify(limit.name)}`)
    }
    requirePositiveInt(limit.value, limit.name)
    if (limits.has(limit.name)) {
      fail(`duplicate limit ${limit.name}`)
    }
    limits.set(limit.name, limit.value)
  }
  const headroom = [
    ["SNAPSHOT_FILE_MAX_BYTES", "SNAPSHOT_WATCH_BODY_MAX_BYTES"],
    ["SNAPSHOT_FILE_MAX_BYTES", "SNAPSHOT_BODY_MAX_BYTES"],
    ["SNAPSHOT_CACHE_FILE_MAX_BYTES", "SNAPSHOT_WATCH_CAPTURE_MAX_BYTES"],
    ["SNAPSHOT_WATCH_CACHE_MAX_TOTAL_BYTES", "SNAPSHOT_CACHE_FILE_MAX_BYTES"]
  ]
  for (const [outer, inner] of headroom) {
    if (!limits.has(outer) || !limits.has(inner)) {
      fail(`missing ${outer} or ${inner}`)
    }
    if (limits.get(outer) <= limits.get(inner)) {
      fail(`${outer} must be larger than ${inner}`)
    }
  }
  return m
}

function stringConstants(m) {
  const defaultCapture = m.captures.find((capture) => capture.default === true).value
  return [
    ["SNAPSHOT_SOURCE", m.frontmatter.source],
    ["SNAPSHOT_CACHE_SOURCE", m.frontmatter.cacheSource],
    ["SNAPSHOT_WATCH_KIND", m.frontmatter.watchKind],
    ["SNAPSHOT_CAPTURE_DEFAULT", defaultCapture],
    ["SNAPSHOT_DIR", m.layout.snapshotsDir],
    ["SNAPSHOT_CACHE_DIR", m.layout.cacheDir],
    ["SNAPSHOT_RULES_DIR", m.layout.rulesDir],
    ["SNAPSHOT_CAPTURE_RULE", m.rules.capture],
    ["SNAPSHOT_RULE_SCOPE_DEFAULT", m.rules.defaultScope],
    ["SNAPSHOT_INDEX_FILE", m.layout.indexFile],
    ["SNAPSHOT_WATCH_PREFIX", m.layout.watchPrefix],
    ["SNAPSHOT_CACHE_PREFIX", m.layout.cachePrefix],
    ["SNAPSHOT_ID_PREFIX", m.layout.idPrefix],
    ["SNAPSHOT_GAP_LINE", m.layout.gapLine]
  ]
}

function listConstants(m) {
  return [
    ["SNAPSHOT_FRONTMATTER_COMMON", m.frontmatter.common],
    ["SNAPSHOT_FRONTMATTER_WATCH", m.frontmatter.watch],
    ["SNAPSHOT_FRONTMATTER_CACHE", m.frontmatter.cache],
    ["SNAPSHOT_FRONTMATTER_RULE", m.frontmatter.rule],
    ["SNAPSHOT_CAPTURES", m.captures.map((capture) => capture.value)],
    ["SNAPSHOT_RULE_SCOPES", m.rules.scopes]
  ]
}

function emitTs(m) {
  const lines = [
    "/** @generated by scripts/codegen/snapshot-spec.mjs from shared/manifest/bmxt-snapshot.json */",
    "// Do not edit by hand; run `pnpm run codegen`.",
    "",
    `export const SNAPSHOT_SPEC_VERSION = ${m.specVersion}`,
    `export const SNAPSHOT_STORE_VERSION = ${m.storeVersion}`,
    `export const SNAPSHOT_RULE_VERSION = ${m.rules.version}`,
    ""
  ]
  for (const [name, value] of stringConstants(m)) {
    lines.push(`export const ${name} = ${JSON.stringify(value)}`)
  }
  lines.push("")
  for (const [name, values] of listConstants(m)) {
    lines.push(`export const ${name} = ${JSON.stringify(values)} as const`)
  }
  const union = m.captures.map((capture) => JSON.stringify(capture.value)).join(" | ")
  lines.push(`export type SnapshotCapture = ${union}`)
  const scopeUnion = m.rules.scopes.map((scope) => JSON.stringify(scope)).join(" | ")
  lines.push(`export type SnapshotRuleScope = ${scopeUnion}`)
  lines.push("")
  for (const limit of m.limits) {
    lines.push(`/** ${limit.doc} */`)
    lines.push(`export const ${limit.name} = ${limit.value}`)
  }
  return `${lines.join("\n")}\n`
}

function emitRust(m) {
  const lines = [
    "//! @generated by scripts/codegen/snapshot-spec.mjs from shared/manifest/bmxt-snapshot.json",
    "//! Do not edit by hand; run `pnpm run codegen`.",
    "",
    `pub const SNAPSHOT_SPEC_VERSION: u32 = ${m.specVersion};`,
    `pub const SNAPSHOT_STORE_VERSION: u32 = ${m.storeVersion};`,
    `pub const SNAPSHOT_RULE_VERSION: u32 = ${m.rules.version};`,
    ""
  ]
  for (const [name, value] of stringConstants(m)) {
    lines.push(`pub const ${name}: &str = ${JSON.stringify(value)};`)
  }
  lines.push("")
  for (const [name, values] of listConstants(m)) {
    const items = values.map((value) => JSON.stringify(value)).join(", ")
    lines.push(`pub const ${name}: &[&str] = &[${items}];`)
  }
  lines.push("")
  for (const limit of m.limits) {
    lines.push(`/// ${limit.doc}`)
    lines.push(`pub const ${limit.name}: usize = ${limit.value};`)
  }
  return `${lines.join("\n")}\n`
}

export function collectSnapshotSpecOutputs(m) {
  return [
    {
      relPath: posix.join("shared", "lib", "features", "snapshot", "snapshot-spec.gen.ts"),
      content: emitTs(m)
    },
    {
      relPath: posix.join("shared", "crates", "bmxt-core", "src", "generated", "snapshot_spec.rs"),
      content: emitRust(m)
    }
  ]
}
