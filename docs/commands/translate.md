# translate

<a id="translate"></a>

### `translate` (`translate -on` / `translate -off` / `translate -setting`)

**`translate`** enables Chrome’s built-in **`Translator` API** (Japanese ↔ English) for **nav typing mode** assist (preview under the BMXt prompt). The active direction is stored as a **translation pair** in **`chrome.storage.local`** (**`TYPING_TRANSLATE_KEY`**: `{ enabled, pair }`).

| Input | Effect |
|-------|--------|
| Bare `translate` + **Enter** | Prints usage and restores **`translate `** (continuation). Tab completes **`-on`** / **`-off`** / **`-setting`** only — no short aliases. |
| **`translate -on`** | Enables translation assist. Log line includes the current pair token (e.g. **`--ja-en`**). Nav typing shows a preview strip under the prompt. Requires the browser's built-in **Translator** (Chrome). Where it is missing (Firefox), `translate -on` explains instead of enabling; drive that browser from Chrome with **`nav -enter --device <id> --tab <id>`** so Chrome translates and sends the text into the page there. |
| **`translate -off`** | Disables assist. |
| **`translate -setting`** + **Enter** | Prints pair choices and restores **`translate -setting `** (continuation). Tab completes third tokens **`--ja-en`** / **`--en-ja`**. |
| **`translate -setting --ja-en`** | Saves pair **`ja-en`** (source **JA** → target **EN**, back-translation to **JA**). Resets in-flight translation blocks. |
| **`translate -setting --en-ja`** | Saves pair **`en-ja`** (source **EN** → target **JA**, back-translation to **EN**). Resets in-flight translation blocks. |

**Translation pair (`-setting`)**

- Pairs are defined in **`lib/features/translate/translation-pair.ts`** (`TRANSLATION_PAIRS`). Adding a language later means extending that table and manifest **`trailingTokens`** — not hard-coding ja/en in UI components.
- **`--ja-en`** (default): round-trip **ja → en → ja**; nav **Alt hold** commit sends **English** (`forward` field).
- **`--en-ja`**: round-trip **en → ja → en**; nav **Alt hold** commit sends **Japanese**.

**Panel labels (原文 / 訳 / 再訳)**

- Nav typing preview uses three sections: **source**, **forward** (訳), **back** (再訳). Headings are **bilingual** (Japanese line + English subline) and reflect the active pair, e.g. **`原文（JA）`** / **`Source (Japanese)`**, **`訳（EN）`** / **`Translation (English)`**, **`再訳（JA）`** / **`Back-translation (Japanese)`** for **`--ja-en`**; tags swap for **`--en-ja`** (`getTranslationFieldLabels`).

**Status bar**

- While assist is **ON**, the translate status strip shows the current pair token (e.g. **`--ja-en`**) plus mode hints (nav typing / busy). Commit hint text follows the pair (English vs Japanese on Alt hold).

**Nav typing**

- With assist **ON**, **nav typing mode** shows the preview strip under the BMXt prompt. Each **completed sentence** (closing punctuation such as `。` `.` `!` `?` `！` `？`) triggers **round-trip** preview blocks (訳 / 再訳) for the saved pair.
- Requires a Chrome build with the **`Translator`** API and availability for the pair’s **source→target** languages; otherwise a short status line is shown.
- **Alt hold** commit injects text built from completed blocks via **`buildEnglishCommitText`** (uses **`translateForward`** for the active pair — target language on commit).

**Implementation:** **`lib/features/translate/`** (`translation-pair.ts`, `translator-service.ts`, `parse-translate-command.ts`), **`lib/features/bmxt-core/cmd/translate.ts`**, UI in **`bmxt-shell.tsx`** (handled before `RUN_CMD`; no side picker column).

