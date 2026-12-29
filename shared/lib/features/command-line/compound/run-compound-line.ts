import type { CommandDispatchDeps } from "../../bmxt-window/shell/command-dispatch/types.ts"
import {
  clearPrompt,
  recordCommandHistory
} from "../../bmxt-window/shell/command-dispatch/types.ts"
import { transferScopeForBusy, yieldToUiPaint } from "../../bmxt-window/shell/command-busy"
import { countTransferLines } from "../../file-transfer/file-transfer-core.ts"
import { setTransferBatch } from "../../file-transfer/transfer-scope.ts"
import { shouldCancelJob } from "../../job"
import { parseSearchListLine } from "../list-commands/list-line-match.ts"
import type { UiLocale } from "../../setting/locale.ts"
import { tShell } from "../../setting/i18n/ns/shell.ts"
import { parseTabChipProducerSegment } from "../pipe/producers/tab-chip-producer.ts"
import { parseCompoundSegments } from "./parse-compound-segments.ts"
import { parsePipeSegments } from "./parse-pipe-segments.ts"
import { appendCompoundLogBlock } from "./append-compound-log.ts"
import {
  formatParseErrorBlock,
  formatSegmentOutcomeBlock,
  formatSkippedSegmentBlock
} from "./format-compound-log.ts"
import {
  compoundShouldStop,
  EXIT_MISUSE,
  EXIT_SUCCESS,
  shouldRunAfterOperator
} from "./exit-status.ts"
import { segmentFailure } from "./classify-outcome.ts"
import { runSegment } from "./run-segment.ts"
import { runPipeChain } from "../pipe/run-pipe-chain.ts"
import type { CompoundRunResult, SegmentOutcome } from "./types.ts"
import type { CompoundLogBlock } from "./format-compound-log.ts"

/** EN: True when any compound/pipe stage is `search -list` (input must lock). */
function compoundInvolvesSearchList(segments: readonly string[]): boolean {
  for (const text of segments) {
    const pipeParsed = parsePipeSegments(text)
    const stages =
      pipeParsed.ok === true ? pipeParsed.segments : ([text] as readonly string[])
    for (const stage of stages) {
      if (parseSearchListLine(stage) !== null) {
        return true
      }
    }
  }
  return false
}

function stagesOf(text: string): readonly string[] {
  const pipeParsed = parsePipeSegments(text)
  return pipeParsed.ok === true ? pipeParsed.segments : [text]
}

function transferLineCount(text: string): number {
  const reply = countTransferLines(stagesOf(text))
  return reply.ok ? reply.value.count : 0
}

/** EN: Chip-only activate — show move message without `[{segment}]` echo. */
function formatChipOnlyActivateBlock(outcome: SegmentOutcome): CompoundLogBlock {
  return {
    stdout: [...outcome.stdout],
    stderr: [...outcome.stderr]
  }
}

function formatOutcomeBlock(
  text: string,
  outcome: SegmentOutcome,
  locale: UiLocale,
  pipeStageCount: number,
  compoundSegmentCount: number
): CompoundLogBlock {
  if (
    pipeStageCount === 1 &&
    parseTabChipProducerSegment(text) !== null
  ) {
    return formatChipOnlyActivateBlock(outcome)
  }
  // EN: Quiet success (pipe batch default) — prompt echo only; no `[{segment}]` / per-tab noise.
  if (outcome.ok && outcome.stdout.length === 0 && outcome.stderr.length === 0) {
    return { stdout: [], stderr: [] }
  }
  // EN: Single compound segment already echoed as `> line` — skip redundant `[{segment}]`
  // (e.g. picker `#t:… | tab -send …` would otherwise show the chip list twice).
  return formatSegmentOutcomeBlock(text, outcome, locale, compoundSegmentCount)
}

export async function runCompoundLine(
  fullLine: string,
  shellDeps: CommandDispatchDeps,
  locale: UiLocale
): Promise<CompoundRunResult> {
  let deps = shellDeps
  const parsed = parseCompoundSegments(fullLine)
  if (parsed.ok === false) {
    await appendCompoundLogBlock(deps, formatParseErrorBlock(fullLine, parsed.error, locale))
    return {
      inputLine: fullLine,
      segments: [],
      stoppedAt: null,
      exitStatus: EXIT_MISUSE
    }
  }

  deps.appendCommandToHistory(fullLine)
  clearPrompt(deps)
  recordCommandHistory(deps)
  deps.setSubCmdPicker(null)

  await deps.appendLogLines([`> ${fullLine}`], "stdout")

  const lockSearchInput = compoundInvolvesSearchList(parsed.segments)
  const transferCounts = parsed.segments.map(transferLineCount)
  const transferTotal = transferCounts.filter((count) => count > 0).length
  let busyToken = lockSearchInput
    ? deps.beginCommandBusy(tShell("shell.commandBusy.searching", locale))
    : null
  if (busyToken === null && transferTotal > 0) {
    busyToken = deps.beginCommandBusy(tShell("shell.commandBusy.working", locale))
  }
  const transferScope = transferScopeForBusy(busyToken)
  if (busyToken !== null) {
    deps = { ...shellDeps, transferScope }
    await yieldToUiPaint()
  }
  const cancelled = (): boolean =>
    shouldCancelJob(deps.jobRunner.getActive("search-list")) || transferScope?.cancelled === true
  let transferIndex = 0

  const results: CompoundRunResult["segments"] = []
  let stoppedAt: number | null = null
  let exitStatus = EXIT_SUCCESS
  let priorExitStatus = EXIT_SUCCESS

  const runSegments = async (): Promise<void> => {
    for (let index = 0; index < parsed.segments.length; index += 1) {
      if (cancelled()) {
        stoppedAt = index
        exitStatus = segmentFailure("cancelled", []).exitStatus
        break
      }
      const text = parsed.segments[index]!
      const operator = index === 0 ? null : parsed.operators[index - 1]!
      const shouldRun =
        operator === null ? true : shouldRunAfterOperator(operator, priorExitStatus)

      if (!shouldRun) {
        await appendCompoundLogBlock(deps, formatSkippedSegmentBlock(text, locale))
        results.push({
          index,
          text,
          outcome: segmentFailure("cancelled", []),
          skipped: true
        })
        continue
      }

      const pipeParsed = parsePipeSegments(text)
      if (pipeParsed.ok === false) {
        const outcome = segmentFailure("parse", [])
        await appendCompoundLogBlock(deps, formatParseErrorBlock(text, pipeParsed.error, locale))
        results.push({
          index,
          text,
          outcome,
          skipped: false
        })
        priorExitStatus = outcome.exitStatus
        exitStatus = outcome.exitStatus
        if (compoundShouldStop(outcome.exitStatus)) {
          stoppedAt = index
        }
        continue
      }

      if ((transferCounts[index] ?? 0) > 0) {
        transferIndex += 1
        setTransferBatch(transferScope, transferIndex, transferTotal)
      }
      const outcome =
        pipeParsed.segments.length > 1
          ? await runPipeChain(pipeParsed.segments, deps, locale)
          : await runSegment(text, deps, locale)
      if (cancelled()) {
        const cancelledOutcome = segmentFailure("cancelled", [])
        results.push({
          index,
          text,
          outcome: cancelledOutcome,
          skipped: false
        })
        priorExitStatus = cancelledOutcome.exitStatus
        exitStatus = cancelledOutcome.exitStatus
        stoppedAt = index
        break
      }
      await appendCompoundLogBlock(
        deps,
        formatOutcomeBlock(
          text,
          outcome,
          locale,
          pipeParsed.segments.length,
          parsed.segments.length
        )
      )
      results.push({ index, text, outcome, skipped: false })
      priorExitStatus = outcome.exitStatus
      exitStatus = outcome.exitStatus

      if (compoundShouldStop(outcome.exitStatus)) {
        stoppedAt = index
      }
    }
  }

  try {
    // EN: Parent `search-list` job — Ctrl+C cancels the whole compound/pipe search tree.
    // JA: 親 search-list ジョブ。Ctrl+C で compound/pipe の search ツリー全体を止める。
    if (lockSearchInput) {
      await deps.jobRunner.start(
        "search-list",
        async (job) => {
          if (shouldCancelJob(job)) {
            return
          }
          await runSegments()
        },
        { meta: { line: fullLine } }
      )
    } else {
      await runSegments()
    }
  } finally {
    if (busyToken !== null) {
      deps.endCommandBusy(busyToken)
    }
  }

  deps.focusPrompt()

  return {
    inputLine: fullLine,
    segments: results,
    stoppedAt,
    exitStatus
  }
}
