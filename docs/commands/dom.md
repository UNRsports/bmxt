# dom

<a id="dom-command"></a>

### `dom`

**Role:** **`dom` owns inventory** (capture element trees / paths, including optional lazy-load observe on the CLI). **`nav` owns operate** on a chosen path. Do not mix HUD exploration into `dom`.

- Bare `dom` + **Enter** prints the usage block and restores the prompt to **`dom `** so you can type `-list` (same continuation pattern as other first commands with manifest `subcommands`).
- **`dom -list`** + **Enter** (plain, default **`--normal --html`**) runs via **`RUN_CMD`** → **`dom_list`** effect → **`ListResult`** plain lines in the session log (full output + scroll; summary footer). **Scriptable https** only (declared required **`host_permissions`**; if site access was turned off under `chrome://extensions`, re-enable it).
- **`dom -list … | picker`** + **Enter** opens the DOM picker column (UI path). Bare **`dom -list … | picker`** may show the **`--normal` / `--with` / `--html` / `--react` option menu** before the column opens; see **[How columns open](picker-and-tabs.md#picker-ui)**.
- **`dom -list [--normal|--with] [--html|--react] [--tag] [--paths] [<pattern>]`** (plain; use **`<list> | picker`** for the column) resolves the **active tab of the last-focused normal browser window**, inject a read-only helper via `chrome.scripting`, and produce DOM rows. **`chrome://`**, the Chrome Web Store, `chrome-extension://`, etc. are rejected with error lines.
- **`--normal`** (default when omitted) — full DOM tree; **`↑`/`↓`** (or **`j`/`k`**) focus jumpable element rows; the target tab scrolls to the highlighted node (debounced). **`Alt+↑`/`↓`** preview page jump when **`--manual`** page-active is set.
- **`--with`** — **`↑`/`↓`** (or **`j`/`k`**) scroll the page; viewport-visible elements are shown in a flat list; **`Alt+↑`/`↓`** move element highlight inside the picker. **`→`** opens a feature menu (links, tags, etc.).
- **`--html`** (default flavor) vs **`--react`** only changes how nodes are labeled (same walk / same paths).
- Any tokens after the optional flavor flag are joined into a single **substring** filter on the printed lines (ASCII case fold); **not** a regular expression. ASCII `"…"` / `'…'` around the pattern are stripped once.
- **`--paths`** appends the dotted DOM path to each captured row. Local lists add paths only when `--paths` is present. Remote lists and MCP `dom_list` add paths by default when the peer advertises feature `dom_list_paths`. When the list is cut at 4,000 lines, the last line says so.
- **Shared peer oneshot** (extension prompt + CLI / MCP): **`dom -list --device <id> --tab <n> […]`**. Optional **`--scroll-scan`** observes **lazy-load**: peer scrolls by **`--scroll-step-vh`** (default **100**), re-captures after a short settle, stops when the capture fingerprint is unchanged **`--scroll-stable`** times in a row (default **2**), or hits **`--scroll-max`** (default **8**). Stdout includes a **`scroll-scan:`** meta line (`reason=stable_diff|max_steps|scroll_failed`). Infinite-scroll pages typically stop on **`max_steps`**. Then use reconstructed paths with **`nav -click|-move|-type`**.

