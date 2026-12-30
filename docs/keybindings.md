# Prompt key bindings

<a id="prompt-key-bindings"></a>

## Prompt Key Bindings


Applies when the prompt `textarea` is focused.

- **Left / Right / Home / End** — Move cursor in line
- **Tab** — Command completion (cycle candidates; IME-style token picker for fixed tokens; after **Enter** leaves a lone first command such as `tab `, a **second-command candidate list** may appear — ↑/↓, Tab, Enter, Esc)
- **Up / Down** — Command history
- **Ctrl+R** — Reverse incremental search
- **Enter** — Execute command (when **nav** overlay is **ON** and the nav detail bar has focus, **Enter** sends a **click** to the page instead — see **[Nav mode](commands/nav.md#nav-mode)**)
- **Shift+Enter** — Insert newline
- **Esc** — Cancel reverse search
- **Ctrl+C** — Cancel a running command. During a file transfer, the file in transit is discarded

**While nav is armed** (`nav -enter`):

- **Alt** — Toggle nav overlay **ON** / **OFF** on the target browser tab (from the **nav detail bar**, or from the prompt while armed). Short **Alt** is ignored during **typing mode**; **Alt hold** (~500ms) commits typed text instead. While **ON**, focus stays on the **nav detail bar**.
- **↑ / ↓ / ← / →** — When overlay is **ON**, jump between interactive targets (spatial snap). **Shift+arrows** free-move by **12px**; releasing **Shift** re-scans at the pointer. When a **tabs / search / dom** picker column has focus (**Ctrl+← / Ctrl+→**), arrows operate the picker instead.
- **/** — When overlay is **ON**, start incremental attribute jump (type to filter · **↑ / ↓** cycle · **Enter** activate · **Esc** leave jump).
- **Enter** — When overlay is **ON**, activate the resolved target, or enter **typing mode** on editable fields.
- **Ctrl** (tap, overlay **ON**) — Open the nav **context menu** at the cursor (**↑ / ↓** choose, **Enter** run, **← / →** history, **Ctrl** / **Esc** close). See **[Nav mode](commands/nav.md#nav-mode)**.
- **Esc hold** (~500ms, **typing mode**) — Cancel typing and restore the previous field value.

**In the snapshot rule picker** (`snapshot -rule-pick`):

- **Wheel / arrows** — Move to the parent or child element.
- **Click / Enter** — Select the element.
- **X** — Switch between including and excluding.
- **Shift+wheel** — Scroll the page.
- **Ctrl+Enter** — Save the rule. **Esc** — Cancel.

During IME composition, composition events are prioritized to avoid conflicts with shortcuts until commit.

