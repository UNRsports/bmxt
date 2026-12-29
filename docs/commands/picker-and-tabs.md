# picker-and-tabs

<a id="picker-ui"></a>

### Picker UI (side columns)

When a list picker is opened from the prompt, **`lib/features/bmxt-window/bmxt-shell.tsx`** lays out the focused session leaf as a horizontal strip:

**Terminal (log + prompt)** | **tabs** (if open) | **search** (if open) | **dom** (if open) | **setting** (if open) | **bookmark** (if open) | **history** (if open)

Several picker columns may be open at once in the same pane. Session state is **`sessionPickers`** per leaf (`tabs` / `search` / `dom` / `setting` / **`bookmark`** / **`history`** slots). While the BMXt window is open, **open columns, `paneFocus`, tab-picker highlight/marks, and tree fold state** live in **UI memory** (not the Service Worker). Closing and reopening the BMXt window starts fresh (see **[BMXt process lifecycle](lifecycle.md#bmxt-process-lifecycle)**). **`SessionPickerColumns`** in **`lib/features/side-picker/wrappers/session-picker-columns.tsx`** renders open columns (`PICKER_SLOT_ORDER`: tabs → search → dom → setting → **bookmark** → **history**).

**Four layers (side picker)**

| Layer | Role | Main paths |
|-------|------|------------|
| ① Parent terminal | Log, prompt, picker launch/close | `lib/features/bmxt-window/bmxt-shell.tsx`, `bmxt-terminal.tsx` |
| ② Panel host | Column chrome, blue focus border, click-to-activate | `lib/features/side-picker/panel/picker-panel-host.tsx` |
| ③ Command wrapper | Slot entry + keyboard wiring | `url-list-picker-wrapper.tsx`, `dom-picker-wrapper.tsx`, `tabs-picker-wrapper.tsx`, `setting-picker-wrapper.tsx`, **`bookmark-picker-wrapper.tsx`**, **`history-picker-wrapper.tsx`** |
| ④ Command body | Flat lines vs hierarchical rows vs settings | `PlainTextPickerBody` (search/dom lines), `TabsUrlListPicker` + `TabPickerRowList` (tabs), **`TreePickerBody`** (bookmark / history trees), `dom/dom-prompt-render.tsx`, `setting-picker-body.tsx` |

**Shared keyboard:** **`usePlainPickerKeyboard`** in `lib/features/side-picker/hooks/` drives `/`, `:`, `n`/`N`, **`Esc` → prompt**, vertical navigation, and **Ctrl+←/→** pane-strip navigation via the interaction kernel (`lib/features/side-picker/interaction/picker-*.ts`). **search** and **dom** line columns use it directly; **tabs** adds **`useTabPickerPlainExtensions`** (`lib/features/tabs/use-tab-picker-plain-extensions.ts`) for bulk/edit, `#` / `Tab`, Shift range, and layered **`Esc`**. **bookmark** / **history** use **`useTreePickerKeyboard`** (`lib/features/side-picker/tree/`) — fold with **←/→**, **Space** mark, **Enter** / **→** action menu, shared `/` / `n` / `N` / `:nohlsearch`.

**Shared list chrome:** **`PickerListShell`** (`chrome/picker-list-shell.tsx`) — headline, invisible IME `textarea`, list slot, search/command footers. **tabs** render through **`TabsUrlListPicker`** on this shell. **bookmark** / **history** render through **`TreePickerBody`** on the same shell (folder or month→day→visit trees). **search** / **dom** line lists still use **`PlainTextPickerBody`** (same CSS classes, optional virtualization; may move to `PickerListShell` later).

**`PickerEntry` (search)**

Search hits are normalized to **`PickerEntry`** (`url`, `source`, display line) before render. **`[history]`** / **`[bookmark]`** rows: **`→`** opens the in-picker **open-target** tree; **`Enter`** on a results row dispatches **`open_url_new_tab`** (or in-tab jump when a page hit applies). Implementation: **`lib/features/search/search-open-destination.ts`**, **`open-search-picker-entry.ts`**, wired from **`bmxt-shell.tsx`**.

**Focus and blue border**

- **`paneFocus`** selects the active column: `terminal` → `tab` → `search` → `dom` → `setting` → **`bookmark`** → **`history`** (skipping columns that are not open).
- The active column gets a **blue outline** (`.bmxt-split-pane--focused`).
- When a column **newly opens** or receives focus from the **detail bar**, keyboard focus and the outline move to that column; the focused picker column **animates to the left** of other open columns (`usePickerColumnFlip`).
- **Ctrl+Left / Ctrl+Right** walk the strip inside the active session. With **two or more** terminal sessions, **Ctrl+← / Ctrl+→** also cycles the active session (see **[`session`](session.md#session)**).
- Clicking a column activates it the same way.

**Detail bars (mode status strips under the prompt)**

While a picker is open (or nav / translate assist is active), a **detail bar** appears under the prompt for that mode (`tab`, `search`, `dom`, `setting`, **`bookmark`**, **`history`**, `nav`, `translate`). Common keys when the **terminal** column is focused:

| Key | Effect |
|-----|--------|
| **`→`** (caret at **end-of-line**) | Select the leftmost visible detail bar |
| **`←`** (from a detail bar) | Return focus to the prompt (**blocked while nav overlay is ON** — arrows drive the page cursor) |
| **`Tab`** / **`Shift+Tab`** | Cycle among visible detail bars (**suspended while nav overlay is ON**) |
| **`Alt`** (tab / search / dom detail bar) | Toggle **`--auto` / `--manual`** page-active (persisted) |
| **`Alt`** (nav detail bar) | Toggle nav overlay **ON** / **OFF** |
| **`→`** (from a detail bar) | Enter the matching picker column (column moves left with animation) |
| **`Ctrl+C`** (from a detail bar) | Close the matching picker column (**tab** / **search** / **dom** / **setting** / **bookmark** / **history**), or **disarm nav** when the **nav** detail bar is selected |

While the nav overlay is **ON**, focus **stays on the nav detail bar** (typing mode is the temporary exception). Each bar shows mode-specific hints. **`useDetailBarKeyboard`** in **`lib/features/bmxt-window/use-detail-bar-keyboard.ts`** wires these keys.

**`Esc` vs closing**

- **`Esc` does not close a picker column.** At the top level of any picker, **`Esc` returns focus to the BMXt prompt** in the session that launched the picker; columns stay visible.
- **Tab picker only:** nested submodes unwind with **`Esc`** first (`#` marks → `:` command mode → `/` search → bulk submode → then **return to prompt**). See [Tab Picker (`tab -list`)](#tabs-tab-picker).
- **Close a column** from the prompt in the **same session**:

| Command | Closes |
|---------|--------|
| `tab -exit -list` | Tab picker (including interactive **`group new`**) |
| `search -exit -list` | Search list picker |
| `dom -exit -list` | DOM list picker (including the permission confirmation panel) |
| `setting -exit -list` | Settings picker |
| **detail bar `Ctrl+C`** | Also closes **bookmark** / **history** columns (no dedicated `*-exit -list` yet) |

Service Worker **`run`** for `*-exit -list` prints usage hints only; the window UI performs the actual close.

**How columns open (`<list> | picker` or picker-only flows)**

| Input | Behavior |
|-------|----------|
| `tab -list | picker` / `tab -list -url | picker` | Opens the tab picker column |
| `group new` (no tab ids) | Opens the tab picker in **group-new** variant |
| `search -list` only (no trailing space) + **Enter** | Restores the prompt to **`search -list `** (continuation) |
| `search -list … | picker` only + **Enter** | Restores **`search -list … | picker `** or shows scope menu (see **[`search`](search.md#search-command)**) |
| `search -list … | picker` + **Enter** | Runs search in the **search** picker column. **`→`** on a **`[snapshot]`** row opens origin page / snapshot file; **Enter** submits `snapshot --open-url` or `snapshot --open-file` (see **[`search`](search.md#search-command)**) |
| `dom -list … | picker` only + **Enter** | Shows `--normal` / `--with` / `--html` / `--react` option menu when mode/flavor unset |
| `dom -list … [--normal|--with] [--html|--react] … | picker` + **Enter** | Fetches DOM output, opens the dom column |
| `setting -list | picker` + **Enter** | Opens the settings picker column (see **[`setting`](setting.md#setting)**) |
| `bookmark -list … \| picker` + **Enter** | Opens the **bookmark** tree picker (folder tree; actions → typed CUI lines) |
| `history -list … \| picker` + **Enter** | Opens the **history** tree picker (month → day → visit; actions → typed CUI lines) |
| `translate -on` + **Enter** | Enables translation assist (prompt stays focused) |

**Plain `-list` (terminal log, no column)** — default for **`tab -list`**, **`dom -list`**, **`search -list`**, **`session -list`**, **`setting -list`**, **`bookmark -list`**, **`history -list`** (plain; use **`<list> | picker`** for the column). Output uses schema **`bmxt-list/1`**; see **[`-list` output registry](../architecture.md#list-commands-registry)**.

**Tree pickers (`bookmark -list | picker` / `history -list | picker`)**

Shared chrome: **`lib/features/side-picker/tree/`** (`TreePickerBody`, `useTreePickerKeyboard`, fold/search helpers). Actions always go through **`submitConstructedLine`** (same typed grammar as the prompt — no direct `chrome.bookmarks` / `chrome.history` calls from the picker).

| Key / gesture | bookmark | history |
|---------------|----------|---------|
| **↑ / ↓** | Move highlight | Same |
| **← / →** | Collapse / expand folder | Collapse / expand month or day |
| **Space** | Mark leaves or folders (not mixed) | Mark visits, days, or months (not mixed) |
| **Enter** / **→** (on row) | Action menu: open / remove / move / **send** (`--open` / `--save` / `--both` + peer pick) | Action menu: open / delete / delete-range |
| **/** · **n** / **N** · **`:nohlsearch`** | Shared filter / next match | Same |
| **Esc** | Return to prompt (column stays open) | Same |
| Close column | Detail bar **`Ctrl+C`** | Same |

**Settings picker column (`setting -list | picker`)**

- Immediate commit on apply via one-shot **`setting …`** lines (`build-setting-command-line.ts`); preview mirrors committed settings — see **[`setting`](setting.md#setting)**.
- **`Esc`** at the column top level returns to the **prompt** (column stays open); **`setting -exit -list`** closes it.
- Keyboard: **`useSettingPickerKeyboard`** (`lib/features/setting/use-setting-picker-keyboard.ts`); not the plain-list `/` / `n` / `N` model.

**Plain list columns (search / dom lines)**

- **`/`** — incremental filter; **`Enter`** ends search mode (search: **`Enter`** on a row also opens the URL, or jumps to a page match when detail navigation applies).
- **`:`** then **`nohlsearch`** — clear filter and search highlight.
- **`n`** / **`N`** — jump among matches on the **results** row (when a row has multiple page matches).
- **`→`** / **`←`** — **search only:** **`→`** opens **detail** when the tab is open (subdivided hits), else **`[history]`** / **`[bookmark]`** **open-target** when the tab is closed; **`←`** steps back. **`Esc`** in detail or open-target returns to results first.
- **`Ctrl+Left` / `Ctrl+Right`** — move along the pane strip (see above).
- **dom only:** **`--normal`:** **`↑` / `↓`** (or **`j` / `k`**) move focus among **jumpable** element rows; the **target tab scrolls** to the highlighted node (debounced). **`--with`:** **`↑` / `↓`** scroll the page; **`Alt+↑`/`↓`** move element highlight. Header/metadata lines without a DOM path are skipped.

**Common picker keys (authoritative)**

Headline strings in the UI come from **`lib/features/side-picker/interaction/picker-headlines.ts`** (search/dom) and **`lib/features/bmxt-core/tabs-picker/headline.ts`** (tabs, mode-dependent). Keep this table aligned when changing shortcuts.

| Key / gesture | search / dom lines | Tab picker (`tab -list | picker`) |
|---------------|------------------|---------------------------|
| `j` / `k`, `↑` / `↓` | Move highlight; search **`--auto`**: preview open-tab rows on move | **`↑` / `↓`** only — move highlight (`moveHi`); **`--auto`**: also activates tab in background window |
| `Ctrl+↑` / `Ctrl+↓` | **search only:** jump among **open-tab** result/detail rows (animated scroll; **`--auto`** previews) | — |
| `Alt+↑` / `Alt+↓` | **search only, `--manual` page-active:** preview highlighted row in background tab | **`--manual` only:** activate highlighted tab in background window |
| `/` | Search mode; `@` prefix matches URL substring | Same; filters visible rows |
| `Enter` in `/` mode | End search (commit highlight pattern) | End search |
| `Enter` in normal mode | search results: open URL or jump; search detail: jump; search open-target: open at chosen target | Focus highlighted tab (picker stays open) |
| `:` → `nohlsearch` | Clear filter + highlight | Clear search highlight |
| `n` / `N` | Next / previous match on results row | Next / previous match row |
| `→` / `←` | search: detail (open tab) or **`[history]`** / **`[bookmark]`** open-target (closed tab); dom: **detail bar** when at prompt EOL | Collapse / expand highlighted **window** or **tab group** row (tab row: parent group) |
| `Ctrl+←` / `Ctrl+→` | Pane strip (terminal ↔ open columns) | Same |
| `Esc` | Prompt, or search detail → results first | Unwind `#` → `:` → `/` → bulk → prompt |
| `#` / `Tab` | — | Toggle mark / multi-select |
| `:` + bulk commands | — | `move`, `close`, `group`, `nw`, `nt`, `edit` (see [Tab Picker](#tabs-tab-picker)) |
| `Shift+↑` / `Shift+↓` | — | Extend `#` range on tab rows |
| `Ctrl+Shift+↑` / `Ctrl+Shift+↓` | — | Move highlight and force-activate tab in background window |
| Close column | `search -exit -list` / `dom -exit -list` | `tab -exit -list` |

**Translate assist (prompt / nav typing)**

- **`translate -on`** enables assist only (no side editor column). **`translate -off`** disables it.
- In **nav typing mode**, the prompt shows a live **原文 / 訳 / 再訳** preview strip under the input (bilingual headings; language tags follow **`translate -setting`**). See **[`translate`](translate.md#translate)**.

**Adding a new side picker column**

1. Add a slot id to `PickerSlotId` in `lib/features/side-picker/session/session-pickers.ts` and session state fields.
2. Register a renderer in `lib/features/side-picker/wrappers/picker-slot-registry.tsx` (order in `PICKER_SLOT_ORDER`).
3. Add manifest subcommands: `<command> -list` to open, `<command> -exit -list` to close (UI-handled in `bmxt-shell.tsx`; Service Worker prints hints only).
4. Wire open/close in `bmxt-shell.tsx` and `setSessionPickerSlot` in `bmxt-terminal.tsx`.
5. Add a headline constant in `picker-headlines.ts` when using `PlainTextPickerBody` / `UrlListPickerWrapper` / `PickerListShell`.
6. For tabs-like bulk modes, extend **`PlainPickerKeyboardExtensions`** and keep reducer/execute logic in the feature module (see `use-tab-picker-plain-extensions.ts`).

<a id="tabs-man-tabs"></a>

### `tab` (subcommands)

- `tab` alone prints available options and restores the prompt to `tab ` so users can continue with the next token.
- `tab -list` / `tab -list -url`: plain tab tree in the log (**`RUN_CMD`**).
- `tab -list | picker` / `tab -list -url | picker`: open tab picker column (`-url` includes URL rows).
- `tab -exit -list`: close tab picker column in this session.
- `tab -setting -page-active --auto | --manual`: configure tab preview on highlight. **`--auto`** (default): moving highlight activates the tab in the background window. **`--manual`**: only **Alt+↑↓** (or holding **Alt**) activates; **Enter** still jumps to the highlighted tab and brings its window forward. Persisted in **`chrome.storage.local`**; a **tabs** status strip under the prompt shows the current mode while the tab picker is open.
- `tab -nowurl`: print current tab URL.
- `tab -moveurl <url>`: activate matching http(s) tab and bring its window to front, or open a new tab if none matches. After `tab -moveurl ` (trailing space), **Tab** cycles open http(s) tab URLs as completion candidates.
- `tab help`: show the `tab` manual section (also listed in the second-command candidate menu).

<a id="tabs-tab-picker"></a>

### Tab Picker (`tab -list | picker` / `tab -list -url | picker`)

**Tree layout**

- Rows are hierarchical: **`[window]`** → **`[tab group]`** (real Chrome tab groups only) → **tab rows**. **Tab rows** show a **favicon** when Chrome can resolve one for the page URL.
- Tabs **not** in a Chrome group are listed **directly under their window** (there is no “(no group)” header row).
- **Initially every window and group is expanded.** **←** on a highlighted **window** or **tab group** row collapses it (**→** expands). On a **tab** row, **←** moves focus to the detail bar; **→** opens the action menu.
- Collapse/expand state is kept **while the BMXt window is open** (UI memory; discarded when the window closes — see [BMXt process lifecycle](lifecycle.md#bmxt-process-lifecycle)).

**Navigation and bulk**

- On launch, highlight starts at the active tab of the last focused normal browser window.
- Move with `j`/`k` (or `↑`/`↓`), toggle `#` on highlighted tab with `Tab` (multi-select supported). **Shift + `↑`/`↓`** extends a range selection anchored at the first mark.
- **Bulk operations** — press `:` to open the command line, type a command, and press `Enter` to confirm. `Tab` cycles through completions from the current prefix. If no tab is marked yet, the highlighted tab is auto-marked when the command is confirmed.
  - Tab rows: `move` (`m`), `close` (`c`), `group` (`g`), `newwindow` (`nw`), `bookmark` (`bm`)
  - Window rows: `close` (`c`), `newtab` (`nt`), `edit`, `bookmark` (`bm`)
  - Group rows: `move` (`m`), `close` (`c`), `newwindow` (`nw`), `edit`, `bookmark` (`bm`)
- In `:` command mode, pressing `Tab` or `Enter` with an empty command shows a dim placeholder of available commands for the current target (tab/window/group).
- **[MOVE]** — destination mode depends on what you marked:
  - **Tab marks (`#` on tabs):** navigate the **insert slot between tabs** with `↑`/`↓` (purple gap line; not “onto” a tab), then `Enter`. A **tab** row = gap above that tab; a **group** row = gap above the first tab in that group (join the group); a **window** row = after the last tab in that window. Next to a **grouped** tab (or group row) → marked tabs join that group; next to an **ungrouped** tab → they leave their current group. Typed line uses `#t:… \| move --window … [--before-tab …]` / `--group` / `--ungroup`.
  - **Group marks (`#` on tab-group headers):** destinations are **window / group header rows only** (no tab-gap slots; ↑/↓ snap among headers). A **group** header appends the moved groups to the **end of that group**; a **window** header moves each marked Chrome tab group **as a unit** (`chrome.tabGroups.move`, one group per call). Typed line adds **`--as-group <gid>…`** (cannot combine with dest `--group` / `--ungroup`).
- **[CLOSE]** — `Enter` to close. **[GROUP]** — select target group with `↑`/`↓`, then `Enter` to add `#` tabs without changing tab order (choose **new group** to open the name/color panel; **`Enter`** confirms creation; **`Esc`** returns to the tab list; **`Tab`** switches between name and color). **[NEW WINDOW]** — `Enter` to execute; with **group marks**, the typed line includes **`--as-group <gid>…`** so groups stay intact in the new window. **[NEW TAB]** — `Enter` to execute. **[EDIT]** — see [Tab picker `:edit`](#tabs-tab-picker-edit) below.
- **Action menu target list:** when selected tabs belong to Chrome tab groups, the panel shows a **group-title header** (with group color accent) above each contiguous group of targets, then the tab rows. On **tab** rows the menu includes **Start snapshot watch** / **Stop snapshot watch**, which submit `snapshot -watch <tabId>` or `snapshot -unwatch <tabId>`. `:snapshot` submits `snapshot -save <tabId>` for each selected tab, joined with `;`.
- **[BOOKMARK]** (action menu **Bookmark** or `:bookmark` / `:bm`; **local tabs only**) — windows and groups expand to their member tabs. **One tab:** edit **title** (default: tab title), **URL** (default: tab URL), and **folder** (`↑`/`↓` while the folder list is focused); **`Tab`** / **`Shift+Tab`** cycle title → URL → folder; **`Enter`** adds. **Several tabs:** pick a folder with `↑`/`↓` (first row is **new folder** → type a name), **`Enter`**, then edit each tab's title (`↑`/`↓` or **`Tab`** between titles) and **`Enter`** to add (tabs without an http(s) URL are skipped). If a URL is already bookmarked, a confirm step appears: **`y`** / **`Enter`** add anyway, **`n`** skip duplicates, **`Esc`** back to edit. **`Esc`** steps back one phase (confirm → edit → folder/new folder → list). Titles are capped at 512 characters.
- **Interactive `group new`** (prompt command, no tab ids): opens the tab picker in **group-new** variant — `Tab` marks tabs, **`Enter`** opens the same name/color panel as **[GROUP]** → new group; **`Enter`** again creates the group.
- Use `/` for incremental search (`@` prefix for URL match). While filtering, **keyboard focus stays on the filter field**; the list highlights matches without taking typing focus. `Enter` focuses the highlighted tab while keeping the picker column open. **`Esc`** unwinds submodes in order: clear `#` → cancel `:` command mode → end `/` search → exit bulk submode → **return to the BMXt prompt** (column stays open). Close the column with **`tab -exit -list`**.


<a id="tabs-tab-picker-edit"></a>

### Tab picker `:edit` (window & tab group)

`:edit` runs only inside the tab picker opened by **`tab -list | picker`** / **`tab -list -url | picker`**. Press **`:`**, type **`edit`**, then **`Enter`** (no short alias; `Tab` cycles completions including `edit` when the current target is a window or tab group row).

**Valid targets**

- Exactly **one window row** or **one tab group row** (a real Chrome tab group).
- **Tab rows** and **ungrouped tabs** (no group header) are not supported.
- Either mark the row with **`#`** on the window/group header, or highlight that row with **no `#` marks** — on confirm, the highlighted window/group row is auto-marked if needed.

If the selection is invalid (tabs only, multiple windows/groups, etc.), an **`error:`** line is appended to the BMXt log and edit mode does not open.

**Window — custom display name**

- Opens **[EDIT] window name**. The field is prefilled with the saved custom name, or the **active tab title** in that window when no custom name exists.
- **`Enter`** saves to **`chrome.storage.local`** (per-window display names; empty string clears the custom name and the list falls back to Chrome’s default title).
- **`Esc`** cancels and returns to the picker list.

**Tab group — menu, then rename or Chrome actions**

- Opens **[EDIT] operation menu** with **`↑`/`↓`** and **`Enter`**:
  - **Rename** — title field; **`Enter`** applies via **`chrome.tabGroups.update`**; **`Esc`** returns to the menu.
  - **Ungroup tabs** — runs immediately on **`Enter`** (`chrome.tabGroups.ungroup`).
  - **Delete tab group** — runs immediately on **`Enter`** (closes tabs in the group).
- After a successful save or group action, marks are cleared, edit mode ends, and the picker rows refresh.

<a id="tabs-tab-picker-impl"></a>

### Tab picker — implementation (keyboard & reducer)

**Entry:** **`TabsPickerWrapper`** → **`useTabPickerController`** → **`TabsUrlListPicker`** (`PickerListShell` + **`TabPickerRowList`** + bulk/edit panels). **`TabPickerOverlay`** remains a deprecated alias of the same stack.

- **Global capture**: **`usePlainPickerKeyboard`** registers **`useWindowKeydownCapture`** so **↑/↓** (tabs picker: arrows only, no **`j`/`k`**), `/`, `:`, `n`/`N`, and **Enter** work even when focus is not on the picker’s invisible IME `textarea` (e.g. after clicking the list). The same chain runs from the textarea’s **`onInputKeyDown`** when the event reaches it.
- **Tabs-only keys**: **`useTabPickerPlainExtensions`** supplies **`PlainPickerKeyboardExtensions`** — custom vertical nav (bulk move/group, Shift range, Ctrl+Shift preview), layered **`Esc`**, **`Tab`** / `#` toggle, **`:`** bulk commands (`parsePickerCommand` in `use-tab-picker-plain-extensions.ts`; short aliases e.g. `m` → `move`; **`edit`** has no alias), and tab-specific **Enter** intents (including **new-group meta** name/color confirmation via window capture **`onNormalEnter`**). Wired from **`use-tab-picker-keyboard.ts`**.
- **Reducer (TypeScript)**: Transitions go through **`runTabsPickerReduce`** in **`lib/features/bmxt-core/tabs-picker/reducer.ts`**. State and events use **camelCase** keys (e.g. `kind: "moveHi"`, `visibleLen`).
- **Shift + arrows**: **Range selection** applies **`moveHi` then `selectRange`** in one synchronous chain (**`applyReducedStateSequence`** in the controller/keyboard path). Two separate React updates in the same handler would read a **stale `hi`** for the second call and could break range extension.
- **Group-unit MOVE / NEW WINDOW**: When **`markedKind === "group"`**, destination nav uses **`move-dest-navigable.ts`** (header-only snap/step). Slot resolution is **`resolve-move-insert-slot.ts`** with **`headerDestMode`**. Typed lines from **`build-picker-command-line.ts`** carry **`--as-group`**. Host effects **`tabs_move`** / **`tabs_new_window`** accept **`group_ids`** and call **`moveTabGroupsAsUnits`** (`chrome.tabGroups.move` sequentially). Core parse: **`move_cmd.rs`** / **`new_window.rs`**.
- **`:edit` UI**: target resolution and error messages live in **`lib/features/tabs/resolve-edit-entry.ts`**; panels and Chrome/storage effects in **`use-tab-picker-edit.ts`**, **`controller/edit-actions.ts`**, and **`extension-storage/window-display-names.ts`** (see [Tab picker `:edit`](#tabs-tab-picker-edit)).
- **Prompt coexisting with picker**: While the tab picker is open, **`lib/features/bmxt-window/bmxt-terminal.tsx`** suppresses **↑/↓/j/k** on the main prompt so they do **not** drive **command history**; navigation is handled only by the picker.

<a id="url-lines"></a>

### URL Lines (`http` / `https`)

- `https://example.com` — Open in a new tab
- `https://example.com .` — Open in current tab (active tab in front window)
- `https://example.com -nw` — Open in a new window

