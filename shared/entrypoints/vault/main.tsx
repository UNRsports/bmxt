import "../../bmxt-ui.css"

/**
 * EN: Dedicated password panel page (todo §36). Separate from `bmxt.html` so the prompt window's
 *     global key handlers (prompt reclaim, pickers, nav typing) never see a password.
 * JA: 専用のパスワードパネル（todo §36）。`bmxt.html` と分け、プロンプト窓のグローバルなキー処理
 *     （プロンプトへのフォーカス回収 · ピッカー · nav の入力）にパスワードが渡らないようにする。
 */
import { createRoot } from "react-dom/client"
import { VaultPage } from "../../lib/features/security/ui/index.ts"
import { loadUiSettingsInternalCache } from "../../lib/features/setting/settings"
import { rememberInvitePeer } from "../../lib/features/sync/device/invite-peer.ts"
import { tSecurity } from "../../lib/features/setting/i18n/ns/security"

void (async () => {
  const rootEl = document.getElementById("root")
  if (rootEl === null) {
    return
  }
  const settings = await loadUiSettingsInternalCache()
  const locale = settings.locale
  document.documentElement.lang = locale
  document.title = tSecurity("security.vault.page.title", locale)
  createRoot(rootEl).render(<VaultPage locale={locale} onInviteJoined={rememberInvitePeer} />)
})()
