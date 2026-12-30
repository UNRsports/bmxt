# BMXT-WIRE/2 — BMXt 異種ブラウザ間ピア通信規格

位置づけ: Family DataChannel で通信するすべての BMXt ホスト（Chrome 拡張・Firefox 拡張・端末 `bmxt` CLI / daemon）に対する **規範**。

English: [docs/spec/bmxt-wire.md](../../spec/bmxt-wire.md)

## 0. 目的と設計方針

BMXt は持ち味の異なる複数のホストで動きます。Chrome には内蔵 Translator があり、Firefox にはありません。CLI にはページそのものがありません。BMXT-WIRE/2 は、その違いを消さずに、あるホストが別のホストを **操作** できるようにするコンポーネント単位の契約です。

- **操作側（controller）** は自分の能力（入力バッファ・Translator・ピッカー）を手元に持ち、結果だけを wire に流します。
- **受信側（receiver）** はページ・overlay・受け付け方針を自分で持ちます（リモート nav を拒否してもよい）。
- 各ホストは自分にできることを **申告** します（`features` / `capabilities`）。UA 判定には頼りません。

## 1. 正本

| 成果物 | 役割 |
|--------|------|
| `shared/manifest/bmxt-sync-wire.json` | **スキーマ正本**: 定数・feature / capability 語彙・全メッセージ / struct / union / enum・フィールド上限 |
| `scripts/codegen/sync-wire.mjs` | 生成器（`pnpm run codegen`） |
| `shared/lib/features/sync/wire/wire.gen.ts` | 生成 TS（型・定数・厳格リーダ） |
| `shared/crates/bmxt-sync-wire/src/generated/wire.rs` | 生成 Rust（serde 型・定数・`validate_structure()`） |
| `shared/manifest/wire-fixtures/{valid,invalid}.json` | **適合 fixture** — 両言語で同じ判定にすること |

生成物は手で編集しません。ずれは `pnpm run check:generated` が検出します。

## 2. 階層

| 層 | 内容 |
|----|------|
| **L0 Transport** | WebRTC `RTCDataChannel`、ラベル `bmxt-sync`（`DATA_CHANNEL_LABEL`）、ordered、host 候補のみ（`iceServers: []`）、非 trickle SDP |
| **L1 Handshake** | `bmxt-rtc1.` + base64url（封緘 envelope v2、AES-256-GCM、Family seed、ヘッダに鍵の世代 `keyGen` — §10 参照）。`_context/cli-peer/CONTRACT.md` § Family crypto |
| **L2 Frame** | DataChannel テキスト 1 件 = UTF-8 JSON 1 オブジェクト。サイズ上限・厳格スキーマ・送信元照合 |
| **L3 RPC** | 要求 / 応答の対応付け・タイムアウト・ストリーム・冪等性・切断時の扱い |
| **L4 Negotiation** | `peer_announce`（と door hello）による `wireProtocol` / `features` / `capabilities` |
| **L5 Operations** | `open_tabs`・`tabs_ops`・`nav_control`・`search_query`・`dom_list`・`tab_capture`・`settings_apply`・`file_transfer_*`・`storage_bridge_*`・`snapshot_file_*`・`snapshot_query`・`snapshot_ops` など |

## 3. L2 Frame

1. フレームは文字列 `type` を持つ JSON オブジェクト 1 つ。それ以外は破棄します。
2. サイズ: 受信側は `INBOUND_MESSAGE_MAX_BYTES`（200 000）を超えるテキストを `JSON.parse` の **前に** 破棄しなければなりません。送信側は `WIRE_SOFT_CAP_BYTES`（180 000）以内に収め、超える場合は chunk 系ストリームを使います。CLI の WebRTC 実装が 1 通の DataChannel メッセージで運べるのは 65 536 バイトまでなので、`file_transfer_*` と `settings_apply` の送信側は各フレームを `DATA_CHANNEL_FRAME_MAX_BYTES`（60 000）以内に収めます。
3. 長さ（フレーム · フィールド · 分割）はすべて両言語とも **UTF-8 バイト** で数えます（TS は `shared/lib/features/format/utf8-text.ts` の `utf8ByteLength` / `exceedsUtf8Bytes`、Rust は `str::len`）。切り詰めはコードポイントの境目でだけ行い（TS `clipUtf8`、Rust crate `bmxt-text`）、文字を裂きません。
4. 文字列は正しい形の Unicode でなければなりません。送信側は直列化の前に、対になっていないサロゲートを U+FFFD に置き換えます（`stringifyBusCommand`）。そうしないと `JSON.stringify` が `\udXXX` と書き、Rust 側のリーダはフレームごと拒否します。
5. **未知の `type`**: debug ログを出して無視します。エラーではなく、応答してはいけません。
6. **既知の `type` で本文が不正**: 破棄して warn ログ（`code` と JSON パス）。応答しません。
7. フィールド規則（serde と同じ）:

   | スキーマ | 欠落 | 明示 `null` |
   |----------|------|-------------|
   | 必須 | 拒否 | 拒否（nullable でない限り） |
   | nullable | → `null` | `null` |
   | optional | → 欠落扱い | → 欠落扱い |
   | 既定値あり | → 既定値 | **拒否** |

   未知のキーは無視します。`id` と `from` は空文字不可。文字列 `maxBytes`（UTF-8 バイト）・配列 `maxItems`・整数 `min`/`max` はマニフェストの宣言どおりに検証します。
8. フィールド単位のスキーマで表せない横断規則は §8 にあり、両リーダが適用します（例: `settings_apply` の `0 ≤ seq < total ≤ SETTINGS_APPLY_MAX_CHUNKS`）。
9. **送信元照合**: 受信側は DataChannel がどのピアのものか（`via`）を知っています。`from !== via` のフレームは破棄します。まだピアが確定していない DataChannel 上のフレームも破棄します（最初のメッセージでセッションを確定させることは **しません**）。

## 4. L3 RPC

### 4.1 対応付け

- 要求は新しい `id`（不透明、64 バイト以内推奨）を持ちます。応答とストリームフレームは `replyTo` = 要求 `id` を持ちます。
- 応答は、要求を送った相手からのものだけを受け付けます。それ以外は破棄します。
- タイムアウト: 照会系は `SYNC_REMOTE_QUERY_TIMEOUT_MS`（20 000）。ストリームは個別のより長いタイムアウト。ストリームフレームは `seq`（0 起点・連番）と最後の `eof` を持ちます。期待した次の `seq` でないフレームは無視します（チャネルは ordered なので、送信側の不具合でしか起きません）。要求は `eof` で完了するか、タイムアウトで終わります。例外は `file_transfer_get_chunk` で、ブラウザは各 chunk を `seq` の位置に置き、すべてそろったら完了します（§8）。

### 4.2 冪等性

マニフェストで `idempotent: false` の要求（`open_tabs`・`tabs_ops`・`bookmarks_import`・`bookmarks_ops`・`settings_apply`・`nav_control`・`snapshot_ops`）は `idempotencyKey`（≤ `IDEMPOTENCY_KEY_MAX_BYTES` = 192）を付けてもかまいません。

受信側（feature `idempotency_key`）:

| 状況（同じ `from` + キー） | 動作 |
|----------------------------|------|
| 初見 | 実行し、キーを記憶 |
| 既出・応答送信済み | 実行 **しない**。保存した応答を新しい `id` 宛てに送り直す |
| 既出・実行中 | 実行しない。応答ができ次第、この `id` にも送る |

キーは 120 秒、受信側あたり最大 256 件まで記憶します（古い順に破棄）。再送する送信側は元の試行と **同じ** キーを使わなければなりません。

### 4.3 切断時の規範

| 事象 | 操作側の動作 |
|------|--------------|
| 接続状態 `failed` / `closed` | そのピア宛ての保留中要求を **即座に** `detail: "disconnected"` で失敗させる |
| 一時的な `disconnected` | `DISCONNECTED_GRACE_MS`（5 000）待ち、それまでに `connected` に戻らなければ上と同様に失敗 |
| 再接続 | 自動再送はしない。ストリームは **再開しない**（呼び出し側が照会をやり直す） |
| 非冪等の再送 | ユーザーの明示操作でのみ、**同じ** `idempotencyKey` で |

操作側を失ったときの受信側の動作は nav リース（§6.2）を参照。

## 5. L4 Negotiation

`peer_announce` は DataChannel 確立後に双方が送り、capability か表示名が変わったときにも再送します:

| フィールド | 意味 |
|------------|------|
| `wireProtocol` | 整数。現在 `BMXT_WIRE_PROTOCOL = 2`。不一致は **警告のみ**（接続は継続） |
| `productVersion` | 診断用のみ |
| `features` | このビルドの **プロトコル** 能力（静的）の閉じた語彙 |
| `capabilities` | **実行時** 能力（セッション中に変わりうる）の閉じた語彙 |
| `browser` | 任意、48 バイト以内。送り手自身のブラウザの種類（`chrome` · `brave` · `firefox`）。CLI は送らない |
| `displayName` | 任意、192 バイト以内。送り手自身の表示名（`sync -setname`） |

未知のトークンは受信時に捨てます。`capabilities` を省略したピアは「なし」ではなく「不明」として扱います。

受け側のブラウザは `from` · `browser` · `displayName` を BMXt-gate に渡し、BMXt-gate が封印済みの Family 名簿に記録します（金庫が Family つきで解錠中のときだけ）。これらは Family の端末の自己申告で、`from` は DataChannel の相手と照合済みです。`browser` が無い · `unknown` · 知らない値なら記録済みの種類を消さず、`displayName` が無い · 空なら記録済みの名前を残します。こうして記録された種類は、受け側がどの継続許可を **選択肢に出す** か（§9）を決めるだけで、保留の承認は人が行います。

### 5.1 版の規則

- **任意** フィールド・新しいメッセージ `type`・新しい feature / capability トークンの追加では `wireProtocol` を上げません。
- 新しいメッセージ型や union の新しい variant は、対応する feature（`SYNC_WIRE_VARIANT_FEATURE`）を申告したピアにだけ送ります（古い受信側は未知 variant を破棄するため）。
- フィールドの改名・削除・型変更、または意味の変更では `wireProtocol` を **上げます**。

規格名はプロトコル番号に合わせます。BMXT-WIRE/*N* は `wireProtocol` *N* を表します。2026-12 より前に書かれた記録（変更履歴 · 変更報告 · リリースノート）では BMXT-WIRE/1 と書かれています。

履歴:

| `wireProtocol` | 変更 |
|----------------|------|
| 1 | 初版。長さは UTF-16 コード単位 |
| 2（2026-12） | 長さをすべて UTF-8 バイトで数える（§3）。UTF-16 の 1 単位は UTF-8 で最大 3 バイトなので、各フィールドの上限を 3 倍にした。プロトコル 1 で有効だった値はすべて有効のまま。フレームと分割の上限（`INBOUND_MESSAGE_MAX_BYTES` · `WIRE_SOFT_CAP_BYTES` · `SETTINGS_APPLY_CHUNK_BYTES`）は物理的な大きさなので数値を変えない。文字列は正しい形であること（§3）。互換処理はない: プロトコル 1 のピアは旧上限より長い値（例: `apply_typing.text` にかな 9 000 文字）を拒否しうる。不一致は警告のみ |

### 5.2 BMXT-WIRE/2 での追加（§34）

| Feature | 追加内容 |
|---------|----------|
| `idempotency_key` | 受信側が `idempotencyKey` で重複排除（§4.2） |
| `nav_lease` | `nav_control` の `start.leaseMs` と `heartbeat` 操作（§6.2） |
| `nav_lease_ctl` | 操作側として、overlay 操作の前に必ずリースを張る。受信側はリースのない overlay 操作を断る（§6.2） |
| `nav_result_typing` | `nav_control_result` の任意詳細フィールド（§6.3） |
| `capabilities` | `peer_announce.capabilities` |
| `security_grants` | 受信側の承認と読み取り許可（§9） |
| `storage_bridge` | CLI bridge ミラー。現在のブラウザもこの feature を要求するが、ファイルは `file_transfer` で運ぶ。`storage_bridge_*` メッセージは旧方式（§8） |
| `snapshot_file_open` | `snapshot_file_open` と旧方式の `snapshot_file_stage`（§8） |
| `snapshot_remote` | `snapshot_query` と `snapshot_ops`（§8） |
| `nav_scroll` | `nav_control` の op `scroll`（`policyPassive`）。告知していない peer へは送ってはならない |
| `snapshot_scan` | `snapshot_ops` の op `scan`。告知していない peer へは送ってはならない |
| `dom_list_paths` | `dom_list.paths`。告知していない peer にはこの欄を付けてはならない |
| `file_transfer` | CLI bridge のファイルと open-cache の写しを運ぶ `file_transfer_*` メッセージ（§8）。告知していない peer へは送ってはならない。その場合ブラウザは CLI の更新を利用者に促す |

| Capability | 意味 |
|------------|------|
| `translator:ja-en`, `translator:en-ja` | このホストにその言語対で使える内蔵 Translator がある（Chrome） |
| `nav_remote_accept` | このホストは現在ピアからの `nav_control` を受け付ける（`sync -remote-nav --on`） |

## 6. リモート nav（最初の L5 利用者）

### 6.1 役割

操作側で `nav -enter --device <id> --tab <tabId>` を実行すると、相手のタブに対して nav を起動します。操作側の overlay キー操作は `nav_control` の操作になります。入力は操作側のプロンプトに留まり、`translate -on`（Chrome の Translator）で書き換えられます。wire を通るのは確定時の最終テキスト（`apply_typing`）だけで、受信側のページに途中の打鍵は届きません。

受信側の方針: `sync -remote-nav --on|--off`（既定 **on**。既存の CLI / MCP `nav -click --device` を壊さないため）。off のときは、すべての `nav_control` に `ok: false, detail: "remote_nav_disabled"` を返し、`nav_remote_accept` を申告しません。

### 6.2 リース

- `start.leaseMs` ∈ [`NAV_LEASE_MIN_MS` 2 000, `NAV_LEASE_MAX_MS` 60 000]。範囲外は `detail: "bad_lease"`。
- リースは（送信元, タブ）単位です。同じ送信元からそのタブへの後続 `nav_control` で延長されます。`heartbeat` は他の作用なしに延長します（有効なリースがなければ `detail: "no_lease"`）。`stop` で解放します。
- 期限切れ時、受信側は入力中の内容を破棄して overlay を止めます。操作側が消えてもページが書きかけのまま残りません。
- 操作側はリースの約 1/3 間隔で `heartbeat` を送ります（`NAV_LEASE_DEFAULT_MS` リース 15 秒・`NAV_HEARTBEAT_MS` heartbeat 5 秒）。
- **遅れて届いた操作。** overlay 操作は `move`・`click`・`key`・`jump_query`・`apply_typing` です。送信元が `nav_lease_ctl` を申告していて、（送信元, タブ）に有効なリースがない場合、受信側はこれらに `ok: false, detail: "no_lease"`（`NAV_NO_LEASE_DETAIL`）で応答しなければならず、実行してはなりません。実行すると、片付ける操作側のいない入力や overlay が残り得るためです（`docs/spec/tla/BmxtNavLease`）。`start`・`stop`・`heartbeat`・`clear_typing`・`scroll`（feature `nav_scroll`）と path 系操作（`click_path`・`move_path`・`type_path`。overlay を使わない）は対象外です。`nav_lease_ctl` を申告しない送信元（古い CLI・拡張機能）は従来どおりです。
- `no_lease` の断りは何も実行していないので、受信側は冪等性の表（§4.2）に記録しません。リースを張り直した後に同じ `idempotencyKey` で再送すると実行されます。
- `no_lease` を受け取った操作側は、`leaseMs` 付きの `start` を送り直し（相手の `nav_lease` 申告をまだ受け取っていなくても、断りが来た時点で対応は確かなため）、元の操作を同じ options で一度だけ再送します。張り直した overlay は開始位置から始まります。再び `no_lease` になった場合は利用者に報告します。

### 6.3 応答の詳細

`nav_control_result` には次を含めてもかまいません: `editableFocused`・`typingMultiline`・`initialValue`（≤ 24 000 バイト）・`targetLabel`（≤ 1 536 バイト）・`pageOrigin`（≤ 1 536 バイト）・`activatedKind`（≤ 192 バイト）・`activateError`（≤ 1 536 バイト）・`jumpMatchCount`・`jumpMatchIndex`・`selectedPath`（≤ 128 要素）。`editableFocused` が true のとき、操作側は `initialValue` を持って入力モードに入ります。

### 6.4 上限

- `apply_typing.text` / `type_path.text` ≤ `NAV_TEXT_MAX_BYTES`（24 000）。`jump_query.query` ≤ 1 536 バイト。`key` / `code` ≤ 192 バイト。パスは 128 区間まで。
- overlay メニュー・テキスト選択・空間再同期は BMXT-WIRE/2 では運びません。操作側は利用不可（`remote-unsupported`）として表示します。

### 6.5 リモート nav 中の切断

| 段階 | 結果 |
|------|------|
| 移動 / クリック中 | 保留中の操作は即時失敗（§4.3）。overlay エラーで相手を見失ったことを表示 |
| 入力中（バッファは操作側） | まだ何も送っていない。バッファはプロンプトに残る |
| 確定の送信中 | `disconnected` で失敗し、操作側は **入力モードのまま**。再接続後にもう一度確定すると同じテキストを **同じ** `idempotencyKey` で再送するため、二重に反映されない |
| 操作側が消えた | 受信側のリースが切れ、入力破棄・overlay 停止 |

## 7. 適合性

- Fixture: `shared/manifest/wire-fixtures/valid.json`（受理必須）、`invalid.json`（拒否必須。`unknownType: true` は未知 type と分類すること）。
- TS: `tests/unit/features/sync/wire-conformance.test.ts`。Rust: `shared/crates/bmxt-sync-wire/tests/conformance.rs`（valid fixture の往復変換も検査）。
- L3 の挙動: `tests/unit/features/sync/wire-l3-disconnect.test.ts`。
- `pnpm run verify` が `cargo test -p bmxt-core -p bmxt-sync-wire -p bmxt-family -p bmxt-security -p bmxt-vault -p bmxt-gate` と unit テストを実行します。fuzz の seed には valid fixture をすべて含みます（`sync_wire_parse_text`）。

## 8. 横断規則

| メッセージ | 規則 |
|------------|------|
| `settings_apply` | `setupSessionId`・`transferId` は空でない。`0 < total ≤ 100`。`seq < total`。`data` ≤ `SETTINGS_APPLY_CHUNK_BYTES`（UTF-8 で 120 000 バイト、§3）。送信側はコードポイントの境目で分割し、JSON エスケープ後の各 chunk を `SETTINGS_APPLY_SEND_CHUNK_BYTES`（56 000）以下にして、フレームを `DATA_CHANNEL_FRAME_MAX_BYTES` に収める。受信側の上限は 120 000 のままなので、古い peer とも通じる |
| `storage_bridge_put` | 旧方式。現在のブラウザは `file_transfer_*` を使う。feature `storage_bridge`。`transferId` と `relPath` は空でない。`browser` は `chrome` \| `brave` \| `firefox` で、送り手の `peer_announce.browser` と一致しなければならない。`0 < total ≤ 100`。`seq < total`。`data` ≤ `SETTINGS_APPLY_CHUNK_BYTES`。`relPath` は `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/` 内の許可済み相対パス。inbound は CLI のみ。ブラウザは `cli_only` を返す。`settings.json` 以外の完了 put で空の `data` はそのファイルを削除する |
| `storage_bridge_get` / `storage_bridge_list` | 旧方式。現在のブラウザは `file_transfer_get` を使う。`browser` は同じ閉集合。get の `relPath` は空でない。inbound は CLI のみ。ブラウザは `cli_only` を返す。get は `storage_bridge_get_result` のあと、連続した `storage_bridge_get_chunk` を送り、最後を `eof` で閉じる。`total` は分割数で、ファイルが無いときは `0`、上限は `SETTINGS_APPLY_MAX_CHUNKS`。list の `files` は許可済み相対パスを最大 520 件 |
| CLI への `search_query` | CLI にブラウザ在庫は無い。`search -list` には、各 `bridge/<browser>/bmxt-ui-settings/snapshots/` 直下の snapshot Markdown を検索して答える。`snapshots/cache/` は検索しない。ブラウザが必要なスコープ（`--history` · `--bookmark` · `--page`）は `ok: true` でヒット無し。ブラウザのローカル `search` は、localhost CLI が `file_transfer` を告知しているとき、そのブラウザの bridge snapshot のうち内部ストアに無いものも `file_transfer_get` で読む。ブラウザへの遠隔 `search_query` は、そのブラウザの内部 snapshot だけを検索する。snapshot ヒットは任意の `path` と `store`（`internal` または `bridge`）を付けてよい。ヒットは任意の `absolutePath` · `dateAdded` · `lastVisitTime` · `visitCount` も付けてよい。省略しても `wireProtocol` は上げない |
| `snapshot_file_stage` | 旧方式。現在のブラウザは `target: open_cache` の `file_transfer_begin` を使う。feature `snapshot_file_open`。`transferId` と `fileName` は空でない。`fileName` はスラッシュ無しの snapshot Markdown 名。`browser` は `chrome` \| `brave` \| `firefox` で、送り手の `peer_announce.browser` と一致しなければならない。`0 < total ≤ 100`。`seq < total`。`data` ≤ `SETTINGS_APPLY_CHUNK_BYTES`。CLI は組み立てたバイトを `~/.config/bmxt/open-cache/<browser>/snapshots/<fileName>` へ書く（上限 `SNAPSHOT_MD_MAX_BYTES`）。inbound は CLI のみ。ブラウザは `cli_only` を返す。この型の追加だけでは `wireProtocol` は上げない |
| `snapshot_file_open` | feature `snapshot_file_open`。`browser` は同じ閉集合。`store` は `internal` \| `bridge`。`path` は空でなく 192 バイト以下で jail する。`internal` は送り手の open-cache、`bridge` は `bridge/<browser>/` 配下の既存 snapshot Markdown（他ブラウザのサブディレクトリを含む）を開く。CLI は OS の既定アプリで開き、成功時に `openedPath` を返す。inbound は CLI のみ。ブラウザは `cli_only` を返す。送信側は feature を確認し、告知していない peer へは送ってはならない |
| `file_transfer_begin` | feature `file_transfer`、区分 `setup`。`browser` は `chrome` \| `brave` \| `firefox` で、送り手の `peer_announce.browser` と一致しなければならない。`transferId` は 64 バイト以下。`target: bridge` は `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/` 内の許可済み相対パスを `path` に取る。`target: open_cache` は snapshot Markdown 名を取り、`~/.config/bmxt/open-cache/<browser>/snapshots/<path>` へ書く。`size` は送り先の上限以下、`sha256` は小文字 16 進 64 桁、`total` は `ceil(size / FILE_TRANSFER_CHUNK_RAW_BYTES)`（36 000）に等しくなければならない（上限 `FILE_TRANSFER_MAX_CHUNKS` 1 500）。`indexTitle` · `indexUrl` · `indexSavedAt` は 3 つそろえるかすべて省き、bridge 上の一覧対象 `snapshots/*.md` にだけ付けられる。CLI は知らない版の snapshot · ルール · index の上書きを拒否する。`size: 0` はその場で確定し（`written: true`）、`settings.json` 以外の bridge ファイルを削除する。アップロードはピアごとに 1 本で、新しい begin は未完了のものを捨てる。inbound は CLI のみ。ブラウザは `cli_only` を返す |
| `file_transfer_chunk` | `seq` は次に期待する番号。`data` はパディング無しの base64url で、ちょうど `FILE_TRANSFER_CHUNK_RAW_BYTES` バイト（最後の chunk は残り）を運ぶ。応答の `received` は受信済みの chunk 数で、送信側は未確認の chunk を `FILE_TRANSFER_WINDOW`（8）個までにする。最後の chunk のあと CLI は SHA-256 を照合し、一時ファイルに書いてから置き換え、`snapshots/index.json` に 1 件を記録して `written: true` を返す。失敗したアップロードは捨てる。`FILE_TRANSFER_IDLE_TIMEOUT_MS`（60 000）進まないもの、ピアが切断したものも捨てる |
| `file_transfer_abort` | その `transferId` の未完了アップロードを捨てるか、`file_transfer_get` のストリームを止める。常に `ok: true` を返す。確定済みのファイルは残る |
| `file_transfer_get` | `browser` の規則は同じ。`source: file` は許可済みの bridge `path` を読む。`source: list` は空の `path` を取り、bridge のファイル一覧を UTF-8 の JSON 文字列配列で返す。一覧と `snapshots/index.json` の読み出しの前に、CLI は index に無い snapshot ファイルを補う。応答 `file_transfer_get_result` が `present` · `size` · `sha256` · `total` を伝え、続いてアップロードと同じ形の `file_transfer_get_chunk` を送る。ブラウザはサイズと SHA-256 を照合し、`FILE_TRANSFER_IDLE_TIMEOUT_MS` 進まなければ打ち切る。inbound は CLI のみ。ブラウザは `cli_only` を返す |
| `snapshot_query` | feature `snapshot_remote`、区分 `read`。`tabId` 0 は受信側の現在の対象タブ。受信側は `op` を Rust コアで再検証する。応答は `SNAPSHOT_QUERY_CHUNK_BYTES`（30 000）に収まれば `snapshot_query_result` 1 件、超えれば `snapshot_query_chunk` の `text` を連結する。失敗は常に 1 件で返す。chunk の順序が崩れた場合と合計が `SNAPSHOT_QUERY_MAX_BYTES`（2 200 000）を超えた場合、送信側は要求を失敗で終える。本文がそれより長い受信側は本文を切り、残りを省いたことを末尾に添える |
| `snapshot_ops` | feature `snapshot_remote`、区分 `mutate`。`tabId` 0 は受信側の現在の対象タブ、空の `rule` と `id` は指定なし。受信側は `op` を Rust コアで再検証し、自分のプロンプトと同じローカル effect を実行する。応答の `text` は `SNAPSHOT_OPS_RESULT_MAX_BYTES`（30 000）以下。`scan`（feature `snapshot_scan`）は監視中タブをスクロールして待ち、取り込みを、端・位置不動・`maxSteps`（`0` は回数上限なし）まで繰り返す |

## 9. セキュリティ許可（§35、feature `security_grants`）

判定は `shared/crates/bmxt-security`、それを適用する受信側の状態機械（保留の列 · 監査 · 許可と名簿の MAC 確認）は `shared/crates/bmxt-gate` にある（どちらも Rust。bmxt-core WASM 経由で拡張に同梱し、TypeScript のホストはその指示を実行するだけ）。ワイヤが運ぶのは **要求と結果** のみで、許可を作るメッセージは存在しない。許可は受信側ブラウザでのクリック、またはそこで入力した `sync -allow` によってのみ作られる。

| 項目 | 規則 |
|------|------|
| `policyClass`（スキーマ） | 全要求メッセージを `bmxt-sync-wire.json` で `read` / `mutate` / `dom` / `capture` / `setup` に分類。codegen が両言語へ表を出力（`policy_table.rs`）。未分類は codegen 失敗 |
| `reason` | `mutate` 要求に任意で付く。≤ `SECURITY_REASON_MAX_BYTES`（UTF-8 で 900 バイト）、制御文字・bidi 文字は拒否。表示専用で判定には使わない |
| Mutate | 受信側が送信元を評価。有効な期限付き許可（ブラウザ送信元のみ）かプロンプト窓の許可（それ以外の送信元のみ）があれば実行、なければ **保留**（≤ `SECURITY_HOLD_TTL_MS` 60 000、キュー `SECURITY_HOLD_MAX` 20、`SECURITY_HOLD_MAX_PER_SENDER` 5。満杯時は新規を拒否し、既存を追い出さない） |
| プロンプト窓の許可（ローカルのみ、§49） | ワイヤには載らない。ブラウザ以外の送信元（CLI · 不明）について、保留を承認する人が `prompt_session` を選ぶと、以降その `from` からの破壊的でない `mutate` 要求を保留せずに実行する。破壊的な op（§9.1）と、破壊的な op を持つ型で op の無い要求は常に保留し、この許可を選択肢にも出さず対象にもしない。受信側のプロンプト窓の gate のメモリにだけ持ち（最大 32 件）、保存しない。承認セッションが必要なのは付与のときだけ。窓を閉じる · 再読み込み、送信元のセッション終了（`disconnected` は `DISCONNECTED_GRACE_MS` 後）、鍵のロック、利用者の取り消しで終わる。後から名簿でブラウザと記録された送信元には効かない |
| `hold_notice` | 受信側 → 送信側: `{ holdFor, requestType, state: held \| approved \| denied \| expired \| rejected \| paused, waitMs? }`。最終結果は通常の `*_result` で届く。送信側は要求先の peer からのものだけ受理 |
| `waitExtends` / `paused` | `mutate` 要求に任意で付く `waitExtends: true` は「送信側は `paused` で応答待ちを延ばす」という意味。受信側の承認 picker で利用者がその要求に答えている間（承認を開く · パスワード · 確認用の符号 · 許可の選択）、受信側は保留の時計を止めて `paused` と `waitMs`（≤ `SECURITY_HOLD_NOTICE_WAIT_MAX_MS` 360 000）を送り、送信側は `waitMs` + 30 000 待つ。止めた時間は要求ごとに合計 `SECURITY_HOLD_PAUSE_MAX_MS`（300 000）まで。対話が終われば止めた時点の残り時間で再開する。`waitExtends` の無い要求は通常の TTL のまま |
| `dom` / `capture` | 受信側の peer ごとの永続許可（既定拒否）。無ければ結果 `detail: "peer_grant_denied:dom"` / `"peer_grant_denied:capture"` |
| `setup` | ゲートは通過。`settings_apply` は人が承認した有効なセットアップセッション（`setupSessionId`）を引き続き要求する。`file_transfer_*` · `storage_bridge_*` · `snapshot_file_*` は localhost CLI にだけ送り、CLI は Family 認証済みかつ jail 済みパスの要求を受ける。ブラウザはこれらの型の inbound 要求を `cli_only` で拒否する |
| Passive / リモート nav | オーバーレイのみの nav 操作（マニフェストの `policyPassive`）は保留しない。`sync -remote-nav` オフ時の `nav_control` は保留前に拒否 |
| 非推移性 | 許可は **直接の** 送信元（DataChannel に束縛された `from`）に紐づく。転送・中継された要求は元の要求者の許可を引き継がない |
| 送信側タイムアウト | `security_grants` を告知する peer には `SECURITY_MUTATE_REPLY_TIMEOUT_MS`（90 000）。未対応 peer への変更は送信側で拒否。`snapshot_ops` の `scan` は回数上限なしの走査が終わるまで 400 000 ms 待つ（ハブ RPC の 420 000 未満） |

結果 `detail` トークン: `hold_denied`, `hold_expired`, `hold_rejected`, `security_invalid_reason`, `security_unknown_request`, `security_invalid_request`, `peer_grant_denied:dom`, `peer_grant_denied:capture`。送信側は多言語の案内文に変換する（生のまま表示しない）。

### 9.1 破壊的な操作は明示した場合だけ

ブラウザの状態を閉じる · 消す op を **破壊的** と呼ぶ。BMXT-WIRE/2 では `bmxt-sync-wire.json` で `destructive: true` を付けた union の variant が該当する — `tabs_ops` の `close_tabs` / `close_windows` / `close_group`、`bookmarks_ops` の `remove`、`snapshot_ops` の `rule_delete`。ワイヤ操作の後に続くホスト内の「閉じる」（例: `open_tabs` の後にローカルのタブを閉じる）にも同じ規則を適用する。以下はすべてのホストに対する規範で、「しなければならない（MUST）」「してはならない（MUST NOT）」は RFC 2119 の意味で用いる。

| # | 規則 |
|---|------|
| D1 明示の宣言 | 送信側は、その要求に対する利用者の明示の宣言を直接の理由とする場合に限り、破壊的な op を送らなければならない。宣言とは、破壊専用のコマンド（`close …` · `tab -close` · `bookmark -remove` · `snapshot -rule-delete` · picker の `close` 操作）か、複合コマンドの明示オプション（`--close`）である。設定 · 既定値 · 記憶した選択 · 推測 · LLM の `reason` · パイプの段は、この宣言の代わりにしてはならない |
| D2 既定は非破壊 | 最後に破壊的な段を持ちうる複合操作（デバイス間の送信 · 移動 · 取り込み）は、既定で元を残さなければならない。`--close` 型のオプションは入力しない限りオフで、設定でオンにしてはならない |
| D3 別の要求 | 破壊的な op は常に単独の `mutate` 要求（1 要求に 1 `op`）として送り、非破壊の要求に混ぜてはならない。例: `tab -pull`（peer のタブ → このブラウザ。タブ picker はこの行を組み立てるだけ）はタブをここに開く。`--close` のときだけ、続けて別の要求として peer へ `tabs_ops` の `close_tabs` を送る |
| D4 成功した分だけ | 非破壊の段の後に破壊的な段が続く場合、最初の段で完了した項目（`open_tabs_result` の `openedUrls`、取り込みで実際に開いたタブ）だけを指定しなければならない。一部が失敗しても「閉じる」範囲を広げてはならない |
| D5 常に保留 | 破壊的な op は `mutate` であり、`policyPassive` にしてはならない（codegen がこの組み合わせを拒否する）。受信側は他の変更と同じく §9 を適用する。ただしプロンプト窓の許可の対象にはならない |
| D6 印付け | 利用者の状態を閉じる · 消す · 削除する · 空にする variant を新しく足す場合は `destructive: true` を付けなければならない。codegen が両言語に一覧を出力する（`wire.gen.ts` の `SYNC_BUS_DESTRUCTIVE_OPS`、`policy_table.rs` の `DESTRUCTIVE_OPS`） |

強制: `pnpm run check:wire-destructive`（`verify` に含む）は、明示コマンドの送信元（`close` · `tab -pull --close` の effect 処理と CLI アダプタ）以外で破壊的な op を組み立てた場合と、明示の `--close` を読むパーサ以外で close-after を true にした場合に CI を落とす。`destructive` はスキーマ上の印で、ワイヤのバイト列を変えず `wireProtocol` も上げない（§5.1）。

## 10. 鍵の世代と招待 v2（§36）

Family 鍵と、そこから導くすべてのデータは **鍵の世代** `keyGen` を持つ（単調増加の整数。`1` = §36 以前の平文の鍵、`2` = 現行）。実装: `shared/crates/bmxt-vault`（`generation.rs`・`invite.rs`）、`shared/crates/bmxt-family`（`seal.rs`）。拡張は bmxt-core WASM で同じコードを使う。

| 項目 | 規則 |
|------|------|
| 封筒（握手 · door hello · CLI セットアップ） | 平文ヘッダに `keyGen`。欠けていれば `1`。AES-GCM の AAD に `g<keyGen>` を含め、HKDF の info は `bmxt-family/g<keyGen>/sync`。世代の違う鍵同士では復号できない |
| 復号前の判定 | 受信側は復号 **前** に `keyGen` を読む。自分より古い → 「旧データを破棄して参加し直す」案内で拒否。自分より新しい → 「BMXt を更新する」案内で拒否。同じ → 復号する。別の世代へは決して切り替えない |
| 招待 | `bmxt-inv2.` + base64url(JSON `{ v: 2, keyGen, kdf, nonce, ct }`)。4096 バイト以内（ASCII）、空白は無視。`kdf` = `{ alg: "argon2id", mKib, t, p, salt }`（範囲: `mKib` 19 456〜131 072、`t` 2〜10、`p` 1〜4、salt 16 バイト）。`ct` は `{ familyId, seedB64, fromDeviceId, fromDisplayName }` を発行側の `invite` サブ鍵で AES-256-GCM 暗号化したもの。AAD は `bmxt-inv2\|g<keyGen>\|argon2id\|mKib\|t\|p\|salt`。参加側は人が入力したパスワードから鍵を導く |
| 旧形式の招待 | `bmxt1.…` は案内付きで拒否（中身は読まない） |
| 許可の MAC（ローカルのみ） | ワイヤには載らない。永続許可 · 期限付き許可は、金庫の `grants` サブ鍵で正規化テキスト（`bmxt-grants\|g2\|{peer\|window}` と並べ替えた行）に HMAC を付ける。不一致やロック中は許可なし |
| パスワード | ワイヤ · door · MCP · CLI 引数 · 環境変数には決して載せない。daemon は `bmxt daemon -start` から stdin パイプで、導出済みの鍵を一度だけ受け取る |
