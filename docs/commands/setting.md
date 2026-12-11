# setting

<a id="setting"></a>

### `setting` (`setting -list` / `setting -set` / `setting -exit -list`)

UI locale and **terminal + picker appearance** are edited in a dedicated **settings picker** side column or via **one-shot `setting …` lines**. **Default persistence** is **`chrome.storage.local`** under **`bmxt_ui_settings_v1`** (`lib/features/extension-storage/keys.ts`). **Optional external storage** uses the File System Access API (user-chosen folder); mode is stored in **`bmxt_ui_settings_storage_v1`**.

**Command path (since one-shot / CUI migration):** Rust **`cmd/setting.rs`** parses second tokens and returns **UiActions** (`setting_set`, `setting_export`, …). The settings picker does **not** mutate storage itself — it builds the same lines (`lib/features/picker/build-setting-command-line.ts`) and **`submitConstructedLine`**s them through normal command dispatch. Apply lives in **`apply-ui-action.ts`** → **`setting-cui-apply.ts`** / **`setting-cui-ops.ts`**.

| Input | Effect |
|-------|--------|
| Bare **`setting`** + **Enter** | Prints usage and restores **`setting `** (continuation). Tab completes **`-list`** / **`-set`** / **`-export`** / **`-import`** / **`-exit`** (and related one-shots). |
| **`setting -list`** + **Enter** | **Plain** list of current UI settings (`setting.field` rows via **`-list` registry**). |
| **`setting -list | browse`** + **Enter** | Opens the **setting** picker column (mirror of committed settings). Applies submit one-shot lines. |
| **`setting -set <key> <value>`** + **Enter** | Validates and **saves immediately** (closed key set below). |
| **`setting -export`** / **`-import`** | Zip backup download / zip file picker → immediate save. |
| **`setting -bg-import [--picker]`** | Background image file picker (optional **`--picker`** layer). |
| **`setting -reset-default`** | Reset appearance to defaults and save. |
| **`setting -restore-setup`** | Restore the UI settings saved right before the last `bmxt setup` push overwrote them, then delete that backup (extension only). If setup switched storage to internal because the external folder could not be written, run `setting -storage external` to switch back. |
| **`setting -storage internal\|external`** | Switch UI settings storage mode. |
| **`setting -pick-dir`** / **`-reload`** | (External mode) re-pick parent folder / reload bundle and save. |
| **`setting -snapshot-storage bundled\|vault`** / **`-snapshot-pick-dir`** | Snapshot destination; vault re-pick when vault mode is on. |
| **`setting -sync-guide`** | Print Family sync setup guide lines (msgs only). |
| **`setting -save`** / **`setting -cancel`** | Compat aliases: close the settings column only (nothing left to discard). |
| **`setting -exit -list`** + **Enter** | Closes the setting picker column in this session. |

**`setting -set` keys (closed)**

| Key | Value |
|-----|--------|
| **`locale`** | **`ja`** / **`en`** (default **`en`** since **0.96.1**) |
| **`edit-picker`**, **`ime-candidate-help`**, **`prompt-fire`** | **`on`** / **`off`** |
| **`search-legend`** | **`text`** / **`emoji`** / **`text_emoji`** |
| **`host-ui`** | **`auto`** / **`desktop`** / **`mobile`** / **`default`** |
| **`fg`**, **`bg-color`**, **`picker-fg`**, **`picker-bg-color`**, **`search-hit-highlight`**, **`search-jump-highlight`**, **`sync-link-bg`**, **`sync-link-fg`** | Hex color, or **`default`** / **`reset`** to clear |
| **`size`**, **`picker-size`** | e.g. **`14px`**, or clear tokens |
| **`font`**, **`picker-font`** | Font family string, or clear tokens |
| **`bg-image`**, **`picker-bg-image`** | Clear only (**`default`** / **`reset`**); import uses **`-bg-import`** |
| **`sync-hold-ms`**, **`cli-door-retry-ms`** | Milliseconds, or **`default`** |

**Immediate commit**

- Each validated apply (picker choice, Enter on edit, image import/clear, reset, zip import, storage-reload) writes **`bmxt_ui_settings_v1`** and, in external mode, the **settings bundle**, then updates the live UI.
- Inline color/font typing buffers in **`editDraft`** until Enter validates; partial hex is preview-only and is not written on every keystroke.
- The **Preview** panel shows the current (committed) appearance, plus in-progress edit preview while typing.
- **`prompt-fire: on`** paints typing/delete FX across the BMXt window canvas (not only the prompt caret). On **Firefox / Gecko**, when a prompt **candidate menu** is open, painting switches to a caret-local **menu-lite** path (`shared/lib/features/prompt-effects/`) so the menu stays responsive; Chromium keeps full quality with the menu open.

**Storage (internal vs external)**

| Mode | Behavior |
|------|----------|
| **Extension internal** (default) | Settings live only in **`bmxt_ui_settings_v1`**. No File System Access API. |
| **External folder** | User picks a parent directory once. BMXt reads/writes a **settings bundle** under that parent (see below). **`bmxt_ui_settings_v1`** is still updated on every apply (cache + background locale). On startup, load prefers the external bundle when readable; otherwise falls back to internal storage. |

**Picker rows (storage):** **storage** — choose internal or external; when external is active, **storage-pick-dir** (change folder) and **storage-reload** (load bundle and save). Switching storage mode commits immediately. **No new manifest permission** — folder access is granted at runtime via the browser picker.

**Backup bundle format (zip export/import and external directory)**

Zip **export**, zip **import**, and **external save** share one **canonical on-disk layout** (implemented in **`settings-export.ts`**, **`settings-bundle-layout.ts`**):

```
bmxt-ui-settings/          ← subdirectory under the picked parent (or the picked folder if it already contains settings.json)
  settings.json            ← version field (currently 2); locale + appearance; image paths as relative file names
  background-image.png     ← when global bg-image is set (jpg/webp extensions also used)
  picker-background-image.*  ← when picker-specific bg-image is set
```

- **export** — downloads a zip with the same files (portable backup).
- **import** — reads a zip and **saves immediately**.
- **External save** — writes the same files into the bundle directory on each apply; removes stale `background-image.*` / `picker-background-image.*` files when images are cleared or replaced.

**Backward compatibility**

When changing UI settings shape or on-disk format in a release:

1. **`settings.json`:** Bump **`version`** only with an import branch in **`parseSettingsExportJson`**; **older versions must keep importing** (today: **v1** and **v2**). New JSON fields are optional; runtime uses **`normalizeUiAppearance`** and related normalizers.
2. **Bundle file names** (`settings.json`, `background-image`, `picker-background-image`, directory name **`bmxt-ui-settings`**) are stable contracts—rename only with a migration path and README update.
3. Bundles and zips saved by **older extension versions** must remain loadable via **import** or **storage-reload** on newer versions.
4. See **`.cursorrules`** § **UI settings persistence** for implementer rules (tests, docs).

**Main list (picker)**

| Row | Action |
|-----|--------|
| **language** | `--japanese` / `--english` (UI display language) |
| **edit-picker** | **`on`** — show extra rows to customize picker columns separately; **`off`** — picker columns follow global appearance |
| **ime-candidate-help** | **`on`** (default, **since 0.8.7**) — show command usage help beside IME candidate tokens; **`off`** — token column only |
| **prompt-fire** | **`off`** (default) — no typing/delete FX; **`on`** — fire wrap while typing, glitter shatter when deleting (Firefox: **menu-lite** while the candidate menu is open) |
| **search-legend** | **`text`** (default) — scope brackets as text only (`[history]`); **`emoji`** — emoji only (`[⏱️]`); **`text_emoji`** — both (`[⏱️ history]`). Icons: history ⏱️, bookmark 🔖, page 📄, snapshot 📷️. Applies to search picker and `search -list` plain labels |
| **host-ui** | **`auto`** (default) — install/runtime detect (**Android → mobile**, else desktop); **`desktop`** / **`mobile`** — force layout. **mobile** (since **0.8.2**): soft key bar; prompt candidate menus support tap-to-select and outside-tap dismiss. **desktop**: keyboard-centric candidate close (**Esc** / **↑** at top), matching **0.8.0** |
| **fg**, **bg-color**, **size**, **font**, **bg-image** | Global appearance (terminal **and** picker when `edit-picker` is **off**) |
| **fg (picker)**, … | Shown only when **`edit-picker: on`**; override picker column theme (unset fields inherit global) |
| **reset-default** | Confirm, then reset appearance to defaults and save |
| **storage** | **Internal** (default) or **external folder** (File System Access API); see **Storage** above |
| **storage-pick-dir** | (External mode) Re-pick the parent folder for the bundle |
| **storage-reload** | (External mode) Load bundle (`settings.json` + images) and save |
| **snapshot storage** | **Bundled with settings** (default) or **Obsidian vault** (File System Access API); **snapshot-vault-pick-dir** re-picks the vault when vault mode is active |
| **export** | Download zip (`settings.json` v2 + `background-image.*`; optional `picker-background-image.*` when set) |
| **import** | Load zip and save immediately |

**Appearance rules**

- **`edit-picker: off` (default):** one **global** theme. Background image is painted once on the **terminal + picker split row** so it **spans both columns** continuously (`data-bmxt-unified-bg` on `html`).
- **`edit-picker: on`:** terminal and picker columns may differ (text/background/size/font/image). Preview shows **Terminal** and **Picker** side by side.

**Picker keyboard (setting column)**

| Key | Main list | Choice sub-lists (language, size, …) | Detail / edit (fg, colors, font) |
|-----|-----------|--------------------------------------|----------------------------------|
| **↑** / **↓** | Move highlight | Move highlight (current value pre-highlighted) | — |
| **→** / **Enter** | Enter sub-view or run immediate action (export/import) | Apply choice (save) + return to main | Start inline edit / Enter saves |
| **←** | Exit to detail bar / prompt strip (same as other pickers) | Back to main | Cancel edit, or back to main |
| **Esc** | Return focus to **prompt** (column stays open) | Back to main | Cancel edit, or back to main |

Shared contract for all side pickers: **←** = step back / leave column · **→** = step forward / select (`side-picker/interaction/picker-exit-to-detail-bar.ts`, `picker-key-event.ts`). Hex colors support live preview while typing in edit mode.

**Implementation:** Rust **`cmd/setting.rs`**; TS apply **`setting-cui-apply.ts`** / **`setting-cui-ops.ts`** / **`setting-set-args.ts`**; picker → line builder **`build-setting-command-line.ts`**; persistence **`settings.ts`**, **`settings-export.ts`**, **`settings-external-storage.ts`**, **`settings-bundle-layout.ts`**; prompt FX **`lib/features/prompt-effects/`**; picker slot **`setting`** in **`lib/features/side-picker/`**; shell wiring **`bmxt-shell.tsx`** / **`useSettingPickerShell.ts`** / **`apply-ui-action.ts`**.

