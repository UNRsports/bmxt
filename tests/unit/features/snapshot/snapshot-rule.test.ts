import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { ensureBmxtCoreForTests } from "../../../../shared/lib/features/bmxt-core/test-ensure-wasm.ts"
import { wasmRun } from "../../../../shared/lib/features/bmxt-core/wasm-host.ts"
import { buildSnapshotRuleSetCommandLine } from "../../../../shared/lib/features/picker/build-picker-command-line.ts"
import { snapshotRuleCompletionZone } from "../../../../shared/lib/features/snapshot/snapshot-rule-completion.ts"
import { isSnapshotRulePickerResult } from "../../../../shared/lib/features/snapshot/snapshot-rule-picker-message.ts"
import { isGeneratedCssName } from "../../../../shared/lib/features/snapshot/snapshot-rule-selector.ts"
import type { SnapshotRule } from "../../../../shared/lib/features/snapshot/snapshot-rule-types.ts"
import { buildSnapshotWatchFileName } from "../../../../shared/lib/features/snapshot/snapshot-watch-filename.ts"
import {
  buildSnapshotWatchMarkdown,
  resumableSnapshotWatchBody
} from "../../../../shared/lib/features/snapshot/snapshot-watch-markdown.ts"
import {
  SNAPSHOT_WATCH_CHANNEL,
  isSnapshotWatchArmMessage
} from "../../../../shared/lib/features/snapshot/snapshot-watch-message.ts"
import {
  isSnapshotWatchEntryActive,
  parseSnapshotWatchStore
} from "../../../../shared/lib/features/snapshot/snapshot-watch-store.ts"
import {
  applySnapshotWatchTitleMark,
  stripSnapshotWatchTitleMark
} from "../../../../shared/lib/features/snapshot/snapshot-watch-title-mark.ts"

const URL_A = "https://example.com/app/1"
const STAMP = { id: "example-com-1a2b3c4d", hash: "0123abcd" }

describe("snapshot rules", () => {
  it("round-trips the picker command line through Rust", () => {
    ensureBmxtCoreForTests()
    const include = ['main > [role="log"]', "#a\\:b", "[title='x']"]
    const exclude = [".toolbar"]
    const line = buildSnapshotRuleSetCommandLine({ scope: "exact", url: URL_A, include, exclude })
    const bundle = JSON.parse(wasmRun(line, "en")) as { effects: Array<{ op: string; rule_json: string }> }
    assert.equal(bundle.effects[0]?.op, "rule_set")
    const rule = JSON.parse(bundle.effects[0]!.rule_json) as SnapshotRule
    assert.equal(rule.url, URL_A)
    assert.deepEqual(rule.include, include)
    assert.deepEqual(rule.exclude, exclude)
  })

  it("resumes only a file made with the same rule", () => {
    const markdown = buildSnapshotWatchMarkdown({
      title: "Chat",
      url: URL_A,
      savedAt: "2026-12-28T00:00:00.000Z",
      bodyText: "one",
      capture: "rule",
      rule: STAMP
    })
    assert.equal(resumableSnapshotWatchBody(markdown, URL_A, "rule", STAMP), "one")
    assert.equal(resumableSnapshotWatchBody(markdown, URL_A, "rule", { ...STAMP, hash: "ffffffff" }), null)
    assert.equal(resumableSnapshotWatchBody(markdown, URL_A, "rule", { ...STAMP, id: "other" }), null)
    assert.equal(resumableSnapshotWatchBody(markdown, URL_A, "rule"), null)
  })

  it("keeps the rule on a watch entry and pauses one without it", () => {
    const entry = {
      url: URL_A,
      fileName: buildSnapshotWatchFileName(URL_A, "rule"),
      title: "Chat",
      capture: "rule",
      bodyText: "",
      lastFullText: "",
      lastFingerprint: "",
      updatedAt: "2026-12-28T00:00:00.000Z",
      capped: false
    }
    const [kept] = parseSnapshotWatchStore({
      version: 1,
      entries: [{ ...entry, rule: STAMP, ruleMissing: true }]
    }).entries
    assert.deepEqual(kept?.rule, STAMP)
    assert.equal(kept?.ruleMissing, true)
    assert.equal(isSnapshotWatchEntryActive(kept!), true)
    const [bare] = parseSnapshotWatchStore({ version: 1, entries: [entry] }).entries
    assert.equal(isSnapshotWatchEntryActive(bare!), false)
  })

  it("requires a hash with a rule on the arm message", () => {
    const base = { channel: SNAPSHOT_WATCH_CHANNEL, op: "arm", url: URL_A }
    const rule = { include: ["main"], exclude: [] }
    assert.equal(isSnapshotWatchArmMessage(base), true)
    assert.equal(isSnapshotWatchArmMessage({ ...base, rule, ruleHash: STAMP.hash }), true)
    assert.equal(isSnapshotWatchArmMessage({ ...base, rule }), false)
    assert.equal(isSnapshotWatchArmMessage({ ...base, rule: { include: [], exclude: [] }, ruleHash: "ab" }), false)
  })

  it("strips the no-match title mark", () => {
    const marked = applySnapshotWatchTitleMark("Chat", true)
    assert.notEqual(marked, applySnapshotWatchTitleMark("Chat"))
    assert.equal(stripSnapshotWatchTitleMark(marked), "Chat")
  })

  it("finds the rule completion slots", () => {
    const zone = (line: string) => snapshotRuleCompletionZone(line, line.length)
    assert.equal(zone("snapshot -watch --rule ")?.kind, "matching")
    assert.equal(zone("snapshot -save 12 --rule ex")?.tabId, "12")
    assert.equal(zone("snapshot -save 12 --rule ex")?.prefix, "ex")
    assert.equal(zone("snapshot -save 12 ")?.kind, "flag")
    assert.equal(zone("snapshot -rule-delete --id ")?.kind, "all")
    assert.equal(zone("snapshot -watch "), null)
    assert.equal(zone("snapshot -watch --rule abc "), null)
  })

  it("validates picker results", () => {
    assert.equal(isSnapshotRulePickerResult({ op: "cancel" }), true)
    assert.equal(isSnapshotRulePickerResult({ op: "save", scope: "path", include: ["main"], exclude: [] }), true)
    assert.equal(isSnapshotRulePickerResult({ op: "save", scope: "all", include: ["main"], exclude: [] }), false)
    assert.equal(isSnapshotRulePickerResult({ op: "save", scope: "path", include: [], exclude: [] }), false)
  })

  it("avoids generated class names", () => {
    assert.equal(isGeneratedCssName("chat-log"), false)
    assert.equal(isGeneratedCssName("main"), false)
    assert.equal(isGeneratedCssName("css-1x2y3z"), true)
    assert.equal(isGeneratedCssName("item-12345"), true)
    assert.equal(isGeneratedCssName("Button_a1b2c"), true)
  })
})
