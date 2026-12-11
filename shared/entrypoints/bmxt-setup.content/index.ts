/**
 * EN: Static content script for the door's `/setup` page (`bmxt setup`, todo §33, option A).
 *     Top frame only, ISOLATED world. Reads the claim token from the URL fragment, removes it from
 *     the address bar, hands it to the background over a named port, and reflects progress by
 *     toggling `data-*` attributes and writing the SAS with `textContent` (no HTML injection).
 *     "Open prompt" is forwarded only for trusted (user) clicks.
 * JA: door の `/setup` ページ用の静的コンテンツスクリプト（`bmxt setup`、todo §33、A 案）。
 *     トップフレームのみ・ISOLATED world。URL フラグメントの券を読み、アドレスバーから消し、名前付き
 *     ポートで background に渡す。進捗は `data-*` 属性の切り替えと SAS の `textContent` 書き込みのみで
 *     表す（HTML は挿入しない）。「プロンプトを開く」は信頼されたクリック（ユーザー操作）のみ転送する。
 */

import {
  CLI_SETUP_PORT_NAME,
  isDoorSetupPageUrl,
  parseSetupPageState,
  type SetupPageState
} from "../../lib/features/cli-setup/setup-page-protocol"

const CS_GUARD_KEY = "__BMXT_CLI_SETUP_CS__"

type GuardedGlobal = typeof globalThis & { [CS_GUARD_KEY]?: boolean }

function readFragmentToken(hash: string): string {
  if (!hash.startsWith("#")) {
    return ""
  }
  const params = new URLSearchParams(hash.slice(1))
  const token = params.get("c")
  return token ?? ""
}

function applyState(root: HTMLElement, state: SetupPageState): void {
  if (state.state === "sas") {
    const target = document.getElementById("bmxt-setup-sas-code")
    if (target !== null) {
      target.textContent = state.sas
    }
  }
  if (state.state === "error") {
    root.setAttribute("data-bmxt-setup-error", state.error)
  }
  root.setAttribute("data-bmxt-setup-state", state.state)
}

/**
 * EN: Firefox never matches content-script patterns that carry a port, so its build matches the
 *     host only; `isDoorSetupPageUrl` still rejects every origin except the door's port.
 * JA: Firefox はポート付きのコンテンツスクリプトのパターンにマッチしないため、Firefox ビルドは
 *     ホストのみで照合する。door 以外のポートは `isDoorSetupPageUrl` が引き続き弾く。
 */
const SETUP_PAGE_MATCHES = import.meta.env.FIREFOX
  ? ["http://127.0.0.1/setup*", "http://localhost/setup*"]
  : ["http://127.0.0.1:17653/setup*", "http://localhost:17653/setup*"]

export default defineContentScript({
  matches: SETUP_PAGE_MATCHES,
  allFrames: false,
  runAt: "document_idle",
  main() {
    const scope = globalThis as GuardedGlobal
    if (scope[CS_GUARD_KEY] === true) {
      return
    }
    scope[CS_GUARD_KEY] = true
    if (window.top !== window) {
      return
    }
    if (!isDoorSetupPageUrl(location.href)) {
      return
    }
    const root = document.documentElement
    root.setAttribute("data-bmxt-ext", "1")

    const token = readFragmentToken(location.hash)
    // EN: Drop the token from the address bar / history entry as early as possible.
    history.replaceState(null, "", location.pathname)

    let terminal = false
    const port = chrome.runtime.connect({ name: CLI_SETUP_PORT_NAME })
    port.onMessage.addListener((raw: unknown) => {
      const state = parseSetupPageState(raw)
      if (state === null) {
        return
      }
      if (state.state === "error" || state.state === "opened") {
        terminal = true
      }
      applyState(root, state)
    })
    port.onDisconnect.addListener(() => {
      if (!terminal) {
        applyState(root, { state: "error", error: "network" })
      }
    })

    const button = document.getElementById("bmxt-setup-open-prompt")
    if (button instanceof HTMLButtonElement) {
      button.addEventListener("click", (event) => {
        if (!event.isTrusted) {
          return
        }
        button.disabled = true
        port.postMessage({ type: "open_prompt" })
      })
    }

    if (token.length === 0) {
      terminal = true
      applyState(root, { state: "error", error: "invalid" })
      return
    }
    applyState(root, { state: "claiming" })
    port.postMessage({ type: "claim", claimToken: token })
  }
})
