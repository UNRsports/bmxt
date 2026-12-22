/**
 * EN: Runtime readers for generated BMXT-WIRE/2 validators (`wire.gen.ts`).
 *     Semantics mirror the Rust serde types: absent nullable → null; absent optional → undefined
 *     (explicit null also → undefined); absent defaulted → default (explicit null rejected).
 *     Unknown object keys are ignored (additive forward compatibility).
 * JA: 生成検証関数（`wire.gen.ts`）用の読み取り関数。Rust serde と同じ寛容さで正規化する。
 */

import { exceedsUtf8Bytes } from "../../format/utf8-text.ts"

export type WireReader<T> = (value: unknown, path: string) => T

export type WireRecord = { readonly [key: string]: unknown }

/** EN: Validation failure with a JSON-path-like location and closed error code. */
export class WireValidationError extends Error {
  readonly path: string
  readonly code: string
  readonly unknownType: string | null

  constructor(path: string, code: string, unknownType: string | null = null) {
    super(`${code} at ${path}`)
    this.name = "WireValidationError"
    this.path = path
    this.code = code
    this.unknownType = unknownType
  }
}

function isRecord(value: unknown): value is WireRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

export function wireObj(value: unknown, path: string): WireRecord {
  if (!isRecord(value)) {
    throw new WireValidationError(path, "expected_object")
  }
  return value
}

export function wireTag(o: WireRecord, key: string, path: string): string {
  const raw = o[key]
  if (typeof raw !== "string" || raw.length === 0) {
    throw new WireValidationError(`${path}.${key}`, "expected_tag")
  }
  return raw
}

function hasOwn(o: WireRecord, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(o, key) && o[key] !== undefined
}

export function wireReq<T>(o: WireRecord, key: string, path: string, read: WireReader<T>): T {
  if (!hasOwn(o, key)) {
    throw new WireValidationError(`${path}.${key}`, "missing_field")
  }
  return read(o[key], `${path}.${key}`)
}

export function wireNul<T>(o: WireRecord, key: string, path: string, read: WireReader<T>): T | null {
  if (!hasOwn(o, key) || o[key] === null) {
    return null
  }
  return read(o[key], `${path}.${key}`)
}

export function wireOpt<T>(
  o: WireRecord,
  key: string,
  path: string,
  read: WireReader<T>
): T | undefined {
  if (!hasOwn(o, key) || o[key] === null) {
    return undefined
  }
  return read(o[key], `${path}.${key}`)
}

export function wireOptNul<T>(
  o: WireRecord,
  key: string,
  path: string,
  read: WireReader<T>
): T | null | undefined {
  if (!hasOwn(o, key)) {
    return undefined
  }
  if (o[key] === null) {
    return null
  }
  return read(o[key], `${path}.${key}`)
}

export function wireDef<T>(
  o: WireRecord,
  key: string,
  path: string,
  read: WireReader<T>,
  fallback: T
): T {
  if (!hasOwn(o, key)) {
    return fallback
  }
  return read(o[key], `${path}.${key}`)
}

export type WireStrOptions = {
  /** EN: Max length in UTF-8 bytes (same unit as Rust `str::len`, §3). */
  maxBytes?: number
  nonEmpty?: boolean
}

export function wireStr(options: WireStrOptions = {}): WireReader<string> {
  return (value, path) => {
    if (typeof value !== "string") {
      throw new WireValidationError(path, "expected_string")
    }
    if (options.nonEmpty === true && value.length === 0) {
      throw new WireValidationError(path, "empty_string")
    }
    if (options.maxBytes !== undefined && exceedsUtf8Bytes(value, options.maxBytes)) {
      throw new WireValidationError(path, "too_long")
    }
    return value
  }
}

export function wireStrEnum<const T extends readonly string[]>(values: T): WireReader<T[number]> {
  return (value, path) => {
    if (typeof value !== "string") {
      throw new WireValidationError(path, "expected_string")
    }
    for (const allowed of values) {
      if (allowed === value) {
        return allowed
      }
    }
    throw new WireValidationError(path, "unknown_enum_value")
  }
}

export const wireBool: WireReader<boolean> = (value, path) => {
  if (typeof value !== "boolean") {
    throw new WireValidationError(path, "expected_bool")
  }
  return value
}

/** EN: Signed 64-bit on the wire; JS side accepts safe integers only. */
export const wireI64: WireReader<number> = (value, path) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) {
    throw new WireValidationError(path, "expected_integer")
  }
  return value
}

const U32_MAX = 4_294_967_295

export function wireU32(options: { min?: number; max?: number } = {}): WireReader<number> {
  return (value, path) => {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > U32_MAX) {
      throw new WireValidationError(path, "expected_u32")
    }
    if (options.min !== undefined && value < options.min) {
      throw new WireValidationError(path, "out_of_range")
    }
    if (options.max !== undefined && value > options.max) {
      throw new WireValidationError(path, "out_of_range")
    }
    return value
  }
}

export function wireArr<T>(read: WireReader<T>, maxItems?: number): WireReader<T[]> {
  return (value, path) => {
    if (!Array.isArray(value)) {
      throw new WireValidationError(path, "expected_array")
    }
    if (maxItems !== undefined && value.length > maxItems) {
      throw new WireValidationError(path, "too_many_items")
    }
    const out: T[] = []
    for (let i = 0; i < value.length; i += 1) {
      out.push(read(value[i], `${path}[${i}]`))
    }
    return out
  }
}
