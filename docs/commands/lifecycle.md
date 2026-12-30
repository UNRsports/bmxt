# lifecycle

<a id="bmxt-process-lifecycle"></a>

### BMXt process lifecycle (`clear` / window close / `exit`)

**Closing the BMXt window** (×) or **`exit`** on the **last** terminal session closes the window and **ends the in-memory BMXt UI state** (session logs, picker columns, tab-picker fold in the UI). The Service Worker also **removes legacy process-scoped keys** from **`chrome.storage.local`** when appropriate. **Prompt command history** (`bmxt_cmd_history`) survives and is available in the next session. Use the **`reset-bmxt`** shortcut to clear history too. Reopening BMXt (toolbar, **`launch-bmxt`**, etc.) starts a **fresh empty terminal** while history remains.

| Action | Session logs (UI) | Open picker columns & `paneFocus` | Tab picker tree fold | Command history |
|--------|-------------------|-------------------------------------|----------------------|-----------------|
| **`clear`** | Cleared from view (active session); kept for `setting -log-export` | Kept | Kept | Kept |
| **Close BMXt window** | **All cleared** (UI destroyed) | **Cleared** | **Cleared** | **Kept** |
| **Reopen BMXt window** | Fresh empty | Cleared | Cleared | **Restored** |
| **`exit`** (multiple sessions) | Active session removed; switches to another | That session’s pickers cleared | Kept | Kept |
| **`exit`** (last session) | **All cleared** | **Cleared** | **Cleared** | **Kept** |
| **`reset-bmxt` shortcut** | Cleared (UI notified) | Cleared | Cleared | **Cleared** |

**Legacy process-scoped storage keys** (removed on **last** **`exit`** or BMXt window close — **cleanup only**; runtime logs are **not** read from these keys while the window is open):

| Key | Legacy role (cleanup) |
|-----|------------------------|
| `bmxt_terminal_sessions_v1` | Former on-disk session blob (v5); no longer authoritative at runtime |
| `bmxt_process_ui_v1` | Former picker / `paneFocus` snapshot |
| `bmxt_tab_picker_fold_v1` | Former tab-picker tree fold snapshot |

**Not cleared on process exit** (user / browser metadata): prompt command history (`bmxt_cmd_history`) — cleared only by **`reset-bmxt`** — custom window display names, UI settings (`bmxt_ui_settings_v1` — locale and appearance; always written on save), UI settings **storage mode** (`bmxt_ui_settings_storage_v1` — internal / external / CLI bridge), snapshots, capture rules, and watch registrations (IndexedDB `bmxt_snapshots`, `bmxt_snapshot_storage_v1`, `bmxt_snapshot_rules_v1`), translation assist settings, tab/search picker settings (`page-active`), last normal window id, welcome/version tracking keys. Legacy SQLite cache keys (`bmxt_search_cache_db_v1`, `bmxt_job_db_v1`) from versions before **0.6.9** may remain in `chrome.storage.local` until extension uninstall; they are no longer written.

**Implementation:** UI session store — **`lib/features/bmxt-window/terminal-sessions/use-terminal-sessions.ts`**, **`session-state-ops.ts`**, **`session-patches.ts`**; legacy storage cleanup — **`removeAllTerminalSessionsFromStorage`** in **`state-storage.ts`**; picker / pane UI — **`use-process-ui-persistence.ts`**; tab-picker fold — **`tab-picker-fold-state.ts`** (in-memory while the window is open).

**Note:** **`tab -exit -list`** (and other **`* -exit -list`**) only closes a picker column in the current session; it does **not** end the BMXt process or clear tab-picker fold state.

**Terminal sessions and picker columns:** With **two or more** terminal sessions, **Ctrl+← / Ctrl+→** (BMXt window focused) cycles the active session. Inside the active session, **Ctrl+Left / Ctrl+Right** moves focus along **terminal → tabs → search → dom → setting** (only among open columns). See **[Picker UI (side columns)](picker-and-tabs.md#picker-ui)** and **[`session`](session.md#session)**.

**Family connections and snapshot watches** live only while a BMXt window is open. The prompt page owns the only Family / CLI connection; when background work needs the CLI bridge or `snapshot --open-file`, it asks the prompt page to do it. Closing the window disconnects and pauses [`snapshot -watch`](snapshot.md). Watch registrations are kept and resume on reopen. Closing the window also ends any [standing allow](sync.md#sync-prompt-session) for a CLI and discards a file transfer in transit.

<a id="terminal-session-state"></a>

### Terminal session state (UI source of truth)

While a BMXt window is open, **the extension page owns terminal session state**. The Service Worker runs Chrome API effects and returns **patches**; it does **not** keep session logs in memory across idle restarts.

| Data | Authority | Lifetime |
|------|-----------|----------|
| Session logs, `order`, `activeId`, `namesById` | **BMXt UI** (`useTerminalSessions`) | BMXt window open |
| Log archive for `setting -log-export` | **BMXt UI** (`lib/features/prompt-log/`) | BMXt window open |
| Open picker slots, `paneFocus`, detail bars, nav armed | **BMXt UI** (`useProcessUiPersistence`) | BMXt window open |
| Tab-picker fold / highlight (in-session) | **BMXt UI** (in-memory helpers) | BMXt window open |
| Prompt command history | **`chrome.storage.local`** (`bmxt_cmd_history`) | Survives window close |
| UI settings, page-active prefs | **`chrome.storage.local`** | Survives window close |
| Snapshots, watch registrations, watch cache | **IndexedDB** (`bmxt_snapshots`) | Survives window close |

**Why:** Service Workers can stop after idle time (Manifest V3). Keeping logs in the **long-lived UI page** avoids losing state when the worker cold-starts. This also keeps a clear boundary for future **multi-window** support (one UI instance per window).

**`RUN_CMD` flow (fallback commands — e.g. `close`, `help`, `session -new`):**

1. UI sends **`RUN_CMD`** with `{ line, sessionId, sessionOrderLength }`.
2. Service Worker runs **`runDispatch`** / **`applyHostEffects`** (tabs, scripting, etc.).
3. SW returns **`{ ok: true, patches: SessionPatch[], closeWindow? }`** — no session snapshot push.
4. UI applies patches locally via **`applyRunCmdPatches`** (`appendLog`, `setLog`, `createSession`, `exitSession`, …).

**UI-local commands** (handled in **`bmxt-shell.tsx`** before **`RUN_CMD`**) — e.g. **`<list-command> | picker`**, **`* -exit -list`**, **`session -list`** / **`setting -list`** (plain), **`session -switch`**, **`translate -on`**, **`nav -enter`** — append logs and change pickers **directly** in React state. **Plain** **`tab -list`**, **`dom -list`**, and **`search -list`** go through **`RUN_CMD`** and the **`-list` registry** (see **[`-list` output registry](../architecture.md#list-commands-registry)**).

**Messages:** **`SESSION_INIT`**, **`SESSION_SNAPSHOT`**, and **`SESSION_UI_*`** are **removed**. The only SW → UI session notification is **`SESSION_CLEAR`** with **`host`**: **`"popup"`** | **`"all"`** (popup window close clears popup only; **`reset-bmxt`** uses **`"all"`**).

**Modules:** **`session-state-ops.ts`** (pure transforms), **`session-patches.ts`** (patch types + apply), **`use-terminal-sessions.ts`** (React store), **`session-runtime-client.ts`** (`runCommandFromUiAsync`), **`entrypoints/background/background-services.ts`** (patch collection in dispatch context).

**Service Worker idle:** UI state is unchanged when the worker restarts; the next **`RUN_CMD`** still returns patches applied to the **existing** UI session ids.

