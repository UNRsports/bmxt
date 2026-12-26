# aboutbmxt

<a id="aboutbmxt"></a>

### `aboutbmxt`

**`aboutbmxt`** opens the welcome page; **`aboutbmxt -system`** re-runs the browser API capability check (same terminal report as after install/update).

| Input | Effect |
|-------|--------|
| **`aboutbmxt`** | Opens **`https://unrsports.github.io/bmxt/welcome.html`** via **`open_welcome_page`** (Service Worker → **`openWelcomePageTab`** / **`chrome.tabs.create`**). Query parameters **`lang`** (UI locale from settings) and **`v`** (installed manifest version) are appended. The terminal logs a short confirmation line. |
| **`aboutbmxt -system`** | Probes usable browser APIs (tabs / windows / tabGroups / bookmarks / history / scripting+host / WebRTC / FSA / Translator) and prints OK/NG lines in the terminal. On Firefox, the same Enter action first asks for missing https / door host access with `permissions.request`, then the report shows the result. If no prompt appears, or the host row stays NG, click the BMXt toolbar button or press Alt+Shift+C, accept access, and run this check again. A temporary add-on cannot change this in about:addons. After **install/update**, the same report is queued and shown once when the BMXt prompt next opens. |

**Page content** is served from the repo’s **`site/`** tree (GitHub Pages). Edit **`site/welcome-content.json`** only (version history, optional **`heroImage`** / **`heroImageMaxWidth`** / **`additionalImages`** per entry; images under **`site/welcome/`**). The extension does not bundle this file—it opens the hosted **`welcome.html`** URL.

**Related behavior (not this command):** on extension **install** or **update**, **`openWelcomePageOnUpdateIfNeeded`** opens the same URL **once per version** in a **normal tab** (tracked by **`LAST_SEEN_WELCOME_VERSION_KEY`**). For manual preview: **`https://unrsports.github.io/bmxt/welcome.html?lang=ja&v=0.96.3`** — see **[Version upgrade banner & release notes](../development.md#version-upgrade-banner)**.

**Implementation:** Rust **`cmd/aboutbmxt.rs`**, effects **`open-welcome-page.ts`** / **`probe-capabilities.ts`**, capability probe **`lib/features/capability/`**, URL builder **`lib/features/welcome/welcome-external-url.ts`**, tab opener **`lib/features/welcome/open-welcome-page-tab.ts`**.

