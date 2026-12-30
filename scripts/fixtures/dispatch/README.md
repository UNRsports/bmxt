# Dispatch golden fixtures

Locale-independent `runDispatch` / WASM `run` contracts for Effect-producing lines.
Msgs/help lines are expanded by the TS host and are not golden here.

`effects.json` must name every effect that `run_line` emits. `pnpm run check:command-surface` fails if a manifest command, subcommand, or effect is missing from the test corpus. `search_bookmark`, `search_history`, `search_page`, `search_snapshot`, `bookmark_list`, and `tabs_list` are not emitted by `run_line`; those kinds are covered by `tests/unit/features/dispatch/effects.test.ts`, which checks a failure and a success for every host effect.

`effects.json` は `run_line` が出す効果をすべて含むこと。`pnpm run check:command-surface` は、マニフェストのコマンド、サブコマンド、効果がテストに無ければ失敗する。`search_bookmark` · `search_history` · `search_page` · `search_snapshot` · `bookmark_list` · `tabs_list` は `run_line` が出さないので、`tests/unit/features/dispatch/effects.test.ts` が各効果の失敗と成功を確かめる。

Budget (Phase 0 / §13): raw `bmxt_core_bg.wasm` ≤ **400 KiB**.
Baseline (pre-WASM): `public/background-services.js` ≈ 480 KiB.
