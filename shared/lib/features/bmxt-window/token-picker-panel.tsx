/** EN: IME-style dropdown for command-line fixed tokens (any tier). */

import { useLayoutEffect, useRef } from "react"
import type { ImeTokenTier } from "../command-line/ime-token-picker"
import { imeTokenPickerHint } from "../command-line/ime-token-picker"
import { isPipeProducerFirstCommand } from "../command-line/pipe/pipe-producer-first.ts"
import { tImeToken } from "../setting/i18n/ns/ime-token"
import { useUiSettings } from "../setting/use-ui-settings"

const ITEM_ID_PREFIX = "bmxt-subcmd-item"

/** EN: Structured row for live candidates (e.g. `reload` tabs). */
export type TokenPickerCandidateRow = {
  title: string
  /** EN: Optional secondary line (omitted for nav reload tab rows). */
  detail?: string
  faviconSrc: string | null
}

export type TokenPickerModel = {
  tokenStart: number
  tokenEnd: number
  candidates: string[]
  /** EN: Optional flat display labels parallel to `candidates` (legacy / simple tokens). */
  candidateLabels?: string[]
  /** EN: Optional structured rows (title wraps; detail on its own line). */
  candidateRows?: TokenPickerCandidateRow[]
  /**
   * EN: Help texts from `help.section.*` (parallel to candidates). Pane shows the highlighted row only.
   * JA: help 節テキスト（候補と並列）。右ペインはハイライト行のみ表示（Mozc 風）。
   */
  candidateHelps?: (string | undefined)[]
  /**
   * EN: When false, hide the help pane (`setting` ime-candidate-help). Default: show when helps exist.
   */
  showCandidateHelp?: boolean
  hi: number
  tier: ImeTokenTier
  /** EN: Stage already has a pipe-producer first command (second/third tier). */
  pipeAvailable?: boolean
}

type Props = {
  model: TokenPickerModel
}

export function TokenPickerPanel({ model }: Props) {
  const { settings: uiSettings } = useUiSettings()
  const locale = uiSettings.locale
  const listRef = useRef<HTMLDivElement>(null)
  const hint = imeTokenPickerHint(model.tier, locale)
  const hi = Math.min(Math.max(0, model.hi), Math.max(0, model.candidates.length - 1))
  const pipeAvailable =
    model.tier === "first"
      ? isPipeProducerFirstCommand(model.candidates[hi] ?? "")
      : model.pipeAvailable === true
  const useRows =
    Array.isArray(model.candidateRows) &&
    model.candidateRows.length === model.candidates.length
  // EN: Empty candidate lists must not enable --with-help ([] === [] is true otherwise).
  const helpPaneEnabled =
    model.candidates.length > 0 &&
    model.showCandidateHelp !== false &&
    !useRows &&
    Array.isArray(model.candidateHelps) &&
    model.candidateHelps.length === model.candidates.length
  const highlightHelp =
    helpPaneEnabled && typeof model.candidateHelps?.[hi] === "string"
      ? model.candidateHelps[hi]
      : undefined
  const helpVisible = helpPaneEnabled && typeof highlightHelp === "string" && highlightHelp.length > 0

  useLayoutEffect(() => {
    const list = listRef.current
    if (!list || model.candidates.length === 0) {
      return
    }
    list.querySelector<HTMLElement>(`#${ITEM_ID_PREFIX}-${hi}`)?.scrollIntoView({ block: "nearest" })
  }, [hi, model.candidates.length])

  return (
    <div
      className={`bmxt-subcmd-picker${helpPaneEnabled ? " bmxt-subcmd-picker--with-help" : ""}`}
      role="listbox"
      aria-label={hint}>
      <div className="bmxt-subcmd-picker-hint">
        <span>{hint}</span>
        {pipeAvailable ? (
          <span className="bmxt-subcmd-picker-hint-pipe">
            {tImeToken("imeToken.hint.pipeAvailable", locale)}
          </span>
        ) : null}
      </div>
      <div className={helpPaneEnabled ? "bmxt-subcmd-picker-body" : undefined}>
        <div ref={listRef} className="bmxt-subcmd-picker-list">
          {model.candidates.map((c, i) => {
            const row = useRows ? model.candidateRows![i] : null
            return (
              <div
                key={`${c}-${i}`}
                id={`${ITEM_ID_PREFIX}-${i}`}
                role="option"
                aria-selected={i === model.hi}
                className={`bmxt-subcmd-picker-item${useRows ? " bmxt-subcmd-picker-item--row" : ""}${i === model.hi ? " bmxt-subcmd-picker-item--hi" : ""}`}>
                {row ? (
                  <>
                    {row.faviconSrc ? (
                      <img
                        className="bmxt-subcmd-picker-item-favicon"
                        src={row.faviconSrc}
                        alt=""
                        width={16}
                        height={16}
                        decoding="async"
                        draggable={false}
                        onError={(e) => {
                          e.currentTarget.style.visibility = "hidden"
                        }}
                      />
                    ) : (
                      <span className="bmxt-subcmd-picker-item-favicon-spacer" aria-hidden />
                    )}
                    <span className="bmxt-subcmd-picker-item-body">
                      <span className="bmxt-subcmd-picker-item-title">{row.title}</span>
                      {row.detail ? (
                        <span className="bmxt-subcmd-picker-item-detail">{row.detail}</span>
                      ) : null}
                    </span>
                  </>
                ) : (
                  (model.candidateLabels?.[i] ?? c)
                )}
              </div>
            )
          })}
        </div>
        {helpPaneEnabled ? (
          <div
            className="bmxt-subcmd-picker-help-pane"
            aria-hidden={!helpVisible}>
            {helpVisible ? highlightHelp : null}
          </div>
        ) : null}
      </div>
    </div>
  )
}
