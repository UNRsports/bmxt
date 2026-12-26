import { clipUtf8WithEllipsis } from "../format/utf8-text.ts"
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type MutableRefObject
} from "react"
import {
  domListPickerHeadline,
  searchListPickerDestinationHeadline,
  searchListPickerDetailHeadline,
  searchListPickerHeadline,
  searchListPickerLoadingHeadline,
  searchListPickerSnapshotActionHeadline
} from "../setting/i18n/picker-headlines"
import { tSearch } from "../setting/i18n/ns/search"
import { useUiSettings } from "../setting/use-ui-settings"
import { pickerStopEvent } from "../side-picker/interaction/picker-key-event"
import type { PlainPickerKeyboardExtensions } from "../side-picker/interaction/plain-picker-keyboard-extensions"
import {
  searchEntryOffersOpenDestination,
  searchEntryOffersSnapshotActions,
  type PickerEntry
} from "../side-picker/model/picker-entry"
import { buildSnapshotOpenCommandLine } from "../picker/build-picker-command-line"
import {
  buildSearchSnapshotActionRows,
  type SearchSnapshotActionRow
} from "./search-snapshot-action"
import { searchPickerActiveMatchDetail } from "./search-picker-page-match"
import { resolveSearchArrowRightTarget } from "./search-arrow-right-target"
import { listSearchEntryDetailHits } from "./search-entry-detail-hits"
import { searchEntryHasOpenTab } from "./search-entry-open-tab"
import { clearSearchPickerPageHighlightsForEntry } from "./preview-search-picker-entry"
import { pageMatchesForDisplay } from "./search-picker-page-match"
import { refreshSearchEntryPageMatches } from "./refresh-entry-page-matches"
import {
  SearchListPickerBody,
  type SearchListPickerView
} from "./search-list-picker-body"
import type { SearchListPickerState } from "./search-list-picker-input"
import type { SearchPageActiveMode } from "./page-active-setting"
import {
  buildSearchOpenDestinationRows,
  type SearchOpenDestinationRow
} from "./search-open-destination"

type DestinationReturnView = "results" | "detail"

type Props = {
  state: SearchListPickerState
  /** EN: Batched progress lines while `phase === "loading"`. */
  loadingProgressLines?: readonly string[]
  onReturnToPrompt: () => void
  onExitToDetailBar?: () => void
  /** EN: Cancel background page scan while `phase === "loading"`. */
  onCancelInFlightScan?: () => void
  onOpenEntry: (
    entry: PickerEntry,
    matchIndex: number,
    destination?: SearchOpenDestinationRow
  ) => void
  submitConstructedLine: (line: string) => void
  keyboardActive?: boolean
  pickerInputRef?: MutableRefObject<HTMLTextAreaElement | null>
  sessionId?: string
  pageActiveMode?: SearchPageActiveMode
}

function isHorizontalNavKey(e: KeyboardEvent): boolean {
  return (
    !e.ctrlKey &&
    !e.metaKey &&
    !e.altKey &&
    (e.key === "ArrowLeft" ||
      e.code === "ArrowLeft" ||
      e.key === "ArrowRight" ||
      e.code === "ArrowRight")
  )
}

export function SearchListPickerOverlay({
  onReturnToPrompt,
  onExitToDetailBar,
  onCancelInFlightScan,
  loadingProgressLines = [],
  state,
  onOpenEntry,
  submitConstructedLine,
  keyboardActive = false,
  pickerInputRef,
  sessionId,
  pageActiveMode = "auto"
}: Props) {
  const { settings: uiSettings } = useUiSettings()
  const locale = uiSettings.locale
  const { phase, entries, emptyResultLines, peerNoticeLines, pattern = "" } = state
  const loading = phase === "loading"
  const progressLines = loading ? loadingProgressLines : state.progressLines
  const [pickerView, setPickerView] = useState<SearchListPickerView>("results")
  const [detailEntryIndex, setDetailEntryIndex] = useState(0)
  const [destinationEntryIndex, setDestinationEntryIndex] = useState(0)
  const [destinationReturnView, setDestinationReturnView] =
    useState<DestinationReturnView>("results")
  const [resultsHi, setResultsHi] = useState(0)
  const [matchHi, setMatchHi] = useState(0)
  /** EN: Detail may replace pageMatches after a live in-tab re-collect. */
  const [detailEntryOverride, setDetailEntryOverride] = useState<PickerEntry | undefined>(
    undefined
  )
  const [destinationEntry, setDestinationEntry] = useState<PickerEntry | undefined>(undefined)
  const [destinationMatchIndex, setDestinationMatchIndex] = useState(0)
  const [destinationRows, setDestinationRows] = useState<SearchOpenDestinationRow[]>([])
  const [snapshotActionEntryIndex, setSnapshotActionEntryIndex] = useState(0)
  const [snapshotActionEntry, setSnapshotActionEntry] = useState<PickerEntry | undefined>(undefined)
  const [snapshotActionRows, setSnapshotActionRows] = useState<SearchSnapshotActionRow[]>([])
  const subviewHiRef = useRef(0)
  const arrowRightBusyRef = useRef(false)
  const matchHiRef = useRef(matchHi)
  matchHiRef.current = matchHi
  const pickerViewRef = useRef(pickerView)
  pickerViewRef.current = pickerView
  const resultsHiRef = useRef(resultsHi)
  resultsHiRef.current = resultsHi
  const detailEntryIndexRef = useRef(detailEntryIndex)
  detailEntryIndexRef.current = detailEntryIndex
  const destinationReturnViewRef = useRef(destinationReturnView)
  destinationReturnViewRef.current = destinationReturnView
  const destinationEntryRef = useRef(destinationEntry)
  destinationEntryRef.current = destinationEntry
  const destinationMatchIndexRef = useRef(destinationMatchIndex)
  destinationMatchIndexRef.current = destinationMatchIndex
  const snapshotActionEntryIndexRef = useRef(snapshotActionEntryIndex)
  snapshotActionEntryIndexRef.current = snapshotActionEntryIndex
  const snapshotActionEntryRef = useRef(snapshotActionEntry)
  snapshotActionEntryRef.current = snapshotActionEntry
  const snapshotActionRowsRef = useRef(snapshotActionRows)
  snapshotActionRowsRef.current = snapshotActionRows
  const entriesRef = useRef(entries)
  entriesRef.current = entries
  const patternRef = useRef(pattern)
  patternRef.current = pattern

  useLayoutEffect(() => {
    setPickerView("results")
    setDetailEntryIndex(0)
    setDestinationEntryIndex(0)
    setDestinationReturnView("results")
    setResultsHi(0)
    setMatchHi(0)
    setDestinationEntry(undefined)
    setDestinationRows([])
    setSnapshotActionEntryIndex(0)
    setSnapshotActionEntry(undefined)
    setSnapshotActionRows([])
  }, [entries, phase])

  const onHiChange = useCallback((nextHi: number) => {
    setResultsHi(nextHi)
    setMatchHi(0)
  }, [])

  const detailEntryBase = pickerView === "detail" ? entries[detailEntryIndex] : undefined
  const detailEntry =
    detailEntryOverride && detailEntryBase && detailEntryOverride.id === detailEntryBase.id
      ? detailEntryOverride
      : detailEntryBase
  const detailHits = useMemo(() => {
    if (!detailEntry) {
      return []
    }
    return listSearchEntryDetailHits(detailEntry, pattern)
  }, [detailEntry, pattern])

  useEffect(() => {
    if (pickerView !== "detail" || !detailEntryBase) {
      setDetailEntryOverride(undefined)
      return
    }
    let cancelled = false
    const base = detailEntryBase
    setDetailEntryOverride(undefined)
    void refreshSearchEntryPageMatches(base, pattern).then((next) => {
      if (cancelled || next === base) {
        return
      }
      setDetailEntryOverride(next)
    })
    return () => {
      cancelled = true
      void clearSearchPickerPageHighlightsForEntry(base)
    }
  }, [detailEntryBase, pickerView, pattern])

  const resultsListKey = useMemo(() => {
    if (entries.length === 0) {
      return `empty-${phase}`
    }
    const first = entries[0]?.id ?? ""
    const last = entries[entries.length - 1]?.id ?? ""
    return `${phase}:${entries.length}:${first}:${last}`
  }, [entries, phase])

  const statusLines = useMemo((): string[] => {
    if (loading) {
      return progressLines.length > 0 ? [...progressLines] : [tSearch("search.picker.starting", locale)]
    }
    if (entries.length > 0) {
      return []
    }
    if (emptyResultLines && emptyResultLines.length > 0) {
      return emptyResultLines
    }
    return [tSearch("search.picker.noMatches", locale)]
  }, [loading, progressLines, entries.length, emptyResultLines, locale])

  const resultNoticeLines = useMemo((): string[] => {
    if (loading || entries.length === 0) {
      return []
    }
    if (!emptyResultLines || emptyResultLines.length === 0) {
      return []
    }
    return emptyResultLines
  }, [emptyResultLines, entries.length, loading])

  const enterDestinationForEntry = useCallback(
    async (
      entry: PickerEntry,
      matchIndex: number,
      resultsIndex: number,
      returnView: DestinationReturnView
    ) => {
      if (returnView === "detail") {
        void clearSearchPickerPageHighlightsForEntry(entry)
      }
      const rows = await buildSearchOpenDestinationRows(locale)
      setDestinationEntryIndex(resultsIndex)
      setDestinationReturnView(returnView)
      setDestinationEntry(entry)
      setDestinationMatchIndex(matchIndex)
      setDestinationRows(rows)
      setPickerView("destination")
    },
    [locale]
  )

  const handleArrowRight = useCallback(
    async (fromDetailView: boolean) => {
      if (arrowRightBusyRef.current) {
        return
      }
      arrowRightBusyRef.current = true
      try {
        const resultsIndex = fromDetailView
          ? detailEntryIndexRef.current
          : resultsHiRef.current
        const entry = entriesRef.current[resultsIndex]
        if (!entry) {
          return
        }

        const needle = patternRef.current
        const tabOpen = await searchEntryHasOpenTab(entry)
        const hits = listSearchEntryDetailHits(entry, needle)
        const target = resolveSearchArrowRightTarget({
          tabOpen,
          offersDestination: searchEntryOffersOpenDestination(entry),
          offersSnapshotActions: searchEntryOffersSnapshotActions(entry),
          hasDetailHits: hits.length > 0,
          fromDetailView
        })

        // EN: GUI constraint — → on a snapshot row opens the action chooser; Enter submits the typed snapshot line.
        // JA: GUI 上の縛り。snapshot 行の → は動作選択。Enter で型付き snapshot 行を送る。
        if (target === "snapshot-action") {
          setSnapshotActionEntryIndex(resultsIndex)
          setSnapshotActionEntry(entry)
          setSnapshotActionRows(buildSearchSnapshotActionRows(locale))
          setPickerView("snapshot-action")
          return
        }

        if (target === "destination") {
          const hit = hits[subviewHiRef.current]
          const matchIndex = fromDetailView
            ? (hit?.pageMatchIndex ?? matchHiRef.current)
            : matchHiRef.current
          await enterDestinationForEntry(
            entry,
            matchIndex,
            resultsIndex,
            fromDetailView ? "detail" : "results"
          )
          return
        }

        if (target === "detail") {
          setDetailEntryOverride(undefined)
          setDetailEntryIndex(resultsIndex)
          setPickerView("detail")
          return
        }
      } finally {
        arrowRightBusyRef.current = false
      }
    },
    [enterDestinationForEntry, locale]
  )

  const headline = useMemo(() => {
    if (loading) {
      return searchListPickerLoadingHeadline(locale)
    }
    if (pickerView === "destination" && destinationEntry) {
      const title = destinationEntry.title.trim() || destinationEntry.url
      const clipped = clipUtf8WithEllipsis(title, 216)
      return `${searchListPickerDestinationHeadline(locale)} · ${clipped}`
    }
    if (pickerView === "snapshot-action" && snapshotActionEntry) {
      const title = snapshotActionEntry.title.trim() || snapshotActionEntry.url
      const clipped = clipUtf8WithEllipsis(title, 216)
      return `${searchListPickerSnapshotActionHeadline(locale)} · ${clipped}`
    }
    if (pickerView === "detail" && detailEntry) {
      const title = detailEntry.title.trim() || detailEntry.url
      const clipped = clipUtf8WithEllipsis(title, 216)
      return `${searchListPickerDetailHeadline(locale)} · ${clipped}`
    }
    const entry = entries[resultsHi]
    const detail =
      entry && pattern.trim() !== ""
        ? searchPickerActiveMatchDetail(entry, matchHi)
        : ""
    if (!detail) {
      return searchListPickerHeadline(locale)
    }
    const clipped = clipUtf8WithEllipsis(detail, 264)
    return `${searchListPickerHeadline(locale)} · ${clipped}`
  }, [
    loading,
    entries,
    resultsHi,
    matchHi,
    pickerView,
    detailEntry,
    destinationEntry,
    snapshotActionEntry,
    locale,
    pattern
  ])

  const onConfirmLineIndex = useCallback(
    (index: number) => {
      if (loading) {
        return
      }
      const entry = entries[index]
      if (entry) {
        onOpenEntry(entry, matchHiRef.current)
      }
    },
    [loading, entries, onOpenEntry]
  )

  const onConfirmDetailHit = useCallback(
    (index: number) => {
      if (loading || !detailEntry) {
        return
      }
      const hit = detailHits[index]
      if (!hit) {
        return
      }
      const matchIndex = hit.pageMatchIndex ?? 0
      onOpenEntry(detailEntry, matchIndex)
    },
    [detailEntry, detailHits, loading, onOpenEntry]
  )

  const onConfirmDestination = useCallback(
    (index: number) => {
      const entry = destinationEntryRef.current
      const dest = destinationRows[index]
      if (!entry || !dest) {
        return
      }
      onOpenEntry(entry, destinationMatchIndexRef.current, dest)
      setPickerView("results")
      setDestinationReturnView("results")
      setDestinationEntry(undefined)
      setDestinationRows([])
    },
    [destinationRows, onOpenEntry]
  )

  const onConfirmSnapshotAction = useCallback(
    (index: number) => {
      const entry = snapshotActionEntryRef.current
      const row = snapshotActionRowsRef.current[index]
      if (!entry || !row) {
        return
      }
      const line = buildSnapshotOpenCommandLine(entry, row.mode)
      if (line === null) {
        return
      }
      submitConstructedLine(line)
      setPickerView("results")
      setSnapshotActionEntry(undefined)
      setSnapshotActionRows([])
    },
    [submitConstructedLine]
  )

  const exitDetailView = useCallback(() => {
    const entry = entries[detailEntryIndex]
    if (entry) {
      void clearSearchPickerPageHighlightsForEntry(entry)
    }
    setResultsHi(detailEntryIndex)
    setPickerView("results")
  }, [detailEntryIndex, entries])

  const exitDestinationView = useCallback(() => {
    setResultsHi(destinationEntryIndex)
    if (destinationReturnViewRef.current === "detail") {
      setPickerView("detail")
    } else {
      setPickerView("results")
    }
    setDestinationReturnView("results")
    setDestinationEntry(undefined)
    setDestinationRows([])
  }, [destinationEntryIndex])

  const exitSnapshotActionView = useCallback(() => {
    setResultsHi(snapshotActionEntryIndex)
    setPickerView("results")
    setSnapshotActionEntry(undefined)
    setSnapshotActionRows([])
  }, [snapshotActionEntryIndex])

  const extensions = useMemo((): PlainPickerKeyboardExtensions => {
    return {
      onEsc: () => {
        if (pickerViewRef.current === "destination") {
          exitDestinationView()
          return true
        }
        if (pickerViewRef.current === "snapshot-action") {
          exitSnapshotActionView()
          return true
        }
        if (pickerViewRef.current === "detail") {
          exitDetailView()
          return true
        }
        return false
      },
      onCaptureBefore: (e: KeyboardEvent) => {
        if (loading) {
          if (
            e.ctrlKey &&
            !e.metaKey &&
            !e.altKey &&
            (e.key === "c" || e.key === "C") &&
            onCancelInFlightScan
          ) {
            onCancelInFlightScan()
            pickerStopEvent(e)
            return true
          }
          if (
            (e.key === "ArrowLeft" || e.code === "ArrowLeft") &&
            pickerViewRef.current === "results" &&
            onExitToDetailBar
          ) {
            onExitToDetailBar()
            pickerStopEvent(e)
            return true
          }
          return false
        }

        if (!isHorizontalNavKey(e)) {
          if (
            pickerViewRef.current === "detail" ||
            pickerViewRef.current === "destination" ||
            pickerViewRef.current === "snapshot-action"
          ) {
            return false
          }
          if (patternRef.current.trim() === "") {
            return false
          }
          const entry = entries[resultsHiRef.current]
          const n = pageMatchesForDisplay(entry?.pageMatches).length
          if (n <= 1) {
            return false
          }
          const key = e.key
          if (key === "n" && !e.shiftKey) {
            setMatchHi((m) => (m + 1) % n)
            pickerStopEvent(e)
            return true
          }
          if (key === "N" || (key === "n" && e.shiftKey)) {
            setMatchHi((m) => (m - 1 + n) % n)
            pickerStopEvent(e)
            return true
          }
          return false
        }

        if (e.key === "ArrowRight" || e.code === "ArrowRight") {
          if (pickerViewRef.current === "results") {
            pickerStopEvent(e)
            void handleArrowRight(false)
            return true
          }
          if (pickerViewRef.current === "detail") {
            pickerStopEvent(e)
            void handleArrowRight(true)
            return true
          }
          return false
        }

        if (e.key === "ArrowLeft" || e.code === "ArrowLeft") {
          if (pickerViewRef.current === "destination") {
            exitDestinationView()
            pickerStopEvent(e)
            return true
          }
          if (pickerViewRef.current === "snapshot-action") {
            exitSnapshotActionView()
            pickerStopEvent(e)
            return true
          }
          if (pickerViewRef.current === "detail") {
            exitDetailView()
            pickerStopEvent(e)
            return true
          }
          if (onExitToDetailBar) {
            onExitToDetailBar()
            pickerStopEvent(e)
            return true
          }
          return false
        }

        return false
      }
    }
  }, [
    entries,
    exitDestinationView,
    exitSnapshotActionView,
    exitDetailView,
    handleArrowRight,
    loading,
    onCancelInFlightScan,
    onExitToDetailBar
  ])

  return (
    <SearchListPickerBody
      key={resultsListKey}
      headline={headline}
      entries={entries}
      pattern={pattern}
      statusLines={statusLines}
      statusOnly={loading || entries.length === 0}
      bannerLines={resultNoticeLines}
      peerFooterLines={peerNoticeLines ?? []}
      matchHi={matchHi}
      pickerView={pickerView}
      detailHits={detailHits}
      detailEntry={detailEntry}
      resultsFocusHi={resultsHi}
      destinationRows={destinationRows}
      destinationFromDetail={destinationReturnView === "detail"}
      onReturnToPrompt={onReturnToPrompt}
      onConfirmLineIndex={onConfirmLineIndex}
      onConfirmDetailHit={onConfirmDetailHit}
      snapshotActionRows={snapshotActionRows}
      onConfirmDestination={onConfirmDestination}
      onConfirmSnapshotAction={onConfirmSnapshotAction}
      enableCommandMode={!loading && entries.length > 0}
      keyboardActive={keyboardActive}
      pickerInputRef={pickerInputRef}
      sessionId={sessionId}
      extensions={extensions}
      onHiChange={onHiChange}
      subviewHiRef={subviewHiRef}
      pageActiveMode={pageActiveMode}
    />
  )
}
