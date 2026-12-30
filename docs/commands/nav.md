# nav

<a id="nav-mode"></a>

### Nav mode (`nav -enter` / path ops)

BMXt splits **Interactive HUD** from **discrete path ops**:

| Surface | What it is | Who uses it |
|---------|------------|-------------|
| **`nav -enter`** | Page **pseudo-cursor HUD** (spatial snap / free-move / Enter click) | Human in the extension or CLI Interactive key loop |
| **`nav -click\|-move\|-type --tab … --path … [--device …]`** | Oneshot path → element → action (live coords stay in-page; **no HUD**) | Extension prompt, CLI `exec`, **MCP** |
| **`nav -scroll --tab … --up\|--down [--selector …] [--device …]`** | Oneshot scroll of a page region (no HUD, no approval hold) | Extension prompt, CLI `exec`, **MCP** |

**Inventory first:** acquire paths with **`dom -list --paths`** (remote lists include paths by default; optionally **`--scroll-scan`** for lazy-load), then operate with discrete **`nav`**. Coordinates are never command tokens.

#### Interactive HUD (`nav -enter`)

**Nav mode** drives a **virtual pointer overlay** on the **active tab of the last-focused normal browser window** (same target resolution as **`dom -list`**). It is **not** a side picker column; state lives in the BMXt window UI and a **tmux-style status strip** under the prompt shows **`nav`**, **ON/OFF**, and the **target tab title**.

**Commands (HUD)**

| Input | Effect |
|-------|--------|
| Bare `nav` + **Enter** | Prints usage and restores the prompt to **`nav `** (continuation). |
| **`nav -enter`** | **Arms** nav in this session pane. Uses the extension’s declared https **`host_permissions`** (same family as `dom -list`). The page overlay is **not** shown yet. **Interactive only** — NonInteractive / MCP refuse the key loop. |
| **`nav -enter --device <id> --tab <tabId>`** | **Remote nav** (extension): arms the same HUD against a **Family peer's tab** over [BMXT-WIRE/2](../spec/bmxt-wire.md#6-remote-nav-first-l5-consumer). Typing stays in this prompt (with `translate -on`, Chrome's Translator rewrites it here) and only the committed text is sent to the peer. If the peer drops mid-commit, typing mode stays open; commit again after reconnecting and the same text is re-sent without being applied twice. Overlay menu / text selection are not available remotely. The peer can refuse with `sync -remote-nav --off`. The candidate menu walks the arguments: after `nav -enter` it offers `--device` / `--tab`, then the connected peers that accept remote nav, then that peer's https tabs (title + URL). Tab ids are only unique within one browser session, so the success log shows the peer tab's title and URL, and warns when the URL (fragment ignored) differs from the last `nav -enter` on the same device + tab — e.g. a history recall after the peer browser restarted. The title is a visual hint only and is not compared. A closed / unknown tab id is reported as not found. |
| **`nav -exit`** | **Disarms** nav (clears per-tab position memory and removes overlays). Fails with an error if the overlay is still **ON** — press **Alt** to turn it **OFF** first. |

#### Discrete path ops (MCP / oneshot)

| Input | Effect |
|-------|--------|
| **`nav -click --tab <id> --path <dotted> [--device <id>]`** | Resolve path → scroll into view → click |
| **`nav -move --tab <id> --path <dotted> [--device <id>]`** | Resolve path → scroll into view (no click) |
| **`nav -type --tab <id> --path <dotted> --text <…> [--device <id>]`** | Resolve path → type into editable |
| **`nav -scroll --tab <id> --up\|--down [--selector <selector>] [--step <vh>] [--device <id>]`** | Move a scroll region. With `--selector`, scroll that element or its nearest scrollable ancestor. Without it, scroll the primary region (largest inner overflow scroller, otherwise the document). Default `--step` is **100** vh (1–200). Prints position, max, whether the edge was reached, and the target. Peer ops use `nav_control` **`scroll`** (feature `nav_scroll`) and are not held for approval (`policyPassive`). The CLI requires `--device <id>`. |

Peer path ops use `nav_control` **`click_path` / `move_path` / `type_path`** (no overlay). Prefer **`bmxt_run`** on MCP when assembling long lines.

**After `nav -enter` — Alt toggles overlay ON/OFF**

- Requires the **BMXt window** to be active and focus on this pane’s **terminal** or **detail bar** strip. **Ctrl+← / Ctrl+→** to a **tabs / search / dom** picker column **suspends** nav keys until you return.
- Each **Alt** press toggles overlay **ON** or **OFF** (from the **nav detail bar**, or from the prompt while armed).
- **ON:** injects or updates the overlay on the target tab. The cursor appears at the **viewport center** on each **ON** (not at the OS mouse position). **Keyboard focus stays on the nav detail bar** while the overlay is **ON** (so further detail-bar operations can be added later). **↑ / ↓ / ← / →** jump between interactive elements (spatial snap). **Shift+↑ / ↓ / ← / →** free-move the pointer by **12px** per step (`NAV_ARROW_STEP_PX` in `lib/features/nav/nav-config.ts`). Releasing **Shift** after a free-move **re-scans** targets at the current pointer (no rollback to the previous snap). **Enter** activates the target under the cursor, or enters **typing mode** when the target is editable (see below).
- **OFF:** removes the overlay from the current tab; nav stays **armed** until **`nav -exit`**. Focus remains on the **nav detail bar**.

**Overlay keys (ON, nav detail bar focused)**

| Key | Effect |
|-----|--------|
| **↑ / ↓ / ← / →** | Jump to the next interactive target in that direction (spatial snap; viewport auto-scrolls as needed) |
| **Shift+↑ / ↓ / ← / →** | Free-move the pointer by **12px** (no per-step target recollect); on **Shift** release, re-scan and highlight the nearest target at the pointer |
| **/** | Start **incremental attribute jump** (type fragments of link text / `alt` / URL path / accessible name; see below) |
| **Enter** | Activate the resolved target under the cursor (`click()` once for links/buttons; **typing mode** for editables) |
| **Ctrl** (tap) | Open the on-page **context menu** at the cursor |
| **Alt** (tap) | Toggle overlay **OFF** (ignored while **typing mode** is active) |

While **ON**, **←** does **not** leave the detail bar for the prompt (arrows belong to the page cursor). **Tab** / vertical bar cycling is also suspended. **Typing mode** temporarily moves focus to the prompt for IME input; leaving typing restores the nav detail bar.

**Target identity (explore → reuse)**

- While the overlay is **ON**, the cursor shows a short HUD label such as **`link:/docs`** or **`button-like:Save`**, and the status strip repeats the same **`kind:key`**.
- Classification is heuristic (`link` / `button-like` / `editable` / `media` / `maybe-interactive` / `inert`) from the real target (ancestor `<a>` / button when you land on an inner span).
- After a **successful** activate, BMXt **learns** the identity key for that **page origin** (`chrome.storage.local` key **`bmxt_nav_learned_targets_v1`**) so later **`/`** jumps can prefer familiar targets. Stale keys (zero matches or failed activate) are dropped.

**Incremental jump (`/`)**

| Key | Effect |
|-----|--------|
| **/** | Enter jump mode (overlay stays **ON**; status shows **`jump`**) |
| printable / IME | Narrow candidates in the **detail-bar** search field (Japanese IME composition supported) |
| **↑ / ↓** | Cycle among current matches |
| **Enter** | Activate the highlighted match (ignored while IME is composing) |
| **Esc** | Leave jump mode (overlay stays **ON**) |

This is **not** a Vimium-style full-page hint overlay; it is explore-with-HUD then reuse-by-attribute.

**Context menu** (**Ctrl**): **↑ / ↓** choose a row, **Enter** run, **← / →** browser **back** / **forward**, **Ctrl** or **Esc** close without running.

| Item | Action |
|------|--------|
| Select text | Range pick: **↑ / ↓** (or **Shift+arrows** free-move) move, **Enter** set **start**, move again, **Enter** set **end**; selection is applied and a **Copy** row appears |
| Save image under cursor | Download the image at the pointer (http(s) URL) |
| Reload page | Reload the target tab |

After text selection, **Copy** + **Enter** writes the selection to the system clipboard. **Esc** clears the selection (and closes the copy menu when open).

**Typing mode** (after **Enter** on an editable field): the BMXt prompt shows a typing hint; text is mirrored into the page field. **Alt** **hold** (~500ms) **commits**; **Esc** **hold** **cancels** and restores the previous value. Multiline fields allow newlines (**Shift+Enter** on the prompt). Short **Alt** does not toggle the overlay while typing.

When **`translate -on`** is active, typing mode also shows a **source → target → source** round-trip preview strip under the prompt (completed sentences end with `。` `.` `!` `?` `！` `？`, etc.). **Alt hold** commit sends the **target language** for the saved pair (**English** with **`--ja-en`**, **Japanese** with **`--en-ja`**) assembled from translation blocks (see **[`translate`](translate.md#translate)**), not the raw buffer.

The status strip under the prompt shows modes such as **`nav`**, **ON/OFF**, **jump**, **typing**, **menu**, **sel-start** / **sel-end**, **copy**, plus the target tab title, **`kind:key`**, or a short error.

**Tab changes while armed**

- Switching the active tab in the normal browser window **keeps nav armed**. The overlay is recreated on the new tab. **Position is remembered per tab**; switching back restores the last position. **Alt ON** on a tab always starts from the **center** again.

**Pages and permissions**

- **Scriptable https** only (plain **http://**, `chrome://`, Chrome Web Store, `chrome-extension://`, etc. are rejected). The status strip shows a short error (for example **`site access denied`**) when injection fails.
- After installing or reloading the extension, open **https** tabs receive the WXT **content script** (`entrypoints/bmxt-nav-overlay.content/`) via **`onInstalled` reinject** / **`ensurePageContentScript`** — **no page reload required**. If the script is still missing, callers fall back to **`chrome.scripting.executeScript`**.
- Nav does **not** use the **`debugger`** permission / CDP AOM.

**Implementation**

- **`lib/features/nav/`** — prompt parsing, status bar, session hook (`useNavMode`), target classify / jump match / learned keys, inject snippet, Service Worker runner (`run-nav-inject.ts`).
- **`lib/features/bmxt-window/bmxt-shell.tsx`** — handles **`nav -enter` / `nav -exit`** before `RUN_CMD`; wires nav with the detail-bar focus controller.
- **`lib/features/bmxt-window/shell/usePaneFocusController.ts`** / **`use-detail-bar-keyboard.ts`** — while overlay **ON**, keep focus on the **nav** detail bar; **Alt** toggles from the bar.
- **`entrypoints/background/index.ts`** — `NAV_CONTROL` message runs inject on the target tab.
- **`entrypoints/bmxt-nav-overlay.content/`** — content script listener on https pages.

