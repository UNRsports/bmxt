# New built-in command checklist

**EN** Prefer **reusing** closed vocabulary. Extend only when reuse is impossible.
**JA** 閉じた語彙の**再利用を優先**。どうしても足りないときだけ語彙を拡張する。

Catalogs / code:

| Layer | Source of truth |
|-------|-----------------|
| Registry / effects / UiAction kinds | `manifest/bmxt-codegen.json` → `pnpm run codegen` |
| Command semantics | `crates/bmxt-core/src/cmd/*.rs` (WASM) |
| List → rule map | `lib/features/command-line/inter-command/vocabulary.ts` |
| bmxtRule kinds | `manifest/bmxt-rule.json` |
| Plain `-list` | `list-output/` + `list-commands/` plugins |
| Pipe consumers | `lib/features/command-line/pipe/consumers/` |
| Host effect apply | `lib/features/dispatch/handlers/effects/` |
| UI apply | `lib/features/bmxt-window/shell/apply-ui-action.ts` |
| i18n | `lib/features/setting/i18n/namespaces/` (EN+JA) |

## Rust core first; pickers only build lines

**EN** Put the new behavior in the Rust core first (`crates/bmxt-core`: parse, validate, plan, selection decisions). The typed command is the source of truth. A picker that offers it only builds the command line (`build-picker-command-line.ts`) and submits it — no decisions or browser / sync calls in picker code, unless a GUI constraint makes it unavoidable (comment + `_context/todo.md`). Rule: `.cursor/rules/rust-core-first-picker-builds-lines.mdc`.
**JA** 新しい仕様はまず Rust コアへ。動作の正本はコマンド。picker は GUI 上やむを得ない事情が無い限り判断 · 処理を持たず、コマンド行を組み立てて送るだけ。

- [ ] Behavior reachable as a typed command (prompt · pipe · `bmxt exec` / MCP) with the same result
- [ ] Picker path (if any) only builds that line; no new decisions / API calls in picker code (or the GUI reason is commented and recorded in todo)

## Decision tree

```
Need Chrome side effect?
  └─ Existing HostEffect covers it? → reuse-effects (command-reuse-effects.example.rs)
  └─ No → extend-effect (manifest effects[] + handlers/effects/*.ts) THEN Rust run

UI-only (picker / mode / session UI)?
  └─ Existing UiAction covers it? → reuse-ui-action (command-reuse-ui-action.example.rs)
  └─ No → extend-ui-action (ir.rs + codegen + apply-ui-action.ts) THEN Rust run

Produces enumerable rows (-list)?
  └─ Existing ListRecordKind / bmxtRule kinds cover it? → reuse-list-kinds (list plugin only)
  └─ No → extend-list-and-rule (types + bmxt-rule.json + vocabulary map + adapter)

Consumes pipe stdin (|)?
  └─ Existing consumer + acceptsKinds cover it? → wire match only
  └─ No → extend-pipe-consumer (pipe-consumer.steps.md)
```

Helper: `preferredCommandAddPath()` in `inter-command/vocabulary.ts`.

## Minimal checklist (reuse path — TS hand-edit avoidable)

```
Task progress:
- [ ] Decision: reuse-effects | reuse-ui-action | reuse-list-kinds
- [ ] manifest/bmxt-codegen.json commands[] (+ subcommands)
- [ ] crates/bmxt-core/src/cmd/<module>.rs + cmd/mod.rs
- [ ] pnpm run codegen && pnpm run build:wasm
- [ ] i18n keys EN+JA (msgs / usage) if needed
- [ ] README + _context/map_command.csv
- [ ] verify:manifest → check:generated → cargo test -p bmxt-core → tsc → test → build
```

## Extend checklist (when reuse is impossible)

```
Task progress:
- [ ] extend-effect: effects[] + handlers/effects/<file>.ts
- [ ] extend-ui-action: crates/bmxt-core/src/ir.rs UiAction + apply-ui-action.ts + codegen
- [ ] extend-list-and-rule: ListRecordKind + vocabulary map + bmxt-rule.json + from-list-result
- [ ] extend-pipe-consumer: PipeConsumerEntry + acceptsKinds + registry
- [ ] Same verify chain as above
```

## BMXt POSIX Profile gates (todo §15 — required)

```
Task progress:
- [ ] Exit status uses EXIT_* constants only (0/1/2/127) — no magic numbers in new code
- [ ] Success / list output → stdout; usage / error / unknown → stderr
- [ ] Any picker / ask / zenity path is Interactive-only (CLI: InteractionMode)
- [ ] CLI host changes: command I/O via CommandIo (pnpm run check:cli-command-io)
- [ ] New pipe consumer (if any): registry + bmxtRule acceptsKinds; unknown → exit 2
```

Contract: `_context/cli-peer/CONTRACT.md` · skill `bmxt-add-command`.

## Scaffold

```bash
pnpm run new:command -- <module> <canonical_name> [aliases...]
```

Then replace the stub `run` using the matching example under this directory.
