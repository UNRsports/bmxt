/**
 * EN: Node type-stripping does not add extensions. Product modules import `./foo` without `.ts`.
 *     This hook resolves those specifiers to `foo.ts` or `foo/index.ts` when the file exists.
 * JA: Node の型除去は拡張子を補わない。製品コードは `./foo` を `.ts` なしで import する。
 *     このフックは、ファイルがあるとき `foo.ts` か `foo/index.ts` に解決する。
 */

import { existsSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"

export async function resolve(specifier, context, nextResolve) {
  if (specifier.endsWith(".json")) {
    const resolved = await nextResolve(specifier, context)
    return { ...resolved, importAttributes: { type: "json" } }
  }
  try {
    return await nextResolve(specifier, context)
  } catch (err) {
    if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
      throw err
    }
    if (specifier.endsWith(".ts") || specifier.endsWith(".js") || specifier.endsWith(".mjs") || specifier.endsWith(".json")) {
      throw err
    }
    const parent = context.parentURL
    if (parent === undefined) {
      throw err
    }
    const base = join(dirname(fileURLToPath(parent)), specifier)
    const candidates = [`${base}.ts`, join(base, "index.ts")]
    for (const candidate of candidates) {
      if (existsSync(candidate)) {
        return nextResolve(pathToFileURL(candidate).href, context)
      }
    }
    throw err
  }
}
