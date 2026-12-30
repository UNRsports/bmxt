# BMXT-SNAPSHOT/1 — BMXt snapshot 形式

位置づけ: snapshot を書き込み・保存・検索・表示するすべての BMXt ホスト（Chrome 拡張・Firefox 拡張・端末 `bmxt` CLI / daemon）に対する **規範**。

English: [docs/spec/bmxt-snapshot.md](../../spec/bmxt-snapshot.md)

## 0. 目的と設計方針

snapshot は、Web ページのテキストを 1 つの Markdown ファイルとして保存したものです。`snapshot -save` は保存ごとに 1 ファイルを書きます。`snapshot -watch` は監視する URL と取得方式ごとに 1 つの統合ファイルを保ちます。`snapshot -scan` は同じ watch ファイルに取得を加えます。watch が取得するのは BMXt のプロンプト窓が開いている間だけで、登録は残ります。

この文書は、ファイル形式、命名、配置、取得方式、watch 統合の約束、上限、検索範囲を定めます。各要素に互換性の区分を付け、後から仕様を変えるときに後方互換が必要かどうかを判断できるようにします。

コマンドの使い方は [snapshot](../commands/snapshot.md) を参照してください。

## 1. 正本

| 成果物 | 役割 |
|--------|------|
| `shared/manifest/bmxt-snapshot.json` | **定義の正本**: 規格とストアの版、frontmatter の項目、`capture` の値、配置名、上限 |
| `scripts/codegen/snapshot-spec.mjs` | 生成器（`pnpm run codegen`） |
| `shared/lib/features/snapshot/snapshot-spec.gen.ts` | 生成された TS 定数 |
| `shared/crates/bmxt-core/src/generated/snapshot_spec.rs` | 生成された Rust 定数 |
| `shared/crates/bmxt-core/src/snapshot_spec.rs` | CLI が使う Rust の読み取りと命名規則 |
| `shared/crates/bmxt-core/src/snapshot_rule.rs` | 取得ルールの検証、URL 範囲の一致判定、候補の並び順。拡張機能も WASM 経由で使う |
| `shared/crates/bmxt-core/src/snapshot_remote.rs` | Family ピアからの snapshot 要求を再検証し、ローカルの effect に写す |
| `shared/crates/bmxt-core/src/file_transfer.rs` | ファイル転送の状態、表示と検索の上限 |
| `shared/lib/features/snapshot/snapshot-markdown.ts`, `snapshot-watch-filename.ts`, `snapshot-bundle-layout.ts` | TS の読み取りと命名規則 |
| `shared/manifest/snapshot-fixtures/conformance.json` | **適合 fixture** — 両言語が同じ結果を出さなければならない |

生成ファイルは手で編集しません。ずれると `pnpm run check:generated` が失敗します。

## 2. 互換性の区分

| 区分 | 対象 | 既定の扱い |
|------|------|------------|
| **永続** | 保存済み Markdown、frontmatter の共通項目、ファイル名、配置、`snapshot://store/path`、取得ルールのファイル | 互換性を保つ。壊す変更では規格の版を上げ、移行手段を用意する |
| **状態** | IndexedDB `bmxt_snapshots` 内の監視登録と内部ストア、保存先設定 `bmxt_snapshot_storage_v1`、`index.json` | 原則として引き継ぐ。読めない場合は利用者に知らせる |
| **一時** | `snapshots/cache/`、`bmxt_snapshots` 内の cache ストア、タブの title マーク、open-cache の写し | 破棄してよい |

この規格を変えるたびに、対象要素の区分、版を上げるか、旧データをどう扱うかを記録します。

## 3. 版の規則

1. すべての文書は frontmatter に `snapshotSpec: 1` を持ちます。この項目が無い文書は第 1 版として読みます。
2. 値は 1〜999999 の 10 進整数で、先頭に 0 を付けません。それ以外は不正な値です。
3. watch の統合ファイルと cache ファイルは、ファイル名にも版を入れます（§5）。
4. 任意項目の追加と新しい `capture` 値の追加では版を **上げません**。読み手は知らない項目を無視します。
5. 共通項目の削除・改名・意味の変更、watch の URL 正規化やファイル名の決め方の変更では版を **上げます**。
6. 知らない版や不正な版の文書は、検索と閲覧だけを許し、上書きしてはなりません。
7. 規格名は版番号に合わせて BMXT-SNAPSHOT/*N* とします。

## 4. ファイル形式

文書は UTF-8 のテキストです。先頭に、`---` だけの行で囲んだ frontmatter を置きます。各項目は 1 行の `key: value` です。書き手は `title`・`url`・`savedAt`・`capturedAt` を JSON 文字列として引用し、それ以外はそのまま書きます。

### 4.1 共通項目

| 項目 | 値 |
|------|----|
| `title` | ページの title。空なら `(no title)` |
| `url` | 元ページの URL |
| `savedAt` | 書き込んだ時刻（ISO 8601） |
| `source` | `bmxt` |
| `snapshotSpec` | `1` |

本文は空行と `# <title>` 見出しのあとに続きます。本文はページから取ったプレーンテキストです。

### 4.2 watch の項目

watch の統合ファイルには次を足します。

| 項目 | 値 |
|------|----|
| `watch` | `exact-url` |
| `capture` | 取得方式（§6） |

### 4.3 cache の項目

cache ファイルは `url`・`capturedAt`・`source: bmxt-watch-cache`・`snapshotSpec`・`capture` だけを持ち、そのあとに取得したテキストを置きます。

### 4.4 ルールの項目

取得ルール（§6.1）で取得した `-save`・統合ファイル・cache には、ほかの項目のあとに次の任意項目を足します。

| 項目 | 値 |
|------|----|
| `rule` | ルールの id |
| `ruleHash` | ルールの取得内容のハッシュ |

### 4.5 読み取り

- ブロックは先頭バイトの `---\n` または `---\r\n` で始まり、次に現れる `---` だけの行で終わります。閉じたブロックが無ければ項目を読みません。
- キーは行頭から始まる必要があります。空でない最初の値を使います。
- `"` で囲まれた値は JSON 文字列として復号します。復号できなければ内側の文字列をそのまま使います。

## 5. 識別と配置

```text
snapshots/
  index.json
  2026-12-28-notes.md
  watch-v1-body-example-com-0176574f.md
  cache/
    watchcache-v1-body-0176574f-20261228000000000.md
  rules/
    example-com-1a2b3c4d.json
```

| 種類 | ファイル名 |
|------|------------|
| `-save` | `YYYY-MM-DD-<slug>.md`（ローカル日付。slug は title、取れなければ host から作る）。重複時は `-2`、`-3` … を付ける |
| watch 統合ファイル | `watch-v<版>-<方式>-<host>-<urlhash>.md` |
| watch cache ファイル | `watchcache-v<版>-<方式>-<urlhash>-<stamp>.md` |
| 取得ルール | `rules/<id>.json` |

- `<host>` は小文字にしたホスト名から先頭の `www.` を除き、英数字以外の連続を `-` に置き換えて 40 文字で切ったものです。何も残らなければ `page` を使います。
- `<urlhash>` は正規化した URL を UTF-16 単位で計算した FNV-1a 32bit で、小文字 16 進 8 桁で書きます。
- `<stamp>` は取得時刻（ISO 8601）の数字部分で、最大 17 桁です。
- 正規化した watch URL は、WHATWG URL パーサーで解釈した `https` URL の `origin + pathname + search + hash` です。

`index.json` は `{ "version": 1, "entries": [{ id, fileName, title, url, savedAt }] }` です。新しい項目の `id` は `snapshot:<fileName>` とし、watch ファイルを書き直しても `id` は変わりません。保存済みの古い `id` はそのまま読みます。

snapshot の絶対パスは `snapshot://<store>/<path>` で、`<store>` は `internal` または `bridge` です。

## 6. 取得方式

| `capture` | 既定 | 内容 |
|-----------|------|------|
| `body` | はい | `document.body.innerText` 全体 |
| `rule` | いいえ | 取得ルール（§6.1）が選んだ要素のテキスト |

1. `capture` の値は `[a-z0-9]{1,16}` に一致し、`shared/manifest/bmxt-snapshot.json` で宣言します。
2. 取得方式ごとに、別の統合ファイルと別の cache ファイルを書きます。
3. 1 つの URL で同時に監視できる取得方式は 1 つです。方式を変えるときは先に `snapshot -unwatch` します。
4. 監視登録が動くのは、`capture` が既知で、ファイル名がこの規格の版・同じ方式・その URL のハッシュを持つ場合だけです。
5. それ以外の登録は残したまま停止します。`snapshot -watch-list` は停止中と表示し、`snapshot -unwatch` で解除できます。

### 6.1 取得ルール

取得ルールは利用者が選ぶ明示的な特例です。`snapshot -save` または `snapshot -watch` に `--rule <id>` を付けたときだけ適用します。

```json
{
  "version": 1,
  "id": "example-com-1a2b3c4d",
  "scope": "exact",
  "url": "https://example.com/app/1",
  "include": ["main [role=log]"],
  "exclude": ["[data-testid=toolbar]"],
  "updatedAt": "2026-12-28T00:00:00.000Z"
}
```

| `scope` | 保存する `url` | 一致する対象 |
|---------|----------------|--------------|
| `exact` | 正規化した URL | 同じ正規化 URL |
| `path` | origin と、末尾の `/` を除いたパス | 同じ origin で、そのパスかその下のパス（`/app` は `/app/1` に一致し、`/apple` には一致しない） |
| `host` | origin のあとに `/` | 同じ origin |
| `domain` | `https://<host>/` | そのホスト名とサブドメイン |

1. `id` は `[a-z0-9-]` で 64 バイト以内です。新しい id は `<host>-<乱数 16 進 8 桁>` で、更新しても変わりません。ファイル名は `<id>.json` です。
2. `url` はその範囲の正規形で保存します。範囲の判定に正規表現は使いません。
3. `include` は CSS セレクタを 1 個以上持ちます。`exclude` は空でもかまいません。セレクタに制御文字と波括弧は使えません。
4. `include` に一致した要素を文書順に取り、ほかの一致要素の内側にある要素は飛ばします。それぞれの `innerText` を空行でつなぎます。`exclude` の要素の中身は、ページの DOM を変えずに除きます。探すのは最上位の文書だけです。
5. `include` のどれも一致しないときは何も取得せず、全文取得へ切り替えません。`-save` と `-watch` の開始はエラーになります。監視中はその回を見送り、`-watch-list` と title マーク `[BMXt watch: no match]` で知らせます。
6. 存在しないルールや、対象 URL が範囲外のルールはエラーにし、何も保存しません。
7. `--rule` の候補は一致するルールを範囲の狭い順（`exact`、`path`、`host`、`domain`）、同じなら URL の長い順に並べます。
8. `ruleHash` は空白なしの JSON 配列 `[include, exclude]` の FNV-1a 32 ビットハッシュ（§5）です。
9. ルールを更新・削除すると、そのルールを使う監視を `snapshot -unwatch` と同じ扱いで止めます。
10. 知らない `version` のルールは使わず、上書きしてはなりません。

## 7. watch の統合

統合は、保存済みの本文と、同じ URL・同じ方式・同じ版の cache を受け取ります。組み立て手順そのものは固定しません。結果は次を満たさなければなりません。

1. ページ本文の前後関係を保つ。
2. 同じ箇所を重複させない。
3. 一度書いた行は、その取得が cache から落ちたあとも残す。
4. 前後関係を決められない区間どうしは `<!-- bmxt watch gap -->` の行で区切る。

1 回の統合が読む cache は新しいものから 20 000 000 バイトまでです（§8）。それより古い内容は保存済みの本文を通じて残ります。

共通の末尾だけを共有する取得は gap 無しでつなぎ、重なりのある本文のまとまりはそれぞれひと続きに保ちます。

**再開。** `snapshot -unwatch` のあと、同じ URL を同じ版・同じ方式で再び監視すると、残っている統合ファイルを引き継ぎます。引き継げないファイルには触れず、エラーを返します。

`capture: rule` では、`rule` と `ruleHash` が現在のルールと一致する統合ファイルと cache だけを再利用します。

**版上げ。** 旧版の統合ファイルはそのまま残し、新版は新しいファイルを始めます。

## 8. 上限

サイズは UTF-8 バイトで数えます。

| 上限 | 値 | 超えたとき |
|------|----|------------|
| `-save` の本文 | 50 000 000 | 切り詰める |
| watch 統合本文 | 50 000 000 | 追記を止め、上限到達として記録する |
| watch の取得 1 回 | 50 000 000 | 切り詰める |
| CLI bridge · open-cache · 外部フォルダ · Vault の `snapshots/*.md` | 50 100 000 | 拒否する |
| CLI bridge の `snapshots/cache/*.md` | 50 100 000 | 拒否する |
| CLI bridge の `snapshots/index.json` | 600 000 | 拒否する |
| ファイル名 | 184 | 拒否する |
| 監視する URL | 2 048 | 拒否する |
| 内部ストアのファイル数 | 500 | 古いファイルから消す。監視中のファイルは残す |
| 監視する URL 数 | 20 | 新しい監視を断る |
| URL ごとの cache ファイル数 | 48 | 古い cache から捨てる |
| URL ごとの cache 合計 | 100 000 000 | 古い cache から捨てる |
| 1 回の統合が読む cache | 20 000 000 | 古い cache はその統合に入れない。最新の 1 件は常に使う |
| `snapshot -read` · `-rule-preview` の表示量 | 2 000 000 | 残りを省き、その旨を添える |
| ブラウザの検索で 1 つの snapshot から出す一致行 | 100 | それ以降の行は出さない |
| ブラウザの空のパターンの検索で 1 つの snapshot から出す行 | 3 | 先頭の行だけを出す |
| 取得ルールの数 | 100 | 新しいルールを拒否する |
| `include`・`exclude` それぞれのセレクタ数 | 8 | 拒否する |
| セレクタ 1 個 | 512 | 拒否する |
| ルールファイル 1 個 | 8 192 | 拒否する |
| ルールの id | 64 | 拒否する |

## 9. ストア

拡張機能は snapshot、監視登録、watch の cache を IndexedDB のデータベース `bmxt_snapshots` に置きます。ファイルごとに別のレコードにし、一覧で本体を読まないようメタデータと本体を分けます。

| オブジェクトストア | キー | 値 |
|--------------------|------|----|
| `meta` | `version` | `1` |
| `snapshot_meta` | ファイル名 | `{ id, fileName, title, url, savedAt, bytes, writable }` |
| `snapshot_body` | ファイル名 | Markdown 本文 — 正本 |
| `watch` | `entries` | `{ version: 1, entries: [{ url, fileName, title, capture, lastCacheFileName, lastFingerprint, updatedAt, capped, rule?, ruleMissing? }] }` |
| `cache_meta` | cache のファイル名 | `{ url, fileName, capturedAt, bytes }` |
| `cache_body` | cache のファイル名 | cache の Markdown 本文 |

監視登録は統合ファイルを `fileName`、直前の取得を `lastCacheFileName` で参照します。`lastFingerprint` は、空白を詰めた直前の取得の SHA-256 です。`chrome.storage.local` の `bmxt_snapshot_watch_revision_v1` は登録が変わるたびに更新される時刻で、開いているページがこれを見て読み直します。

| ストア | 形 |
|--------|----|
| `bmxt_snapshot_rules_v1` | `{ version: 1, rules: [<rule>] }` — 取得ルールの正本 |
| `snapshots/index.json` | `{ version: 1, entries }` |

ストアが 1 以外の `version` を持つ場合、BMXt はそれを上書きしてはなりません。`snapshot -watch`・`-unwatch`・`-watch-list` はそのことを利用者に知らせます。

**`chrome.storage.local` からの移行。** 初回の利用時に `bmxt_snapshots_v1` と `bmxt_snapshot_watch_v1` を `bmxt_snapshots` へ写します。旧キーは写しを読み戻して確かめてから消すので、途中で止まっても再実行されます。統合ファイルが無い監視の本文は、そのファイルとして書き出します。旧 cache `bmxt_snapshot_watch_cache_v1` は破棄します。知らない版の旧キーには触れません。

## 10. 検索と CLI

1. 検索・reload・`index.json` の対象は `snapshots/` 直下の `.md` です。`snapshots/cache/`、`snapshots/rules/`、`watchcache-` で始まる名前は対象外です。
2. CLI bridge は `snapshots/index.json`、`snapshots/<safe>.md`、`snapshots/cache/<safe>.md`、`snapshots/rules/<id>.json` を受け付けます。`<safe>` は `A-Z a-z 0-9 . _ -` だけを使います。
3. CLI は拡張機能と同じ規則（§4.5）で frontmatter を読みます。
4. `snapshot -read --path <path>` は内部ストアの snapshot を §8 の上限まで表示します。`--device <id>` を付けると、snapshot コマンドは `snapshot_query` と `snapshot_ops`（BMXT-WIRE/2 §8）でその Family ブラウザ上で実行されます。保存形式は変わりません。
5. 検索は snapshot を 1 件ずつ読みます。ブラウザのローカル検索は、CLI bridge の snapshot のうち内部ストアに無いものだけを読みます。
6. CLI bridge では、CLI が snapshot を確定するたびに `snapshots/index.json` を更新し、知らない版の文書 · ルール · index の上書きを拒否します。

## 11. 履歴

| 版 | 変更 |
|----|------|
| 1 | 初版。`snapshotSpec` を追加。公開前の watch 方式（`full-document`・`viewport-stitch`・`body-diff`）を廃止。それらが保存した Markdown は通常の snapshot として読め、監視登録は停止中として表示する |
| 1 | 取得ルールを追加（`capture: rule`、任意項目 `rule` と `ruleHash`、`snapshots/rules/`、`bmxt_snapshot_rules_v1`）。版は 1 のままで、既存データは変わりません |
| 1 | 容量の上限を約 50 MB に上げ、内部ストアを IndexedDB へ移す（§9）。版は 1 のまま。保存済みの Markdown は変わらず、旧 `chrome.storage.local` のストアは移行する |
