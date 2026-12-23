# translate

<a id="translate-ja"></a>

### `translate`（`translate -on` / `translate -off` / `translate -setting`）

**`translate`** は Chrome 内蔵の **`Translator` API**（日本語 ↔ 英語）を **nav typing** 向けアシスト（BMXt プロンプト下のプレビュー）に使います。向きは **翻訳ペア** として **`chrome.storage.local`** の **`TYPING_TRANSLATE_KEY`**（`{ enabled, pair }`）に保存します。

| 入力 | 動作 |
|------|------|
| 単独 `translate` + **Enter** | 利用案内を表示し、**`translate `** に復元（continuation）。Tab 補完は **`-on`** / **`-off`** / **`-setting`** のみ（短縮別名なし）。 |
| **`translate -on`** | 翻訳アシストを有効化。ログに現在のペア（例 **`--ja-en`**）を表示。nav typing 時はプロンプト下に訳プレビュー。ブラウザ内蔵の **Translator**（Chrome）が必要。無いブラウザ（Firefox）では有効化せず案内を表示する。その場合は Chrome から **`nav -enter --device <id> --tab <id>`** で操作すれば、Chrome で翻訳した文を相手のページへ流し込める。 |
| **`translate -off`** | アシストを無効化。 |
| **`translate -setting`** + **Enter** | ペア候補を表示し、**`translate -setting `** に復帰。Tab で第三トークン **`--ja-en`** / **`--en-ja`** を補完。 |
| **`translate -setting --ja-en`** | ペア **`ja-en`** を保存（原文 **JA** → 訳 **EN** → 再訳 **JA**）。進行中ブロックをリセット。 |
| **`translate -setting --en-ja`** | ペア **`en-ja`** を保存（原文 **EN** → 訳 **JA** → 再訳 **EN**）。進行中ブロックをリセット。 |

**翻訳ペア（`-setting`）**

- 定義は **`lib/features/translate/translation-pair.ts`**（`TRANSLATION_PAIRS`）。言語追加時は同テーブルと manifest の **`trailingTokens`** を拡張する想定。
- **`--ja-en`**（既定）: 往復 **ja → en → ja**。**nav Alt 長押し**確定は **英語**（`forward`）。
- **`--en-ja`**: 往復 **en → ja → en**。**nav Alt 長押し**確定は **日本語**。

**パネル見出し（原文 / 訳 / 再訳）**

- nav 下プレビューは **原文・訳・再訳** の3段。見出しは **日英併記**（日本語行＋英語サブ行）で、ペアに応じた言語タグ（例 **`--ja-en`**: **`原文（JA）`** / **`Source (Japanese)`**、`getTranslationFieldLabels`）。

**ステータスバー**

- アシスト **ON** 中、translate 帯に現在ペア（例 **`--ja-en`**）とモード（nav typing 等）を表示。Alt 確定のヒントはペアに追従（英訳送信 / 和訳送信）。

**nav typing**

- アシスト **ON** 時、**nav typing** でプロンプト下にプレビューを表示。**文が完結**（`。` `.` `!` `?` `！` `？` など）ごとに、保存ペアに応じた **訳 / 再訳** ブロックを更新。
- **`Translator` API** と、ペアの **source→target** の利用可否が必要。未対応の Chrome では短いステータス行を表示。
- **Alt 長押し**確定では **`buildEnglishCommitText`**（内部で **`translateForward`**）により、ペアの target 言語文を組み立てて注入。

**実装:** **`lib/features/translate/`**（`translation-pair.ts`、`translator-service.ts`、`parse-translate-command.ts`）、**`lib/features/bmxt-core/cmd/translate.ts`**、UI は **`bmxt-shell.tsx`**（`RUN_CMD` より前に処理）。

