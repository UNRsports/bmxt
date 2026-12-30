import type { DomListCapture } from "../dom/dom-list-capture"
import type { SessionPatch } from "../bmxt-window/terminal-sessions/session-patches"
import type { UiLocale } from "../setting/locale"

/** `applyHostEffects` がホスト操作のために使うコールバック。 */

export type DispatchHostContext = {
  /** EN: Collect session mutations for the UI to apply (SW does not own session state). */
  enqueueSessionPatch: (patch: SessionPatch) => void
  clearLog: () => Promise<void>
  /** BMXt ウィンドウを閉じてセッションログをクリアする。 */
  exitPane: () => Promise<string[]>
  listWindows: () => Promise<string[]>
  focusInfo: () => Promise<string[]>
  resolveTabArg: (tabIdStr: string | undefined) => Promise<chrome.tabs.Tab | undefined>
  /**
   * EN: Optional override for `dom -list` target tab (tabs picker focus or active window).
   * JA: `dom -list` の対象タブ上書き（tabs ピッカーのフォーカス行またはアクティブタブ）。
   */
  resolveDomListTargetTabId?: () => Promise<number | undefined>
  /** EN: Receives structured DOM picker rows when `dom_list` runs (picker-direct path). */
  onDomListCapture?: (capture: DomListCapture) => void
  /** EN: When true, `search_page` reads full innerText ( `--unlimit` ). */
  searchPageUnlimit?: boolean
  /**
   * EN: Local UI snapshot search also reads this browser's CLI bridge copies via `storage_bridge`.
   *     Remote `search_query` answers stay on the internal store so a peer inventory is not mixed
   *     with CLI files (those are answered by the CLI itself).
   * JA: ローカル UI の snapshot 検索は、このブラウザの CLI bridge 写しも `storage_bridge` で読む。
   *     遠隔の `search_query` 応答は内部ストアのままにし、ピア在庫へ CLI ファイルを混ぜない
   *     （CLI ファイルは CLI 自身が答える）。
   */
  searchIncludeCliBridgeSnapshots?: boolean
  /** EN: Throttled progress while `search_page` scans open tabs. */
  onSearchPageProgress?: (message: string) => Promise<void>
  /**
   * EN: Structured page-scan progress for the prompt busy overall indicator.
   * JA: プロンプト上ビジーの全体進捗用（ページ走査の構造化進捗）。
   */
  onSearchPageProgressInfo?: (progress: import("../search/sources/page-progress").SearchPageProgress) => void | Promise<void>
  /** EN: Label prefix for progress lines (e.g. `search -list --page`). */
  searchPageProgressLabel?: string
  /**
   * EN: Parent-job cooperative cancel. All long-running search (and other) effects
   *     must honor this — options inherit the first-command job flag.
   * JA: 親ジョブの協調キャンセル。長時間 effect はすべてこれを見る（第一コマンドのフラグを継承）。
   */
  shouldCancel?: () => boolean
  /** EN: Origin of file transfers this command starts (todo §51). */
  transferScope?: import("../file-transfer/transfer-scope.ts").TransferScope
  /** `RUN_CMD` を出したペイン（split / exit のスコープ）。 */
  commandSessionId: string
  /** EN: UI display locale from settings picker / storage (defaults to Japanese). */
  uiLocale?: UiLocale
}
