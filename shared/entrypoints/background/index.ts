/** Service worker entry: window launch first; heavy services load on demand. */

import { markCapabilityReportPendingOnInstall } from "../../lib/features/capability/mark-pending-on-install"
import { registerCliSetupPort } from "../../lib/features/cli-setup/setup-port"
import { reinjectContentScriptsIntoOpenTabs } from "../../lib/features/page-scripting/ensure-content-script"
import { registerPromptLinkAccept } from "../../lib/features/prompt-link/prompt-link-background"
import { openWelcomePageOnUpdateIfNeeded } from "../../lib/features/welcome"
import { loadBackgroundServicesAsync } from "./load-background-services"
import { setupMessageBridge } from "./message-bridge"
import { setupWindowLaunch } from "./window-launch"
import { hydrateBmxtWindowIdFromStorage, openOrFocusBmxtWindowAsync } from "./window-state"

export default defineBackground(() => {
  setupWindowLaunch()
  setupMessageBridge()
  registerCliSetupPort(openOrFocusBmxtWindowAsync)
  registerPromptLinkAccept()

  void loadBackgroundServicesAsync().then((services) => {
    services.registerBackgroundServices()
  })

  chrome.runtime.onInstalled.addListener((details) => {
    void hydrateBmxtWindowIdFromStorage()
    void openWelcomePageOnUpdateIfNeeded(details)
    void markCapabilityReportPendingOnInstall(details)
    // EN: Install/update — inject CS into already-open http(s) tabs (no page reload).
    void reinjectContentScriptsIntoOpenTabs()
  })

  chrome.runtime.onStartup.addListener(() => {
    void hydrateBmxtWindowIdFromStorage()
  })
})
