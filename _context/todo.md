# BMXt — open work

Living checklist. Completed historical phases are summarized under **Archive** (not re-checked).

---

## Active

### 1. `| browse` pipe-only（実装済み — 手元スモーク）

**正規形:** `<list-command> | browse`（例: `tab -list | browse` · `setting -list | browse`）。

| 項目 | 内容 |
|------|------|
| プレフィックス | `browse <list>` は廃止。入力時は i18n でパイプ形へ案内 |
| 裸 `browse` | usage のみ（列は開かない） |
| plain `-list` | 対話 UI を起動しない。`setting -list` は読み取り専用一覧 + 案内 |
| 実装 | pipe consumer `browse`（`ListResult` + `openPickerFromListResult`） |

**手元スモーク**

- [ ] `tab -list` 候補から `| browse` を選べる（第三段に `-url` とパイプ継続）
- [ ] `tab -list` → 履歴で `| browse` 追記 → タブ列が開く
- [ ] `tab -list -url | browse` · `setting -list | browse` · `session -list | browse`
- [ ] `search -list foo | browse` · `dom -list --html | browse`
- [ ] プレフィックス `browse tab -list` がエラー案内になる
- [ ] 裸 `browse` が usage のみ

### 2. Open product

- [x] **dom Enter** — ピッカー行 Enter → `jump …` を `submitConstructedLine`（§7c）
- [ ] （任意）find/dom 系の `PickerListShell` 統合
- [ ] （任意）`TabPickerOverlay` リネーム掃除
- [x] ウェルカムにサポートリンク（公式サイト · NotebookLM）— `lib/features/support/` · README（version-upgrade-banner 節）反映

### 3. Manual smoke backlog

実装は完了扱い。退行確認のみ。

| 領域 | 確認 |
|------|------|
| nav | HUD / 属性ジャンプ / typing · Alt ON/OFF |
| 独立動詞 | `back` / `forward` / `reload` / `close`（裸 + `tab -list \| …` + `#t:… \| …`） |
| `tab:` チップ | 複数選択 → パイプ |
| compound / pipe | `&&` `\|\|` `;` と `|` の併用・短絡 |
| list columns | tab / search / dom / setting / session |
| support links | 空ログのウェルカムに GitHub / NotebookLM 表示名が出る · クリックで通常タブ（BMXt 窓外）· URL 文字列は出さない |

### 4. Live reload（ページリロード非依存の CS）

**目標:** 導入〜ページ内実行〜拡張更新を、対象ページの再読み込みなしで完遂する。「リロードしないと動かない」誤解による離脱を防ぐ。

**方針（決定済み）**

| 項目 | 内容 |
|------|------|
| host | 必須 `host_permissions`: `https://*/*` のみ（`<all_urls>` / 平文 `http://*/*` にはしない。タブ open・履歴・BM の http URL は従来どおり） |
| 注入 | `ensurePageContentScript` + `onInstalled` で既存タブへ manifest CS を `executeScript({ files })` |
| CS | `bmxt-nav-overlay.content` を再注入時に冪等化（overlay 二重防止） |
| UX | `shell.reloadHint` / `error.reloadHint` をリロード誘導から具体失敗理由へ |
| 審査 | 外部通信なし + 横断ページ操作の正当性を justification に明記 |

**スコープ外（次フェーズ候補）**

- discarded（休止）タブの自動起こし — 権限では解けない。横断検索の完全性は別課題
- `<all_urls>` 化

**権限縮小・SW 区画（実装済み）**

- [x] ページ内操作を https のみ（`host_permissions` / CS / `isScriptablePageUrl`）
- [x] `RUN_CMD` / `NAV_CONTROL` は `bmxt.html` のみ（`trusted-ui-sender`）

**実装チェック**

- [x] host `wxt.config` / `hosts/create-host-wxt-config.ts`: https を必須 `host_permissions` へ
- [x] `shared/lib/features/page-scripting/ensure-content-script.ts`（probe / inject / ensure / bulk reinject）
- [x] 呼び出し側で ensure リトライ: nav · dom · page-extract · search CS パス
- [x] `onInstalled`（install / update）で open tabs へ bulk reinject
- [x] content script 冪等化
- [x] i18n / optional-host 文言更新 / README 更新

**手元スモーク**

- [ ] 拡張をリロードしたあと、**ページ非リロード**で nav / `search -list --page` / `dom -list` が動く
- [ ] 二重注入しても overlay が二重にならない
- [ ] `chrome://` 等は従来どおり拒否

### E. Chrome + Firefox 共有リポジトリ（§5.3–5.6 — 実装済み）

| 項目 | 状態 |
|------|------|
| レイアウト | `shared/` + `hosts/chrome/` + `hosts/firefox/` |
| ビルド | `pnpm run build` → 両方 · `build:chrome` / `build:firefox` → 単体 |
| AMO | `hosts/firefox/AMO_SOURCE.md` · `pnpm run package:firefox` → `*-firefox-sources.tar.gz` |
| IR | `HostEffect` / `applyHostEffects`（ワイヤー `kind` 不変） |
| e2e | WebDriver 統一（`test:e2e:chrome` / `test:e2e:firefox`）。Playwright は廃止 |
| 残 | 手元で FF アンパック窓スモーク · §5.4 専用機能隔離の仕上げ |

- [x] Chromium / Firefox 共有 WebDriver E2E（command smoke · prompt integrity · CJK）
- [x] `tutorial` コマンド + コーチ UI（edit20261019 からマージ）
- [ ] Firefox: `about:debugging` で窓起動 + 主要コアコマンド手確認
- [ ] （次）Translator / FSA / favicon を Chrome 側へ隔離（フラグ）

### 5. webXdriver — Chromium + Gecko 拡張 E2E ハーネス

**判定（2026-10）:** ライフサイクル層を **[webxdriver](https://github.com/UNRsports/webxdriver)** へ切り出し（public）。BMXt は thin wrapper で消費。

| 項目 | 内容 |
|------|------|
| 公開コア | `launchExtensionSession` · origin 解決 · `openExtensionPage` / reload · CFT 固定 · Firefox chrome-context · プロファイル／リトライ · peer `selenium-webdriver` |
| BMXt に残す | `.bmxt-*` プロンプト／チュートリアル／ログ assert · `BMXT_E2E_*` · `.output/{chrome,firefox}-mv3` パス |
| BMXt 側 | `tests/e2e/harness.ts` が webxdriver + `openBmxtPage` 等 |
| 配布 | webxdriver `0.1.0`（GitHub タグ `v0.1.0`。npm registry はメンテナ publish 待ち）· fixture e2e + CI 済み |

- [x] ライフサイクル層を独立リポ（webxdriver）へ切り出し／public
- [x] BMXt `harness.ts` を薄くして webxdriver を消費
- [x] webxdriver fixture e2e + CI（`tests/e2e/`）
- [x] BMXt を `github:UNRsports/webxdriver#v0.1.0` で受け入れ（npm 切替は registry 公開後）

### 6. ローカル同期（同一 PC → 同一 LAN · Family · コマンドバス）

**目標:** 各ブラウザにユニークな device ID を付け、同一 Family 内の構成員同士で UI 設定・永続プリファレンス・スナップショットを揃える。続けて低遅延の遠隔コマンドバスを載せ、将来は tab picker の移動先に Family メンバーを出し、横断検索・遠隔グループ open の土台にする。平文の預かり先は作らない（ゼロ custody）。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 信頼圏 | **Family**（共有シード／招待。Brave Sync Chain と同型）。メンバーだけが平文を持つ |
| 識別 | ブラウザ／プロファイルごとに **ユニーク device ID** + 表示名。接続・名簿・衝突解決・遠隔宛先のキー |
| 既定 | ローカル本線（WebRTC DataChannel + コピペ握手）。`connect-src 'self'` / `check:no-fetch` / Firefox `data_collection_permissions: none` を維持 |
| 制御面 | native messaging ホストは使わない。低遅延は **WebRTC DataChannel**（接続確立は Family 認証付きテキストコード） |
| Drive / FSA | **同期本線から外す。** Firefox が FSA ピッカー非対応のため、作業ディレクトリ共有は廃止 |
| 将来像（仕様上の視野） | スマホ BMXt は窓口、PC がハブ／索引。USB・Bluetooth は拡張単体では非現実的 → 必要なら後続でネイティブ補助 |

**輸送（段階）**

| 段 | 範囲 | 手段 | manifest |
|----|------|------|----------|
| **6a（改）** | 同一 PC · Chrome ↔ Firefox | Family 招待（`-pair`）+ 名簿（`chrome.storage`） | ネットワーク権限追加なし |
| **6b（続いて）** | 同一 LAN · Family メンバー | device ID で発見（手動／QR、または PC ハブ名簿）。直結優先。公開 STUN/relay に依存しない | 必要最小のみ検討 |
| **6c** | 同一 PC（→ LAN／遠隔へ拡張可） | **コピペ握手 + WebRTC DataChannel**（host ICE のみ） | 外部送信なしを維持 |

**6c: コピペ握手 + WebRTC コマンドバス**

| 項目 | 内容 |
|------|------|
| 原理 | 名刺（SDP offer/answer · ICE 同梱）を Family 認証付きテキストコードでコピペ交換し、会話本体は Peer 間 DataChannel |
| 握手 UX | 推奨: ウィザード `sync -setup` / `sync -connect`（Family → 役割 → COPY / 貼付）。手動 CLI も可。設定 picker は案内のみ（貼付しない） |
| データ面 | WebRTC DataChannel（遠隔コマンド · ack · 将来の横断クエリ） |
| peer 宿主 | **BMXt プロンプト窓のみ**（Chrome/Firefox 共通）。offscreen / 専用 peer タブは使わない。SW 単体では不可。窓を閉じる／明示再握手までトンネル堅持 |
| メッシュ | 手動握手は誰か1台とだけで可。直結後に `mesh_peers` / `mesh_signal` で兄弟直結を自動補完（タブ操作はハブ中継しない） |
| 相手休眠時 | DataChannel 不可 → メモリキューのみ（永続箱なし）。双方オンライン時に再握手 |
| UX 視野 | `tab` picker `:move` 宛先に Family メンバー（例: firefox@desk）。既定 copy、`move --close` で移動相当 |
| 非目標（6c） | native messaging、FSA 作業ディレクトリ、torrent 本線、常時 TURN |

**名簿・将来の prefs**

- 名簿: `chrome.storage.local`（FSA `roster.json` は廃止）
- prefs / snapshot の横断 LWW は後続（DataChannel 上で転送する構想）

**いま接続後にできること（6c 初期）**

| 面 | 内容 |
|----|------|
| ピア間 | `sync -ping <deviceId>`（接続確認）。タブ送信は `tab -send` |
| ローカル | `sync -status` / `-members` / `-pair` / `-setup` / `-connect` · setting picker の表示名 |
| ピア横断（一覧） | `tab -list` / `search -list` の `--device <id>` / `--peers` · `tab -list \| tab -send <id>`（コピー） · `| tab -send <id> --close` |
| ピア横断（操作） | `tab -list --peers\|--device … \| browse` → remote 行の移動・閉じる・Enter・reload（`tabs_ops`）。グループ作成／新窓は未対応 |
| Family 送信 | `tab -send` · picker `:move` でリモート窓／タブ／グループ宛（既定 copy、`move --close`） |
| Family 一覧追従 | `tabs_changed` 广播。ペイロード: `first`（第一コマンド選別符号・現状 `"tab"`；欠落は `"tab"`）+ `reason`（`open_tabs` / `tabs_ops` / `local_close`）。接続中 A/B/C へ配信し、符号一致の開中 picker のみ再取得（未接続は対象外） |
| 接続 UI | プロンプト下の接続ピア名ステータス行 · トンネル開通中は双方「接続中...」＋入力ロック |
| 再握手 | `sync -connect <deviceId>`（役割自動）+ ウィザード COPY／貼付 |
| 未実装 | prefs/snapshot 自動同期 · リモート group/new-window |

**横断 tab / search（実装方針・確認済み）**

- **同一 PC · Chrome ↔ Firefox:** コマンドバス RPC（`tabs_list` / `search_query` / **`tabs_ops`** / `open_tabs`）+ 在庫変更广播 **`tabs_changed`**（`first` / `reason`）。Firebase / STUN / TURN は不要
- 各側は自ブラウザ API のみ実行し、結果・操作を DataChannel で返す（Chrome が Firefox タブを直接は読めない）
- **一覧追従:** 送信成功／受信適用／`--close` 後に接続中ピアへ `tabs_changed`。購読側は `first` で機械選別（tab picker は `"tab"` のみ）
- **別 PC・別ネット:** DataChannel 本線を維持するなら大枠は **シグナリング（Firebase 等）+ WebRTC（STUN、不通時 TURN）**。Drive は握手の置き手紙には使えるがコマンド本線向きではない
- Drive / Firebase の製品採用は未決定（§6 本体では Drive OAuth・常時 TURN はスコープ外のまま）

**コマンド**

- `sync` first（`-setup` / `-status` / `-pair` / `-members` / `-connect` / `-offer` / `-answer` / `-accept` / `-ping`）。タブ送信は `tab -send`（旧 `sync -open` は廃止）
- 握手 UX: 初回 `sync -setup`；切断後 `sync -connect`。専用ウィザード（`shared/lib/features/sync/wizard/`）で COPY / 貼付。ログ全文選択は本線にしない。握手完了でウィザード自動クローズ
- 接続表示: `shared/lib/features/sync/link/`（ステータス行 · connecting ロック）
- skill `bmxt-add-command` + i18n EN/JA

**スコープ外（§6 本体）**

- FSA 作業ディレクトリ同期
- Drive OAuth / ストア提出 / 課金
- インターネット越しで常時 TURN／公開 circuit relay 前提の運用
- USB / Bluetooth 輸送（ブラウザ拡張単体）
- torrent を同期／コマンド本線にすること
- native messaging ホスト

**実装チェック**

- [x] device ID 生成・永続・表示名
- [x] Family 作成／参加（シードまたは招待）の最小モデル
- [x] `shared/lib/features/sync/`（スタビライザー境界）に同期モジュール
- [x] **FSA 同期削除**（workdir / signaling box / pull-push-pause）
- [x] **6c:** コピペ握手（`bmxt-rtc1.` Family 認証付き）+ WebRTC DataChannel（host ICE）
- [x] **6c:** peer 宿主（プロンプト窓一本化）+ ping / open
- [x] **6c:** `sync -setup` ウィザード（Family → 役割 → COPY / 貼付）。accept 成功は握手完了（直後 ping 失敗でもセットアップ終了）
- [x] **6c:** `sync -connect <deviceId>`（役割自動）+ ウィザード COPY／貼付
- [x] **6c:** 接続中ピア名ステータス行 + トンネル開通中「接続中...」入力ロック（双方）
- [ ] **6c:** 手元 — 同一 PC で Chrome↔Firefox に遠隔 open / ping が安定して届く（`-connect` 往復含む）
- [x] **6c:** 同一 PC 横断 `tab` / `search`（コマンドバス RPC · `--device` / `--peers`）
- [x] **6c:** `tab -send` / `tab -list \| tab -send <deviceId>` グループ単位コピー送信（`sync -open` 廃止）
- [x] **6c:** 横断 tab picker 操作（`tabs_ops` · move/close/activate/reload）。remote group/new-window は未対応
- [x] **6c:** picker `:move` でリモート窓宛 Family 送信（copy 既定 / `move --close`；短縮 `m` なし）
- [x] **6c:** Family `tabs_changed` 广播（`first` 第一コマンド符号 + `reason`）→ 接続メンバーの該当開中 picker を再取得
- [ ] **手元:** `tab -list --peers` · `search -list --peers` · `| tab -send` / `--close` · `--peers \| browse` · picker リモート窓宛 · `tabs_changed` 追従を Chrome↔Firefox で確認
- [x] `sync` コマンド + i18n。既定はローカル WebRTC（接続設定のみ）

**6c 続: 握手 UX 手間削減（方針・実装済み／手元確認残り）**

目的は無操作ではない。**現行のコピペ往復より体感手間を減らす**こと（同一 PC · Chrome ↔ Firefox）。

握手輸送は `shared/lib/features/sync/handshake/` に分割（各ディレクトリを独立に廃止可能）:

| ディレクトリ | 役割 |
|------|------|
| `handshake/common/` | Family 認証 codec · connect pending（両輸送の前提） |
| `handshake/clipboard/` | COPY バー · テキスト貼付パース · ウィザード COPY |
| `handshake/file/` | チケット JSON（`…-invite|offer|answer.json`）· 保存／開く UI |

ウィザード本体（`sync/wizard/`）はオーケストレーションのみ。旧パス（`discovery/rtc-handshake-*` · `connect/sync-handshake-*` · `connect/sync-connect-pending`）は薄い re-export シム。

| 項目 | 内容 |
|------|------|
| 情報下限 | Non-Trickle 済み。渡す実体は **offer 1 + answer 1**。ICE の第 3 往復は不要。減らせるのは長い文字列の選択・コピー・貼付コスト |
| 現行 COPY | 全文選択不要（`handshake/clipboard/sync-handshake-actions.ts`）。残るのはブラウザ切替＋貼付 |
| 手動 1 接続 | ハブが offer を COPY → 新規が貼付、新規が answer を COPY → ハブが貼付（**2 往復**）。「3 往復」は Trickle 前提の旧イメージで現行プロトコルとは不一致 |
| 兄弟直結 | `mesh_peers` / `mesh_signal` 自動補完。追加コピペ **0 回**（DataChannel 上で SDP+ICE をハブ経由リレー） |
| 6 台メッシュ | 星型で手動 **5 セット**（各新規↔ハブ）。フルメッシュ残りは自動。1 つの offer ファイルを 5 台が読んで全員接続、は **不可**（SDP は 1 `RTCPeerConnection` に束縛） |

**ファイル輸送（実装済み）:** ウィザードに「ファイルで渡す」を clipboard と併存。

- 保存: blob download で `bmxt-YYYYMMDD-HHMMSS-{invite|offer|answer}.json`（招待は `bmxt1.*`、接続コードは Family 認証付き `bmxt-rtc1.*`。時刻付きで整列しやすい）
- 読み込み: `<input type="file" accept="application/json,.json">`（Firefox 可。`showOpenFilePicker` 非依存）
- clipboard COPY／貼付は残す。追加権限なし（`downloads` / 新規 FSA ディレクトリは不要）

**採らない案**

- Downloads 無操作監視／自動 answer 書き出し（非対称・`downloads` 権限・FSA 初回許可・ファイル名衝突。手間削減に必須でない）
- FSA signaling box の復活（6c 非目標。Firefox がディレクトリ監視不可）
- 開始ブラウザの **1 ファイル**を残り N 台が読むだけの一括接続（WebRTC 制約）

**一括へ寄せる将来案（別タスク・未採択）**

| 案 | 内容 | 限界 |
|----|------|------|
| ハブが N 個の offer をまとめたバンドルを配る | 各参加者が自分用スロットの answer を返す | なお N 本の answer 回収が必要。1 ファイル読込だけでは不足 |
| 既存 DataChannel 経由の `mesh_signal` のみ | 既に実装済み | 最初のエッジは手動が必要 |
| 外部シグナリングサーバ | 真の一括 join | zero-custody / no-fetch 方針と相反 |

ファイル I/O 改善は **1 回の手動握手の体感**を軽くするもので、**手動回数の下限（新規台数）は変えられない**。

- [x] **6c UX:** ウィザードに handshake ファイル保存（blob download）と読み込み（`input type=file`）を追加し clipboard と併存
- [x] **6c UX:** 握手輸送を `handshake/{common,clipboard,file}` に分割（廃止可能な境界）
- [ ] **6c UX:** Chrome ↔ Firefox でファイル保存→読込だけで握手完了できることを確認（clipboard 経路も維持）
- [x] **回帰防止:** `#t:… | tab -send` 契約テスト（空 URL page.open 禁止・tabs.get 解決）

### 7. Picker = コマンド構築 UI（CUI 同等化）

**目標:** search / DOM / session / setting（および tab の残ギャップ）を、**typed コマンド／パイプだけで picker と同等に操作できる**ようにする。picker は GUI として「ユーザに代わってコマンド構文やパイプを組み立て、`submitLine` / `runDispatch` に再入場する」存在に揃え、Chrome／host API の直実行を持たない。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 意味論・副作用 | コマンド／パイプのみが実行する（閉じた語彙: `ListResult` → `bmxtRule` → pipe consumer / `HostEffect` / `UiAction`） |
| picker | 同じ行を組み立てて `submitLine` するだけ。並列の実行 API を増やさない |
| `\| browse` | GUI 入口として残す（消さない）。plain `-list` は従来どおりターミナル |
| FSA／ファイル選択 | コマンドが chooser を起動するところまでが上限（ジェスチャ必須。型打ちだけでディレクトリは選べない） |

**安全な進行順（必須）**

1. **新コマンドで同等操作を先に用意**（pipe consumer / subcommand。既存 picker 直実行は触らない）
2. **同じ入力で CUI と picker の結果を突き合わせ**（観測可能な副作用・ログ・フォーカス）
3. **一致を確認してから** picker Enter を `submitLine` に切替
4. **直実行を削除**（二重経路を残さない）

**進めないこと:** コマンド面が揃う前に picker 直実行を消す／置き換える。

**family ギャップ（作用 → 想定 surface）**

| Family | CUI 現状 | 不足（例） | 備考 |
|--------|----------|------------|------|
| **session** | `-switch` / `-next` / `-prev` / `-new` / `-setting-name` あり | list Enter → `session -switch <name>` の `submitLine` 再入場 | 最も近い。雛形 |
| **search** | `-list` + `\| open` / `\| jump` + `--into-window` / `--into-group` | （残任意なし・本線完了） | picker Enter は同形行を submit |
| **dom** | `-list`・`-setting` は CUI 可 | `dom -list … \| jump`（`dom.node` path） | jump / link activate が picker 直実行 |
| **setting** | `-set` / `-export` / `-import` / `-bg-import` / `-storage` / … | （列ピッカーは `submitConstructedLine` のみ） | §7 wizard 化済み。FSA／zip／画像はコマンド→UiAction→chooser |
| **tab** | close / reload / `#t:` / `move` / `new-window` / `group add|new|rename|ungroup` / `tab -activate` / `close --window|--group` / `window rename` | （空白 URL の新タブのみ Chrome create 残） | §7 wizard 化済み。preview は非コマンドのまま |
| **bookmark** | `-list` tree / `-remove` / `-move` / `-send` / `open` | （new folder/add サブウィザードは任意） | §7: folder ツリー picker + `submitConstructedLine` |
| **history** | `-list` date tree / `-delete` / `-delete-range` / `open` | | §7: month→day→visit picker + `submitConstructedLine` |

**実装チェック（段階）**

- [x] **7a 追加:** `open` / `jump` pipe consumer + first command。setting `-set`/`-save`/`-cancel`（UiAction）
- [x] **7a:** search `\| open` / `\| jump` · dom `\| jump` · setting `-set`/`-save`/`-cancel`
- [x] **7b 突合:** session / search open·jump / dom jump / setting save·cancel は同一コマンド面（picker は行組み立てのみ）
- [x] **7c 切替:** session / search / dom / setting(save·cancel) Enter → `submitConstructedLine` → `submitLine`
- [x] **7d 削除:** search Enter の `openSearchPickerEntry` 直呼びを除去。dom/setting も submit 経路へ。`map_command.csv` / i18n 更新
- [x] **7e:** tab bulk（`move` / `group add` / `new-window`）+ search destination（`open --into-window` / `--into-group`）。picker は `submitConstructedLine`
- [x] **7f:** tab close/reload/`open --into-window` / `tab -activate` / `close --window|--group` / `group rename|ungroup|new --title|--color` / `window rename` を CUI+submit 化。`:edit` / plain Enter / window close / group-new meta も submit。空白 URL 新タブのみ Chrome create 例外

**手元スモーク（7c 以降）**

- [ ] 各 family: plain `-list` と `… \| browse` の入口が従来どおり
- [ ] 同じ作用を typed のみ / picker Enter のみで実行し、結果が一致する
- [ ] picker 操作後に history / ログへ想定どおりコマンド行が残る（方針どおり）
- [x] 直実行モジュールに残存呼び出しがない（grep: picker Enter 経路は `submitConstructedLine`。例外は空白 URL `tabs.create` と preview）

**参照:** 本会話の整理 · `shared/lib/features/command-line/inter-command/` · `shared/lib/features/picker/open-from-list-result.ts` · pipe consumers（`browse` / `close` 等）· skill `bmxt-add-command`

### 8. Host-blind 徹底（Rust=判定 / TS=表示専門）

**設計 SoT:** `_context/map_command.csv` · `inter-command/vocabulary.ts`（bmxt-host/2）· `verify:host-blind`。  
**意図:** Rust がコマンド意味論（成否・usage・plan）、TS は paint / Chrome effects / opaque UiAction / i18n expand のみ。

**きっかけ（観測）**

- `tab -list --device | browse`（`--device` に id 無し）が本物の usage ではなく `pipe.error.notProducer` に化けた
- 原因: WASM `msgs`→`lines` を TS が無条件成功扱い → パイプ左辺 stdout 抑制 → stream 無しで notProducer
- 暫定修正済み: `segmentOutcomeFromLines`（表示行の `error:` / `usage:` スクレイプ）。**設計復帰ではない**（Phase 1 で撤去対象）

**現状のズレ（規模感）**

| カテゴリ | 規模感 | 代表 |
|---------|--------|------|
| A. 一覧文法の二重パース | ~700 LOC / ~11 modules | `tabs-list-parse.ts` · `search-list-parse.ts` · `list-commands/registry.ts`（Rust `cmd/*.rs` と二重） |
| B. パイプ RHS トークン文法 | ~590 LOC / ~13 modules | `pipe/consumers/*-match.ts` |
| C. 表示文字列からの成否判定 | ~280 LOC / 系統的 | `classify-outcome.ts` · `apply-segment-bundle.ts` |
| D. シェル対話パーサ混在 | ~560 LOC / 要選別 | `*-setting` / exit-list / nav 等 |

`verify:host-blind` は list パーサを allowlist しており、パイプ matcher・行スクレイプはほぼ未監視。

**ホストに残してよいもの:** UiAction/effect の kind 実行、Chrome API、i18n expand、ListResult 取得・整形、実行時失敗（タブ API / WebRTC / cancel）。

**進め方（パーサ削除を IR 拡張より先にしない）**

| Phase | 内容 | 工数 |
|-------|------|------|
| **1** | `DispatchBundle` に計画時 `exitStatus`（必要なら `code`）。Rust helpers が stamp。`normalizeBundle` が `msgs→lines` でも保持。ホストは status 優先。`classifyOutcomeFromLines` は legacy→削除 | **3〜5 日**（~15–25 files · `build:wasm` · codegen カタログ変更なし） |
| **2** | 構造化 list plan（`open_plain_list` / `search_list` の line エコー再パース撤去）。`run-pipe-chain` / `apply-ui-action` は plan から fetch。`matchPlainListCommand` を判定経路から外す | **5〜8 日**（Phase 1 後） |
| **3** | パイプ RHS を WASM 分類（consumer id + flags）。TS `*-match.ts` 撤去。bare / pipe `tab -send` 文法を Rust 単一化 | **6〜10 日** |
| **4** | `verify:host-blind` 厳格化（list allowlist 縮小 · matcher 新設禁止）· 判定経路パーサ削除 · シェル対話パーサは UiAction 済みから縮小 | **3〜5 日** |

**合計**

| 到達点 | Phase | 工数 |
|--------|-------|------|
| 成否を Rust が返す（usage→notProducer の設計的根治） | 1 | 約 0.5〜1 人週 |
| Enter / パイプ左辺が host-blind | 1–2 | 約 2〜2.5 人週 |
| パイプ含む意味論をほぼ Rust 専有 | 1–4 | 約 3.5〜6 人週 |

削除・置換対象の TS 意味論層: 約 **1.5〜2.5 kLOC** + Rust IR/emitter + テスト。中〜大規模（IR 進化必須）。

**後回し（やらない）**

- Chrome/WebRTC 実行時失敗をすべて Rust 判定（ホストしか観測できない）
- IME 候補 UI の全ロジックを Rust 化
- シェル対話パーサの一括削除を Phase 1 と同時

**チェックリスト**

- [x] **8.1:** `DispatchBundle.exitStatus` · Rust stamp（usage=2 / unknown=127 / ok=0）· TS `normalizeBundle` 伝播 · WASM lines は status 優先（行スクレイプは SW 等のフォールバック）
- [x] **8.2:** 構造化 list plan · パイプ左辺 / `OpenPlainList` の再パース撤去（`listPlanFromOpenPlainList` / search_list fields）
- [x] **8.3:** パイプ RHS を WASM 分類（`classify_pipe_consumer`）· `*-match.ts` は WASM ラッパのみ · `matchPipeConsumer` は id 照合
- [x] **8.4:** `verify:host-blind` にパイプ RHS 判定パターン追加 · list allowlist は legacy fallback 用に当面維持
- [x] **暫定→8.1:** パイプ左辺 usage は `exitStatus` で失敗（`segmentOutcomeFromLines(lines, exitStatus)`）
- [x] **暫定:** 単一 compound セグメントの冗長 `[{segment}]` エコー抑制（Family send ログ重複）

**参照:** 本会話の見積もり · `shared/crates/bmxt-core/src/ir.rs` · `shared/lib/features/command-line/compound/classify-outcome.ts` · `scripts/verify-host-blind.mjs`

### 9. Bookmark / History 操作一通り + Family 送信 + バックアップ

**目標:** 専用 first command `bookmark` / `history` でローカル CRUD・ディレクトリバックアップを揃え、Family 向け送信は `--open` / `--save` / `--both` で「タブとして開く」「相手側にブックマーク保存」「両方」を選択可能にする。既存の `search -list --bookmark|--history [--device|--peers]` と `open_tabs` は再利用する。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 送信意味 | **開く + 相手側に保存**。CLI / ピッカーで `--open` / `--save` / `--both` を選択 |
| 既定モード | 省略時は **`--open`**（現行 `tab -send` と同等）。明示で `--save` / `--both` |
| ローカル | 書き込み（BM 作成・削除・移動・フォルダ、履歴 URL/範囲削除） |
| コマンド面 | 専用 `bookmark` / `history`。`search -list --bookmark|--history` は横断検索のまま維持 |
| `tab -send` | URL オープン専用のまま残す。BM 保存は `bookmark -send`（二重実装しない） |
| バックアップ | ローカルディレクトリ（FSAAPI）+ zip ポータブル。主形式は版付き JSON |
| 履歴 peer 削除 | **スコープ外**（破壊的）。peer は一覧・バックアップ復元の対象のみ |
| 履歴 restore | `chrome.history` に任意挿入 API が無い → DB 書き戻しなし。一覧読み込み / `--as-bookmarks` 導線。msgs で明示 |

**現状との差分**

| ある | ない |
|------|------|
| `search -list --bookmark|--history [--device|--peers]` · `| browse` / `| open` / `| tab -send`（URL） · 権限 `bookmarks`/`history` · `search-cache-store` | `bookmarkId` 伝播 · mutate HostEffect · peer `bookmarks.create` RPC · 専用コマンド · ディレクトリバックアップ |

**コマンド面（canonical）**

`bookmark`:

| 形 | 意味 |
|----|------|
| `bookmark -list [--folder <id>] [--device <id>\|--peers]` | ツリー／フラット一覧。ローカル tree は新 Effect。`--peers` は当面 `search_query` 経路に寄せる |
| `bookmark -add <url> [--title …] [--parent <id>]` | 作成 |
| `bookmark -folder <title> [--parent <id>]` | フォルダ作成 |
| `bookmark -remove <id…>` / `… \| bookmark -remove` | 削除（id 必須） |
| `bookmark -move <id…> --parent <id> [--index n]` / pipe | 移動 |
| `bookmark -send <deviceId> [--open\|--save\|--both] [--parent <id>] [--group <title>]` / pipe | Family 送信 |
| `bookmark -backup` / `bookmark -restore` | バックアップ／復元 |
| `bookmark help` | usage |

`history`:

| 形 | 意味 |
|----|------|
| `history -list [<pattern>] [--device\|--peers]` | 既存 history 検索経路へ寄せる plain list |
| `history -delete <url…>` / pipe | URL 削除 |
| `history -delete-range --from <iso> --to <iso>` | 範囲削除 |
| `history -backup` / `history -restore` | エクスポート／一覧復元（DB 書き戻しなし） |
| `history help` | usage |

**データ流**

- Producers: `search -list` scopes / `bookmark -list` / `history -list` → `ListResult` → `bmxtRule`（`bookmark` / `history` / `bookmark.folder`）
- Local HostEffects: `bookmark_create` / `_folder` / `_remove` / `_move` · `history_delete_url` / `_range`
- Family RPC: 既存 `open_tabs` + 新 `bookmarks_import`
- Backup UiAction: FSAAPI / zip（`shared/lib/features/backup/`）

**バックアップ形式（決定）**

```
bmxt-browser-backup/
  manifest.json   # schemaVersion:1, kind, exportedAt, sourceDeviceId
  bookmarks.json  # フルツリー（restore は新規 create）
  history.json    # { url, title, lastVisitTime, visitCount }[]（件数キャップ）
```

**実装チェック（段階）**

- [x] **9.0 語彙土台:** キャッシュに `bookmarkId` / folder 判定を保持（`bookmark-revision.ts`）。adapter / ListResult / `from-list-result` で optionalKeys を埋める。`bmxt-rule.json` に `bookmark.folder`。picker の open-destination を bookmark 行にも開放
- [x] **9.1 ローカル CRUD:** codegen effects（上記）+ handlers + Rust `cmd/bookmark.rs` / `history_cmd.rs`。pipe `| bookmark -remove` / `-move` · `| history -delete`。入力検証必須
- [x] **9.2 Family 送信:** RPC `bookmarks_import` → `bookmarks_import_result` · `applyRemoteBookmarksImport`。UiAction `sync_bookmark_send { device_id, mode, payload }`（mode: `open|save|both`）。`--open`→`open_tabs` · `--save`→import · `--both`→両方（片方失敗でも msgs）
- [x] **9.3 バックアップ:** `shared/lib/features/backup/`（zip 版付き JSON）。`bookmark -backup/-restore` · `history -backup/-restore`（履歴は一覧/`--as-bookmarks`）
- [x] **9.4 文書・検証:** i18n EN+JA · `map_command.csv` / README · `codegen` → `build:wasm` → `verify:manifest` → `verify:host-blind` → `check:generated` → `cargo test -p bmxt-core` → `tsc` → unit

**手元スモーク**

- [ ] ローカル: BM 作成／フォルダ／削除／移動 · 履歴 URL/範囲削除
- [ ] `search -list --bookmark … | bookmark -send <id> --open|--save|--both`
- [ ] Chrome↔Firefox peer で開く／保存／両方
- [ ] `bookmark -backup` / `-restore` · `history -backup` / `-restore`（履歴は DB 非書き戻しを msgs で確認）

**スコープ外（明示）**

- peer 上の履歴削除
- 履歴 DB への完全書き戻し（Chrome API 非対応）
- peer 上での BM 削除／移動 → **§16 `bookmarks_ops`**
- Netscape HTML を主形式にすること（任意 interop は後回し可）

**参照:** plan `bookmark_history_ops` · skill `bmxt-add-command` · `shared/lib/features/search/cache/` · `shared/lib/features/sync/` · `shared/manifest/bmxt-rule.json` · **§16**

### 10. 端末版 BMXt（Rust CLI peer · Family DataChannel）

**目標:** PC ローカル端末（一次: Linux）から、拡張版 BMXt と同じ Family／WebRTC DataChannel コマンドバスで peer ブラウザを操作する。導入は **Rust 単一バイナリ**。複数モニタに散らばったブラウジングを、ブラウザ切替なしに一つの CUI 司令塔へ集約する。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 役割 | CLI は Family の **device（ネイティブ peer）**。ブラウザ API は持たない。操作は拡張のプロンプト窓 peer が実行 |
| 制御面 | **native messaging 不使用**（§6 と同じ）。本線は WebRTC DataChannel + `bmxt-rtc1.` コピペ握手 |
| 初版輸送 | 同一 PC · **host ICE のみ**（§6c 延長）。常時 TURN／クラウドシグナリングは後続 |
| 言語 | 端末製品は **Rust のみ**。拡張側の `RTCPeerConnection` 宿主は TS のまま |
| UI | **ratatui + crossterm**。tab／search リスト picker から。CLI **端末上**の `nav`／`dom` ページオーバーレイ描画は非目標（**遠隔操作は §17**） |
| 配置 | モノレポ `hosts/cli` + `shared/crates/*`。既存 `bmxt-core` とは **クレート境界で区別** |
| ブランチ | **一本の作業ブランチ**で実装段階（下記 10.0–10.5）を順に進める。長期の `cli` 専用分岐は作らない。共有契約は小さく本流へ載せ、CLI 固有は同ブランチ上で積む |

**アーキテクチャ（要約）**

```
hosts/cli (binary)
  → bmxt-core (純 rlib) / CliHostAdapter
  → bmxt-sync-wire · bmxt-family
  → bmxt-peer-rtc (native WebRTC)
       ⇄ DataChannel SyncBusCommand
BMXt 拡張プロンプト窓 (PeerHost · TS RTC · chrome.* 実行)
```

| Crate / path | 役割 |
|--------------|------|
| `shared/crates/bmxt-sync-wire` | `SyncBusCommand` serde・サイズ上限・検証 |
| `shared/crates/bmxt-family` | device id · Family seed · seal/unseal · `bmxt-rtc1.` / `bmxt1.` 互換 |
| `shared/crates/bmxt-peer-rtc` | ネイティブ WebRTC · DataChannel |
| `shared/crates/bmxt-core` | 純 rlib 化（parse／plans／tabs_picker） |
| `shared/crates/bmxt-core-wasm` | 現行 `wasm-bindgen` Facade（拡張がリンク） |
| `hosts/cli` | binary（仮名 `bmxt`）。設定 `~/.config/bmxt/` |

**拡張との契約**

- ワイヤ正本: `shared/lib/features/sync/types.ts` の `SyncBusCommand`（初版は破壊変更しない）
- 接続確立・Family 認証: `rtc-handshake-codec` / `family-crypto` と **バイト／JSON 互換**（fixture で両側緑）
- peer 宿主は現状どおり **プロンプト窓**（窓クローズ＝切断）
- CLI device 表示例: `terminal@<host>`。名簿が terminal device を拒否しないことを確認

**実装チェック（段階）**

- [x] **10.0 契約固定:** `_context/cli-peer/CONTRACT.md` + fixtures（`scripts/cli-peer/gen-family-fixtures.mjs`）。Rust unseal / invite / ping·ack 緑
- [x] **10.1 共有クレート:** `bmxt-sync-wire` · `bmxt-family`（workspace members）
- [x] **10.2 輸送 + 最小 CLI:** `bmxt-peer-rtc` + `hosts/cli`（`bmxt`）。`status` / `sync-setup` / `sync-pair` / `sync-connect` / REPL `ping`。**手元:** 拡張との握手→ping は下記スモーク
- [x] **10.3 バス RPC:** REPL `tabs` / `open` / `close` / `activate` / `search`（chunk 収集）。タイムアウト `SYNC_REMOTE_QUERY_TIMEOUT_MS`
- [x] **10.4a core 分割（実用形）:** `bmxt-core` に `wasm` feature（default on）。CLI は `default-features = false` で純 rlib 利用。拡張 wasm-pack は従来どおり default。専用 `bmxt-core-wasm` クレート分離は任意の後続
- [x] **10.4b CliHostAdapter:** REPL が拡張と同じ文法（`tab -list --peers | browse` 等）。`HostEffect`／`UiAction` → 遠隔 RPC。当時は `nav`／`dom`／握手系は明示案内（**実パリティは §17**）。msgs は共有 EN i18n
- [x] **10.4c TUI picker MVP（初期）:** REPL `tui` → ratatui 一覧（`↑↓` `/` Enter Esc）。フル列レイアウト・tabs_picker reducer 接続は後続
- [x] **10.5 配布手順:** `hosts/cli/README.md` · `hosts/README.md` 追記。`cargo build --release -p bmxt-cli` → `target/release/bmxt`。Linux 一次

**推奨着手順**

1. 10.0 → 10.1（契約）
2. 10.2（握手 + ping）← ここで「端末→ブラウザ」が実在
3. 10.3（tabs／search RPC）
4. 10.4c tab picker 先行。10.4a／10.4b はコマンド行パリティが必要になったら
5. 10.5 配布

**拡張側の追随（必要時のみ・小さく）**

- [ ] 名簿／表示で terminal device を拒否していないことの確認
- [ ] 契約 fixture を CI（`pnpm` / `cargo`）両側に接続
- [x] `hosts/README.md` / `hosts/cli/README.md` に CLI host を追記

**スコープ外（明示）**

- native messaging / CDP / Playwright
- 常時 TURN・クラウドシグナリング（§6b／遠隔段）
- CLI **端末内**への `nav`／`dom` ページオーバーレイ描画（peer 上 overlay の **遠隔駆動は §17**）
- 拡張内 WebRTC スタックの Rust 置換（ブラウザ `RTCPeerConnection` 維持）
- React 版 picker の見た目完全一致

**手元スモーク（段階通過時）**

- [ ] 同一 PC: CLI ↔ Chrome（または Firefox）プロンプト窓で `bmxt-rtc1.` 握手 → `sync -ping`
- [ ] CLI から `tabs_list`／タブ閉じ・アクティブ化・URL open
- [ ] TUI: `tab -list --peers \| browse` 相当で列が開き Enter で遠隔操作
- [ ] プロンプト窓を閉じるとトンネルが落ち、CLI が切断を検知する

**参照:** plan `rust_cli_bmxt` · §6（Family／6c バス）· `shared/lib/features/sync/` · `shared/crates/bmxt-core/` · skill `bmxt-add-command`

### 11. localhost HTTP 待ち受け（自動接続 · CLI listener）

**目標:** 同一 PC で CLI を常設エントリにし、各ブラウザの BMXt プロンプト起動だけで Family DataChannel を再接続する。ブラウザ同士は既存 **mesh** で直結。コピペ／ファイルによる接続確立は **フォールバックとしてすべて残す**。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 輸送 | CLI が **loopback のみ**（`127.0.0.1` / `localhost`）で HTTP 待ち受けを listen。固定ポート **17653** |
| 認証 | 接続確立・hello は **Family 認証必須**（`bmxt-rtc1.` / sealed envelope）。参加情報無しの無関係な localhost は拡張が無視 |
| CSP | `connect-src` に **当該 loopback ポートのみ**追加。一般インターネットへの fetch は禁止のまま（`check:no-fetch` は localhost クライアントのみ許可） |
| host_permissions | `http://127.0.0.1:17653/*` · `http://localhost:17653/*` を必須に追加 |
| 一般 http DOM | **引き続き不可**（`isScriptablePageUrl` は https のみ。localhost を nav/dom/search 対象にしない） |
| Native messaging | **引き続き不使用** |
| フォールバック | `sync -setup` / `-connect` / `-offer` / `-answer` / `-accept` · clipboard · ファイルチケットは現状どおり |
| 役割 | CLI = introducer（常設エントリ）。本線コマンドは WebRTC DataChannel。タブ操作のハブ中継はしない |
| **切断後リトライ** | Family 参加済みかつ **プロンプト窓が生存中**かつ **`sync` on** かつ **`sync-auto-reconnect` on** のとき、door 不通・daemon `-close` / 再スタート後も **`cli-door-retry-ms` で継続リトライ**（成功後も止めない。既接続 no-op。窓閉鎖で終了） |
| **`setting sync`** | `setting -set sync on\|off`（既定 **on**）。**off でも `sync -*` 文法は残す**が、実処理は拒否し案内 msgs（「現在 sync は OFF。試用するなら `setting -set sync on`」系・EN+JA）。手動コマンド削除はしない |
| **`setting sync-auto-reconnect`** | `setting -set sync-auto-reconnect on\|off`（既定 **on**）。off は **背景 door リトライのみ停止**。手動 `sync -*` は `sync` マスタに従う |

**コールドスタート（到達点）**

1. CLI / daemon 起動（Family 参加済み）→ localhost 待ち受け開始  
2. 各ブラウザで BMXt プロンプト窓を開く  
3. 拡張が hello を Family 認証 → offer を POST → answer を apply → DC 開通  
4. mesh でブラウザ同士を自動直結  
5. 以後、プロンプトを開いたまま daemon を落としても、door が戻れば **自動再握手**（手動で窓を開き直す必要なし）

初回の Family／CLI 参加（シード・招待）は従来どおり手動。WebRTC はプロセスまたぎ保持不可のため「自動再握手」になる。
**API（契約概要）**

| メソッド | パス | 内容 |
|----------|------|------|
| `GET` | `/` | 人向け案内 HTML（任意） |
| `GET` | `/v1/hello` | Family 認証付き hello（無関係なサービスの排除） |
| `POST` | `/v1/handshake/offer` | body: `{ sealedOffer: "bmxt-rtc1.…" }` → `{ sealedAnswer: "bmxt-rtc1.…" }` |

**実装チェック**

- [x] **11.0** `_context/cli-peer/CONTRACT.md` · todo 本節 · 固定ポート定数の両側共有
- [x] **11.1** CLI: loopback HTTP listener（hello + offer→answer）· `BusClient` 複数 peer attach · REPL 常時待ち受け
- [x] **11.2** 拡張: host_permissions + `connect-src` ピンポイント · `handshake/localhost/` クライアント（Family 認証）
- [x] **11.3** プロンプト起動時オートリトライ再接続 · 接続済みなら no-op · 失敗時は黙ってフォールバック可能（**初回成功で停止する旧挙動**）
- [x] **11.3b 切断後リトライ継続（契約済）:** Family 参加 + プロンプト生存中 + `sync`/`sync-auto-reconnect` on なら成功後もループ継続。daemon `-close` / 再スタート後に door が戻れば再握手。`CONTRACT.md` invariant 3 · 間隔 `cli-door-retry-ms`
- [x] **11.3c sync 設定ゲート（契約済）:** `setting -set sync on|off` · `sync-auto-reconnect on|off`（拡張+CLI・既定 on/on）。`sync off` 時も `sync -*` は残すが実処理は拒否＋案内 msgs（EN+JA）。`CONTRACT.md` invariant 4
- [x] **11.4** i18n（EN+JA）· README / hosts/cli README · `check:no-fetch` allowlist
- [ ] **手元:** CLI 起動 → Chrome/Firefox で BMXt 窓のみ → ping / mesh。コピペ経路も退行なし
- [ ] **手元（11.3b）:** プロンプトを開いたまま `daemon -close` → `-start` → 手動で窓を開き直さずに peer が戻る
- [ ] **手元（11.3c）:** `setting -set sync off` 後に `sync -setup` 等が案内のみで副作用なし · `sync on` で復帰

**スコープ外**

- ローカル CA / HTTPS CLI  
- Native messaging  
- `http://*/*` 全面解禁  
- クラウドシグナリング / STUN/TURN  
- プロンプト窓を開かずに SW だけで peer 宿主化  

**参照:** §6c · §10 · `shared/lib/features/sync/handshake/` · `hosts/cli/`

### 12. BMXtCLI — i18n / `setting` コマンドパリティ

**目標:** 端末版 CLI（`hosts/cli` · バイナリ `bmxt`）でも拡張と同じく **EN/JA i18n** と、可能な限り同じ **`setting` CUI**（`-list` / `-set` / `-save` / `-cancel`）を使えるようにする。ブラウザ UI（`| browse` ピッカー・FSA・chrome.storage）は持たず、ディスク上の CLI 専用ストアで完結する。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| ストア | 拡張の `chrome.storage` / FSA とは **独立**。CLI 専用ディレクトリに拡張 export と同形の **`settings.json` v2** |
| ディレクトリ | **`~/.config/bmxt/bmxt-cli-ui-settings/`**（BMXtCLI の UI 設定だと一目で分かる名前。Family 用 `~/.config/bmxt/config.json` とは別） |
| バンドル | 拡張の `bmxt-ui-settings/` と **同レイアウト**（`settings.json` + 任意の背景画像）。後から zip/dir で拡張と行き来可能 |
| コマンド意味 | 既存 `bmxt-core` の `setting` UiAction をそのまま適用（新文法は作らない） |
| locale 優先順 | **committed `settings.locale` → env（`LC_ALL` / `LC_MESSAGES` / `LANG`）→ `en`** |
| スコープ外（当面） | `setting -list \| browse` ピッカー、FSA / IndexedDB、snapshot vault UI、Family sync 案内行、appearance ライブプレビュー |

**アーキテクチャ（要約）**

```
REPL line
  → bmxt-core run_line → UiAction setting_*
  → CliHostAdapter（draft インメモリ）
  → ~/.config/bmxt/bmxt-cli-ui-settings/settings.json
  → ランタイム locale → msgs.rs（共有 i18n JSON）
```

| Path / crate | 役割 |
|--------------|------|
| `shared/crates/bmxt-ui-settings`（新規） | `settings.json` v2 の load/save/normalize（拡張 TS と意味揃え） |
| `hosts/cli/src/msgs.rs` | namespace 拡充 · ランタイム locale |
| `hosts/cli/src/adapter.rs` | `SettingSet` / `SettingSave` / `SettingCancel` / `OpenPlainList(setting)` |
| `shared/lib/features/setting/setting-cui-apply.ts` | 拡張側 `host-ui` `-set` を `auto`/`desktop`/`mobile` に修正（両ホスト一致） |

**実装チェック（段階）**

- [x] **12.0 契約:** 本節 + ディレクトリ名 `bmxt-cli-ui-settings` 固定。plan / README にパスを明記
- [x] **12.1 i18n + locale 永続:** `bmxt-ui-settings` クレート · locale 優先順 · `setting.json` 等 namespace 拡充 · adapter/main の直書き英語を `t_cli` 化 · Rust 単体テスト
- [x] **12.2 `setting` CUI（スカラー）:** `-list` 印刷 · `-set` draft · `-save` / `-cancel` / `-exit` · キー `locale` / `edit-picker` / `ime-candidate-help` / `search-legend` / `host-ui`（CLI は値保存のみ）· `| browse` は非対応 msgs
- [x] **12.3 拡張追随:** `setting-cui-apply` の `host-ui` を現行ドメイン（`auto`/`desktop`/`mobile`）へ修正 · unit 更新
- [x] **12.4 ドキュメント:** `hosts/cli/README.md` · root README Terminal CLI 節 · 本節チェック更新
- [ ] **12.5（後続）appearance / export-import:** 色・フォント・画像パス · 拡張と同形 zip/dir 往復。任意で `BMXT_CLI_UI_SETTINGS_DIR` 上書き

**手元スモーク**

- [ ] `setting -list` が `bmxt-cli-ui-settings` の committed 値を印刷する
- [ ] `setting -set locale en` → `-save` 後、msgs / バナーが英語になる（再起動後も維持）
- [ ] `-set` 後 `-cancel` で破棄されディスクに書かれない
- [ ] `setting -list | browse` が CLI 非対応案内になる（tabs の browse は退行なし）
- [ ] 拡張側 `setting -set host-ui desktop` が通る（12.3）

**参照:** plan `cli_setting_i18n` · §10 · §11 · skill `bmxt-i18n` · skill `bmxt-ui-settings` · `hosts/cli/` · `shared/lib/features/setting/`

### 13. POSIX 実行契約（拡張 + CLI · LLM ワンショットの土台）

**目標:** LLM ワンショット（§14 `bmxt exec`）の前段として、拡張と CLI のコマンド実行 I/O を **BMXt POSIX Profile** で揃え、機械可読な **stdout / stderr / 数値 exit** を同じ意味表にする。契約上は POSIX 風の **バイトストリーム（UTF-8・改行区切りが既定）のスナップショット** として記述する。配信は当面 **完了バッファ** で足りる。

**現状（ギャップ）**

| 層 | 拡張 | CLI |
|----|------|-----|
| exit | P1（0 / 1 / 2 / 127）・`exit-status.ts` / core 定数あり | 同定数は使うが経路ごとにばらつき |
| stdout / stderr | `CommandOutput` / `SegmentOutcome` / `encodeLogLine` あり。適用が `lines`（merged）寄り・`channel` 任意になりがち | `println!` / `eprintln!` 散在。結果と診断の境界が契約化されていない |
| 実行結果 | `SegmentOutcome` ≈ `CommandOutput` | `RunOutcome { exit_status }` + 副作用 print |
| 非対話 | N/A（UI 対話） | handshake / TUI が混在し得る（§14 で禁止する前提の整理が未了） |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 主目的 | **§14 LLM ワンショットの土台**。拡張・CLI が同じ I/O 意味を語れること |
| モデル | 1 実行 = `stdout`（結果）+ `stderr`（診断）+ 終端後の `exit`（0/1/2/127） |
| 正本 | 既存拡張 Profile（`command-output.ts` · `exit-status.ts` · `SegmentOutcome` · `posix-profile` conformance · README Profile 節）を種とし、CLI を同じ意味論へ寄せる |
| 配信 | **完了バッファ**（配列／一括 sink）。真のインクリメンタル配信は **本節スコープ外・後日**（下記） |
| 拡張の深さ | チャネル一次情報化と patch 整合まで。大規模 Writer フレームワークや全コマンド改装はしない |
| CLI | コマンド結果を集約してから OS FD / REPL print へ。`Interactive`（REPL）と `NonInteractive`（§14 exec）を分離。インフラ `eprintln!` をコマンド stderr に混ぜない |
| スコープ外（本節） | WASM `run` の chunk 化、SW MessagePort 逐次、DataChannel chunk プロトコル、端末ログのライブ追記 UX、NDJSON 第一出力、OS パス redirect、外部プロセス起動 |

**アーキテクチャ（要約）**

```
BMXt grammar line
  → bmxt-core（文法 / DispatchBundle / exit）
  → ホスト実行結果 { stdout[], stderr[], exit }
       ├─ 拡張: encodeLogLine → session log（表示投影）
       └─ CLI: 集約バッファ → OS stdout/stderr（REPL print も同シンク）
  → §14 bmxt exec が CLI シンクを消費
```

| Path | 役割 |
|------|------|
| `shared/lib/features/command-line/command-output.ts` | `CommandOutput` / `LogChannel` / encode |
| `shared/lib/features/command-line/compound/exit-status.ts` | exit 定数表 |
| `shared/lib/features/command-line/compound/types.ts` | `SegmentOutcome`（stdout/stderr 一次 · `lines` は投影） |
| `tests/unit/features/command-line/conformance/posix-profile.test.ts` | Profile conformance |
| `hosts/cli/src/adapter.rs` | 結果集約 · Interactive / NonInteractive |
| `_context/cli-peer/CONTRACT.md` | ホスト横断 I/O 契約（§14 IPC と併記） |

**実装チェック（段階）**

- [x] **13.0 契約:** 本節 · stdout/stderr/exit 表 · 非対話時のチャネル規則 · 「完了バッファで足りる／インクリメンタルは後日」を `CONTRACT.md` に固定
- [x] **13.1 拡張:** セグメント完了時は stdout/stderr/exit を一次情報にする · `appendLogLines` / `SessionPatch` でチャネルを落とさない · `lines` は表示投影のまま
- [x] **13.2 CLI:** コマンド出力をバッファ集約してから sink · REPL=`Interactive` · インフラログとコマンド stderr を分離（§14 の NonInteractive 前提）
- [x] **13.3 conformance:** 成功一覧 → stdout・exit 0 / usage・parse → stderr・exit 2 / 未知 → 127 / 失敗で stdout を汚さない、を拡張 unit + CLI 側で検証
- [x] **13.4 ドキュメント:** README BMXt POSIX Profile に「CLI も同一意味」· 本節と §14 の前後関係を明記

**手元スモーク**

- [ ] 拡張: usage / 未知コマンドが stderr 色（または同等チャネル）で出る · compound / pipe / `| browse` が退行しない
- [ ] CLI REPL: `tab -list` 等の結果が従来どおり見え、handshake / `| browse` が Interactive で動く
- [ ] CLI: 意図的に stderr へ出した診断が結果行と FD 上で分離できる（またはテストで同等を確認）

**後日（参考 · 本節の完了条件に含めない）— 真のインクリメンタル配信**

大容量一覧・長い search 等向け。完了バッファ契約の **同じ口**（stdout/stderr/exit）のまま、中身だけ逐次化する。

| 候補順 | 内容 |
|--------|------|
| 1 | §14 exec IPC のチャンク転送（常駐 → exec クライアント） |
| 2 | DataChannel の tabs/search chunk |
| 3 | 拡張端末の逐次ログ |
| 4 | パイプ `BmxtRuleStream` の lazy / NDJSON 投影 |
| 5 | WASM 境界のストリーム化（最後・または見送り） |

消費側が完了待ちバッファする限り LLM 体感は変わらない点、短いコマンドでは投資対効果が低い点に注意。

**参照:** plan `posix_i_o_foundation` · Archive 旧 §10（Profile 公開）· §14 · `shared/lib/features/command-line/` · `hosts/cli/src/adapter.rs` · `_context/cli-peer/CONTRACT.md`

### 14. BMXtCLI — ワンショット実行（LLM / 非対話）

**前提:** §13（POSIX 実行契約）で拡張・CLI の stdout/stderr/exit 意味が揃っていること。

**目標:** LLM エージェントやシェルスクリプトが、対話 REPL なしで **1 行（または少数行）の BMXt 文法**を実行し、stdout / stderr と **数値 exit status** を受け取れるようにする。拡張プロンプトと同じ `bmxt-core` 意味を保つ。

**現状（未対応）**

| 項目 | 内容 |
|------|------|
| 入口 | clap は `status` / `sync-*` / `repl` 等のみ。文法コマンドは **REPL 内 `CliHostAdapter::run_line` のみ** |
| 接続 | タブ操作等は Family DataChannel 必須。localhost 待ち受け（§11）は **常駐 CLI プロセス**が宿主 |
| 対話依存 | 握手の code/file 確認（§12 周辺）等が stdin 待ち。非対話では事前設定必須 |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 入口 | `bmxt exec -- '<line>'`（および任意で複数 `--` 引数／stdin 1 行モード）。短別名 `-c` は後続でも可 |
| 実行核 | 既存 `CliHostAdapter::run_line` をそのまま呼ぶ（新文法・別パーサは作らない） |
| 接続モデル | **常駐前提（推奨）:** 先に `bmxt` / `bmxt repl`（localhost 待ち受け起動済み）を動かし、`exec` は同一マシンの常駐へ **コマンドだけ送って終了**。ワンショットプロセス単体で WebRTC を張り直して即切断する経路は非推奨（LLM 多段呼び出しに向かない） |
| IPC | 常駐 ↔ `exec` は **loopback のみ**（既存待ち受けポート近傍、または Unix domain socket）。Family 認証／ローカル認証の要否は 14.0 で契約固定 |
| 非対話ルール | `exec` 中は握手 ask / zenity 等を **禁止**。未接続・未設定は明確な stderr + 非 0 exit。`handshake-delivery` 等は事前 `setting` / `config.json` で済ませる |
| 出力 | §13 契約どおり stdout = コマンド結果行、stderr = 診断。exit = `bmxt-core` の exit status をプロセス終了コードへ伝播（当面は完了バッファ） |
| スコープ外（当面） | TUI / `| browse` ピッカー、対話 handshake ウィザード、常駐なしでの完全自己完結 peer 起動、真のインクリメンタル配信（§13 後日） |

**アーキテクチャ（要約）**

```
常駐: bmxt repl (+ localhost listener §11)
         ↑ loopback IPC（契約は 14.0）
ワンショット: bmxt exec -- 'tab -list --peers'
         → CliHostAdapter::run_line（常駐側 · NonInteractive · §13 シンク）
         → stdout / stderr / exit
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/main.rs` | clap `exec` / `-c` |
| `hosts/cli/src/adapter.rs` | 既存 `run_line`（§13 の集約シンクを再利用） |
| `hosts/cli/src/door.rs` または新規 IPC モジュール | 常駐へのコマンド投入 |
| `_context/cli-peer/CONTRACT.md` | exec IPC 契約・非対話制約 |

**実装チェック（段階）**

- [x] **14.0 契約:** 本節 · IPC 形（HTTP on door vs UDS）· 認証 · タイムアウト · 非対話エラー表を `CONTRACT.md` / 本節に固定（§13.0 の I/O 表を参照）
- [x] **14.1 常駐側:** 待ち受けまたは専用 endpoint で「1 行実行 → 結果 + exit」を受け付け（既存 hub / adapter 再利用）
- [x] **14.2 クライアント:** `bmxt exec -- '…'` · 未常駐時は分かりやすい失敗 · exit 伝播
- [x] **14.3 非対話ガード:** handshake ask / GUI pick を `exec` 経路で起動しない · i18n msgs
- [x] **14.4 ドキュメント:** `hosts/cli/README.md` · root Terminal CLI · LLM 利用例（接続済み前提）
- [x] **14.5 MCP stdio ファサード:** `bmxt mcp`（`rmcp`）· `/v1/exec` 委譲 · 型付き tools + `bmxt_run` · CONTRACT / README（EN+JA）
- [ ] **14.6（任意）:** stdin 複数行バッチ · JSON 結果ラッパ · `-c` 別名 · door 上 Streamable HTTP MCP

**手元スモーク**

- [ ] 常駐 `bmxt` + ブラウザ peer 接続済み → `bmxt exec -- 'sync -status'` が非 0 でなく終わる
- [ ] `bmxt exec -- 'tab -list --peers'` が REPL と同じ一覧を stdout に出し、プロセスが終了する
- [ ] 常駐なしで `exec` → 明確なエラー + 非 0（ハングしない）
- [ ] `exec` 中に code/file の対話プロンプトが出ない
- [ ] 不正行で misuse 相当の exit になる
- [ ] `bmxt mcp` → `tools/list` に型付き tools が出る · 常駐なし `bmxt_run` は `isError`

**参照:** §10 · §11 · §12 · §13 · `hosts/cli/` · `hosts/cli/src/adapter.rs` · `_context/cli-peer/CONTRACT.md`

### 15. BMXt POSIX Profile — 追加時の規格強制（ゲート）

**前提:** §13（I/O 契約）· §14（`bmxt exec`）でホスト横断の **口**（stdout / stderr / exit）は揃っている。本節は、今後のコマンド・機能追加が契約から外れないよう **機械チェック／経路集約で守らせる**。

**目標:** 「新機能を書けば自動で Profile 準拠」までは求めないが、逸脱を CI / conformance / lint で検知できる状態にする。IEEE 1003.1 準拠ではなく **BMXt Profile の規律維持**。

**製品方針（決定済み）**

| # | 規律 | 強制の強さ（現実解） |
|---|------|----------------------|
| 1 | **exit は core 定数のみ**（`0/1/2/127` · TS `exit-status.ts` / Rust `bmxt_core::ir::EXIT_*`） | 高 — マジックナンバー禁止 + unit/conformance |
| 2 | **成功行 → stdout、usage/error → stderr** | 中〜高 — 集約経路で exit により振り分け + ゴールデン。文言スクレイプの完全禁止はしない |
| 3 | **対話 UI は Interactive のみ**（`\| browse` · TUI · handshake ask / zenity） | 高 — `InteractionMode` ガードを入口に集約（§14 NonInteractive 既存） |
| 4 | **CLI コマンド出力は `CommandIo` のみ**（adapter 経路の直 `println!` / `eprintln!` 禁止。インフラログは `repl_log` 等に限定） | 高 — `hosts/cli` の lint / CI grep |
| 5 | **パイプは閉じた consumer / `bmxtRule` のみ**（未知 consumer は misuse、勝手な FD パイプは作らない） | 高 — レジストリ + conformance 強化 |

**アーキテクチャ（要約）**

```
新コマンド / 変更
  → bmxt-core（exit 定数 · DispatchBundle）
  → ホスト: stdout/stderr 振り分け（SegmentOutcome / CommandIo）
  → 対話入口: InteractionMode ガード
  → CI: Profile conformance · CLI print grep · pipe registry
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/crates/bmxt-core` · `exit-status.ts` | exit SoT |
| `command-output.ts` · `CommandIo` · `classify-outcome.ts` | チャネル振り分け |
| `hosts/cli/src/adapter.rs` · `command_io.rs` | Interactive / NonInteractive · 直 print 禁止対象 |
| `pipe/consumers/` · `bmxt-core` pipe_consumer | 閉じた consumer |
| `tests/.../posix-profile.test.ts` · `hosts/cli` posix_io tests · verify/CI | ゲート |

**実装チェック（段階）**

- [x] **15.0 契約:** 本節 5 規律を `CONTRACT.md`（または Profile 節）に「追加時必須」として追記。skill `bmxt-add-command` へチェックリスト反映
- [x] **15.1 exit 定数:** ホスト／コマンド追加で生の `1`/`2`/`127` を避け `EXIT_*` のみ。既存の散在を棚卸し + unit
- [x] **15.2 チャネル振り分け:** 成功一覧は stdout・診断は stderr のゴールデン（拡張 + CLI）。集約経路以外からの「結果 print」を減らす
- [x] **15.3 Interactive ガード:** NonInteractive（`exec`）入口で browse / TUI / ask が起動しないことをテスト固定。新規対話 UI は `InteractionMode::Interactive` 分岐必須
- [x] **15.4 CLI `CommandIo`:** `hosts/cli/src/adapter.rs`（およびコマンド結果経路）で直 `println!`/`eprintln!` を禁止する CI grep または clippy 相当。インフラ用は allowlist
- [x] **15.5 パイプ閉じ語彙:** 未知 consumer → exit 2 の conformance 維持。新 consumer はレジストリ + `bmxtRule` kind のみ（skill / codegen と連携）

**スコープ外（本節）**

- 真のインクリメンタル配信（§13 後日）
- 全コマンドの Writer フレームワーク大改装
- OS パス redirect / 外部プロセス / POSIX shell 互換

**参照:** §13 · §14 · plan `posix_i_o_foundation` · skill `bmxt-add-command` · `_context/cli-peer/CONTRACT.md` · `tests/unit/features/command-line/conformance/posix-profile.test.ts`

### 16. CLI bookmark/history パリティ + 拡張残ギャップ

**前提:** §9（拡張側 `bookmark` / `history` 本線完了）· §10（CLI = ブラウザ API なし・Family DataChannel）· §7（picker = コマンド組み立て）· §15（POSIX Profile ゲート）。

**目標:** CLI peer で tabs 相当に bookmark / history を操作できるようにし、拡張側の残ギャップ（picker send モード · peer `bookmarks_ops` · スモーク）を閉じる。コマンド文法は既存 `bmxt-core` のまま。picker は引き続き `submitConstructedLine` のみ。

**現状ギャップ**

| 面 | 状態 |
|----|------|
| 拡張 `bookmark` / `history` | CRUD · picker · backup · `bookmarks_import`（TS）まで実装済 |
| CLI | `tab` のみフル。`OpenPlainList` / `OpenPicker` の `bookmark`/`history` は `listLimited` / `pickerLimited`。`--peers` 経由の flat `search_query` のみ可 |
| Wire | TS に `bookmarks_import` あり。**Rust `bmxt-sync-wire` / CLI `BusClient` 未移植**。`bookmarks_ops` 未着手 |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| CLI 在庫 | ローカル Chrome 無し → bare `bookmark -list` / `history -list` は接続 peer へ fan-out（初段は既存 `search_query`） |
| 一覧の初段 | **flat のみ**。フォルダ／日付ツリー TUI · 専用 `bookmarks_list` RPC は後段（16.7） |
| peer BM 変更 | **`bookmarks_ops`** を新設（`tabs_ops` 同型: create / create_folder / remove / move）。拡張 handler + CLI effect を同じ RPC に載せる |
| peer history delete | **作らない**（§9 どおり）。CLI の `history -delete*` は当面 unsupported / misuse |
| 送信 | `bookmark -send --open\|--save\|--both` を CLI でも実装（`open_tabs` + `bookmarks_import`） |
| スコープ外 | CLI backup/restore · `window` first-command 拡張 · downloads 等の未着手 API · 真のインクリメンタル配信 |

**アーキテクチャ（要約）**

```
CLI / 拡張 同一文法（bmxt-core）
  → DispatchBundle（OpenPlainList / SyncBookmarkSend / Bookmark* effects）
  → CLI adapter:
       list  → search_query fan-out（flat）→ stdout / Interactive browse → open_tabs
       send  → open_tabs_on / bookmarks_import_on
       mutate → bookmarks_ops_on（接続 peer）
  → 拡張:
       picker send モード UI → submitConstructedLine
       apply-remote-bookmarks-ops ← DataChannel
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/adapter.rs` | `list_id` bookmark/history 許可 · SyncBookmarkSend · Bookmark* → RPC · pipe consumers |
| `hosts/cli/src/bus.rs` | `bookmarks_import_on` · `bookmarks_ops_on` |
| `shared/crates/bmxt-sync-wire` | `bookmarks_import` / `_result` · `bookmarks_ops` / `_result`（TS と同期） |
| `shared/lib/features/sync/types.ts` · `adapters/webrtc-command-bus.ts` | 拡張側 wire · waiter |
| `shared/lib/features/sync/bus/apply-remote-bookmarks-ops.ts`（新） | peer 上 `chrome.bookmarks.*` |
| `shared/lib/features/bookmark/` · `picker/build-picker-command-line.ts` | picker `--save`/`--both` UI |
| `SyncRemoteSearchHit` | optional `bookmarkId` / `parentId`（remove/move の id 手渡し） |

**実装チェック（段階）**

- [x] **16.0 契約:** 本節方針を `_context/cli-peer/CONTRACT.md`（または本節参照）に追記。§9 スコープ外の `bookmarks_ops` を本節へ移管済みであること
- [x] **16.1 拡張 picker send モード（A1）:** bookmark picker から `--open\|--save\|--both` を選択可能。typed CUI と同形行を `submitConstructedLine`
- [x] **16.2 CLI flat 一覧（B1）:** `OpenPlainList` / `OpenPicker` で `list_id` ∈ {bookmark, history} を許可し `search_query` へ寄せる。Interactive flat browse → `open_tabs`。NonInteractive は stdout のみ。i18n `listLimited` / `pickerLimited` 更新
- [x] **16.3 CLI Family send（B2）:** Rust wire に `bookmarks_import` / `_result` · `BusClient` · adapter `UiAction::SyncBookmarkSend`（`--open`/`--save`/`--both`）。pipe `| bookmark -send` は URL materialize 後に同経路
- [x] **16.4 peer `bookmarks_ops`（B3 · 拡張+CLI）:** wire（TS+Rust）· `apply-remote-bookmarks-ops` · search hit に optional `bookmarkId` · CLI の `BookmarkCreate`/`_Folder`/`_Remove`/`_Move` → `bookmarks_ops_on` · pipe `BookmarkSend`（Remove/Move/Add は HostEffect 経路）
- [x] **16.5 検証（A2）:** `apply-remote-bookmarks-ops` unit · `check:cli-command-io` · `verify:host-blind` · `cargo check -p bmxt-cli` · `tsc`。§9 手元スモーク（ローカル CRUD · send · Chrome↔Firefox · backup）は下記「手元スモーク」で実施
- [ ] **16.6（任意）:** bookmark picker の add / new-folder ウィザード（§7 任意の続き · `submitConstructedLine` のみ）
- [ ] **16.7（後続・必須でない）:** 構造化 `bookmarks_list` RPC · フォルダ／日付ツリー plain print · ratatui ツリー TUI

**手元スモーク**

- [ ] 拡張: picker から `bookmark -send <id> --save` / `--both` が history/ログに残り、peer で期待どおり動く
- [ ] CLI: `bookmark -list` / `history -list` が接続 peer の flat 一覧を stdout に出す
- [ ] CLI Interactive: `bookmark -list | browse` → Enter で peer に URL open
- [ ] CLI: `bookmark -send <deviceId> --open|--save|--both <url…>` 成功
- [ ] CLI: `bookmark -add` / `-folder` / `-remove` / `-move` が `bookmarks_ops` 経由で peer に反映
- [ ] CLI: `history -delete*` が明確に unsupported（ハングしない）
- [ ] `bmxt exec -- 'bookmark -list'` が NonInteractive で一覧のみ（browse なし）

**スコープ外（本節）**

- peer 履歴削除 · 履歴 DB 書き戻し
- CLI 上の `bookmark|history -backup/-restore`（拡張 FSA のまま）
- `window` の list/manage first-command 化（既存 `tab` / `close --window` で足りる）
- downloads / cookies / browsingData / readingList / `chrome.sessions`
- 16.7 完了前のツリー TUI 必須化

**参照:** §7 · §9 · §10 · §15 · `hosts/cli/src/adapter.rs` · `shared/crates/bmxt-sync-wire` · `shared/lib/features/sync/` · `shared/lib/features/bookmark/` · skill `bmxt-add-command` · `_context/cli-peer/CONTRACT.md`

### 17. CLI `aboutbmxt` / `dom` / `nav`（probe · DOM 取得 · overlay 遠隔操作）

**前提:** §10（CLI = ブラウザ API なし・Family DataChannel · 端末上 overlay 非描画）· §13–15（POSIX / Interactive ガード）· §16（CLI list/browse / wire 拡張の型）。plan `cli_dom_nav_about`。

**目標:** 拡張にある `aboutbmxt` / `dom` / `nav` を CLI から使えるようにする。DOM はワンショット（LLM/`bmxt exec`）優先。人間向けは `dom -wizard`。nav は **サイト上の overlay 動作は拡張と同じ**にし、CLI は WebRTC 経由で命令を注入して肩代わりする。

**現状ギャップ**

| 面 | 状態 |
|----|------|
| 拡張 `aboutbmxt` / `dom` / `nav` | welcome · capability probe · DOM scrape · nav overlay（`nav-tab-bridge`）実装済 |
| CLI | `OpenWelcomePage` 拒否 · `DomList` / `ProbeCapabilities` 汎用 unsupported · `NavArm`/`NavDisarm`/`NavConfirmClose` → `uiUnsupported` |
| Wire | **`probe_capabilities` / `dom_list` / `nav_control` 未存在**（`SyncBusCommand` に載せ替えが必要） |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| `aboutbmxt` | CLI ローカル: welcome URL を stdout（Interactive なら `$BROWSER` / `xdg-open` 試行）。`-system`: CLI 自己診断 + **接続 peer へ `probe_capabilities` 新 RPC** |
| `dom` ワンショット | `dom -list --device <id> --tab <tabId> [--document\|--viewport] [--html\|--react] …` → RPC → **stdout に DOM 行**（LLM/シェル向け）。欠落は exit 2 |
| `dom -wizard` | **第二コマンド**（Interactive のみ）。① peer 番号選択 → ② tab 番号選択 → ③ document/viewport → ④ html/react → 取得してログ |
| `dom --with` 完全再現 | **本節スコープ外**（semantic menu / Alt 連動は拡張のまま） |
| `dom \| jump` | **後続**（本節必須にしない） |
| `nav` | CLI **端末に overlay を描かない**。`nav -enter` で peer(+tab) 選択 → RPC `nav_control start` → **raw キー転送ループ**。`nav -exit` で `stop`。サイト UI 上の見え方は拡張プロンプト操作と同等 |
| `nav -windowclose` | 確認後、peer の window close（`tabs_ops` / 対象 window 解決） |
| NonInteractive | `-wizard` / `nav -enter` キーループは拒否（§14／§15 どおり） |
| 宿主 | RPC 実行は **拡張プロンプト窓**（既存 search/tabs と同様。SW-only では CS inject / WebRTC 文脈が足りない） |

**アーキテクチャ（要約）**

```
CLI
  aboutbmxt [-system] → (local URL / self-diag) + probe_capabilities RPC
  dom -list …          → dom_list RPC → stdout lines
  dom -wizard          → Interactive 4 段 → dom_list RPC → stdout
  nav -enter / -exit   → nav_control (start|key|stop|…) RPC
       ⇄ DataChannel SyncBusCommand
拡張プロンプト窓
  probe → runCapabilityReport
  dom_list → captureDom* (tab_id / scope / flavor)
  nav_control → nav-tab-bridge / run-nav-inject（既存 overlay）
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/crates/bmxt-sync-wire` · `shared/lib/features/sync/types.ts` | `probe_capabilities` · `dom_list` · `nav_control` (+ result) |
| 拡張 UI bus ハンドラ | prompt 宿主で上記 RPC を実行 |
| `hosts/cli/src/dom_nav_host.rs` · `adapter.rs` | **CLI 専用** `dom -list --device/--tab` · `dom -wizard`（共有コア文法には載せない） |
| `hosts/cli/src/adapter.rs` · `bus.rs` · `tui.rs` | about / dom oneshot+wizard / nav キー転送 |
| `_context/cli-peer/CONTRACT.md` | 新 RPC · 「端末 overlay 非描画 / 遠隔 nav 可」 |

**実装チェック（段階）**

- [x] **17.0 契約:** 本節方針を `CONTRACT.md` に追記。§10「overlay 非目標」を **端末描画非目標／遠隔操作は本節** に整合
- [x] **17.1 Wire:** TS+Rust に `probe_capabilities` / `dom_list` / `nav_control`（+ result）。巨大 HTML は行数 soft-cap + **`dom_list_chunk`**（search と同型）
- [x] **17.2 拡張 handlers:** prompt bus で probe · `captureDom*` · `nav-tab-bridge` へディスパッチ
- [x] **17.3 `aboutbmxt` CLI:** welcome URL · `-system` = 自己診断 + peer probe。拒否メッセージ撤去
- [x] **17.4 `dom` CLI 入口:** 共有コアは拡張どおり据え置き。CLI host が `dom -list --device/--tab` · `dom -wizard` を横取り（peer RPC）
- [x] **17.5 `dom` CLI:** oneshot → stdout · `-wizard` 4 段（番号選択）· NonInteractive で wizard 拒否
- [x] **17.6 `nav` CLI:** `-enter` キー転送 · `-exit` · `-windowclose` は hint（misuse）· NonInteractive 拒否
- [x] **17.7 検証:** i18n EN+JA · `cargo test -p bmxt-core` · `cargo check -p bmxt-cli` · README / map_command.csv（手元スモークは下記）

**手元スモーク**

- [ ] `aboutbmxt` が URL を出し、Interactive でブラウザが開く（または URL のみで足りる）
- [ ] `aboutbmxt -system` が CLI 行 + 接続 peer の OK/NG 行を stdout に出す
- [ ] `bmxt exec -- 'dom -list --device <id> --tab <n> --html'` が DOM 行のみ（対話なし）
- [ ] REPL: `dom -wizard` で peer→tab→scope→flavor 後にログへ DOM
- [ ] REPL: `nav -enter` 後、キー操作が peer ページ overlay に反映 · `nav -exit` で消える
- [ ] `bmxt exec` で `dom -wizard` / `nav -enter` が明確に拒否（ハングしない）

**スコープ外（本節）**

- CLI 端末内へのページオーバーレイ HUD 描画
- `dom -list --with` の拡張フル UX（semantic menu / ビューポート連動フィルタ）の完全移植
- `dom \| jump` pipe（後続）
- `session` / `translate` / `tutorial` / `group` / `snapshot` 等の別ギャップ
- peer history delete

**参照:** plan `cli_dom_nav_about` · §10 · §13–15 · `shared/lib/features/dom/` · `shared/lib/features/nav/nav-tab-bridge.ts` · `shared/lib/features/capability/` · `hosts/cli/` · skill `bmxt-add-command` · `_context/cli-peer/CONTRACT.md`

### 18. CLI `nav`/`dom` ウィザードを ratatui picker 化し、picker を独立ディレクトリへ

**前提:** §17（`nav_control` / `dom_list` RPC · CLI host 専用 wizard · 共有コアの `nav`/`dom` 表示仕様は変えない）· §10（端末 overlay 非描画）· §14–15（Interactive のみ）。plan `cli_nav_picker_wizard`。

**目標:**

1. `nav -enter` を `dom -wizard` と同様、**実施ピア選択 → 実施ページ（tab）選択**のウィザードにする
2. 各選択は `tab -list | browse` と同じ **ratatui picker**（↑↓ `/` Enter / q）にする
3. picker 機能自体を拡張の `shared/lib/features/picker/` に倣い、CLI Rust では **`hosts/cli/src/picker/` 独立ディレクトリ**で管理する

**現状ギャップ**

| 面 | 状態 |
|----|------|
| `tab -list \| browse` | ratatui `run_tab_picker`（Enter=activate・開きっぱなし · live refresh）が [`hosts/cli/src/tui.rs`](hosts/cli/src/tui.rs) に同居 |
| `nav -enter` / `dom -wizard` | peer は `pick_peer_by_number`（stderr+stdin 番号）、tab/scope/flavor も番号選択 |
| ディレクトリ | picker 実装が `tui.rs` 一枚 (~751 行)。拡張側のような独立 `picker/` がない |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 共有コア / 拡張 | **変更しない**（`NavArm` のまま。peer/tab 選択は CLI host 専用） |
| `nav -enter` | Interactive: peer picker → tab one-shot picker → 既存 `nav_control` Start / key loop / Stop |
| `dom -wizard` | 同じ peer/tab picker に統一。scope / flavor も同ディレクトリの短い one-shot list |
| tab browse | Enter=activate・開きっぱなしの意味は維持（one-shot とは API 分離） |
| `--device/--tab` oneshot for nav | **本節では入れない**（要求はウィザード UI） |
| NonInteractive | 現状どおり wizard / キーループ拒否 |

**アーキテクチャ（要約）**

```
hosts/cli/src/picker/          ← 拡張 features/picker 相当（独立ディレクトリ）
  mod.rs / terminal.rs
  tab.rs      run_tab_picker（browse）· pick_tab_once（wizard）
  url.rs      run_url_picker
  peer.rs     pick_peer（ratatui one-shot · 番号入力廃止）
  oneshot.rs  汎用 short list（scope/flavor 等）

nav -enter / dom -wizard  → picker::peer → picker::tab oneshot → RPC
tab -list | browse        → picker::tab live（既存意味）
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/picker/` | ratatui picker 実装の単一の置き場（`tui.rs` から移設） |
| `hosts/cli/src/dom_nav_host.rs` | wizard オーケストレーションのみ（番号 UI を持たない） |
| `hosts/cli/src/adapter.rs` | `tui::` → `picker::` 参照置換 · bare `--device` も `pick_peer` |
| `hosts/cli/src/tui.rs` | デモ薄いラッパに縮小、または削除して `picker` へ寄せる |
| `_context/cli-peer/CONTRACT.md` · README | picker ディレクトリ · nav/dom wizard UX |

**実装チェック（段階）**

- [x] **18.0 契約:** 本節を `CONTRACT.md` / README に追記（CLI picker dir · nav/dom wizard = ratatui）
- [x] **18.1 移設:** `tui.rs` → `hosts/cli/src/picker/{mod,terminal,tab,url,peer,oneshot}.rs` · `main.rs` に `mod picker` · 呼び出しを `picker::` へ
- [x] **18.2 one-shot API:** `pick_peer` · `pick_tab_once`（Enter で閉じて返す · activate しない）· scope/flavor 用 short oneshot
- [x] **18.3 `nav` wizard:** `run_nav_enter_session` を peer→tab picker → key loop に変更
- [x] **18.4 `dom` wizard:** `run_dom_wizard` の peer/tab/scope/flavor を同 picker に統一
- [x] **18.5 検証:** `cargo check -p bmxt-cli` · `check:cli-command-io` · i18n（必要なら）· 手元スモーク

**手元スモーク**

- [ ] REPL: `nav -enter` → peer picker → tab picker → **矢印で仮想カーソル移動** · Enter で click · **端末フォーカス維持** · q/Esc で終了（`no-typing-target` 連発なし）
- [ ] REPL: `dom -wizard` → 同 peer/tab picker → scope/flavor → DOM 行
- [ ] REPL: `tab -list | browse` が移設後も activate / live refresh 動作
- [ ] bare `--device`（history/bookmark/tab/search）が peer picker で選べる
- [ ] `bmxt exec` で `nav -enter` / `dom -wizard` が明確に拒否

**スコープ外（本節）**

- `nav -enter --device/--tab` oneshot
- 共有コアへの wizard 文法追加
- 拡張側 picker / nav / dom 表示・ロジック変更
- CLI 端末内へのページ overlay 描画

**参照:** plan `cli_nav_picker_wizard` · §17 · `hosts/cli/src/tui.rs` · `hosts/cli/src/dom_nav_host.rs` · `shared/lib/features/picker/` · `_context/cli-peer/CONTRACT.md`

### 19. CLI 実行モデルを拡張と同一化（コマンド正本 · picker は行組み立て · `--focus`）

**前提:** §7（拡張 picker = CUI 同等のコマンド構築）· §10 / §15（CLI POSIX · Interactive）· §18（`hosts/cli/src/picker/`）。plan `cli_tab_focus_option`。

**目標（不変条件）:**

1. **コマンドが絶対的なベース** — 副作用は必ず `run_line` / `DispatchBundle` → host effect（／peer RPC）経由
2. **picker は 1）を組み立てるウィザードにすぎない** — Enter で型付きコマンド行を組み立てて実行するだけ。`tabs_ops` / `open_tabs` 等の **直接 RPC は禁止**
3. ブラウザ OS フォーカスは **明示オプトイン**（oneshot `--focus` · picker 開始時 y/N → 行に `--focus` 付与）

**現状ギャップ**

| 面 | 状態 |
|----|------|
| 拡張 local picker | Enter → `build*CommandLine` → `submitConstructedLine` ✓ |
| CLI `tab -list \| browse` | Enter → `tab -activate … --device` → `run_line` ✓（19.4） |
| `tab -activate` | `--device` / `--focus` あり ✓（19.1–19.3） |
| CLI URL picker · 拡張 remote 直叩き | **§23** で解消 |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 正本コマンド | `tab -activate <tabId> [--device <deviceId>] [--focus]` |
| HostEffect | `TabsActivate { tab_id, device_id, focus }`。CLI は device 必須（ローカル browser なし） |
| Wire | `SyncTabsOp::Activate` に `focusWindow`（欠落時 default true = 旧互換）。true のときだけ `windows.update({ focused })` |
| CLI picker | 開始時 **一度** y/N（既定 N）→ Enter は行組み立て → `run_line`（RPC しない） |
| CLI oneshot | 既定はウィンドウ非フォーカス。`--focus` であり |
| 拡張 picker | `buildTabActivateCommandLine` に `--focus` を付けて **現行の前面化 UX を維持** |
| URL / remote 出口の残り | **§23**（原則は本節 · 実装は §23） |

**アーキテクチャ（要約）**

```
tab -list | browse
  → picker（確認: focus?）
  → build: tab -activate <id> --device <peer> [--focus]
  → adapter.run_line → HostEffect::TabsActivate → tabs_ops Activate { focusWindow }
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/manifest/bmxt-codegen.json` · `cmd/tabs.rs` | `--device` / `--focus` 文法 · effect フィールド |
| `bmxt-sync-wire` · `apply-remote-tabs-ops.ts` | `focusWindow` |
| `hosts/cli/src/adapter.rs` | `TabsActivate` 実装 · browse を行組み立て化 · 確認プロンプト |
| `shared/lib/features/picker/build-picker-command-line.ts` | 拡張行に `--focus` |
| `_context/cli-peer/CONTRACT.md` | 「CLI picker = 行組み立てのみ」不変条件 |

**実装チェック（段階）**

- [x] **19.0 契約:** CONTRACT / README にコマンド正本 · picker ウィザード · `--focus` を追記
- [x] **19.1 文法:** `tab -activate` に `--device` / `--focus` · codegen · HostEffect 拡張
- [x] **19.2 Wire:** `Activate.focusWindow` · apply-remote · ローカル `tabs-activate.ts`
- [x] **19.3 CLI effect:** adapter で `TabsActivate` → `tabs_ops_on`（device 必須）
- [x] **19.4 CLI picker:** 直接 RPC 削除 · y/N 確認 · 行組み立て → `run_line`
- [x] **19.5 拡張 builder:** `tab -activate <id> --focus`
- [x] **19.6 検証:** codegen · `cargo check/test` · tsc · i18n · 手元スモーク
- [ ] **19.7:** URL picker 行組み立て → **§23 Phase 1** へ移管

**手元スモーク**

- [ ] `tab -list --peers | browse` → 確認 N → Enter で peer タブ active · **端末フォーカス維持**
- [ ] 同確認 y → Enter でブラウザウィンドウ前面
- [ ] `tab -activate <id> --device <peer>` が非フォーカス · `… --focus` で前面
- [ ] 拡張タブ picker Enter が従来どおり前面化
- [ ] `bmxt exec -- 'tab -activate …'` が NonInteractive で一覧/副作用のみ（browse なし）

**スコープ外（本節）**

- URL / bookmark / history picker · 拡張 remote 直叩きの残り → **§23**
- nav / dom wizard の「コマンド行化」（§17–18 の CLI host 専用入口は維持可）
- 拡張側 picker UI の再設計

**参照:** plan `cli_tab_focus_option` · §7 · §18 · `hosts/cli/src/adapter.rs` · `shared/lib/features/picker/` · `_context/cli-peer/CONTRACT.md`

---

### 20. CLI 候補メニュー（拡張 IME に近い操作感）

**目標:** Interactive `BMXt>` のコマンド記入補助を、拡張の Tab 起点候補メニューに寄せる。データ SoT は従来どおり `bmxt_core::complete_line`。提示面だけを bash List から選択式オーバーレイへ置き換える。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| トリガ | **Tab** 明示オープン · **CLI のみ**非空部分トークン（行末）で自動オープン（空 typed / 空行は Tab のみ · 完成唯一候補は開かない） |
| 操作 | ↑↓ / Tab で移動 · Enter でトークン挿入（実行しない）· Esc / ↑先頭で閉じて Tab まで抑制 |
| 再フィルタ | メニュー開中の編集は `complete_line` を呼び直す |
| 灰色ヒント | メニュー**閉**かつ行末のみ（Right で適用） |
| 挿入文法 | `completion_replacement`（先頭空白）+ 行末は末尾空白（拡張 append と同方針） |
| 非目標（本節） | Mozc 風ヘルプ列 · favicon 行 · rustyline 互換 · alternate-screen 候補 UI |
| ドメイン picker | `hosts/cli/src/picker/` は従来どおり alternate-screen モーダル |

**実装チェック**

- [x] **20.0 契約:** CONTRACT / README に候補メニュー契約を追記
- [x] **20.1 プロンプト:** rustyline Editor を廃止しメイン画面 crossterm ループへ
- [x] **20.2 メニュー:** Tab 起点の選択式リスト + Esc suppress + 履歴↑↓（閉時）
- [x] **20.3 挿入 / ヒント:** `apply_candidate` · grey remainder · pipe / second-tier 空白
- [x] **20.4 ログ:** `repl_log` をプロンプトキュー sink に切替（ExternalPrinter 撤廃）
- [x] **20.5 検証:** `cargo test -p bmxt-cli`
- [x] **20.6 反転 + contains:** 開中トークン反転 · 開時 prefix（option body）· 開中 contains · prefix 0 件フォールバック
- [x] **20.7 単一ベース行:** 候補は絶対座標オーバーレイ（`\\r\\n` スクロール二重 `BMXt>` 禁止）· Enter 確定は同行列書き換え
- [x] **20.8 第一コマンド Tab:** 空行 Tab → `all_completion_tokens` · Right は確定しない · Enter 後に次ティア再同期
- [x] **20.9 部分入力自動オープン:** 非空 typed · 行末 · Esc/↑抑制尊重 · 完成唯一候補は開かない · `cargo test -p bmxt-cli`

**手元スモーク**

- [ ] 空行 Tab → first-tier 一覧 · ↑↓ · Enter で挿入 · 再 Enter で実行
- [ ] `sync -se` 灰色 `tup` · Tab メニューから `-setup` 確定
- [ ] `nav en`（Tab なし）→ `-enter` が出て `en` が反転 · Enter で挿入
- [ ] `tab -list` Tab → `| browse` を選んで挿入
- [ ] Esc / ↑先頭後は Tab までメニューが開かない
- [ ] 接続ログが `BMXt>` 待ち中にプロンプトを壊さない

**参照:** plan `cli_candidate_menu` · `hosts/cli/src/shell.rs` · `_context/cli-peer/CONTRACT.md`

### 21. BMXtCLI — 接続ホスト daemon 分離（loopback / WebRTC）

**前提:** §10–§11（CLI peer · door）· §13–§14（POSIX / `bmxt exec` · `bmxt mcp`）。拡張はサーバを持てないため door + WebRTC hub は **daemon（推奨）または legacy REPL 同居**が所有する。REPL `exit` / `quit` は controller のみ終了し、daemon 所有時は peer を落とさない。

**拡張 door リトライ（決定済み · §11.3b）:** Family 参加済みかつ `sync` / `sync-auto-reconnect` が on なら、**プロンプト窓が開いている限り** daemon の状態に依存せず localhost door へ再接続を続ける。旧実装の「初回成功でリトライ停止」は廃止対象。実装は §11.3b（CONTRACT invariant 3）。

**sync 設定ゲート（決定済み · §11.3c）:** `setting -set sync on|off` がマスタ。off でも **`sync -*` コマンド面は残す**が、実処理は行わず「現在 sync は OFF。試用するなら setting で ON」系の案内（EN+JA）。`sync-auto-reconnect` は背景リトライ専用。CONTRACT invariant 4。

**目標:** **接続ホスト（daemon）** と **対話／クライアントフロント** をプロセス分離する。daemon が door `:17653` + Family WebRTC を保持し、REPL の `exit` や `bmxt exec` / `bmxt mcp` の出し入れではピア接続を落とさない。エージェント／MCP は daemon を管理せずクライアント専用。管理は **契約を知る CLI サブコマンド**（または OS プロセス管理）に閉じる。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 実装境界 | **`hosts/cli` のみ**（`bmxt-core` 文法・拡張 TS は必須変更にしない）※ **door リトライ継続のみ拡張 TS（§11.3b）** |
| 管理コマンド | clap ホスト専用（`bmxt daemon -start` · `-close` · `-list`）。拡張プロンプト共有文法には載せない |
| daemon の責務 | loopback door（既存 `/v1/hello` · `/v1/handshake/offer` · `/v1/exec`）+ WebRTC / Bus hub · Family 設定は `~/.config/bmxt/` |
| クライアント | `bmxt exec` · `bmxt mcp` ·（段階的に）REPL attach — いずれも daemon の door / IPC へ。**`:17653` は daemon だけが bind** |
| 二重起動 | 既に daemon が door を所有しているとき、二本目は bind 失敗にせず status を示して終了（または REPL のみ attach） |
| 再ビルド | ディスク上の新バイナリ ≠ 動いている daemon。接続維持は **旧 daemon プロセスが生きている**ことに依存。daemon 自体の差し替えは切断を伴う |
| 拡張再接続 | Family + プロンプト生存中は切断後も door リトライ継続（§11.3b / CONTRACT） |
| スコープ外（当面） | Streamable HTTP MCP on door（§14.6）· systemd 必須化 · コアへの `daemon` first コマンド · プロンプト無し SW 常時 peer |

**アーキテクチャ（要約）**

```
人が一度: bmxt serve          → daemon（door + WebRTC）常駐
フロント:  bmxt / bmxt repl   → Interactive（daemon へ委譲 or 段階的に同居廃止）
エージェント: bmxt exec | bmxt mcp → POST /v1/exec（現状どおり・daemon 非管理）
拡張:      Family + プロンプト生存中は localhost door へ継続リトライ（daemon 再起動後も再握手 · §11.3b）
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/main.rs` | clap `daemon -start` / `-close` / `-list` |
| `hosts/cli/src/door.rs` · `bus.rs` · peer-rtc | daemon 本体（既存流用） |
| pid / lock（`~/.config/bmxt/` 等） | 単一 daemon ・ stop 用 |
| `_context/cli-peer/CONTRACT.md` | daemon ライフサイクル · bind 所有者 · stop 契約 · **拡張切断後リトライ** |
| `hosts/cli/README.md` · root README | serve / stop / エージェントは触るな |
| `shared/.../start-localhost-door-reconnect.ts` | §11.3b 実装箇所（成功後もループ継続） |

**実装チェック（段階）**

- [x] **21.0 契約:** daemon vs REPL vs exec/mcp · pid ファイル · `-close` = SIGTERM · 二重 bind 拒否を `CONTRACT.md` に固定（初版）
- [x] **21.1 `bmxt daemon -start`:** 子プロセス `daemon run` が door + hub のみ常駐（REPL なし）· Family 必須 · pid / `daemon.log`
- [x] **21.2 管理:** `bmxt daemon -start` / `-close`（先に `POST /v1/daemon/shutdown` · だめなら OS 強制終了。Windows 含む）· プロセス一覧／pid 停止は `bmxt system -list` / `-close <pid>`
- [ ] **21.3 クライアント互換:** 既存 `bmxt exec` / `bmxt mcp` が daemon 常駐に対して現状どおり動く（回帰スモーク）
- [x] **21.4 REPL ドア競合回避 + Interactive attach:** daemon pid 生存中は REPL が door / 自前 WebRTC hub を持たず、Interactive TUI / `| browse` は本地、peer I/O は `POST /v1/hub/rpc`。手動 handshake は拒否。`exec` / `mcp` は `/v1/exec` のまま
- [x] **21.5 ドキュメント:** `hosts/cli/README.md` · CONTRACT · root LLM 節（常駐 = `daemon -start`）初版
- [x] **21.6a 契約:** 切断後 door リトライ継続を CONTRACT / §11.3b に明記（本項）
- [ ] **21.6b（任意）:** ユーザ systemd / launchd ユニット例 · hub-rpc search progress の細粒度ストリーム
- [x] **21.6c:** §11.3b 実装（拡張 `start-localhost-door-reconnect` が成功後も継続）· 手元スモークは残タスク

**手元スモーク**

- [ ] `bmxt serve` 後、別端末の `bmxt exec -- 'sync -status'` が成功する
- [ ] 拡張プロンプトが既存どおり door 経由でつながる
- [ ] REPL を `exit` しても（切り離し後）ブラウザ peer が落ちない · `exec` / `mcp` が継続利用できる
- [ ] 二本目 `bmxt serve` が door 二重 bind で壊れない（明確な status / 終了）
- [ ] `daemon stop` 後は `exec` が常駐なしエラーになり、拡張トンネルも切れる
- [ ] プロンプトを開いたまま `daemon -close` → `-start` → 窓を開き直さずに peer 復帰（§11.3b）

**参照:** §10 · §11 · §14 · `hosts/cli/src/door.rs` · `hosts/cli/src/mcp/` · `_context/cli-peer/CONTRACT.md` · README「Using BMXtCLI with an LLM / MCP」

---

### 22. Multi-peer `close`（コマンド正本 · exec ワンショット · picker は行組み立て）

**前提:** §7 / §19（コマンドが絶対ベース · picker は行組み立てのみ）· §13–§15（POSIX / NonInteractive）· §6 / §10（Family `tabs_ops`）。plan `close_multi-peer_command`。

**目標:** Chrome / Firefox など複数 peer を跨ぎ、タブおよびタブグループを選んで **一括 close をワンショット**で実行できる。入口・出口とも **`bmxt exec` / MCP `bmxt_run` で完結する共有文法が正本**。Interactive picker は同じ行を組み立てる補助に限定する（`| browse` 無しでも exec 可能）。

**現状ギャップ**

| ある | ない / 壊れている |
|------|------------------|
| `SyncTabsOp::CloseTabs` · pipe `tab -list \| close` の peer 別配送 | `close` に `--device` が無い（`close <chromeTabId>` が `first_remote`＝Firefox へ誤送） |
| 拡張 `HostEffect::CloseGroup`（local `tabs.query({groupId})`） | wire に group close 無し · CLI は `CloseGroup` / `CloseWindow` 未配線（`host effect not supported`） |
| URL picker の peer 複数マーク先例 · `tab -activate … --device` | tab picker は複数選択なし · group 行非選択 · close 行組み立て未接続 |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 正本コマンド | `close --device <peerA> --tab <t…> --group <g…> --device <peerB> --tab <t…> --group <g…>` |
| スコープ | `--device <id>` がブロック開始。以降の `--tab` / `--group` / `--window` はその peer。`--device` 繰り返しで複数 peer ワンショット |
| legacy | `close <tabId>` / 既存 `--window` / `--group`（device なし）は互換維持（CLI は `first_remote`、拡張はローカル） |
| misuse | `--device` なしの `--tab` は曖昧のため usage + exit 2 |
| HostEffect | `CloseTab` / `CloseGroup` / `CloseWindow` に `device_id`（空＝legacy）。1 bundle・複数 effects |
| Wire | 既存 `CloseTabs` / `CloseWindows` + **`SyncTabsOp::CloseGroup`**（peer 側で query→remove。CLI が一覧展開に依存しない） |
| CLI adapter | device 付きは **`tabs_ops_on` のみ**（`first_remote` 推測禁止 · activate と同原則）。1 peer 失敗で中断・非0 |
| picker | Interactive のみ。peer 複数マーク → tab/group 複数マーク → **canonical 行を `run_line`**（直接 RPC 禁止） |
| 入口例（補助） | `close \| browse` または `close --device \| browse`。browse 無しでも exec 可能 |
| MCP | 正本は `bmxt_run` / `exec`。型付き `tab_close` は後続可（assembler のみ） |

**アーキテクチャ（要約）**

```
bmxt exec -- 'close --device A --tab 1 2 --group 9 --device B --tab 10'
  → bmxt-core close.rs
  → DispatchBundle effects（peer 別）
  → CLI: tabs_ops_on(A|B, CloseTabs|CloseGroup|CloseWindows)
  → 拡張 tabs_ops 受信

Interactive:
  close | browse
    → peer 複数マーク → tab/group 複数マーク
    → build 同じ canonical 行 → run_line（RPC しない）
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/crates/bmxt-core/src/cmd/close.rs` · manifest / codegen / i18n | `--device` ブロック文法 · usage EN+JA |
| `shared/crates/bmxt-core` HostEffect · handlers | `device_id` 付き Close* |
| `shared/crates/bmxt-sync-wire` · 拡張 `tabs_ops` 適用 | `CloseGroup` · CloseWindows 配線 |
| `hosts/cli/src/adapter.rs` | `tabs_ops_on` · CloseGroup/Window 未対応解消 |
| `hosts/cli/src/picker/` | peer→tab/group マーク → 行組み立て |
| `_context/cli-peer/CONTRACT.md` · README | 文法 · picker 補助 · exec 正本 |

**実装チェック（段階）**

- [ ] **22.0 契約:** CONTRACT / README に multi-peer `close` 正本 · picker 補助 · legacy を追記
- [x] **22.1 文法:** `close.rs` ブロックパーサ · legacy 互換 · codegen · i18n · Rust unit（単一/複数 peer · tab+group 混在 · misuse）
- [x] **22.2 Effect / wire:** HostEffect `device_id` · `SyncTabsOp::CloseGroup` · 拡張 tabs_ops 受信（query→remove）· CLI は未対応 peer 向け一覧展開フォールバック
- [x] **22.3 CLI adapter:** device 付き CloseTabs/Group/Windows → `tabs_ops_on` · 要約 stdout · 失敗は非0
- [x] **22.4 拡張ホスト:** 同一文法・effect（`device_id` 空＝ローカル · 非空は `runRemoteTabsOp`）
- [x] **22.5 picker 補助:** peer 複数 → tab/group 複数マーク → canonical 行組み立て（`close_wizard` · assemble unit）。Interactive 手元は下記スモーク参照
- [ ] **22.6 検証:** `bmxt exec` / MCP 跨ぎ close · group close · `cargo test -p bmxt-core close::` 済み。**フル `pnpm run verify` は未実行**

**手元スモーク**

- [x] `bmxt exec -- 'close --device <chrome> --tab <id>'` が Chrome のみ閉じ、Firefox に誤送しない
- [x] 同一行で `--device A … --device B …` が両 peer を閉じる
- [x] `--group <id> --device <peer>` が当該グループのメンバタブを閉じる
- [x] legacy `close <tabId>` が従来どおり（CLI first_remote / 拡張ローカル）
- [ ] Interactive `close | browse` / `close --device` ウィザードが組み立てる行が exec と同じ canonical 形
- [x] MCP `bmxt_run` で上記 exec 行が通る

**スコープ外（本節）**

- MCP 型付き `tab_close` の必須化（後続可）
- pipe 左辺の「選択済みだけ」新 IR（コマンド行で足りる）
- window 一括の専用ウィザード優先（`--window` は同じブロック文法に載せるが、補助 UI 優先は tab/group）

**参照:** plan `close_multi-peer_command` · §7 · §19 · `shared/crates/bmxt-core/src/cmd/close.rs` · `hosts/cli/src/adapter.rs` · `shared/crates/bmxt-sync-wire` · `_context/cli-peer/CONTRACT.md`

---

### 23. コマンド正本の徹底（nav／dom 以外 · 拡張＋CLI · MCP スモーク）

**前提:** §7（拡張 picker = 行組み立て）· §19（CLI コマンド正本 · picker はウィザード）· §22（`close --device`）· plan `command-base_picker_exits`。  
**依頼範囲（決定済み）:** **nav／dom 以外**の確定副作用を、拡張機能と CLI の両方で **コマンド経路のみ**で動かす。最後に **CLI を MCP 経由でスモーク**する。

**目標（不変条件）:**

1. 確定副作用は必ず型付き行 → `run_line` / `submitConstructedLine` → `DispatchBundle` → host effect／peer RPC
2. picker / wizard は行を組み立てるだけ。`open_tabs_on` / `runRemoteTabsOp` / `chrome.*` の **Enter 直叩きは禁止**（handler 内の effect 適用は可）
3. remote 行は **peer 実 ID + `--device`**（picker の負の synthetic id は出さない）
4. MCP／`exec` は Interactive `| browse` を踏まない。スモークは **picker が組むのと同じ行**を型付き MCP／`bmxt_run` で実行して副作用を確認する

**現状ギャップ**

| 面 | 状態 |
|----|------|
| CLI `tab -list \| browse` | Enter → `tab -activate … --device` → `run_line` ✓（§19.4） |
| CLI close wizard | 行組み立て → `run_line` ✓（§22.5） |
| CLI URL picker（`bookmark`/`history`/`search \| browse`） | Enter → **`open_tabs_on` 直叩き** ✗ |
| 拡張 local tab / bookmark / history / search / setting / session | ほぼ `build*CommandLine` → `submitConstructedLine` ✓ |
| 拡張 remote activate / close | Enter → typed 行 → HostEffect。**適用はプロンプト窓**（SW に RTCPeerConnection 無し · `prompt-webrtc-effects`）✓ |
| 拡張 remote reload / move | typed 行 + `device_id` → 同上プロンプト窓適用 ✓ |
| 拡張 tab bookmark パネル等 | 一部 **`chrome.bookmarks.create` 直** ✗（コマンド行へ寄せる） |
| remote group / new-window | 製品的 unsupported（本節ではコマンド新設しない） |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 対象ホスト | **拡張 + CLI とも**同じコマンド面が正。picker 差は組み立て UI のみ |
| 明示除外 | **nav／dom**（CLI `nav -enter` · `dom -wizard` · 拡張 nav/dom 表示ロジックは触らない） |
| CLI URL Enter | dest ごと **`tab -send <dest> <url…>`** → `run_line` → 既存 `SyncOpen` / `apply_sync_open`（`open` / `bookmark -send` は使わない） |
| 拡張 remote activate | `tab -activate <peerTabId> --device <id> [--focus]` → `submitConstructedLine`。`tabs-activate.ts` は close と同様に非空 `device_id` → `runRemoteTabsOp` |
| 拡張 remote close | `close --device <id> --tab …` / `--window …`（peer 実 ID）→ `submitConstructedLine`（§22 文法流用） |
| remote reload / move | `reload` / `move` に `--device` と HostEffect `device_id` を追加してから行組み立て化 |
| その他離散 mutate | bookmark パネル作成など、残る Enter 直叩きを既存コマンド（`bookmark -add` 等）へ寄せる。無ければ先にコマンド面を用意（§7 進行順） |
| URL 上限 | `open_payload` の既存上限（20）に合わせる。超分は既存失敗経路 |
| MCP スモーク | 正本化後の行を MCP で実行（下記 23.5）。`| browse` 自体は MCP 対象外 |

**アーキテクチャ（要約）**

```
bookmark|history|search -list | browse
  → URL picker（dest 複数マーク可）
  → build: tab -send <dest> <url…>   （peer ごと 1 行）
  → adapter.run_line → UiAction::SyncOpen → open_tabs_on

拡張 remote tab Enter
  → build: tab -activate <peerTabId> --device <id> --focus
       または close --device <id> --tab| --window …
       または reload|move … --device <id>（Phase 3）
  → submitConstructedLine → HostEffect → runRemoteTabsOp（handler 内）

MCP スモーク（NonInteractive）
  → tab_send / tab_activate / bmxt_run('close --device …') 等
  → 同じ DispatchBundle 経路（browse UI は起動しない）
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/adapter.rs` | `run_url_picker_and_open` を行組み立て化 |
| `shared/lib/features/picker/build-picker-command-line.ts` | `--device` / peer 実 ID 行 |
| `shared/lib/features/tabs/use-tab-picker-execution.ts` | remote 直叩き削除 → `submitConstructedLine` |
| `shared/lib/features/dispatch/handlers/effects/tabs-activate.ts` | remote 拒否解除 → `runRemoteTabsOp` |
| `shared/manifest/bmxt-codegen.json` · `cmd/reload.rs` · `cmd/move_cmd.rs` | Phase 3: `--device` · effect `device_id` |
| `handlers/effects/tab-reload.ts` · `tabs-move.ts` | Phase 3: 非空 device → remote |
| `hosts/cli/src/mcp/` · resident door | Phase 5: 型付き／`bmxt_run` スモーク |
| `_context/cli-peer/CONTRACT.md` · 本節 | ギャップ解消の記録 |

**実装チェック（段階）**

- [x] **23.0 契約:** 本節を todo に固定（依頼範囲: nav／dom 除外 · 両ホスト · MCP 締め）。CONTRACT §19/§23 更新済み
- [x] **23.1 Phase 1 — CLI URL:** `run_url_picker_and_open` → dest ごと `tab -send …` → `run_line`（§19.7）。`search \| browse` 同経路
- [x] **23.2 Phase 2 — 拡張 activate/close:** builders `--device` + peer 実 ID。`tabs-activate` remote 解除。execution activate/close → `submitConstructedLine`
- [x] **23.3 Phase 3 — reload/move コア:** `--device` · HostEffect `device_id` · handlers · builders/execution 切替
- [x] **23.4 Phase 4 — 残離散 mutate 掃除:** bookmark パネル items は `bookmark -add` compound。新規フォルダ id 取得のみ `chrome.bookmarks.create` 残（id 連結制約）。remote Enter の `runRemoteTabsOp` は `focus_window` のみ
- [x] **23.5 Phase 5 — MCP スモーク:** daemon 新バイナリ再起動後、型付き MCP／`bmxt_run` で正本行を確認（`| browse` 拒否含む）
- [x] **23.6 検証:** `check:cli-command-io` · `cargo test -p bmxt-core`（reload/move）· tsc/unit · MCP チェック。Interactive 手元 browse は任意残

**手元スモーク（Interactive · 任意）**

- [ ] `bookmark -list --peers | browse` → Enter で選択 peer に URL が開く · ログ／履歴に `tab -send …` が残る
- [ ] `history -list --peers | browse` / `search -list … | browse` 同上
- [ ] 複数 dest マークで dest 数ぶん `tab -send` が走る
- [ ] 拡張 remote 行: activate / close が typed 行経由で peer に届く（local 行は回帰なし）
- [ ] Phase 3 後: remote reload / move も typed 行経由

**MCP スモーク（本節の締め · 必須）**

前提: daemon（Family joined · `127.0.0.1:17653`）。エージェントは第二 daemon を起動しない（差し替え再起動は可）。

- [x] `sync_status` / `sync_members` で peer 可視
- [x] `tab_list`（必要なら `--peers` 相当の行）で対象 tab id 取得
- [x] `tab_activate`（`--device` / focus 方針どおり）
- [x] `tab_send` または `bmxt_run` で `tab -send <dest> <url>`（URL picker 正本と同一）
- [x] `bmxt_run` で `close --device <id> --tab <id>`（§22 正本）
- [x] Phase 3 後: `bmxt_run` で `reload … --device` / `move … --device`
- [x] `| browse` を MCP から要求しても拒否（ハングしない）

**スコープ外（本節）**

- **nav／dom 全体**（§17–18）— 本節でも除外のまま
- §23 時点の残例外（`focus_window` · blank URL · bookmark 新規フォルダ id · remote group/new-window 等）→ **§24 でやり切る**
- **Alt preview** · **FSA／chooser ジェスチャ上限** → 確定副作用ではない／OS 制約。§24 でも本番コマンド化の対象外（下記）
- 拡張 picker UI の再設計（見た目・レイアウト変更はしない）

**参照:** plan `command-base_picker_exits` · §7 · §15（NonInteractive）· §19 · §22 · `hosts/cli/src/adapter.rs` · `hosts/cli/src/mcp/` · `shared/lib/features/picker/build-picker-command-line.ts` · `shared/lib/features/tabs/use-tab-picker-execution.ts` · `_context/cli-peer/CONTRACT.md`

---

### 24. コマンド正本の残分完遂（nav／dom 以外）

**前提:** §7 · §19 · §22 · **§23 完了**（URL browse · remote activate/close/reload/move · MCP 出口スモーク）。  
**依頼範囲（決定済み）:** **nav／dom 以外**について、確定副作用のコマンド正規化を **やり切る**。拡張＋CLI とも Enter／wizard 出口は型付き行 → `run_line` / `submitConstructedLine` のみ。残る `chrome.*` / `runRemoteTabsOp` の直叩きを確定 mutate から排除する。

**目標（不変条件）**

1. nav／dom を除き、picker／パネルの **確定 Enter** は行組み立てのみ（handler 内の effect 適用は可）
2. 足りない文法は **先にコマンド面を用意**してから直叩きを消す（§7 進行順）
3. remote は peer 実 ID + `--device`（synthetic 負 id 禁止）
4. 検証は unit（assemble）＋ MCP／`bmxt_run`（出口）。Interactive `| browse` は任意

**現状ギャップ（§23 直後）**

| 面 | 状態 | 本節での扱い |
|----|------|----------------|
| remote **`focus_window`** | Enter → `runRemoteTabsOp` 直。型付きコマンド無し | **正規化**（新コマンド） |
| ローカル window／group 確定フォーカス | `executePickerFocusPlan` → `chrome.*` | **正規化**（既存 activate／新 window コマンドへ寄せる） |
| 空白 URL 新タブ | `chrome.tabs.create` フォールバック | **正規化**（正本コマンドへ） |
| bookmark **新規フォルダ** id 取得 | picker 内 `chrome.bookmarks.create` | **正規化**（フォルダ＋ items を一行／連結可能なコマンド面へ） |
| bookmark パネル items（既存 parent） | `bookmark -add` compound ✓ | 維持。フォールバックの `chrome.bookmarks.create` ループを削除 |
| remote **group** / **new-window** | unsupported ログのみ | **正規化**（`--device` + effect `device_id`） |
| **Alt preview** | 非確定の観測 | **対象外**（コマンド化しない） |
| **FSA／chooser** | ジェスチャ必須 | **対象外**（コマンド→chooser 起動までが上限のまま） |
| **nav／dom** | キー転送・CLI wizard | **対象外**（次節候補） |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| `focus_window` | 正本: **`window -focus <windowId> [--device <id>]`**（仮名。manifest で確定）。HostEffect + wire `SyncTabsOp::FocusWindow`。拡張 Enter / CLI 必要なら同形 |
| ローカル focus 計画 | window／group 行の確定も可能な限り `tab -activate` / `window -focus` 行へ。`executePickerFocusPlan` の chrome 直叩きは撤去 |
| 空白 URL 新タブ | 正本コマンドを用意（例: `tab -new [--window <id>]` または既存 `open`／空 URL 許可の拡張）。picker は行 submit のみ。`chrome.tabs.create` フォールバック削除 |
| bookmark 新規フォルダ＋追加 | **単一コマンドまたは厳密な複合**で id を picker 外に閉じる。例: `bookmark -folder <title> && …` では id が戻らないため、**`bookmark -add … --parent-new <title>`** または **folder+items を一 effect で処理するサブコマンド**を新設。picker はその一行（群）だけ submit |
| remote group / new-window | `group *` / `new-window` に `--device` と HostEffect `device_id`。handlers は `runRemoteTabsOp`。picker builders + execution 切替。wire／peer 未対応なら先に sync-wire を拡張 |
| 完了定義 | nav／dom／Alt preview／FSA を除き、grep で picker Enter 経路に `chrome.tabs.create` / `chrome.bookmarks.create` / `runRemoteTabsOp` / `executePickerFocusPlan` が残らない |

**アーキテクチャ（要約）**

```
残 mutate Enter
  → build*CommandLine（peer 実 ID · --device）
  → submitConstructedLine / run_line
  → HostEffect / UiAction
  → handler 内のみ runRemoteTabsOp / chrome.*

新文法（本節）
  window -focus <wid> [--device]
  blank-new-tab 相当
  bookmark 一括（folder+items または --parent-new）
  group / new-window --device …
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/manifest/bmxt-codegen.json` · `cmd/*.rs` | 新／拡張文法 · HostEffect |
| `bmxt-sync-wire` · `apply-remote-tabs-ops.ts` | FocusWindow · remote group/new-window |
| `build-picker-command-line.ts` · `use-tab-picker-execution.ts` · `use-tab-picker-bookmark.ts` | 直叩き削除 · 行組み立て |
| `handlers/effects/*` | device 付き適用 |
| `hosts/cli/src/adapter.rs` · MCP | 同文法の CLI／スモーク |
| `_context/cli-peer/CONTRACT.md` · 本節 | 残ギャップ解消の記録 |

**実装チェック（段階）**

- [x] **24.0 契約:** 本節を todo に固定。§23 スコープ外から残 mutate を移管。CONTRACT に残ギャップと完了定義を追記
- [x] **24.1 `window -focus`:** manifest · Rust · codegen · effect · wire · 拡張 remote Enter を行へ。`runRemoteTabsOp(focus_window)` 直叩き削除
- [x] **24.2 ローカル focus 計画:** `executePickerFocusPlan` 依存をコマンド行へ置換（または effect 経由のみに縮小して picker から削除）
- [x] **24.3 空白 URL 新タブ:** 正本コマンド追加／拡張 · picker フォールバック `tabs.create` 削除 · unit
- [x] **24.4 bookmark フォルダ＋ items:** id を picker 外に閉じるコマンド面 · パネルは submit のみ · `chrome.bookmarks.create` 削除
- [x] **24.5 remote group / new-window:** `--device` · effect · wire · builders · execution · unsupported 分岐削除
- [x] **24.6 掃除 grep:** 上記直叩きが picker Enter 経路に残っていないこと。nav／dom／preview／FSA は除外リストで明示
- [x] **24.7 検証:** codegen · `cargo test -p bmxt-core` · tsc · assemble unit · `check:cli-command-io` · MCP／`bmxt_run` で新正本行

**MCP／exec スモーク（必須）**

- [x] `window -focus … --device`（または確定名）が peer で窓フォーカス相当を起こす
- [x] 空白 URL 新タブ正本行が peer／ローカル方針どおり開く（拡張リロード後に再スモーク）
- [x] bookmark 新コマンドでフォルダ＋ URL がコマンド経路のみで作成される（拡張リロード後に再スモーク）
- [x] `group … --device` / `new-window … --device`（対応分・拡張リロード後に再スモーク）
- [x] 回帰: §23 の activate / send / close / reload / move が壊れていない

**スコープ外（本節）**

- **nav／dom 全体** → **§25**
- **Alt preview**（非確定観測。コマンド正本の対象外）
- **FSA／ファイル chooser**（ジェスチャ必須。コマンドが chooser を起動するところまでが上限）
- headless picker／browse の MCP 解禁（別議論。本節はコマンド面の完遂）
- 拡張 picker の見た目・レイアウト再設計

**参照:** §7 · §23 · `use-tab-picker-execution.ts` · `use-tab-picker-bookmark.ts` · `focus-picker-entry` · `shared/manifest/bmxt-codegen.json` · `bmxt-sync-wire` · `_context/cli-peer/CONTRACT.md`

---

### 25. nav／dom コマンド正本（要素参照 IR · MCP 離散 · picker ウィザード）

**前提:** §7 · §17（CLI `dom -list` / Interactive `nav -enter`）· §19 · §23–**§24 完了**（nav／dom 以外の確定 mutate は行組み立て化済み）。  
**依頼範囲（決定済み）:** `dom` で要素を取り、`nav` でその要素に疑似マウス相当の操作を行う。**ユーザ／MCP とも同じ型付きコマンド**で実現する。picker は共有コア＋厚いアダプタだが、出口は他コマンドと同じ行組み立てのみ。

**目標（不変条件）**

1. **nav 指定子は要素参照のみ**（`--tab` + `--path`［＋必要なら `--device`］）。**座標はコマンド行に載せない**
2. 座標の取得・比較は **handler（適用時 live resolve）** と **picker UI（疑似カーソル下ヒットテスト）** に閉じる。非表示／消滅は明示失敗
3. **MCP／NonInteractive** はワンショット離散のみ（`nav -click` / `-move` / `-type` 等）。`nav -enter` キーループは Interactive 専用のまま拒否
4. picker（ユーザ）は A: 座標獲得（UI 状態）→ B: 確定で **path を行へ埋める** を繰り返すウィザード。確定副作用は `submitConstructedLine` / `run_line` のみ
5. 工程の正本: **① `dom -list` で要素取得 → ② ①の path に基づき nav 離散操作**（適用時に座標解決）

**現状ギャップ（§24 直後）**

| 面 | 状態 | 本節での扱い |
|----|------|----------------|
| `dom -list`（拡張／CLI peer） | path 付き取得・jump 行組み立てあり | **維持・正本の①**。MCP 出口を nav と接続 |
| `jump --path` | 閲覧／スクロール寄り | **維持**（閲覧）。操作は nav 離散へ |
| `nav` コア文法 | `-enter` / `-exit` / `-windowclose` のみ | **離散 `-click` / `-move` / `-type` を追加** |
| Interactive `nav -enter` | キー転送・overlay | **残す**（自由探索）。確定操作は可能な限り離散行へ寄せる。MCP では使わない |
| MCP nav | キーループ拒否のみ | **離散 oneshot で操作可能に** |
| picker × nav | overlay 直操作が中心 | **厚いアダプタ**: ヒットテスト→path→submit |

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| nav IR | **path／ノードのみ**。座標フラグは設けない（両対応は工程複雑化＋サイズ変化で誤操作しやすいため却下） |
| 座標 | ①要素取得のあと、handler／picker が live に解決。コマンド正本には出さない |
| MCP | `dom -list --device --tab` → path 選択 → `nav -click\|-move\|-type … --path` |
| ユーザ（コマンド） | 同じ離散行をプロンプト／CLI で実行 |
| ユーザ（picker） | 疑似カーソル下の要素と live 座標を比較しながら操作し、確定時に **要素 path をコマンドへ入れ込む** |
| `nav -enter` | Interactive 専用 HUD。NonInteractive／MCP は現状どおり拒否 |

**アーキテクチャ（要約）**

```
dom -list
  → path inventory（stdout / ListResult / picker 行）

nav -click|-move|-type --tab … --path … [--device …]
  → run_line / submitConstructedLine
  → HostEffect
  → handler: path → live element → rect → action
      （欠落・非表示は effect i18n で失敗）

picker（nav アダプタ・厚い）
  A: ヒットテストで live 座標／path 候補（UI のみ）
  B: buildNav*CommandLine → submitConstructedLine
  （A/B 繰り返し）
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/manifest/bmxt-codegen.json` · `cmd/nav.rs` · `cmd/dom.rs` | 離散 nav 文法 · HostEffect |
| `handlers/effects/*` · path resolve（`dom-scroll-to-path` 系流用） | 適用時座標解決 · ローカル／remote |
| `bmxt-sync-wire` · `nav_control` 拡張 | peer 上で path 解決＋操作 |
| `build-picker-command-line.ts` · nav picker アダプタ | ヒットテスト→行 |
| `hosts/cli` · MCP | 離散 `nav -*` の NonInteractive 出口 |
| `_context/cli-peer/CONTRACT.md` · 本節 | IR＝path のみ／座標は適用時 |

**実装チェック（段階）**

- [x] **25.0 契約:** 本節を todo に固定。CONTRACT に「nav IR = path のみ／座標は適用時／MCP は離散のみ」を追記
- [x] **25.1 文法:** `nav -click` / `-move` / `-type`（`--tab` · `--path` · optional `--device` · `-type` は `--text`）。codegen · Rust · i18n EN+JA · effects fixtures
- [x] **25.2 handler:** path → live element → action。失敗（無し／非表示）を effect i18n。local ＋ remote（wire）
- [x] **25.3 builders:** `buildNav*CommandLine`。dom／overlay 確定は submit のみ
- [x] **25.4 picker アダプタ:** 疑似カーソル ヒットテスト（A）→ path を行へ（B）。他 list_id アダプタより厚くてよいが出口不変条件は維持
- [x] **25.5 CLI／MCP:** 離散 `nav -*` を `run_line` 経由で適用。`-enter` は Interactive のみのまま
- [x] **25.6 検証:** unit（assemble）· `cargo test -p bmxt-core` · tsc · MCP／`bmxt_run`（`dom -list` → `nav -click`）。picker 感触は手元／薄い e2e

**MCP／exec スモーク（必須）**

- [x] `dom -list --device <id> --tab <n> …` が path 付き行を返す
- [x] `nav -click … --path … --device …`（および `-move`／`-type` 対応分）が peer で要素操作相当を起こす
- [x] 欠落 path／非表示要素が明示失敗（ハングしない）
- [x] NonInteractive で `nav -enter` が拒否のまま
- [x] 回帰: §17 `dom -list` · §23–24 の tabs／bookmark 正本行が壊れていない

**スコープ外（本節）**

- コマンド行への **生座標**フラグ（`--x` / `--y` 等）
- MCP／`bmxt exec` での **`nav -enter` キーループ**
- CLI **端末内**へのページオーバーレイ描画（§17 どおり peer 上 overlay のみ）
- **Alt preview** · **FSA／chooser**（非確定／ジェスチャ上限）
- dom picker の見た目再設計 · `dom --with` フル UX 移植
- picker 汎用 assemble 行列ハーネスの本実装（後続。本節は nav／dom 正本化が先）

**参照:** plan `nav-dom_command_canon` · §7 · §17 · §23–24 · `cmd/nav.rs` · `cmd/jump.rs` · `shared/lib/features/dom/` · `shared/lib/features/nav/` · `build-picker-command-line.ts` · `_context/cli-peer/CONTRACT.md`

---

### 26. 拡張 picker 詳細動作 e2e（共有シェル · アダプタ · 複数選択 · Family peer）

**前提:** §5（webXdriver ハーネス）· §7（picker = コマンド構築 UI）· §23–25（確定副作用は行組み立て／submit のみ）。plan `cli_dom_nav_ui_test`（picker e2e 方針）。

**依頼範囲（決定済み）:** 既存 **webxdriver + Selenium** e2e で拡張機能 picker の詳細動作を機械検証する。CLI `dom`/`nav` や Playwright 再導入は使わない。複数選択の退行を各アダプタ／ピア経路で固定する。

**目標（不変条件）**

1. **手段は既存 e2e のみ**（`tests/e2e/` · `harness.ts` · `--test-concurrency=1`）。Playwright 禁止
2. **複数選択の正本キー:** tabs = **`Tab` トグル** / **`Shift+↑↓` 範囲**（Space ではない）。bookmark／history tree = **`Space` マーク**。search／dom／setting は単一ハイライトのみ（mark が増えないことを明示ケースで固定）
3. **確定副作用は組み立て行のみ**（`#t:… | close` · `close --device … --tab …` 等）。picker から `chrome.*` 直呼び退行を検出できるアサート
4. **ピア:** dual browser（操作側 A + 被操作 B）の Family mesh。初期は `skip_ci_heavy`／専用 script。安定後に verify 昇格を検討
5. filter IME は `pointer-events: none` — **キー／script focus** のみ（既存 `dismissOpenPickers` 流儀）

**現状ギャップ（§25 直後）**

| 面 | 状態 | 本節での扱い |
|----|------|----------------|
| `tab -list \| browse` smoke | 列 open のみ（`command-matrix` `picker` assert） | **維持**。詳細は本節へ |
| subcmd picker | Tab／↓／Esc（`prompt-integrity`） | **維持**。side picker 本体は別 |
| tabs mark／`:close`／range | e2e なし | **本節必須**（複数選択） |
| search／dom／setting browse | e2e なし（または行テキストのみ） | 単一＋「mark 増えない」 |
| bookmark／history Space mark | e2e なし | Space 複数 → bulk 行 |
| `--peers`／`--device` picker | e2e なし | dual-session + 複数 mark remote |

**製品／テスト方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 共有シェル | `PickerListShell` 開閉・縦移動・`/`・`:`・Esc（入口 `tab -list \| browse`） |
| tabs 複数選択 | Tab×N · Shift+↓ 範囲 · `:close`／`:reload` → `#t:A #t:B \| …` · 異 kind 混在ガード |
| tree 複数選択 | Space×N → `bookmark -remove`／`history -delete` 複数 id／url |
| 単一のみ family | search／dom／setting — Enter 1 件；Space/Tab で `--marked` が増えない |
| プロンプト隣接 | `#t:` チップ複数 → `\| reload`（`.bmxt-prompt-chip`） |
| Family peer | A: `tab -list --peers\|--device \| browse` · remote 複数 mark → `close --device … --tab id…`（`#t:` 禁止）· mixed local/remote 拒否 |
| セレクタ | `.bmxt-tab-picker-row--hi`／`--marked` · remote はタイトル `[deviceName]`（専用 `data-remote` 無し） |
| ゲート | ローカル picker e2e は `test:e2e:chrome` へ段階投入。peer は `test:e2e:picker-peer`（仮）＋ `skip_ci_heavy` から |

**アーキテクチャ（要約）**

```
tests/e2e/helpers/picker.ts
  → focus hidden IME · wait --hi/--marked · Tab/Shift mark · :command

picker-shared.test.ts
  → 共有シェル（open/nav/search/colon/Esc）

picker-adapters.test.ts（分割可）
  → tabs 複数選択 + bulk
  → bookmark/history Space 複数
  → search/dom/setting 単一 + no-mark
  → prompt #t: 複数チップ

picker-peer.test.ts
  → launchBmxtSession ×2（別 profileBaseDir）
  → Family fixture pair
  → --peers browse · multi-mark remote close/reload/activate
  → mixedDevices guard
```

| Path（想定） | 役割 |
|--------------|------|
| `tests/e2e/helpers/picker.ts` | 共有操作ヘルパー |
| `tests/e2e/picker-shared.test.ts` | 共有シェル |
| `tests/e2e/picker-adapters.test.ts`（または tabs/tree 分割） | アダプタ＋複数選択 |
| `tests/e2e/picker-peer.test.ts` | Family dual-session |
| `tests/e2e/harness.ts` · `webxdriver` | セッション／プロファイル |
| `tests/README.md` · `package.json` | キー契約・`test:e2e:picker-peer` |
| `shared/lib/features/side-picker/` · `picker/build-picker-command-line.ts` | 実装正本（テストは黒箱＋CSS／ログ） |

**実装チェック（段階）**

- [x] **26.0 契約:** 本節を todo に固定。複数選択キー・ピア方針・非目標を README／`tests/README.md` に短く反映
- [x] **26.1 helpers:** `waitPickerOpen` · `focusPickerList` · `sendPickerKey` · `countMarked` · `markRangeDown` · `runColonCommand`（`tests/e2e/helpers/picker.ts`）
- [x] **26.2 shared kernel e2e:** 開閉・縦移動・Esc・プロンプト非破壊（`picker-shared.test.ts`；`/`·`:` 薄いケースは後続可）
- [x] **26.3 tabs 複数選択 e2e:** Tab mark · Shift 範囲 · `:close`／`:reload`（`picker-adapters.test.ts`；homogeneous guard · 単一 Enter は後続可）
- [x] **26.4 他アダプタ:** setting e2e no-mark · search／dom no-mark は unit（`single-family-no-mark`；`| browse` ListResult 待ち回避）。bookmark Space · `#t:` は **26.4b** 残
- [x] **26.5 peer オーケストレーション:** dual Chrome scaffold · `profileSegment` · `test:e2e:picker-peer`／`BMXT_E2E_PICKER_PEER`（Family auto-pair は **26.6**）
- [ ] **26.6 peer picker e2e:** `--peers`／`--device` browse · remote 複数 mark close／reload · activate · mixedDevices · 合成負 id がコマンドに出ないこと（Family fixture 要）
- [x] **26.7 検証（部分）:** `picker-shared` · `picker-adapters` · unit `single-family-no-mark` 緑。peer は **26.6**。フル `test:e2e:chrome`／smoke 退行は手元任意

**e2e シナリオ一覧（必須核）**

| ID | 層 | 複数選択 | 期待の核 |
|----|----|----------|----------|
| `shared-open-close` | 共有 | — | `.bmxt-tab-picker` open／close |
| `shared-vertical-nav` | 共有 | — | `--hi` 移動 |
| `tabs-mark-toggle` | tabs | Tab×2 | `--marked`×2 |
| `tabs-mark-range` | tabs | Shift+↓ | marked≥3 |
| `tabs-bulk-close-line` | tabs | 2 mark | `#t:… \| close`＋副作用 |
| `bookmark-space-mark-multi` | tree | Space×2 | 複数 mark → remove 行 |
| `setting-no-mark`（e2e）· search/dom（unit） | 単一 | なし | mark モデル無し／`--marked` 0 |
| `peer-mark-multi-same-device` | peer | Tab×2 remote | `--marked`×2 同一 device |
| `peer-bulk-close` | peer | 2 remote | `close --device … --tab …`（`#t:` なし） |
| `peer-mixed-device-guard` | peer | local+remote | 拒否・副作用なし |

**スコープ外（本節）**

- Playwright／CLI `dom`/`nav` による拡張 picker 操作
- setting FSA・実ファイル chooser
- Alt preview の完全網羅（任意の薄いケースは可）
- peer シナリオの **初回からの** `pnpm run verify` 必須化（安定後に別判断）
- picker 見た目・レイアウト再設計
- CLI ratatui picker の e2e（§18・別ホスト）

**参照:** §5 · §7 · §23–25 · `tests/e2e/harness.ts` · `tests/e2e/command-matrix.ts` · `shared/lib/features/side-picker/` · `shared/lib/features/picker/build-picker-command-line.ts` · `tabs_picker/reducer.rs` · `scripts/cli-peer/` · plan `cli_dom_nav_ui_test` · **peer 実 mesh → §27**

---

### 27. 自動 Family → メッシュ e2e（seed 注入 · door · peer 操作 · picker）

**前提:** §5（webXdriver）· §11（localhost door · 初回 Family は人手想定／以降 auto re-handshake）· §21（daemon）· §26（ローカル picker e2e · peer scaffold）· commit `60827a6`（プロンプト窓での `device_id` HostEffect 適用）。plan `automated_family_mesh_e2e`。

**依頼範囲（決定済み）:** 拡張＋CLI の **実 WebRTC mesh** を、**LLM／MCP に頼らず**自動 e2e でカバーする。人手コピペ SDP を正本にしない。Family「作成／加入」はテストが **seed を用意（storage／CLI config 注入）**し、接続は **daemon door**（`tryLocalhostDoor`）で確立する。

**目標（不変条件）**

1. **MCP／LLM は任意探索のみ** — CI／回帰の正本はスクリプト化された Family＋door＋コマンド行アサート
2. **正本トポロジ:** 一時 `HOME` の `bmxt daemon` + webxdriver Chrome（1〜2）· 同一 `familyId`／`seed` · 別 `deviceId`
3. **接続:** `bmxt daemon -start` → BMXt プロンプト open → door（`GET /v1/hello` · `POST /v1/handshake/offer`）→ DataChannel。第二 Chrome は auto-mesh 可
4. **操作アサート:** `sync -ping` · `--device` 付き tab activate／close／reload（**60827a6 経路**）· §26.6 picker `--peers` 複数 mark
5. **ゲート:** 当面 `BMXT_E2E_PICKER_PEER=1`／`test:e2e:picker-peer`（`skip_ci_heavy`）。安定後に verify 昇格を別判断
6. cli-peer の JSON（`scripts/cli-peer/` · `_context/cli-peer/fixtures/`）は **crypto／wire unit 用** — ライブ SDP オーケストレータではない

**現状ギャップ**

| 面 | 状態 | 本節での扱い |
|----|------|----------------|
| §26 ローカル picker e2e | 緑（Chrome／Firefox） | **維持**。mesh 非依存 |
| `picker-peer.test.ts` | dual profile scaffold · 既定 skip | **本節で Family＋door を載せる** |
| Family storage 注入ヘルパー | 無し（tutorial storage パターンのみ） | **新設**（`bmxt_sync_family_v1` 等） |
| CLI config 隔離 | 既定 `~/.config/bmxt/` | e2e は一時 `HOME` |
| door 自動再握手 | 製品実装あり（§11） | e2e が daemon＋prompt を起動して利用 |
| コピペ offer／answer UI | Interactive | **e2e 正本にしない**（任意フォールバック可） |

**製品／テスト方針（決定済み）**

| 項目 | 内容 |
|------|------|
| Family「作成」の意味 | UI ウィザード完走ではなく、**既知 seed を両 peer に配布**（create/join 相当） |
| 接続正本 | localhost door（host ICE · 同一マシン） |
| 60827a6 | プロンプトから `--device` 行 → プロンプト窓 `applyHostEffects` → 被操作 peer 副作用 |
| picker | door 接続後に §26.6 シナリオを同一ハーネスで実行 |
| unit | 振り分けは `prompt-webrtc-effects` 等を維持（接続不要） |

**アーキテクチャ（要約）**

```
e2e harness
  → 一時 HOME: CLI config (familyId + seedB64) + bmxt daemon :17653
  → Chrome A/B: inject bmxt_sync_family_v1 (+ distinct deviceId)
  → open BMXt prompt → tryLocalhostDoor → DataChannel
  → sync -ping / tab -activate --device / close --device
  → tab -list --peers | browse → multi-mark remote ops（§26.6）
```

| Path（想定） | 役割 |
|--------------|------|
| `tests/e2e/helpers/family-mesh.ts`（仮） | seed 生成・CLI config 書込・storage 注入・daemon ライフサイクル |
| `tests/e2e/harness.ts` | `profileSegment` · tutorial 注入と同型の storage script |
| `tests/e2e/picker-peer.test.ts` · `family-mesh.test.ts`（仮） | door 接続 · `--device` · picker peer |
| `hosts/cli` door／daemon · `tryLocalhostDoor` | 製品接続経路 |
| `shared/lib/features/sync/device/family-membership.ts` | membership 形の参照 |
| `package.json` `test:e2e:picker-peer` | opt-in ゲート |
| `_context/cli-peer/CONTRACT.md` · §11 | door／NonInteractive 制約 |

**実装チェック（段階）**

- [x] **27.0 契約:** 本節を todo に固定。seed 注入＋door 正本・MCP 非正本を `tests/README.md` に短く反映
- [x] **27.1 harness:** 一時 `HOME` · CLI seed／config · Chrome `bmxt_sync_family_v1` 注入 · daemon start／stop（`helpers/family-mesh.ts`）
- [x] **27.2 door 接続 e2e:** daemon + Chrome A/B → connected（`family-mesh.test.ts` · `sync -status`／ping）
- [x] **27.3 peer 操作 e2e（60827a6）:** プロンプト `tab -activate … --device`／`close --device …` → 被操作側副作用
- [x] **27.4 picker peer（§26.6 吸収）:** `--peers` browse · 複数 mark remote close（`#t:` なし）
- [ ] **27.5（任意）** door 再起動リトライ専用ケース
- [x] **27.6 検証:** opt-in `pnpm run test:e2e:picker-peer` 緑（door・ping・`--device`・`--peers`）。既定 e2e は peer/mesh skip 維持

**e2e シナリオ一覧（必須核）**

| ID | 層 | 期待の核 |
|----|----|----------|
| `mesh-seed-door-connect` | door | A↔daemon（＋任意 B）DataChannel up |
| `mesh-ping` | sync | `sync -ping`／members が対向を示す |
| `mesh-prompt-activate-device` | 60827a6 | `--device` activate が B で効く |
| `mesh-prompt-close-device` | 60827a6 | `close --device …` が B で効く |
| `mesh-peers-browse-mark-close` | picker | `--peers` 複数 mark → remote close（`#t:` なし） |

**スコープ外（本節）**

- MCP／LLM を mesh 検証の必須経路にすること
- UI コピペ offer／answer を CI 正本にすること（任意フォールバックのみ）
- 初回からの `pnpm run verify` 必須化（安定後に別判断）
- 公開 STUN／TURN · 異ホスト mesh
- cli-peer crypto fixture をライブ SDP に流用すること

**参照:** §5 · §11 · §21 · §26 · CONTRACT door／daemon · `tryLocalhostDoor` · `family-membership.ts` · `prompt-webrtc-apply.ts` · `tests/e2e/picker-peer.test.ts` · plan `automated_family_mesh_e2e`

---

### 28. `dom -list` peer flags → bmxt-core（CLI 横取り撤廃）

**前提:** §17（CLI peer `dom_list` RPC · scroll-scan）· §25（離散 nav）· MCP 経由での CLI 動作調整。

**目標:** `dom -list --device/--tab/--document|--viewport/--scroll-scan…` を **共有 bmxt-core 文法**にし、CLI host の行横取りを撤廃。拡張プロンプトからも同じ型付き行で peer inventory / local scroll-scan できる。

| 項目 | 内容 |
|------|------|
| IR | `HostEffect::DomList` に `device_id` · `tab_id` · `scope` · `scroll_scan` · step/max/stable |
| CLI | `is_cli_dom_list_line` 削除 · effect → `dom_list_on`。`dom -wizard` は行組み立て → `run_line` のみ |
| 拡張 | `applyDomListEffect`: 空 device = local（±scroll-scan）· 非空 = peer `domList`（prompt WebRTC） |
| 非目標 | 候補メニュー自動オープンの拡張移植（CLI 独自のまま） |

**実装チェック**

- [x] **28.1** manifest / `cmd/dom.rs` / codegen / fixtures
- [x] **28.2** 拡張 apply + `SyncService.domList` + i18n
- [x] **28.3** CLI intercept 撤廃 · wizard → `run_line`
- [x] **28.4** CONTRACT / README / 本節
- [x] **28.5** `build:wasm` · `check:generated` · `check:cli-command-io` · cargo/unit（MCP 手元は任意残）

**参照:** plan `dom_core_parity` · `_context/cli-peer/CONTRACT.md` · `hosts/cli/src/adapter.rs` · `shared/crates/bmxt-core/src/cmd/dom.rs`

---

### 29. CLI ↔ 拡張 対応確認（wireProtocol + features · 警告のみ）

**前提:** §10（CLI peer 契約）· §11（localhost door hello）· §17（`probe_capabilities` はブラウザ API 可否 — 本節の製品対応確認とは別）· CONTRACT「wire 破壊禁止」。plan `cli_ext_compat_check`。

**背景:** CLI（`Cargo.toml` · `cli-v*`）と拡張（`package.json` · store）は **製品セマンバーが意図的に非連動**（例: CLI `0.3.x` / 拡張 `0.96.x`）。現状 door hello / bus は Family 認証と RPC のみで、相手のワイヤ版・機能集合を交換しない。密接な二者間で「必要機能を持つ組み合わせか」を **自動判定**したい。

**目標（決定済み）**

1. **判定軸 A+C:** `wireProtocol`（整数一致）+ 閉じた `features` 集合の差分。製品版文字列は診断表示のみ（一致要求しない）
2. **不一致時は警告のみ** — handshake / DataChannel は継続。接続拒否・コマンド拒否は本節スコープ外
3. **自動:** door `GET /v1/hello` 加算フィールドで拡張が CLI を知り、接続後 `peer_announce`（仮）で CLI が拡張を知る。接続直後ログ · `sync -status` · `aboutbmxt -system` に `compat.ok` / `compat.warn` を出す
4. **意図的 NG unit:** 純関数評価 + fixture 注入（wire `999` · feature 欠落 · 旧 peer 欠落 · 未知トークン無視 · 一致ポジティブ）。旧バイナリ実物の multi-version E2E は初回スコープ外

**誤作動リスク（方針上の前提）**

| 事象 | 現行挙動 | 本節での扱い |
|------|----------|----------------|
| 未知 bus `type` | 拡張 no-op · CLI parse 破棄 | タイムアウト／失敗し得るが **サイレント誤操作になりにくい** |
| 既知 type の破壊的意味変更 | 検知不能 | **必ず `wireProtocol` バンプ** + 警告文言で更新案内 |
| feature 欠落のまま操作 | RPC 失敗／timeout | 警告で欠 feature を列挙（拒否ゲートは後続候補） |

**アーキテクチャ（要約）**

```
door GET /v1/hello (sealed)
  → additive: wireProtocol · cliVersion · features[]
  → Extension: evaluateCompat → warn EN+JA · still handshake
WebRTC up
  → peer_announce (symmetric: wireProtocol · extensionVersion · features[])
  → CLI: evaluateCompat → warn on connect / sync -status / aboutbmxt -system
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/door.rs` | hello body 加算 |
| `shared/lib/features/sync/handshake/localhost/door-hello.ts` | 欠落＝旧 CLI を許容して読み取り |
| `shared/lib/features/sync/…`（compat 評価） | 純関数 · TS unit の正本 |
| `shared/crates/bmxt-sync-wire` · `types.ts` | `peer_announce` + feature 語彙 |
| CLI hub/bus · extension command-bus | announce 送受信・保持 |
| `_context/cli-peer/CONTRACT.md` | 互換ポリシー追記 |
| `tests/unit/features/sync/compat-check.test.ts`（仮） | 意図的 NG / OK |
| i18n（`bmxt-i18n`） | 警告 EN+JA |

**Feature 初期語彙（閉じた列挙・例）**

`tabs_list` · `tabs_ops` · `open_tabs` · `search_query` · `bookmarks_ops` · `bookmarks_import` · `dom_list` · `nav_control` · `probe_capabilities` · `mesh_peers`（wire 追加時に同リストへ追記）

**実装チェック（段階）**

- [x] **29.0 契約:** 本節 + CONTRACT に A+C · 警告のみ · 加算フィールド方針を固定
- [x] **29.1 hello 加算:** CLI `DoorHelloBody` · 拡張 `unsealDoorHello`（欠落許容）· 接続前自動評価
- [x] **29.2 peer_announce:** TS+Rust wire · 双方向交換 · 接続後自動評価
- [x] **29.3 表示:** 接続ログ · `sync -status` · `aboutbmxt -system` · i18n
- [x] **29.4 意図的 NG unit:** wire 不一致 · feature 欠落 · 旧 peer · 未知トークン · 一致ポジティブ（接続継続 assert）
- [x] **29.5 検証:** TS/Rust unit 緑 · CONTRACT / CLI README 短記 · `cargo check -p bmxt-cli` 緑（フル `pnpm run verify` は手元任意）

**意図的 NG ケース（必須）**

| ケース | 注入 | 期待 |
|--------|------|------|
| wire 不一致 | `wireProtocol: 999` | `compat.warn`（wire）· 接続継続 |
| feature 欠落 | peer から例 `dom_list` を落とす | 欠落名を列挙 · 接続継続 |
| 旧 peer | compat フィールド無し | ソフト warn（不明／旧）· 接続継続 |
| 未知 feature | 将来トークンを広告 | allowlist 外は無視（warn にしない） |
| 一致 | 現行定数どおり | `compat.ok` · warn 無し |

**スコープ外（本節）**

- 製品セマンバー一致 / min-peer-semver 範囲判定
- 不一致時の接続拒否・コマンド拒否（将来 C 昇格候補）
- MCP サーバ自己申告版（`0.2.0`）との連動
- 旧バイナリ実物マトリクス E2E
- `probe_capabilities`（ブラウザ API）へのセマンバー混入

**参照:** plan `cli_ext_compat_check` · `_context/cli-peer/CONTRACT.md` · `hosts/cli/src/door.rs` · `door-hello.ts` · `bmxt-sync-wire` · `sync/types.ts` · §10 · §11 · §17

### 30. パッケージ更新／サプライチェーン（Node · pnpm · GitHub ネイティブ）

**背景:** Node 実行環境はすでに **`.nvmrc` = 24**（LTS）・CI も `node-version-file` 参照。製品セキュリティの本命は拡張ランタイム（CSP 等）であり、Node/pnpm は **ビルド・テスト・codegen**。依存の信頼は「スキャナ増設」より **lockfile 規律 + 変更レビュー** で上げる。

**現状（方針どおり）**

| 項目 | 状態 |
|------|------|
| `.nvmrc` / CI Node | 24 |
| `pnpm-lock.yaml` + `--frozen-lockfile` | 正本 |
| `.npmrc` `save-exact=true` | あり |
| `packageManager`（Corepack） | ピン済み |
| CI `pnpm audit --audit-level=critical` | critical のみゲート（README 明記） |
| WXT/selenium 系 high 残差 | 拡張バンドル非同梱として許容 |
| `engines.node` | **`>=24`**（契約化済み） |
| `@types/node` | **24.19.4** exact（実行 24 と整合） |
| Dependabot / PR dependency-review | **追加済み**（`.github/dependabot.yml` · `dependency-review.yml`） |
| 商用 SCA（Snyk / Socket / Mend 等） | なし（**当面入れない**） |

**決定済み方針**

| 項目 | 内容 |
|------|------|
| Node | **24 LTS 維持**。25+（非 LTS）へ上げない |
| audit | **critical ゲート維持**。`high` 化や `audit fix --force` はしない |
| 外部ツール | **商用 SCA は導入しない**。追加ベンダー自体がサプライチェーン面になる |
| 更新経路 | **GitHub ネイティブのみ**（Dependabot + PR dependency-review） |
| 第一党の厚い防御 | lockfile / exact / frozen / Corepack を崩さない |

**やる（小さスコープ）**

- [x] **30.1 `engines`:** `package.json` に `"engines": { "node": ">=24" }`（`.nvmrc` と契約化）
- [x] **30.2 型整合:** `@types/node` **24.19.4** exact · `esbuild` **0.25.12** exact（`^` 撤去）· `pnpm-lock.yaml` 同更新
- [x] **30.3 Dependabot:** `.github/dependabot.yml` — `npm` + `github-actions`（週次 · `versioning-strategy: increase`）
- [x] **30.4 PR review:** `.github/workflows/dependency-review.yml`（`dependency-review-action@v4` · **critical** のみ失敗）
- [x] **30.5 README:** EN/JA の pnpm/Node 節に engines・types・「商用 SCA 当面なし / GitHub ネイティブ優先」を短記
- [x] **30.6 検証:** `pnpm audit --audit-level=critical` green · `pnpm run verify` ok

**後回し（別判断・本節の外）**

- pnpm `minimumReleaseAge`（新規 publish の時間差 · `.npmrc`）
- 限定 `pnpm.overrides`（既存 `shell-quote` と同型 · 1 パッケージずつ verify）
- GitHub Actions の commit SHA ピン（Dependabot actions 更新とセット）
- WXT / selenium ツリーの high ゼロ化
- 商用 SCA の評価 PoC（第一党制御のあとでも足りない場合のみ）

**スコープ外**

- Node 非 LTS 追従
- audit high ゼロ / `audit fix --force`
- `ignore-scripts=true` 全面（`postinstall` → `wxt prepare` を壊す）
- 拡張 CSP・メッセージ検証の再設計（別レイヤ）

**参照:** plan `node_security_scope` · README「pnpm dependencies and security」· `.nvmrc` · `.npmrc` · `.github/workflows/ci.yml`

### 31. Family mesh remesh（door 復旧後もブラウザ同士が見えない）

**症状:** 両プロンプト `sync -status` が **CLI のみ connected**。daemon 再起動しても Chrome↔Firefox が互いに出ない。MCP の `tab -list --peers` は星型（CLI→各ブラウザ）では成功する。

**根因**

| 項目 | 内容 |
|------|------|
| 宿主 | WebRTC は `bmxt.html` のみ。door 自動再接続は **CLI 辺だけ** |
| mesh | `mesh_peers` / `mesh_signal` は connected 増加時の一発。脱落・失敗後のリトライなし |
| ゾンビ | PC `failed`/`closed` でもセッション残存 → busy / inbound offer 無視 |
| door 409 | CLI が旧セッションを connected と見ると再握手拒否 |
| onCommand 上書き | `installPeerCompat`（`8be004e`）が単一 `commandBus.onCommand` を上書きし、`installAutoMesh` の `mesh_peers` / `mesh_signal` が死ぬ |

**実装（完了）**

- [x] **31.1** live = PC connected **かつ** DataChannel open（`mesh-live.ts`）
- [x] **31.2** `failed`/`closed` → `closeSession`（command-bus）
- [x] **31.3** `requestFamilyRemesh` — door already / connected / peer drop からデバウンス再広告
- [x] **31.4** CLI door: 409 廃止 → `drop_peer` 差し替え。`busy_set` は connected のみ。脱落時も残存へ announce
- [x] **31.5** unit: `mesh-live` · remesh offer 対象
- [x] **31.6** CLI: 空の `mesh_peers`（door remesh 促し）にも **兄弟一覧を reply announce**。`attach_peer` でも必ず announce（星型でブラウザ側 advertise が空になる穴）
- [x] **31.7** `commandBus.onCommand` を fan-out（`command-handler-fanout.ts`）。auto-mesh と peer-compat 共存
- [x] **31.8** `startDirectedOffer`: 非 live セッションを busy 判定前に close（stuck connecting の永続ブロック防止）
- [x] **31.9** 堅牢性: 購読者契約 unit · directed offer 上限付き再試行ログ · `sync -status` の roster/live 分離 · CLI mesh hop ログ · `pnpm run test:e2e:family-mesh`（verify は door 空き時のみ）

**手元確認**

- [x] 両プロンプト `sync -status` に **CLI + 相手ブラウザ** の connection 行（daemon.log: 双方 `mesh_peers` nudge `announced=1`＝相手を live 接続として広告）
- [x] MCP `sync -ping` 両ブラウザ ok · `tab -list --peers` ok（星の回帰なし）
- [x] プロンプト `reload` / daemon 差し替え後に再 mesh（§31.7 込みビルド）

**スコープ外:** STUN/TURN、SW peer 宿主

**参照:** plan `fix_family_mesh_remesh` · `mesh_remesh_root_cause` · `auto-mesh.ts` · `command-handler-fanout.ts` · `door.rs` · `bus.rs` · §6 · §11

---

### 32. `tab -shot` / MCP DOM view-map（模式図 · LLM 視覚操作）

**前提:** §17 / §25 / §28（`dom_list` · 離散 `nav` · peer ワンショット）· §14–15（NonInteractive / MCP · POSIX）· §29（compat `features`）· plan `tab-shot_mcp_mvp`。

**目標:** LLM が MCP 経由で **DOM 模式図（内部レンダリング JPEG）** と **path inventory** を得てから `nav` を操作し、結果を再描画で確認できるようにする。`captureVisibleTab` / `<all_urls>` は使わない。`dom`（広い inventory / scroll_scan）と `nav`（operate）は置き換えず、**視覚 + path レイヤ**として追加する。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 文法 | 既存 first `tab` に第二コマンド **`tab -shot`**。CLI / NonInteractive は **`--device <id> --tab <n>` 必須**（`dom -list` peer ワンショットと同型）。任意 `--quality <0-100>`（既定 **60**） |
| レンダリング | `chrome.scripting.executeScript` で viewport 内操作要素を canvas 模式図化（JPEG）。撮影前に対象 tab を activate。**`tabs.captureVisibleTab` 不使用**。CDP / native messaging は使わない |
| Wire | `tab_capture` / `tab_capture_chunk` / `tab_capture_result`（+ 任意 `inventory`）。compat feature トークン **`tab_capture`**（旧 peer は明確失敗） |
| HostEffect | `TabShot { device_id, tab_id, quality }` → local view-map または peer RPC |
| MCP | 型付き tool **`tab_shot`** → **`ContentBlock::image`** + meta / **`tab-shot-target:`** text。通常の text-only `map_exec_result` は通さない |
| 人間向け exec | stdout は meta（source / device / tab / bytes / quality / targets）+ target 行 + 長さ上限付き data プレビュー。巨大 base64 を主出力にしない |
| エージェントループ | `tab_shot` → `nav -click\|-type`（target path）→（任意）再 `tab_shot`；必要時のみ `dom_list` |

**アーキテクチャ（要約）**

```
LLM → bmxt mcp tab_shot
  → resident: tab -shot --device … --tab …
  → peer RPC tab_capture
  → activate + executeScript(DOM view-map) → JPEG + inventory
  → tab_capture_result|chunk… → MCP ContentBlock::image + target text
```

| Path（想定） | 役割 |
|--------------|------|
| `shared/crates/bmxt-sync-wire` · `shared/lib/features/sync/types.ts` · `compat/constants.ts` | wire + feature `tab_capture` + `inventory` |
| `shared/lib/features/page-dom/injected-dom-view-map.ts` · `tabs/dom-view-map.ts` | inject → canvas JPEG + targets |
| `shared/lib/features/sync/adapters/webrtc-command-bus.ts` | inbound `tab_capture` → chunk 返信 |
| `manifest/bmxt-codegen.json` · `cmd/tabs.rs` · codegen | `-shot` · `HostEffect::TabShot` |
| dispatch / CLI peer host | effect → local / peer |
| `hosts/cli/src/mcp/{mod,grammar}.rs` | `tab_shot` · image ContentBlock |
| i18n · `docs/*/commands/cli.md` · CONTRACT · `map_command.csv` | EN+JA · MCP 表 · RPC 一覧 |

**実装チェック（段階）**

- [x] **32.0 契約:** 本節方針を `CONTRACT.md`（RPC · MCP image）/ docs CLI MCP に追記
- [x] **32.1 Wire:** `tab_capture` (+ chunk / result / inventory) · compat allowlist · 旧 peer 欠落時の失敗メッセージ
- [x] **32.2 DOM view-map:** `executeScript` 模式図 · activate · JPEG quality · 空/過大/非 jpeg 拒否 · bus 応答（`captureVisibleTab` 廃止）
- [x] **32.3 文法:** `tab -shot` · `HostEffect::TabShot` · codegen · 拡張 / CLI handler
- [x] **32.4 MCP:** typed `tab_shot` · image ContentBlock 専用マッピング · target 行 text · exec / `bmxt_run` は data 行を切り詰め
- [x] **32.5 i18n / docs:** usage・エラー EN+JA · CLI MCP 表 · エージェント向け shot→nav フロー · `map_command.csv`
- [x] **32.6 検証:** Rust parse/quality · TS chunk 再組立 · codegen/manifest/host-blind/cli-io/tsc/wasm · Cursor MCP 手元は下記スモーク

**手元スモーク**

- [ ] `bmxt exec -- 'tab -shot --device <id> --tab <n>'` が meta + target 行を返しハングしない
- [ ] MCP `tab_shot` で Cursor に模式図 JPEG と path 一覧が表示される
- [ ] `tab-shot-target:` の path で `nav -click` / `-type` → 再 `tab_shot` で UI 変化が分かる
- [ ] `chrome://` 等は従来どおり拒否 · 非対応 peer は feature 欠落で明確失敗
- [ ] quality 省略時 60 · 範囲外は misuse（exit 2）

**スコープ外（本節）**

- フルページ stitch（`--scroll-scan` 連動連結）
- Interactive HUD（`nav -enter`）連動ショット
- CDP / native messaging / `captureVisibleTab`

**参照:** plan `tab-shot_mcp_mvp` · §17 · §25 · §28 · §14–15 · §29 · `hosts/cli/src/mcp/` · `shared/lib/features/sync/` · skill `bmxt-add-command` · skill `bmxt-i18n` · `_context/cli-peer/CONTRACT.md`

---

### 33. CLI セットアップウィザード（`bmxt setup` · 時限 claim · daemon セットアップページ · 設定流し込み）

**前提:** §10 / §11（door）· §21（daemon）· §29（compat `features`）· door セキュリティ修正（Host 照合 · CLI 専用経路の Bearer トークン `door-token` · `Origin` 拒否 · CORS は拡張オリジン限定）済み · plan `cli_setup_wizard_considerations`。

**目標:** Rust だけで書く Anaconda（Fedora）風のハブ型 TUI で、拡張機能を含む全体のセットアップを一度で終える。seed を直接渡さず、**時限式の引き換え券（claim token）** を daemon 配信のセットアップページと拡張機能の静的 content script で受け渡す。ECDH と確認コード（SAS）で相手を確かめ、Family 参加後は既存の door 自動ハンドシェイクで WebRTC をつなぎ、セットアップ中に限って UI 設定 bundle を流し込む。

**製品方針（決定済み）**

| 項目 | 内容 |
|------|------|
| 形態 | clap host mode **`bmxt setup`**（grammar 外。`exec` / `mcp` からは起動不可）。ratatui のハブ画面で spoke を埋め、「適用開始」まではシステムを変更しない |
| ポート | **17653 固定のまま**（可変化しない） |
| 引き換え券 | 256 ビット乱数 · daemon のメモリのみ · **5 分** · 1 回限り。URL フラグメント `http://127.0.0.1:17653/setup#c=<token>` で渡す |
| 相手の確認 | ECDH P-256（拡張は WebCrypto、Rust は `p256`）+ **6 桁 SAS** を端末とページに表示し、端末で承認。同一券への 2 件目の claim は両方拒否して警告 |
| セットアップセッション | SAS 承認後に `setupSessionId` を発行 · **10 分** · 1 回の commit で閉じる。この期間に限り拡張は設定の上書きを **自動受け入れ** |
| 上書きの注意 | すべての設定が上書きされるため **初回実行を推奨**。既存状態があれば適用前に再確認 |
| content script | **方式 A（静的宣言）**。WXT `defineContentScript` で `http://127.0.0.1:17653/setup*` · `http://localhost:17653/setup*` · `ISOLATED` world。権限・CSP の追加なし |
| プロンプトウィンドウ | 自動では開かない。ページの **「BMXt プロンプトを開く」ボタン**（ユーザー操作）で開く |
| 暗号化メッセージ | **v2 のみ**（ヘッダーを AAD で保護 · envelope ID で再送拒否）。**v1 は後方互換を切り捨て**、更新を促すエラー。CLI と拡張は同時公開 |
| 招待 `bmxt1.` | 手動フォールバックとして残す（期限は付けない。seed そのものである旨を警告） |
| ブラウザ | 既定ブラウザに拡張が無い場合は **URL を端末に表示するだけ** |
| 設定の流し込み | `SettingsFileV2` の **bundle 全体**。prepare で拡張の既定値との差分を受け取り警告 → commit。Family の秘密情報は送らない |
| 選択式（既定オフ） | 背景画像の送信（チャンク分割）· 回答ファイル（kickstart 相当）· 自動起動（systemd user / launchd / Run キー）· MCP 設定ファイルへの書き込み |
| 警告 | 既定値と違う設定（CLI / 拡張）· 既存 Family · 稼働中 daemon · 既存 MCP / 自動起動。旧バージョン（`features` 欠落）はアップグレードを促し、流し込みをスキップ |

**フロー（要約）**

```
bmxt setup (TUI) → hub rpc setup.begin (Bearer) → claimToken
  → ブラウザで /setup#c=<token> を開く（開けなければ URL 表示）
  → content script: フラグメント読取 → replaceState で消去 → BG へ
  → BG: POST /v1/setup/claim (token, extPub, version, features)
  → 端末とページに SAS → 端末で承認 (hub rpc setup.approve)
  → BG: POST /v1/setup/claim/<id> → AES-GCM(invite + setupSessionId + exp)
  → Family 参加 → ページのボタンでプロンプトを開く → 既存 door hello / offer → WebRTC
  → setup_session_begin → settings_apply_prepare（差分警告）→ settings_apply_commit
```

| Path（想定） | 役割 |
|--------------|------|
| `hosts/cli/src/setup/`（新規） | ハブ型 TUI · 純粋な状態機械 · 回答ファイル · 選択式 spoke |
| `hosts/cli/src/door.rs` · `hub_rpc.rs` | `/setup`（静的 HTML/JS · 厳格 CSP · `no-store` · `no-referrer`）· `/v1/setup/claim` · `setup.begin` / `approve` / `status`。セッション外は 404 |
| `shared/crates/bmxt-family/` · `shared/lib/features/sync/crypto/family-crypto.ts` | envelope v2 · claim / SAS 導出（共通テストベクトル） |
| `shared/crates/bmxt-sync-wire/` · `compat.rs` · `sync/types.ts` · `compat/constants.ts` | `setup_session_*` · `settings_apply_*`（chunk）· features `envelope-v2` / `setup-session-v1` / `settings-apply-v1` |
| `shared/entrypoints/bmxt-setup.content/`（新規） | セットアップページ専用 content script（`textContent` のみ · `data-bmxt-ext` で存在通知） |
| `shared/lib/features/page-scripting/ensure-content-script.ts` | 一括注入を **各スクリプトの `matches` で絞る**（現状は全 CS を URL 不問で注入） |
| `shared/lib/features/sync/`（setup 受信） | 送信元確認 · claim · Family 参加 · 受け入れ期間 · 検証 · 保存 · 即時反映 · 退避と復元 |
| `store/amo-privacy-en.txt` · `site/index.html` | 開示文の更新（loopback ページへの CS · content script 起点の特権メッセージの例外） |

**実装チェック（段階）**

- [x] **33.0 契約:** `CONTRACT.md` に setup 経路 · 引き換え券 / SAS / TTL · セットアップ受け入れ期間 · 設定 push（不変条件 4 の例外）· envelope v2 と v1 廃止 · プロンプトはボタン起動を追記
- [x] **33.1 envelope v2:** Rust / TS 実装 · AAD · envelope ID の再送拒否 · v1 拒否と EN+JA の更新案内 · feature `envelope-v2` · 共通テストベクトル
- [x] **33.2 claim プロトコル:** 券の発行 / 照合（定数時間）/ 1 回限り / 5 分 · ECDH P-256 · SAS · 結果の AES-GCM · 2 件目の claim 拒否
- [x] **33.3 daemon 経路:** `/setup` 静的ページ · `/v1/setup/claim` · 結果取得 · hub rpc `setup.*` · セッション外 404 · 回数制限 · 秘密情報をログに出さない
- [x] **33.4 拡張:** 静的 content script · 一括注入の `matches` 絞り込み · BG の送信元確認と claim · Family 参加 · ボタンでプロンプト起動 · 旧版 / Firefox 権限不足のページ案内
- [x] **33.5 設定の流し込み:** `setup_session_begin/end` · `settings_apply_prepare/commit` · 背景画像のチャンク（上限 · SHA-256 · MIME）· 既定値差分の警告 · 退避と復元 · 外部ストレージ（FSA）時の扱い
  - 実装済み: `settings_apply` チャンク wire · 拡張受信（セッション検証 · 1 回限り · 退避 `bmxt_ui_settings_pre_setup_backup_v1`）· 背景画像（ファイル名 · 件数 · サイズ上限）· 既定値差分の警告· 復元 `setting -restore-setup`（退避を検証して戻し、退避を削除）· FSA モードは外部へ先に書き、失敗時は内部へ切り替え · セットアップ中は `sync` オフでも Family を起動
- [x] **33.6 TUI:** ハブ / spoke · 状態機械 unit · SAS 承認画面 · 接続待ちとフォールバック（招待貼り付け / ファイル）· 結果サマリ
  - 実装済み: `bmxt setup`（ハブ / spoke · 状態機械 unit · SAS 承認 · 結果ログ）· フォールバック（ブラウザ画面で `f`: 招待の貼り付け · `w` で 0600 の券ファイル · 新規ピア検出。この経路では設定 push を行わない）
- [x] **33.7 選択式 spoke:** 回答ファイル（スキーマ · 秘密情報の拒否 · `sas: skip` は明示 + 警告）· 自動起動（登録と解除）· MCP 設定（同意 · マージ · バックアップ）
  - 実装済み: 回答ファイル（`--answers` · 未知フィールド拒否 · 秘密情報なし · SAS 省略不可）· 自動起動の登録と解除（ハブで 変更なし → 登録 → 解除 · 回答ファイル `removeAutostart`）· Cursor MCP（マージ · バックアップ）
- [ ] **33.8 i18n / docs / ストア:** EN+JA（TUI · ページ · 拡張）· `docs/*/commands/cli.md` · README 類 · changelog（v1 廃止は互換性のない変更）· `release-notes.json` 対応版 · プライバシー開示 · CWS ダッシュボードのホスト権限説明 · AMO 審査メモ
  - 実装済み: EN+JA（TUI · ページ）· `docs/*/commands/cli.md` · `hosts/cli/README.md` · changelog / changeReport（拡張 0.96.6 · CLI 0.4.0）· `release-notes.json`（拡張 0.96.6 · CLI 0.4.0、`extension` 対応欄 0.96.6）· `site/welcome-content.json` · `store/description_*.txt` · README 類（EN / JA / LLM）· `store/amo-privacy-en.txt` · `site/index.html`（EN+JA）。**残り:** CWS ダッシュボードのホスト権限説明 · AMO 審査メモ（手作業）
- [x] **33.9 検証:** Rust（券のライフサイクル · SAS · v2 改ざん検出 · 404）· TS（送信元確認 · SAS ベクトル · 注入の絞り込み）· e2e（daemon ページ → claim → Family 参加 → WebRTC → 設定適用）· `pnpm run verify`
  - 実装済み: Rust / TS unit · `pnpm run verify` 通過 · Firefox ビルド · setup e2e（`pnpm run test:e2e:cli-setup`、opt-in）通過 · `test:e2e:family-mesh` 再実行 4/4 通過。e2e で見つけた修正: claim の結果取得を POST 化（Chrome は許可済みホストへの拡張 GET に `Origin` を付けない）· 保存済み BMXt 窓 ID が再起動後に別窓を指す件

**手元スモーク**

- [ ] 初回環境で `bmxt setup` → ページ → SAS 承認 → ボタンでプロンプト → `sync -status` に CLI が connected
- [ ] 設定 bundle が拡張に反映され、既定値との差分が事前に警告される
- [ ] 期限切れ（5 分 / 10 分）· 券の再利用 · 2 件目の claim が拒否される
- [ ] 旧版拡張（feature 欠落）でアップグレード案内が出て、流し込みがスキップされる
- [ ] 既定ブラウザに拡張が無いとき URL が表示され、手で開いて完了できる
- [ ] 通常の https タブにセットアップ用 content script が注入されない

**スコープ外（本節）**

- door ポートの可変化
- プロンプトウィンドウの完全自動起動
- `externally_connectable` · native messaging
- 拡張から CLI への設定の取り込み（双方向同期）

**参照:** plan `cli_setup_wizard_considerations` · §10 · §11 · §21 · §29 · `hosts/cli/src/door.rs` · `door_auth.rs` · `shared/crates/bmxt-family/` · `shared/crates/bmxt-sync-wire/` · `shared/lib/features/sync/` · skill `bmxt-ui-settings` · skill `bmxt-i18n` · `_context/cli-peer/CONTRACT.md`

### 34. BMXt Wire 規格化（BMXT-WIRE/1 · 異種ブラウザ間 WebRTC · Chrome→Firefox リモート nav + 翻訳流し込み）

**前提:** §6（Family · コマンドバス）· §10（CLI peer）· §17（`nav_control` RPC）· §29（compat `wireProtocol` + `features`）· §33（envelope v2）· plan `bmxt_wire_規格化`。

**目標:** Family 同期の WebRTC 通信を、Chrome・Firefox・Rust CLI の 3 実装が対等に従う **BMXt 規格（BMXT-WIRE/1）** に引き上げる。スキーマの正本を 1 つにして TS / Rust を生成し、同じ適合テストを両方で回す。最初の適用例として、**Chrome で操作し、Firefox は WebRTC 越しに操作される側**（`tab` コマンドでタブ位置を変えられるのと同じ立場）として nav と翻訳結果の流し込みを実現する。各ブラウザの持ち味は消さない（Firefox 単体の BMXt は従来どおり動く）。

**現状の問題**

| 項目 | 内容 |
|------|------|
| 二重定義 | `sync/types.ts`（正本）を `bmxt-sync-wire/src/lib.rs` に手写し。一致チェックなし、ずれ既発生（`mesh_signal.role` · `nav_control` 真偽値 · `tabs_changed.first` · `activate.focusWindow`） |
| 受信検証 | `isBusCommand` は `type` / `id` が文字列かのみ |
| 送信元 | `from` を自己申告のまま信用（返信先 · メッシュ · compat 記録）。`in-page-peer-host.ts` が `via` を捨てている |
| テスト | 共通 fixture は `ping` / `ack` のみ。`verify` が `bmxt-sync-wire` / `bmxt-family` の cargo test を回していない |
| 仕様 | `CONTRACT.md` のみ。到達保証 · `seq` 欠落 · 未知 `type` · 切断時の挙動が未記述 |
| 切断 | 保留 RPC はタイムアウト（8〜60 秒）まで待つ。リモート nav のオーバーレイ / typing に期限なし |

**規格の層（決定済み）**

| 層 | 内容 |
|----|------|
| L0 Transport | `RTCDataChannel` `bmxt-sync` ordered · host-only ICE · non-trickle SDP |
| L1 Handshake | `bmxt-rtc1.` · Family AES-GCM envelope v2 · replay guard |
| L2 Frame | JSON text · サイズ上限 · 厳格スキーマ · **送信元照合（`from === via`）** |
| L3 RPC | `id` / `replyTo` · タイムアウト · ストリーム `seq` / `eof` · backpressure · キュー · **切断時の規範** |
| L4 Negotiation | `wireProtocol` · `features` · **`capabilities`** |
| L5 Operations | tabs · search · bookmarks · dom · nav_control ほか |

**版の規則:** 任意フィールド / 新しい型 / 新しい feature の追加は版据え置き（新しい型は相手が feature を広告している場合のみ送る）。必須フィールド追加 · 意味変更 · 旧メッセージを拒否する厳格化は `BMXT_WIRE_PROTOCOL` を 2 へ。未知 `type` は TS / Rust ともログに残して無視。

**切断時の規範（L3）**

| 項目 | 内容 |
|------|------|
| セッション世代 | 再接続ごとに epoch を進め、旧世代宛ての応答は捨てる |
| 即時失敗 | `failed` / `closed` で該当相手の保留 RPC を `detail: "disconnected"` で終了。一時的な `disconnected` の待機は上限あり（例: 5 秒） |
| 再送 | 操作ごとに冪等かを正本で宣言。冪等（`tabs_list` · `dom_list` · `probe_capabilities` 等）は自動再送可。非冪等（`open_tabs` · `tabs_ops` · `apply_typing` · `click` 等）は `idempotencyKey` 付き、受信側は重複を実行せず前回結果を返す |
| ストリーム | 途中再開なし。受信分を部分結果として確定し、必要なら最初からやり直す |
| リモート nav リース | Chrome が数秒おきに heartbeat。途絶（例: 10 秒）で Firefox はオーバーレイと typing を自動終了 |
| 入力途中の文字 | Chrome が typing バッファと訳文を保持。再接続後はユーザー確認のうえ `idempotencyKey` 付きで再送（黙って自動送信しない） |

（数値はたたき台。34.0 で確定）

**リモート nav + 翻訳の流れ（要約）**

```
Chrome: tab ピッカーで Firefox メンバーのタブを選択 → nav 開始（NavTarget remote）
  → nav_control start / move / click → Firefox がオーバーレイ駆動
  → nav_control_result に typingMultiline / initialValue → Chrome で typing 開始
  → Chrome の Translator でプレビュー（翻訳は Chrome 内で完結）
  → Alt 長押し → nav_control apply_typing（訳文 · idempotencyKey）→ Firefox の入力欄へ
```

| Path（想定） | 役割 |
|--------------|------|
| `docs/spec/bmxt-wire.md` · `docs/ja/spec/bmxt-wire.md`（新規） | 規範（MUST / SHOULD）· 上限 · 状態遷移 · 版の規則 · 切断時の規範 |
| `shared/manifest/bmxt-sync-wire.json`（新規） | 正本: 定数 · feature / capability 語彙 · 全メッセージ型 · サブ型 · 必須 / 任意 / 既定値 · 長さ上限 · 列挙 · 冪等性 |
| `scripts/codegen/sync-wire.mjs`（新規） | TS（型 · 定数 · 検証関数）/ Rust（serde · `validate()`）生成。`check-generated.mjs` に統合 |
| `shared/lib/features/sync/types.ts` · `compat/constants.ts` | 生成物の再エクスポート shim |
| `shared/lib/features/sync/peer/webrtc-session.ts` | `isBusCommand` → 生成検証関数 |
| `stabilizers/peer-host.ts` · `adapters/in-page-peer-host.ts` · `adapters/webrtc-command-bus.ts` | `onCommand(command, via)` · 送信元照合 · epoch · 即時失敗 · 冪等キー |
| `hosts/cli/src/bus.rs` | `via_remote` による送信元照合（既存の `via_remote` を活用） |
| `shared/manifest/wire-fixtures/{valid,invalid}.json`（新規・各 1 ファイル） | TS / Rust 共通の適合テスト fixture |
| `shared/lib/features/nav/use-nav-mode.ts` | `NavTarget`（local / remote）· typing は Chrome バッファで確定時のみ送信 · リース heartbeat |
| `shared/lib/features/sync/bus/apply-remote-nav-control.ts` | 受け付け設定の確認 · テキスト長上限 · リース期限切れで自動終了 |
| `shared/lib/features/translate/` | ロジック不変。Firefox のローカル translate は Chrome 専用フラグで隠す（§E 残の §5.4） |

**実装チェック（段階）**

- [x] **34.0 仕様書:** L0〜L5 の規範 · 上限 · 状態遷移 · 版の規則 · 切断時の規範（EN+JA）。文字数上限の単位を統一（TS は UTF-16 単位、Rust はバイト）。`CONTRACT.md` は参照に置き換え
- [x] **34.1 スキーマ正本:** `bmxt-sync-wire.json` を定義し、既存のずれを正本側で 1 つに決めて解消
- [x] **34.2 codegen:** `sync-wire.mjs` で TS / Rust 生成 · `types.ts` / `constants.ts` を shim 化 · `check:generated` 拡張
- [x] **34.3 受信検証の厳格化:** 生成検証関数に置換 · 未知 `type` はログ + 無視に TS / Rust 統一
- [x] **34.4 送信元照合:** `onCommand(command, via)` · `from !== via` を拒否（`pending-offer` の初回 1 通で相手確定）· `mesh_signal` は `originDeviceId` を別扱い · CLI `bus.rs` にも同じ拒否
- [x] **34.5 適合テスト:** `wire-fixtures` を TS（`wire-conformance.test.ts`）/ Rust（`tests/conformance.rs`）で共有 · 往復一致 · 上限境界 · `verify.mjs` に `cargo test -p bmxt-sync-wire -p bmxt-family` 追加 · fuzz seed に追加
- [ ] **34.6 切断時の規範:** epoch · 保留 RPC の即時失敗 · `idempotencyKey` と受信側の重複排除 · ストリームの部分確定 · Chrome × Firefox の切断 / 復旧 e2e
  - 済: 保留 RPC の即時失敗（failed/closed）+ `disconnected` 5 秒 grace · `idempotencyKey`（TTL 120 秒 / 256 件 /（from, key））· ストリームは再開なし（部分確定のみ）。epoch は採らず、切断時の保留破棄で代替（仕様書 §5）
  - 残: Chrome × Firefox の切断 / 復旧 e2e（unit `wire-l3-disconnect.test.ts` のみ）
- [x] **34.7 capabilities:** `peer_announce` に任意フィールド `capabilities`（`translator:ja-en` · `translator:en-ja` · `nav_remote_accept`）。版据え置き
- [x] **34.8 リモート nav wire:** `nav_control_result` に `typingMultiline` / `initialValue` / `label` · `apply_typing` / `type_path` の長さ上限（例: 8000 文字）· リース heartbeat · 受信側「リモート nav を受け付ける」設定（既定オフ案 · skill `bmxt-ui-settings` · `bmxt-i18n`）
  - 実装: `sync -remote-nav [--on|--off]`（`bmxt_sync_remote_nav_v1`）。**既定はオン**に変更（Family 内は既に相互信頼で、`tab -send` 等も既定で受け付けるため）。オフで `remote_nav_disabled` 拒否 + capability `nav_remote_accept` を外して再告知
- [x] **34.9 リモート nav UI:** `use-nav-mode` に `NavTarget` · tab ピッカーから相手タブを選んで nav に入る導線（skill `bmxt-add-command`）
  - 実装: `nav -enter --device <id> --tab <id>`（UiAction `nav_arm_remote`）+ `NavTabDriver`（local / remote）。tab picker からの導線は未着手。リモートでは overlay メニュー・テキスト選択・空間 resync は非対応（`remote-unsupported`）、revert は `clear_typing`
- [x] **34.10 translate:** Firefox のローカル translate を Chrome 専用フラグで隠す · Chrome から Firefox への訳文流し込みを確認
  - 実装: UA 判定ではなく `isBuiltInTranslatorSupported()` で `translate -on` を拒否（`translate.hostUnsupported`）。流し込みの手元確認は未実施（下の手元スモーク）
- [ ] **34.11 検証:** `pnpm run codegen` · `pnpm run verify` · `test:e2e:family-mesh` · docs / README / changelog / プライバシー開示（入力テキストが Family 内の別端末へ送られる旨）
  - 済: codegen · check:generated · tsc · unit · cargo test（core / sync-wire / family 他）· docs（nav / sync / translate EN+JA · spec）
  - 残: フル `pnpm run verify`（build:wasm · build · e2e）· `test:e2e:family-mesh` · changelog · プライバシー開示

**手元スモーク**

- [ ] Chrome + Firefox の 2 窓で、Firefox のタブを選んで nav 開始 → typing 中に Chrome で翻訳プレビュー → Alt 長押しで Firefox の入力欄に訳文が入る
- [ ] Firefox 側で受け付け設定がオフのとき、リモート nav が拒否される
- [ ] typing 中に Firefox の窓をリロード → Chrome の保留 RPC がタイムアウトを待たずに失敗 · Firefox のオーバーレイがリース切れで消える · 再接続後の再送で文字が二重入力されない
- [ ] `from` を偽装したメッセージが拒否される

**スコープ外（本節）**

- ストリームの途中再開
- Firefox への翻訳エンジン（Bergamot 等）同梱 · クラウド翻訳
- インターネット越しの relay / TURN
- typing 中の文字を 1 文字ずつ相手へ送る方式

**参照:** plan `bmxt_wire_規格化` · §6 · §10 · §17 · §29 · §33 · `_context/cli-peer/CONTRACT.md` · `shared/lib/features/sync/` · `shared/crates/bmxt-sync-wire/` · `shared/crates/bmxt-family/` · `shared/crates/bmxt-peer-rtc/` · `shared/lib/features/nav/` · `shared/lib/features/translate/`

### 35. 混乱した代理人対策（受信側ポリシー · Rust 判定 · 書き換えの保留承認）

**追補（2026-12-29）:** CLI に包括許可を出さないという本節の方針は §49 で改めた。既定は都度承認のまま、人が明示して選んだときだけ「プロンプト窓を閉じるまで」の許可を与えられる。

**前提:** §14（ワンショット `/v1/exec`）· §21（daemon · door Bearer）· §25 / §32（MCP 離散 nav · `tab -shot`）· §34（送信元照合 `from === via` · `sync -remote-nav`）· plan `mcp_and_peer_hardening`（第 3 版）。

**目標:** 次の 2 つを防ぐ。(1) LLM エージェントがページ等に仕込まれた指示で予期しない操作をする。(2) BMXt の処理に侵入され、Family メッシュ内で攻撃が伝播する。防波堤は **人だけが操作できる受信側の拡張** と **Rust の判定コア**（`bmxt-security`）。直接の侵入口（`RUN_CMD` 送信元検証 · door の Host / Origin / Bearer · Family envelope）は既に塞がっているため、本節は正規の資格を持つ側が悪用される経路が対象。

**調査で判明した前提（第 3 版の根拠）**

| 項目 | 内容 |
|------|------|
| CLI 側では人とエージェントを区別できない | door トークン（`~/.config/bmxt/door-token`）と Family 鍵（`config.json` の `seed_b64`）は同一 OS ユーザーのエージェントも読める。`bmxt exec` · `curl` · `/v1/hub/rpc` で MCP を迂回できる |
| 送信者が拡張である証明がない | 端末 ID · 表示名 · `peer_announce` は自己申告。Family 鍵を持てばどの端末にもなりすませる。CLI daemon で許可を判定しても偽装された「許可」を受け付けうる |
| 実際の書き換えは受信した拡張が行う | `open_tabs` · `tabs_ops` · `bookmarks_ops` · `bookmarks_import` · `nav_control` はすべて WebRTC 経由で拡張が実行する → **最終判定は受信側の拡張に置く** |
| 期限付きの包括許可は流用されうる | 無害な理由で得た許可の時間内に別の操作ができる → **保留した命令そのものを一件ずつ承認**（承認内容と実行内容が一致） |
| `/v1/hub/rpc` の書き換え系メソッド | `tabs_ops_on` · `open_tabs_on` · `bookmarks_*_on` · `nav_control_on` がトークンだけで呼べる → exec と同じ規則で扱う |

**方針（決定済み）**

| 項目 | 決定 |
|------|------|
| 最終判定 | **受信した拡張**（第 2 層）。CLI の door は早期拒否と案内（第 1 層 · 補助） |
| 判定ロジック | Rust の新クレート **`shared/crates/bmxt-security/`**。拡張は WASM（bmxt-core の WASM に同梱 · 1 本のまま）、CLI はネイティブで同じ実装を使う。TS 側は保存 · 画面 · つなぎ込みのみ |
| 分類の正本 | `shared/manifest/bmxt-sync-wire.json` の request ごとの `policyClass`（TS / Rust へ生成） |
| `mutate` | **すべての端末**からの命令を受信側で保留し、人が「今回だけ実行」を押したときにその命令だけ実行 |
| 期限付きの包括許可 | **ブラウザ端末からの送信だけ**の補助（15 分 / 1 時間 / ブラウザ終了まで）。CLI 端末からの要求には「今回だけ実行」「拒否」のみ |
| 承認の経路 | BMXt ウィンドウのボタンのクリックのみ（ウィンドウへのコマンド入力では承認しない） |
| `dom` / `capture` | 端末別の永続許可（既定拒否 · 既存端末も含む）。`sync -allow` / `-deny` は受信側ブラウザで実行 |
| `nav` | `mutate` に統合（B の永続許可の対象外） |
| `sync -remote-nav --off` | 主スイッチとして保留より先に拒否 |
| `settings_apply` | 既存のセットアップセッション（単回 · 送信元束縛）のまま |
| `bmxt mcp --allow-mutations` | **廃止**（指定時は stderr に案内して無視）。書き換え系ツールは常に一覧に出し、`reason` 引数を付ける |
| `bmxt exec` | MCP と同じ規則。CLI 内部の状態を変える effect（設定 · Family 離脱 · 切断など）は exec / MCP から常に拒否（人は REPL から） |
| 古い相手 | 相手の拡張が feature `security_grants` を持たなければ、第 1 層で書き換えを拒否し更新を案内（安全側） |
| 保存先 | 永続許可は `chrome.storage.local`、保留キューと期限付き許可は `chrome.storage.session`。どちらも設定書き出し · `settings_apply` の対象外 |

**命令の分類（`policyClass`）**

| policyClass | 対象 | 受信側の扱い |
|-------------|------|--------------|
| `read` | `ping` · `tabs_list` · `search_query` · `probe_capabilities` · `tabs_changed` | 実行 |
| `dom` / `capture` | `dom_list` / `tab_capture` | 永続許可がなければ `peer_grant_denied:dom\|capture` |
| `mutate` | `open_tabs` · `tabs_ops` · `bookmarks_ops` · `bookmarks_import` · `nav_control` | 保留 → 承認で実行 · 拒否 / 失効は `hold_notice` |
| `setup` | `settings_apply` | 既存のセットアップセッションで判定 |

**モジュール構成**

| Path（想定） | 役割 |
|--------------|------|
| `shared/crates/bmxt-security/` | `classify` · `evaluate(meta, grants, now) -> Allow \| Hold \| Deny(class)` · 保留キューの状態遷移（最大 20 件 · 60 秒 · 重複排除）· `reason` 検証（最大 300 字 · 制御文字拒否）· 期限計算。`unsafe` なし |
| `shared/crates/bmxt-fuzz/` | `security_evaluate` · `security_hold_queue`（誤 Allow なし · 上限超過なし） |
| `shared/lib/features/security/gate/` | `handleIncoming` 先頭の 1 フック。実行 · 保留 · 拒否の振り分け |
| `shared/lib/features/security/hold/` | 保留キュー（session）· 承認時に元の処理へ渡して応答 |
| `shared/lib/features/security/window-grant/` | ブラウザ端末向けの期限付き許可 |
| `shared/lib/features/security/peer-grants/` | `bmxt_security_peer_grants_v1`（dom / capture） |
| `shared/lib/features/security/ui/` | `HoldRequestPanel`（送り主 · 命令の要約 · `reason` をテキストとしてのみ表示）· `WindowGrantBar`（残り時間 · 取り消し） |
| `shared/lib/features/security/index.ts` | 外部公開 API はここだけ |
| `hosts/cli/src/security/` | `exec_policy.rs`（effect の `scope` で判定）· `hub_rpc_policy.rs` · `hold_view.rs`（承認待ち / 拒否 / 時間切れの表示）· `untrusted_fence.rs`（nonce 枠を移設）· `door_auth.rs` を再エクスポート |
| 既存コードとの接点 | `webrtc-command-bus.ts` の 1 行 · `bmxt-shell.tsx` の UI 配置（`SyncLinkStatusBar` の隣）· `extension-storage/keys.ts` · wire / codegen manifest |

**実装済み（第 1 版 A · 第 3 版で一部置き換え）**

- [x] **35.A1 access 区分:** `bmxt-codegen.json` の全 effects / uiActions に `access: read|write` · `verify-manifest` で必須化 · codegen で Rust `Access` / `access()` · `check:generated` → **存続**（S1 で `scope: peer|local` を追加）
- [x] **35.A2 door 強制:** `ExecRequest.readOnly` / `ExecResponse.policy` · adapter で bundle 適用前の全件検査 + `apply_effect` / UI 適用入口 / pipe 消費 / close ウィザード / tab picker で拒否 · 旧常駐は `help` の事前確認で検出して拒否（`residentNoReadOnly`）→ **存続**（C で判定元を `exec_policy` に置き換え）
- [x] **35.A3 MCP:** 全ツールに注記 · nonce 付き「信頼できないデータ」枠（`OsRng` 128bit · 呼び出しごと）· `instructions` 更新 · `#[tool_handler(router = self.tool_router)]` の修正 → 注記と枠は**存続**。`--allow-mutations` と書き換え系ツールの非公開は **C で廃止**
- [x] **35.A4 仕上げ:** i18n EN+JA（`readOnlyRefused` · `residentNoReadOnly`）· README / docs / CONTRACT / README.llm の MCP 節 · `pnpm run verify` 通過 · 実 MCP クライアントでの確認は C 後にまとめて実施

**実装チェック（段階）**

- [x] **35.S1 共通の土台:** `bmxt-security` クレート（純粋ロジック · 単体テスト）· bmxt-core WASM へのエクスポート · `bmxt-fuzz` に 2 ターゲット · wire に `policyClass` · mutate 系の任意項目 `reason` · feature `security_grants` · `hold_notice` · mutate 応答の待ち時間 90 秒 · codegen / `verify-manifest` / fixtures · `handleIncoming` のフック（この段階は全許可）· effect の `scope: peer|local`
- [x] **35.S2 連鎖しないことの固定（P5）:** 受信した各命令の処理が送り主への応答と `tabs_changed` 以外の命令を送らないテスト · `tabs_changed` 受信で命令が発生しないテスト · `sanitizeRemoteOpenUrls` が `http` / `https` 以外（`javascript:` · `data:` · `file:` · `chrome:` · `chrome-extension:` · `moz-extension:`）を拒否するテスト
- [x] **35.C1 拡張の保留:** gate / hold / window-grant · `mutate` の保留 → 承認で元の処理へ · 拒否 / 失効の `hold_notice` · CLI 端末には期限付き許可の選択肢を出さない
- [x] **35.C2 拡張の UI:** `HoldRequestPanel` · `WindowGrantBar` · i18n EN+JA
- [x] **35.C3 CLI:** `security/` モジュール · `exec_policy`（peer 宛は通す · local は exec / MCP から拒否 · 古い拡張は拒否）· `hub_rpc_policy` · `hold_view`（REPL / exec / MCP の表示）· `untrusted_fence` の移設
- [x] **35.C4 MCP の見直し:** `--allow-mutations` 廃止（案内して無視）· 書き換え系ツールを常に公開 · `bmxt_run` と書き換え系ツールに `reason` · instructions（一件ずつ承認されること · 回避禁止）· 拒否 / 時間切れのエージェント向け案内
- [x] **35.C5 送信側の案内:** `peer-failure-tokens.ts` · CLI の失敗表示で承認待ち / 拒否 / 時間切れを案内化 · C 完了時点で報告し実機確認を依頼
- [x] **35.B1 永続許可:** `security/peer-grants/`（`bmxt_security_peer_grants_v1`）· gate で `dom` / `capture` を判定 · `remote-nav --off` の優先
- [x] **35.B2 コマンド:** `sync -allow <id> [--dom] [--capture] [--all]` / `sync -deny`（skill `bmxt-add-command`）· CLI 実行時は「受信側ブラウザで実行」案内 · `sync -members` に許可列 · `peer_grant_denied:dom|capture` の案内
  - **実装メモ（S1–B2）:** 保留キューは `chrome.storage.session` ではなく **ウィンドウのメモリ**（`security/hold/hold-store.ts`。拡張ページを閉じると保留は消え、送信側は時間切れ扱い）· C5 の対応表は `security/sender/guidance-keys.ts`（純粋）+ `guidance.ts`（i18n）· WASM 予算を 400 → **448 KiB** に引き上げ（現 434 KiB）· `sync -allow` / `-deny` は UiAction `sync_peer_grant`（scope local · CLI は案内して misuse）· 古い peer の拒否は CLI 第 1 層のみ（拡張の送信側は拒否しない）
- [x] **35.F 仕上げ:** Rust（`bmxt-security` 単体 · fuzz スモーク · exec / hub RPC 判定 · 枠 · wire 適合）· TS（保留 → 承認 → 実行 · 拒否 · 失効 · 正規化 · 書き出し非包含 · CLI 端末に期限付き許可なし）· e2e（ブラウザ間送信テストは準備で期限付き許可を投入）· README / `docs/commands/cli.md` / `CONTRACT.md` / `docs/spec/bmxt-wire.md` / `_context/map_command.csv` / release notes（拡張と CLI を同時更新 · 書き換えは受信側で毎回承認）· `pnpm run verify` · `pnpm run fuzz:smoke`
  - **実施メモ（F）:** e2e は `seedSecurityGrants`（`tests/e2e/helpers/family-mesh.ts`）で受信側に期限付き許可 + 名簿の行を投入 · `cli-setup` は `settings.json` を常駐起動前に書き、door からの `setting -set` が拒否されることを確認 · `pnpm run verify` に `cargo test -p bmxt-security` を追加 · `security/index.ts` から React 部品を分離（`security/ui/index.ts`。background バンドルに React を入れない）· `verify` / `fuzz:smoke` / `cargo test -p bmxt-cli` 通過 · 環境変数で有効化する mesh e2e（`BMXT_E2E_PICKER_PEER` · `BMXT_E2E_CLI_SETUP` 等）は :17653 使用中のため未実行

**実施順:** S1 → S2 → C1–C5 → B1–B2 → F

**手元スモーク**

- [ ] MCP の `bmxt_run` で `nav -click` / `tab -send` → 受信側ブラウザに保留が表示される · 「今回だけ実行」で実行され、表示された内容と実行内容が一致する · 拒否 / 60 秒放置で MCP にエージェント向け案内が返る
- [ ] `bmxt exec` / `curl` による `/v1/exec` / `/v1/hub/rpc` の書き換えも同じく保留される · CLI 内部の状態を変える行は exec / MCP から拒否される
- [ ] CLI 端末からの保留には期限付き許可の選択肢が出ない · ブラウザ端末からの `tab -send` には出る · 期限切れ / 取り消しで再び保留になる
- [ ] 古い拡張が相手のとき、書き換えが第 1 層で拒否され更新が案内される
- [ ] 許可なしの端末からの `dom -list --device` / `tab -shot --device` が `peer_grant_denied` で拒否され、送信側に案内が出る · `sync -allow <id> --dom` 後に通る · `sync -deny` で再び拒否
- [ ] `sync -remote-nav --off` は保留より先に `nav` を拒否する
- [ ] ツール出力が nonce 付き枠で囲まれ、呼び出しごとに nonce が変わる
- [ ] 設定の書き出しファイルに許可情報 · 保留キューが含まれない

**残るリスク（文書に記録）**

- 端末 ID のなりすまし（P3 見送り）: Family 鍵を持つ者は許可済み端末を名乗り、`dom` / `capture` の永続許可を受け継げる。書き換えは保留承認で守られる
- 読み取りの流出（P4 見送り）: タブ一覧 · 履歴 · ブックマーク · 検索は許可なしで読める
- 合成入力によるクリック（P6 見送り）: 同一ユーザー権限の合成入力で承認ボタンを押される可能性（Wayland では困難）
- 同一 OS ユーザー権限の作り込まれた攻撃（ブラウザプロファイルの書き換え · プロセスメモリの読み取り）
- ハブ RPC の ControllerLocal（`disconnect_all_peers` · `drop_peer` · `setup_*`）: 接続中 REPL とエージェントが同じ door トークンを使うため区別できず、door トークンで呼べるまま（切断 · セットアップ開始は可能だが、セットアップ完了には人の SAS 承認が必要）
- 拡張の送信側は §35 未対応の peer への書き換えを拒否しない（受信側が古い拡張なら保留されない）。拡張と CLI の同時更新で解消

**スコープ外（本節）**

- 端末ごとの署名鍵による許可の結び付け（P3）· 読み取り系の端末別許可（P4）· WebAuthn による承認時の本人確認（P6）
- MAIN world `executeScript` 結果（Sheets）の監査 · セッション消去メッセージの送信元検証 · door 接続提案の検証前セッション生成（別途「細かい点」として扱う）
- ブラウザ本体の脆弱性

**参照:** plan `mcp_and_peer_hardening`（第 3 版）· §14 · §21 · §25 · §32 · §34 · `hosts/cli/src/mcp/` · `hosts/cli/src/door.rs` · `hosts/cli/src/hub_rpc.rs` · `shared/lib/features/sync/` · `shared/manifest/bmxt-sync-wire.json` · `shared/manifest/bmxt-codegen.json`

### 36. パスワード保護（sudo 式承認セッション · 鍵の暗号化 · 許可情報の改ざん検知）

**前提:** §35（受信側の保留承認 · `bmxt-security` · 期限付き許可 · 永続許可）· §33（`bmxt setup` の鍵受け渡し）· plan `§36 password vault`。

**目標:** エージェントが勝手に書き換えや Family への参加をできないよう、Linux の sudo に倣い「人だけが知るパスワード」を明示的な実行のトリガーにする。あわせて、鍵となるデータをパスワード由来の鍵で暗号化し、ファイルを読まれても使えないようにする。

**調査で判明した前提**

| 項目 | 内容 |
|------|------|
| Family 鍵が平文 | CLI の `~/.config/bmxt/config.json`（`seedB64`）と拡張の `chrome.storage.local`（`bmxt_sync_family_v1`）。同一 OS ユーザーのエージェントがシェルから読める |
| 招待チケットが平文 | `~/.config/bmxt/bmxt-*-invite.json`（`bmxt1.` に鍵がそのまま入る）が残り続ける。`create_private_file_new` で所有者限定だが、同一ユーザーには読める |
| §35 の残るリスク | 鍵を持てば許可済み端末になりすまし `dom` / `capture` の永続許可を受け継げる（P3）· 承認ボタンを OS の合成入力で押される（P6） |
| daemon の起動 | `daemon -start` が `bmxt daemon run` を `Stdio::null()` で起動し、子が `config.json` から鍵を読む |
| 拡張の鍵の利用者 | `loadFamilyMembership` を sync（auto-mesh · door-hello · handshake · invite-codec）と cli-setup が呼ぶ。background からも使われる |
| 拡張の暗号 | `family-crypto.ts` は WebCrypto（HKDF · AES-GCM）。Argon2 は WebCrypto に無い |

**方針（決定済み）**

| 項目 | 決定 |
|------|------|
| 必須か | **必須**。更新後はパスワード設定まで Family 同期を停止 |
| 旧データ | **移行せず破棄**（利用者がほぼいない現段階では安全を優先）。平文だった鍵は既に読まれた可能性を否定できず、LevelDB の残骸も消し切れないため、暗号化して使い続けない。新しい世代の鍵で Family を作り直し、全端末が再参加する |
| 破棄の手順 | 起動時に **警告** を出す（何を破棄するか · 必要ならバックアップを取ること · バックアップの方法）→ 人の確認（拡張はボタン、CLI は TTY での確認入力。TTY が無ければ拒否）→ 破棄 → パスワード設定 → 新しい Family の作成または参加。確認するまで破棄も同期もしない |
| 破棄の対象 | CLI: `config.json` の `familyId` / `seedB64` · 招待 / オファーのチケットファイル（`~/.config/bmxt/` と `handshake-ticket-dir`）· `door-token`（再生成）。拡張: `bmxt_sync_family_v1` · 名簿 · 永続許可 · 期限付き許可 · 発見キャッシュ · セットアップ前バックアップのうち鍵を含むもの |
| 残すもの | 端末 ID · 表示名 · UI 設定（拡張 `bmxt_ui_settings_v1` · CLI `settings.json`）· CLI 履歴。警告ではバックアップ手段として拡張の `setting -export` と CLI の `settings.json` のコピーを案内（どちらも鍵を含まない） |
| 鍵の世代 | 鍵の生成ロジックに **世代番号**（`keyGen`。旧平文方式を 1、本節を 2 とする単調増加の整数）を持たせ、鍵の記録自体に含める。世代は (a) 保存文書 `{ keyGen, familyId, kdf, nonce, ct }` の平文ヘッダ、(b) AES-GCM の AAD と HKDF の info（`bmxt-family/g2/…`）、(c) 招待 `bmxt-inv2.` のヘッダ、(d) 握手の封筒ヘッダ（平文 · AAD で改ざん防止）に入れる。(b) により世代の違う鍵同士は暗号的に混ざらない（安全側） |
| 世代の使い道 | 復号前に世代を読んで判定するトリガー。自分より古い世代 → 破棄と再参加の案内（今回の旧データ破棄もこの判定で起動）。自分より新しい世代 → 拡張 / CLI の更新を案内。将来の鍵の作り直し · KDF パラメータ強化 · 方式変更も世代を上げて同じ経路で扱う |
| パスワードの単位 | **利用者ひとつ**を全端末（各ブラウザ · CLI）で使う。招待コードもこのパスワードで暗号化し、参加側で入力 |
| 承認 | **sudo 式承認セッション**: パスワードでセッション（5 分 / 15 分）を開き、その間はクリックで承認。セッション外では保留の承認 · 期限付き許可の付与 · `sync -allow` にパスワードが必要 |
| 暗号化の対象 | Family 鍵（CLI · 拡張）· 招待コードと招待チケットファイル |
| 改ざん検知 | 永続許可（`bmxt_security_peer_grants_v1`）と期限付き許可に MAC。不一致やロック中は許可なし扱い（安全側） |
| パスワードの入力経路 | 拡張の専用パネル（`type=password` · `isTrusted` のみ）と CLI の TTY（`/dev/tty` · エコーなし）**だけ**。door · MCP · CLI 引数 · 環境変数 · プロンプト行（履歴に残る）では受け付けない |
| 暗号方式 | Argon2id（既定 m=19 MiB · t=2 · p=1、パラメータは文書に保存）→ HKDF でサブ鍵（`vault` · `grants`）→ AES-256-GCM。検証用ハッシュは保存せず、復号成功をもって検証 |
| 判定ロジック | Rust の新クレート **`shared/crates/bmxt-vault/`**（I/O なし · 乱数は呼び出し側から受け取る）。拡張は bmxt-core WASM の feature `vault`、CLI はネイティブで同じ実装 |
| 鍵の置き場所（解錠中） | 拡張は `chrome.storage.session`（ブラウザ終了で消える）、CLI はプロセスのメモリのみ（使用後 zeroize） |
| 招待形式 | `bmxt-inv2.` + base64url（salt · nonce · 暗号文）。旧 `bmxt1.` は案内付きで拒否 |
| パスワードを忘れた場合 | 復旧手段なし。Family を作り直し、全端末で再参加（文書に明記） |
| door トークン | 対象外（エージェントの MCP 読み取りに必要） |

**構成**

| Path（想定） | 役割 |
|--------------|------|
| `shared/crates/bmxt-vault/` | `FAMILY_KEY_GENERATION`（現行 2）· `key_generation_of(doc)`（復号前に世代を読む）· `compare_generation`（古い / 同じ / 新しい）· `derive_master` · `seal_seed` / `open_seed`（AAD `bmxt-vault\|g<keyGen>\|familyId`）· `seal_invite` / `open_invite` · `grants_mac`（定数時間比較）· 承認セッションの期限計算 · `validate_new_password`（10 文字以上 · 制御文字なし）。`unsafe` なし |
| `shared/crates/bmxt-family/` | 新世代の Family 鍵の生成と封筒ヘッダへの世代の記載（HKDF info に世代を含める）。世代 1 の封筒は拒否 |
| `hosts/cli/src/security/legacy_purge.rs` | 旧データの検出 · 警告 · TTY での確認 · 破棄（対象は方針表のとおり） |
| `shared/lib/features/security/legacy-purge/` | 旧データの検出 · 警告パネル（破棄対象 · `setting -export` の案内）· 確認ボタン · 破棄 |
| `shared/crates/bmxt-core/` | feature `vault` で WASM に公開。WASM 予算（448 KiB）はサイズ計測後に見直す |
| `shared/crates/bmxt-fuzz/` | `vault_open_invite` · `vault_open_seed`（パニックなし · 誤った復号成功なし） |
| `hosts/cli/src/security/vault.rs` | `config.json` の `vault` 文書（`seedB64` は書かない · 読まない）· 解錠 · 世代の判定 |
| `hosts/cli/src/security/password_tty.rs` | `rpassword`（新規依存）で `/dev/tty` から入力。TTY が無ければ拒否し「人が端末で実行」と案内 |
| `hosts/cli/src/daemon.rs` | `daemon -start` で解錠し、子プロセスへ stdin パイプで鍵を一度だけ渡す（引数 · 環境変数は使わない） |
| `shared/lib/features/security/vault/` | `bmxt_security_vault_v1`（local）· `bmxt_security_unlocked_v1`（session: 鍵 · MAC 鍵 · 承認セッション期限）· 世代の判定 |
| `shared/lib/features/security/ui/VaultPanel.tsx` | パスワードの新規設定 · 解錠 · 変更 · ロック。「エージェントにパスワードを伝えない」警告を常時表示 |
| 既存コードとの接点 | `family-membership.ts`（解錠中の状態から鍵を返す · ロック中は `null`）· `invite-codec.ts`（v2）· `setup-claim-flow.ts`（暗号化保存まで同期を始めない）· `HoldRequestPanel.tsx` · `WindowGrantBar.tsx` · `peer-grants-store.ts` · `window-grant-store.ts` · `config.rs` · `handshake_delivery.rs` |

**工程（チェックリスト）**

- [x] **36.V1 crate:** `bmxt-vault`（鍵の世代 `keyGen` · 復号前の世代判定 · Argon2id · AES-GCM 封印 · 招待 v2 · MAC · 承認セッション計算 · パスワード条件）· `bmxt-family` の新世代の鍵生成と封筒ヘッダの世代（HKDF info に世代）· bmxt-core WASM feature `vault` · fuzz 2 ターゲット · WASM サイズの再計測と予算の見直し（実測 435 → 617.5 KiB。暗号本体は約 35 KiB で残りは JSON 境界。解錠中は許可の MAC 検証で毎回使うため WASM は分割せず予算を 640 KiB へ）
- [x] **36.V2 CLI:** 旧データの検出 · 起動時の警告（破棄対象 · `settings.json` のバックアップ案内）· TTY での確認 → 破棄（TTY なしは拒否）· パスワード設定と新しい Family の作成 / 参加 · TTY 入力 · REPL 起動 / `daemon -start` / `bmxt setup` / `sync -pair` での解錠 · daemon へ stdin で鍵を渡す · `bmxt exec` / `bmxt mcp` は変更なし · door がパスワード項目を受け付けないテスト
- [x] **36.V3 拡張の vault:** 旧データの検出 · 起動時の警告パネル（破棄対象 · `setting -export` の案内）· 確認ボタン → 破棄 · 保存（local / session）· `loadFamilyMembership` の切り替え · ロック中の同期停止と案内 · `VaultPanel`（設定 · 解錠 · 変更 · ロック）· i18n EN+JA（`security.json`）。パスワード欄はプロンプト窓のグローバルなキー処理（プロンプトへの回収 · ピッカー · nav の入力）を避けるため専用ページ `vault.html`（`security/ui/VaultPage.tsx`）に置き、プロンプト窓には状態の帯 `VaultStatusBar`（パネルを開く · ロック）だけを出す。セットアップ前の設定退避は鍵を含まないため残す
- [x] **36.V4 招待 v2 と世代判定:** CLI と拡張で `bmxt-inv2.`（ヘッダに世代）を発行 · 参加時にパスワード入力 · `bmxt1.` と古い世代は案内付きで拒否 · 新しい世代は更新を案内 · 握手で相手の世代が違えば復号前に判定して案内 · `setup-claim-flow` で受け取った鍵を暗号化保存。拡張の `sync -pair <bmxt-inv2.…>` はヘッダを検査して招待を預けるだけで、パスワードはパネルで入力（未設定なら同じパスワードで設定して参加）。`bmxt setup` は拡張の金庫が解錠中でないと `vault_locked`、世代違いは `key_generation` でページに案内
- [x] **36.V5 sudo 式承認:** `HoldRequestPanel` にパスワード入力と「承認セッションを開く（5 分 / 15 分）」· 期限付き許可の付与と `sync -allow` にセッション必須 · `WindowGrantBar` に残り時間とロック。パスワード入力とセッションの開始はパスワードパネルで行い、`HoldRequestPanel` はセッション外では承認ボタンを無効にしてパネルを開くボタンを出す（拒否は常に可）。承認時は `approveHeldRequest` でもセッションを再確認。残り時間とロックは `WindowGrantBar` の直上の `VaultStatusBar` に表示
- [x] **36.V6 改ざん検知:** 永続許可 · 期限付き許可の保存時に MAC · 読み込みで検証 · 不一致 / ロック中は許可なし + 警告。保存形式は永続許可 `{version:2, peers, mac}` · 期限付き許可 `{v:2, grants, mac}`。MAC は保存された map 全体（期限切れを含む）にかけ、検証の後で期限切れを除く。ロック中は書き込みを拒否（`sync -allow/-deny` はロック中の案内）。不一致はセッション領域の `bmxt_security_grant_alert_v1` に記録し `VaultStatusBar` に警告の帯（閉じる）。パスワード変更時は旧 grants 鍵で検証してから新しい鍵で付け直す。残る制約: 同じ鍵で過去に MAC を付けた許可文書への巻き戻しは検出しない（ローカル保存を書き換えられる攻撃者が対象）
- [ ] **36.F 仕上げ:** Rust（往復 · 誤ったパスワード · 改ざん · 世代の書き換えで復号失敗 · 世代比較 · MAC · パラメータ範囲 · fuzz）· CLI（TTY なしの拒否 · 旧データ破棄の確認 · stdin 受け渡し）· TS（旧データ破棄は確認後のみ · 残すデータが残る · ロック中は同期しない · MAC 不一致で許可なし · セッション期限 · 書き出し非包含）· e2e（準備で vault と解錠状態を投入）· README / `docs/commands/cli.md` / `sync.md`（EN+JA）· CONTRACT · wire 仕様（招待 v2 · 封筒ヘッダの世代 · 世代の規則）· changelog（破壊的変更: 旧 Family の破棄と再参加 · 拡張と CLI の同時更新 · 事前のバックアップ）· 忘れた場合の手順 · `pnpm run verify` · `pnpm run fuzz:smoke` · Family 系 e2e
  - 実施状況: TS（`vault-flow` · `grant-mac` · `export-exclusion` 拡張 · `peer-grants` 更新）· e2e 準備（`createMeshVault` で金庫を作り CLI `config.json` の `vault` と拡張の vault / 解錠状態へ投入 · `daemon run` へ stdin で鍵の行 · 許可は MAC 付き · `bmxt setup` 前に拡張を解錠）· 文書（`sync.md` のパスワード保護 · 更新手順 · 忘れた場合 · `cli.md` · README · `hosts/cli/README.md` · CONTRACT · wire §10 · changelog · プライバシー文書 `store/amo-privacy-en.txt` と `site/index.html`）· `pnpm run verify` 通過（fuzz smoke 含む）。**未了:** Family 系 e2e（:17653 が使用中のため未実行）· §36 の手元スモーク

**実施順:** V1 → V2 → V3 → V4 → V5 → V6 → F

**手元スモーク**

- [ ] 更新後の起動で、拡張と CLI の両方に旧データ破棄の警告（破棄対象 · バックアップの案内）が出る · 確認するまで何も消えず同期もしない · 確認後、旧 Family · 名簿 · 許可 · チケットファイルが消え、端末 ID · 表示名 · UI 設定は残る
- [ ] 破棄後、パスワード設定を求められ、新しい Family を作成 / 参加するまで同期が始まらない · `config.json` と `chrome.storage.local` に平文の鍵が無い
- [ ] 保存文書 · 招待 · 握手に世代 `keyGen` = 2 が入る · 世代 1 の招待 / 握手は案内付きで拒否される · 世代を書き換えた文書は復号に失敗する
- [ ] TTY の無いシェル（エージェント）から `bmxt daemon -start` / `bmxt` を起動すると、解錠できず案内が出る · `bmxt mcp` / `bmxt exec` は従来どおり動く
- [ ] ブラウザ再起動後はロック状態で、パネルから解錠すると自動再接続する
- [ ] 承認セッション外では保留の承認にパスワードが必要 · セッション中はクリックで承認でき、期限切れで再びパスワードが必要になる · 期限付き許可の付与と `sync -allow` もセッション外では拒否される
- [ ] `bmxt-inv2.` の招待は、正しいパスワードでのみ参加できる · `bmxt1.` は案内付きで拒否される
- [ ] 保存された許可情報を書き換えると MAC 不一致で許可なしになる
- [ ] パスワードがログ · 履歴 · 設定の書き出し · `daemon.log` に一切残らない

**残るリスク（文書に記録）**

- 解錠中は、同一 OS ユーザーが拡張のプロセスや CLI のメモリを読めば鍵を取れる（範囲外）
- 利用者がエージェントにパスワードを伝えるソーシャルエンジニアリング（UI で警告するのみ）
- 承認セッション中はクリックだけで承認できるため、OS の合成入力のリスク（P6）はその時間内に限って残る
- 同一ユーザー権限でのキーロガー

**スコープ外（本節）**

- パスワードの復旧手段（復旧用コード · 秘密分散）· OS のキーリング連携 · WebAuthn / パスキーによる承認 · door トークンの暗号化

**参照:** plan `§36 password vault` · §33 · §35 · `shared/crates/bmxt-family/` · `shared/lib/features/sync/crypto/family-crypto.ts` · `shared/lib/features/sync/device/family-membership.ts` · `shared/lib/features/sync/discovery/invite-codec.ts` · `hosts/cli/src/config.rs` · `hosts/cli/src/daemon.rs` · `hosts/cli/src/handshake_delivery.rs`

---

### 37. パスワード操作と sync セットアップのコマンド化（秘密入力モード · 対話式手順 · 後の GUI 化に備えた状態機械）

**前提:** §36（金庫 · 承認セッション · 改ざん検知）· §35 · 旧プロンプト対話版 `sync -setup`（commit `f8055bb`、`d683cdc` でウィザード GUI に置換）。

**目標:** 拡張でのパスワード操作（設定 · 解錠 · 変更 · ロック · 承認セッション · 旧データ破棄）と sync のセットアップを、専用パネルや GUI ウィザードではなく **プロンプトのコマンドと対話** だけで完結させる。手順は表示から切り離した状態機械として作り、後で GUI をその上に載せられるようにする。

**決定済み（2026-12-20）**

| 項目 | 決定 |
|------|------|
| パスワードパネル | **廃止**（`vault.html` · `VaultPage` · `open-vault-page` · 帯の「パスワードパネル」ボタン）。§36 の「パスワードの入力経路」は「拡張のプロンプトの秘密入力モード と CLI の TTY だけ」に改める |
| sync ウィザード GUI | **廃止して対話式コマンドに置換**（`sync-wizard-panel.tsx` ほか）。GUI は後で同じ状態機械の上に作り直す |
| 進め方 | 本節の設計を確認してから実装 |

**調査で判明した前提（2026-12-20）**

| 項目 | 内容 |
|------|------|
| プロンプトの実体 | 透明な `<textarea>`（`PromptInput.tsx`）の上に、平文を描く表示用の `<div>`（mirror）を重ねている。`type=password` は使えず、mirror に平文が出る |
| 入力値を見る経路 | 候補 · ゴーストヒント · IME 候補（`usePromptPickers.syncImeTokenPicker` は入力のたびに実行し、`nav -enter` の補完では **相手端末へ問い合わせる**）· Tab 補完の問い合わせ · Ctrl+R / 上下キーの履歴（`histDraft` に保持）· `beforeinput` の自動空白挿入 · nav 入力モード（相手のページへ送る）· 翻訳アシスト · `#t:` チップ解決 · キー記録（`bmxt_debug_keys`）· フォーカス回収時の文字挿入（`usePromptTypingFocus`） |
| 履歴 | `appendCommandToHistory` は呼び出し元が 10 か所以上。保存先 `bmxt_cmd_history` と候補 MRU は **`SYNC_PREFS_ALLOWLIST` に入っており Family の他端末へ同期される**。全 BMXt 窓にも `storage.onChanged` で配られる |
| ログ | 実行行は `> 行` としてログへ（`apply-ui-action.ts` だけで約 40 か所）。service worker 経由のコマンドは `runtime.sendMessage` で行全体を送り、ジョブ監査の `meta.line` にも入る |
| 使える仕組み | 「次の Enter はコマンドではない」前例として `sessionNameTyping`（UiAction `session_setting_name`）· 送信前に横取りする処理の連鎖（`useCommandDispatch.submitLine`: 外部設定の復旧 → nav の確認 → sync セットアップ → 受信貼り付け → セッション名）· y/N 確認（`handle-nav-confirm-close.ts`）· 旧対話版の解析部品（`sync-setup-pending.ts` の `parseSyncSetupFamilyChoice` ほか · 未使用の `cmd.sync.setup.*` 文言）· CLI `bmxt setup` の純粋な状態機械（`hosts/cli/src/setup_wizard/model.rs`、入力 → 効果） |
| ウィザードの手順 | `family` → `joinInvite` / `showInvite` → `role` → `showOffer` / `pasteOffer` → `showAnswer` → `done`。各交換手順で「クリップボード / ファイル」を選ぶ。戻る · 中止あり。コードは伏せ字表示（表示切替あり） |

**設計**

1. **秘密入力モード（プロンプト）**
   - 入口は UiAction（例 `secret_input { purpose }`）だけ。パスワードを引数に取るコマンドは作らない。複合行（`&&` 等）· パイプ · ピッカー経由では開かない（`compoundBlocked` と同じ扱い）
   - 表示は `<textarea>` と mirror の代わりに専用の `<input type="password" autocomplete="off" maxlength=256>` を出し、ラベルを「パスワード:」等にする（mirror · 粒子効果 · チップ · 補完の監視が入力値に触れない）。値は React の共有状態に置かず ref のみ。確定 · 中止 · 窓を閉じる · セッション切替で即座に消す
   - キー: Enter = 確定、Esc / Ctrl+C = 中止。他のショートカット（Ctrl+R · Tab · 上下 · Alt の nav 切替 · 右端からの移動）は無効。`isTrusted` でないイベントは無視
   - 遮断: `submitLine` の先頭で秘密入力を最優先に横取りし、履歴 · 候補 MRU · ログの `> 行` · `runDispatch` · service worker · ジョブ監査へ一切渡さない（ログには固定文「パスワードを受け付けました」等のみ）。`syncImeTokenPicker` · `usePromptTypingFocus` の文字挿入 · `NAV_ENTER_TYPING_EVENT` · 翻訳はモード中は停止。nav 入力モード中は開始を拒否
   - 多重防御: 履歴への追記とログ追記の入口で「秘密入力中なら記録しない」を確認（将来の呼び出し元の追加に備える）
   - IME: `type=password` で無効化されることを Chrome / Firefox で確認する
2. **対話（質問 → 回答）の共通部品**
   - 手順は表示から切り離した純粋な状態機械（`shared/lib/features/prompt-dialogue/`。状態 + 入力 → 次の状態 + 効果）。各手順の種類: 選択（番号 / 語）· 文字（コード貼り付け）· 秘密（上の秘密入力モード）· 待機（非同期処理中）· 完了
   - プロンプト表示用の描画: 質問と選択肢をログに出し、プロンプトのラベルを質問の短い名前にする。共通の答え「戻る」（`b` / `back` / `戻る`）· 「中止」（`q` / `cancel` / `キャンセル` · Esc）
   - 回答の記録: 選択の答えは履歴に残さない（対話の外で意味を持たないため）。コード（`bmxt-inv2.` · `bmxt-rtc1.`）は **履歴 · ログに平文で残さない**（ログは `bmxt-inv2.…（1234 文字）` のように要約）
   - 後の GUI: 同じ状態機械に、GUI 用の描画（ボタン · 入力欄）を足すだけにする
3. **パスワードのコマンド**（第 1 コマンド名 `password`）
   - `password -status`: 状態（旧データ · 未設定 · ロック中 · 解錠中 · 承認セッションの残り）
   - `password -set`: 新しいパスワード（秘密入力を 2 回 · 条件の検査）。旧データがあれば先に破棄を案内
   - `password -unlock` / `password -lock`
   - `password -change`: 現在のパスワード → 新しいパスワード 2 回。許可の MAC は §36 V6 のとおり付け直す
   - `password -session 5|15`: パスワードで承認セッションを開く（数値引数。5 と 15 以外は拒否）。閉じる操作は `password -lock` に含める（ロックでセッションも終わる）。呼称は「鍵（ロック中 / オープン）」と「承認」（sudo は誤解を招くため名前に使わない）。承認中はプロンプト記号が `!!!>`（通常は `>`）。`#` はタブ参照 `#t:` · ピッカーの印と紛らわしく、言語つきの札 `(承認) >` は保存形式が言語で割れるため不採用。システムの状態表示は記号で表す方針。ログの控え行も入力時の記号で残す（各コマンドは `> ` で控えを出し、窓のログに入る時点で `prompt-echo.ts` が `!!!> ` に置き換える）。BMXt の窓を閉じてもセッションは終わる（sudo の端末ごとの承認と同じ。金庫の解錠はキーリングと同じくブラウザ終了まで保つ。新しい窓はセッションなしで始まる）
   - `password -purge-legacy`: 破棄対象と残すものを表示し、確認語（例 `discard`）の入力で破棄。バックアップ（`setting -export`）を案内
   - 参加待ちの招待（`sync -pair <コード>` で預けたもの）: `password -join`（招待側のパスワード）。§36 の参加待ち（`pending-join`）をそのまま使う
   - `password -reset`: パスワードを忘れたときのリセット。破棄対象（金庫 · Family の鍵と所属 · 相手端末の許可 · 窓の許可 · 名簿 · 参加待ち）を表示し、確認語（例 `reset`）の入力で破棄 → 新しいパスワードの設定へ続ける。人の打鍵（`isTrusted` の Enter）のみ · 複合行は拒否 · Family への再参加が必要と案内。エージェントが勝手に実行して自分のパスワードを設定する危険は、確認語と打鍵の確認で抑える（同一 OS ユーザーの合成入力は §36 と同じく範囲外）
   - CLI の `password`: 案内のみ（「CLI は起動時に端末で入力」）。CLI 側のパスワード変更 · ロックは本節の範囲外
4. **sync の対話式セットアップ**（ウィザード GUI を置換）
   - `sync -setup`: 金庫を確認（旧データ → `password -purge-legacy` の案内で終了 · 未設定 → その場でパスワード設定の手順 · ロック中 → その場で解錠の手順）→ Family の作成 / 参加 / 継続 → 招待の表示（作成時）/ 招待の入力（参加時。続けて招待側のパスワードを秘密入力）→ 役割（offer / answer）→ コードの交換 → 接続待ち → 完了
   - `sync -connect <deviceId>`: 接続モード（offer の表示 / 貼り付け → 応答）
   - 交換方法: 「クリップボード / ファイル」の選択を残す。コピー · ファイル保存 · ファイル選択は Enter（利用者の操作）を起点に行う。Firefox / Chrome でファイル選択がキー操作から開けるかを確認し、開けなければファイルの手順だけ「ボタンを押す」小さな UI を残すか、貼り付けのみにする
   - 旧ウィザードの戻る規則（`sync-wizard-nav.ts`）と非同期処理（`pair` · `offer` · `answer` · `accept` · `waitForPendingJoin` · `waitForSyncLinkConnected`）は流用する
5. **取り除くもの · 置き換えるもの**
   - `shared/entrypoints/vault/` · `security/ui/VaultPage.tsx` · `security/vault/open-vault-page.ts` · `BMXT_UI_PAGE_PATHS.vault` · `.bmxt-vault-*` CSS
   - `VaultStatusBar`: 状態表示は残し、ボタンは外して「`password -unlock` を実行」等の案内文にする（改ざん警告の帯は残す）
   - `HoldRequestPanel`: 承認ボタンは残す（承認はクリック）。セッション外の案内を「`password -session 5` を実行」に変更
   - `sync/wizard/*`（パネル · 状態 · 送信処理）· ウィザード用 CSS · 不要になる `cmd.sync.wizard.*` · `security.vault.page.*` · `security.vault.wizard.*` 文言。`prompt-key-sot.test.ts` の許可一覧を更新
   - 案内文（`security.vault.guidance.*` · sync の状態行）の「パスワードパネルで…」を「`password -…` を実行」に変更

**工程（チェックリスト）**

- [x] **37.A 秘密入力モード:**（実装 · 単体テスト済み。`SecretPromptInput` · `secret-guard` で履歴 / MRU を多重防御。**残り:** Chrome / Firefox の e2e） UiAction · 専用入力欄 · `submitLine` の最優先の横取り · 各経路の停止（候補 · 履歴 · ログ · nav · 翻訳 · フォーカス回収 · キー記録）· 多重防御 · 単体テスト（履歴 · ログ · 同期対象の設定 · ジョブ監査に入力値が現れない）· e2e（Chrome / Firefox で入力 → `bmxt_cmd_history` · ログ DOM に現れない · IME 無効）
- [x] **37.B 対話の共通部品:**（`prompt-dialogue/` · `useDialogueHost` · 手順側からの通知 `setNotifier`） 状態機械 · プロンプト描画 · 戻る / 中止 · コードの要約表示 · 単体テスト
- [x] **37.C パスワードのコマンド:**（`password-dialogue` の単体テスト 15 件） `password` の manifest · Rust（`cmd/<名前>.rs`、複合行の拒否）· codegen · TS の実行部 · i18n EN+JA · パネル廃止 · 帯 / 承認パネルの案内の変更 · テスト（`vault-flow` 系の流用）
- [x] **37.D sync の対話式セットアップ:**（`sync/dialogue/` の単体テスト 15 件。ファイル交換は回答の Enter を操作扱いとして `o` で選択画面を開く · 操作が無いときは貼り付けを案内。実機の確認は手元スモークで） `sync -setup` / `sync -connect` を対話に置換 · ウィザード GUI の撤去 · ファイル交換の可否の確認 · テスト（旧ウィザードの単体テストを状態機械へ移す）
- [ ] **37.F 仕上げ:**（文書 EN+JA と `pnpm run verify` は済み。Family mesh e2e は :17653 使用中のため省略。手元スモークが残り） 文書（`sync.md` · `cli.md` · README · changelog、EN+JA。§36 で書いた「パスワードパネル」の記述を置換）· `pnpm run verify` · 手元スモーク

**決定済み（2026-12-20、追加）**

| 項目 | 決定 |
|------|------|
| 第 1 コマンド名 | `password` |
| 承認セッションの形 | `password -session 5` / `password -session 15`（数値引数） |
| パスワードを忘れた場合のリセット | 本節に含める（`password -reset`） |
| ファイル交換 | 残す。キー操作からファイル選択を開けるか確認し、開けなければ貼り付けのみ |

**参照:** §36 · `shared/lib/features/bmxt-window/shell/`（`PromptInput.tsx` · `useShellKeyboard.ts` · `useCommandDispatch.ts` · `usePromptPickers.ts` · `useNavPromptBridge.ts` · `command-dispatch/`）· `shared/lib/features/bmxt-window/use-command-history.ts` · `shared/lib/features/sync/payload/prefs-allowlist.ts` · `shared/lib/features/sync/wizard/` · `shared/lib/features/sync/setup/sync-setup-pending.ts` · `hosts/cli/src/setup_wizard/model.rs`

### 38. BMXt-gate（SELinux 型の門番 · 判定の一元化 · 迂回できない強制 · 監査記録）

**前提:** §35（受信側ポリシー · Rust 判定 · 保留承認）· §36（金庫 · 承認セッション · 改ざん検知）· §37（`password` コマンド · 承認中のプロンプト `!!!>`）。

**呼称:** 外部から BMXt へ出入りする要求を判定し、強制する門番を機能として **「BMXt-gate」** と呼ぶ（文書 · UI 文言 · コードのコメントで統一）。

**目標:** SELinux の門番を手本に、次の 4 原則を BMXt-gate で徹底する。

| 原則 | SELinux | BMXt-gate での意味 |
|------|---------|--------------------|
| 判定の一元化 | ポリシーエンジン | 許可 · 保留 · 拒否、および「許可を与えてよいか」（承認）の判定はすべて Rust の `bmxt-security` で行う。TS は判定に必要な状態を集めて渡し、結果に従うだけ |
| 既定は拒否 | default deny | 規則の表にない種別 · 不正な入力 · 門番自身の失敗は拒否（現状どおり） |
| 迂回できない強制 | カーネルのフック | 外部からの要求は BMXt-gate を通った証（型）がなければ処理に渡せない。新しい受信経路を足しても、門番の呼び忘れはコンパイルで止まる |
| 監査 | AVC の記録 | 許可 · 保留 · 承認 · 拒否 · 期限切れを、改ざんを検知できる記録として残す |

**現状（2026-12-20 調査）**

| 項目 | 内容 |
|------|------|
| 判定 | Rust クレート `bmxt-security`（純粋 · I/O なし · `forbid(unsafe_code)`）。規則の表は `bmxt-sync-wire.json` の `policyClass` から生成。表にない種別は `UnknownType` で拒否。拡張（WASM · `bmxt-core` 経由）· CLI（`hosts/cli/src/security/send_policy.rs` の送信前の予測）· fuzz が同じクレートを使う |
| 強制 | `shared/lib/features/security/gate/gate.ts` の `admit`。受信経路は `sync/adapters/webrtc-command-bus.ts` の 1 本で、どの処理より前に呼ぶ。門番が例外を出したら要求を捨てる |
| 鍵 | 別クレート `bmxt-vault`（門番の判定には関与しない） |
| 対象外（意図） | 自分のプロンプトのコマンド（本人の操作）· CLI のローカル窓口 door（`127.0.0.1:17653`。入口の守りは別。ブラウザへ届く要求は BMXt-gate を通る） |

**残る課題（本節で解消する 3 点）**

1. **承認の判定が門番の外にある**
   - 承認（`password -session 5|15` · プロンプト `!!!>`）が開いているかの確認が TS の 2 か所に散っている: 保留の承認 `security/runtime.ts` の `approveHeldRequest`、`sync -allow` の `security/peer-grants/run-peer-grant-command.ts`
   - 対処: 承認の期限（`approvalExpiresAtMs`）と現在時刻を判定の入力（`PolicyState` か専用の入力型）に加え、`bmxt-security` に「保留の承認 · 期限付き許可の付与 · 相手端末への許可（`sync -allow`）を実行してよいか」を判定する関数を設ける。TS 側の 2 か所はその結果に従うだけにする。拒否（`sync -deny` · 保留の拒否）は常に可（権限を減らす方向）を Rust の規則として明記する
2. **門番を通さない書き方を型で禁じていない**
   - 今の受信経路は 1 本だが、受信した `SyncBusCommand` をそのまま処理（`executeCommand`）に渡せるため、将来の経路追加で `admit` を呼び忘れても検出できない
   - 対処: BMXt-gate だけが作れる「通過済みの要求」の型（例 `AdmittedCommand`。外部から作れない作り）を導入し、受信側の処理と保留からの実行は、その型しか受け取らないようにする。保留を承認したときも、凍結した要求をこの型で渡す。受信経路の追加時に門番を通すことを CI（型検査 + 単体テスト）で保証する
3. **監査記録がない**
   - 拒否や承認は送り主への返事と画面の表示で終わり、後から「誰が · いつ · 何を · どう判定されたか」を確かめられない
   - 対処: BMXt-gate の判定と人の承認 · 拒否を、出来事ごとに記録する（時刻 · 送り主の端末 · 要求の種別 · 判定 · 承認の有無 · 理由）。§36 の許可情報と同じく MAC で改ざんを検知し、件数か期間で古いものから捨てる。記録には要求の中身（URL · 入力文字列 · DOM）を残さず、種別と要約だけにする。表示言語に依存しない形で保存する（表示時に訳す。§37 の `!!!>` と同じ方針）。閲覧はプロンプトのコマンドで行う（コマンド名は設計時に決める）

**工程（チェックリスト）**

- [x] **38.A 承認の判定を BMXt-gate へ:** `bmxt-security` に承認の入力と判定関数 · TS の 2 か所を置き換え · 単体テスト（Rust: 期限内 / 期限切れ / 鍵ロック中 / 拒否は常に可。TS: 承認なしで承認 · 許可付与ができない）· fuzz ターゲットの更新
- [x] **38.B 迂回できない強制:** 通過済みの要求の型 · 受信処理と保留実行の引数をその型に限定 · 受信経路の一覧化と、門番を通らない経路がないことの確認（テスト）
- [x] **38.C 監査記録:** 記録の形式（言語に依存しない · 中身を残さない）· MAC · 保存上限 · 閲覧コマンド（manifest · i18n EN+JA）· 単体テスト（改ざん検知 · 上限 · 中身が残らない）
- [ ] **38.D 仕上げ:** 呼称「BMXt-gate」で文書を統一（`sync.md` · `cli.md` · README · changelog、EN+JA）· `pnpm run verify` · 手元スモーク（文書 · verify は済。手元スモークが残り）

**実装結果（2026-12-20）**

| 項目 | 内容 |
|------|------|
| 38.A | `bmxt-security` に `approval.rs`（承認中の規則 `approval_active`。`bmxt-vault` の判定もこれに委ねる）と `authorize.rs`（`GateAction`: `approve_hold` · `grant_window` · `peer_allow` は鍵オープン + 承認中のみ、`deny_hold` · `peer_deny` は常に可。不明 · 不正な入力は拒否）。JSON `authorize_json` → WASM `security_authorize` → TS `gate/authorize.ts` `authorizeGateAction`。保留の承認 · 拒否は `gate.approve` / `gate.deny` の中で判定（依存 `authorize` は必須）、`sync -allow` / `-deny` は `run-peer-grant-command.ts`。承認なしの操作は `blocked` として記録。fuzz `security_authorize` |
| 38.B | `gate.ts` の `AdmittedCommand`（不透明な型。作れるのは gate 内の `admitCommand` だけ。`takeAdmittedCommand` で一度だけ取り出せ、偽造 · 再利用は `null`）。`webrtc-command-bus.ts` の `executeCommand` と保留の `HeldExecute` はこの型だけを受け取る。受信経路: (1) DataChannel `onCommand` → `handleIncoming` → gate、(2) ローカルキュー `drainQueue` → `handleIncoming` → gate、(3) 保留の承認 → `gate.approve` → `admitCommand`、(4) fan-out（auto-mesh · peer-compat）は `executeCommand` の中（通過後）。CLI は受信した要求を実行せず固定の応答（`cli_no_browser` など）だけ返すため対象外 |
| 38.C | `bmxt-security::audit`（記録の形式 · 検証 · 500 件 / 30 日 · MAC 用の正規形 · `audit_worthy`）。保存は `chrome.storage.local` `bmxt_security_audit_v1`、MAC は `bmxt-vault` の grants 鍵（scope `audit`）。理由などは `[a-z0-9_:,]` の記号だけで URL · 文章は入らない。改ざんを検知したら破棄して `tamper` 1 件から始め直す。パスワード変更で付け直す。書き込みは直列化。閲覧は **`sync -audit`**（UiAction `sync_audit` · 新しい順 50 件 · 判定名だけ訳す · 承認中の記録は `!!!`）。応答 · 読み取り · 受け身の操作（heartbeat）の許可は記録しない（上限を埋めないため）。fuzz `security_audit_append` |

#### 38.E 以降 — 判断はすべて Rust、TS は表示と入出力の実行だけ（BMXt-gate から先行）

**方針（2026-12-20 決定）:** TypeScript は **表示** と、Rust が返した指示どおりに **入出力を実行するだけ**（分岐は指示の種類での振り分けのみ）。処理と判断は Rust が全責任を持つ。まず BMXt-gate（`shared/lib/features/security/`）で完全に移し、他の機能は後で同じ方針を適用する。

**TS から外せないもの（理由）:** `chrome.storage` · WebRTC DataChannel · タブ操作 · タイマーはブラウザの JS からしか呼べない。WASM はそれらを JS 経由でしか触れないため、TS には「表示」と「入出力の実行」が残る（今のコマンドの `DispatchBundle` と同じ形: Rust が計画を返し、TS が実行する）。

**現状 TS が持っている判断（38.C 時点の調査）**

| 箇所 | TS の判断 | 影響 |
|------|-----------|------|
| `gate/gate.ts` `isRequest` | 要求の役割（request か）で Rust の判定を呼ぶかを決める | 判定の手前の分かれ道 |
| `gate/sender-info.ts` `resolveSenderInfo` | 名簿（MAC なし）から送り主の種類（browser / cli / unknown）を決める | 期限付き許可の可否。名簿の書き換えで偽装の余地 |
| `hold/summarize-held.ts` `opKindOf` | 要求から操作の種類を取り出す | 受け身の操作の扱い |
| `vault/vault-types.ts` `deriveVaultStatus` · `loadTrustedUnlockedState` | 鍵の状態（旧データ · 未設定 · ロック中 · オープン）と承認の期限を決める | `authorize` の入力 |
| `grant-mac/grant-mac.ts` `verifyStoredGrants` | 「MAC の無い空の許可は正常」「ロック中は許可なし」 | 許可の扱いの方針 |
| `audit/audit-store.ts` | 改ざん時の作り直し · ロック中は書かない · 記録の組み立て | 記録の方針 |
| `gate/gate.ts` 全体 | 保留 · 承認 · 拒否 · 期限切れの流れ、凍結した要求の保持、返事と通知の組み立て | 門番の状態の流れ |

**目標の形（sans-IO の状態機械）**

- 入力（TS → Rust、判断なし）: 届いた要求の生 JSON · 名簿 / 許可 / 鍵の状態の生データ（保存領域から読んだまま）· 現在時刻 · 人のクリック（承認 / 拒否 / 期限付き許可）· タイマーの発火。
- Rust（`bmxt-security`）: 要求の解釈（`bmxt-sync-wire` の型）· request か · 操作の種類 · 送り主の種類 · 鍵の状態 · 許可の検証結果の扱い · 許可 / 保留 / 拒否 · 承認の可否 · 保留の待ち行列と凍結した要求の保持 · 返事と通知の中身 · 監査記録の組み立てと改ざん時の扱い。
- 出力（Rust → TS、指示の閉じた一覧）: `run`（実行する要求の JSON。Rust が解釈し直したもの）· `reply` · `notify` · `save_window_grant` · `save_audit` · `schedule_timer` · `view`（保留パネルの表示内容）。TS はこの一覧を実行するだけ。
- 実行してよい要求は Rust が `run` で返したものだけ。`AdmittedCommand` は `run` 指示からだけ作る（TS 側の発行判断をなくす）。

**工程（チェックリスト）**

- [x] **38.E 要求の解釈と前提を Rust へ:** 生 JSON を受けて request か · 操作の種類 · 送り主の種類（名簿の生データから）を Rust で決める。`isRequest` · `opKindOf` · `resolveSenderInfo` の種類判定を削除（表示名の整形は表示として TS に残す）。単体テスト · fuzz
- [x] **38.F 名簿の改ざん検知:** 名簿に grants 鍵の MAC（scope `roster`）。改ざん · ロック中は送り主を `unknown` として扱う（安全側）。パスワード変更で付け直す
- [x] **38.G 鍵と許可の状態判定を Rust へ:** `deriveVaultStatus` · `verifyStoredGrants` の方針（空なら正常 · ロック中は許可なし）· 監査記録の改ざん時の扱いを Rust の関数に。TS は保存領域の読み書きだけ
- [x] **38.H 門番の状態機械を Rust へ:** 保留 · 承認 · 拒否 · 期限切れ · 返事 / 通知の組み立て · 凍結した要求の保持を Rust の `gate_step(state, event, now) -> (state, effects)` に。`gate.ts` は入力の受け渡しと指示の実行だけ。既存の `gate.test.ts` の振る舞いを Rust のテストへ移す
- [x] **38.I 機械的な確認:** CI の検査（例 `check:security-host-blind`）で `shared/lib/features/security/` の TS に判断が無いことを確認（判定に使う比較 · 分岐の禁止パターン、許可された指示の振り分けのみ）。WASM サイズの記録
- [ ] **38.J 仕上げ:** 文書（`sync.md` の BMXt-gate 節に「判断は Rust · TS は表示と実行」を明記、EN+JA）· `pnpm run verify` · 手元スモーク（文書・verify は済。2026-12-20 `pnpm run verify` ok：unit 1223/1223 · e2e chrome 37/37 · family-mesh 4/4 · WASM 770.9 KiB。family-mesh 失敗の原因＝mesh 告知の名簿 upsert が `browser: "unknown"` で既知のブラウザ種別を上書き → 窓許可が効かず保留。`upsertLocalRosterMember` で unknown は既存値を消さないよう修正。残り：手元スモーク）
- [x] **38.K 他機能への展開（計画のみ）:** 下の「38.K 展開計画」

**38.E–I 結果（2026-12-20）**

- 新しい crate **`bmxt-gate`**（sans-IO）: `step(state, event, snapshot, ids, now) -> effects`。出来事は `inbound` · `approve` · `deny` · `tick`、指示は `need_snapshot` · `run` · `reply` · `notify` · `store{slot}` · `timer` · `view` の閉じた一覧。スナップショットのない最初の呼び出しでは素通しの種類だけ `run`、それ以外は `need_snapshot`。ID は TS が渡す 32 バイトの乱数から HMAC で導く。状態（保留の列と凍結した要求）は TS が不透明な文字列として持つだけ。
- 保存値の解釈も Rust: 金庫の状態（`bmxt_vault::storage_state`）· 許可（`peer` / `window`、MAC 不一致は許可なし + 警告）· 監査記録（1 回の処理ごとにまとめて MAC 付きで書く、改ざんは `tamper` から始め直す、ロック中は書かない）· 名簿（scope `roster`、`{deviceId: "browser"|"unknown"}` に MAC。未封印 · 不一致 · ロック中は全員 `unknown`、警告は出さない）。表示用の `view` · `sync -allow/-deny` · 期限付き許可の取消 · 名簿の封印 · パスワード変更時の付け直しも Rust の関数。
- TS 側: `security/host/`（保存値の読み取り · 指示の実行 · 直列化）· `gate/gate.ts`（出来事を渡して指示を `kind` で振り分けるだけ。`AdmittedCommand` は `run` 指示からだけ作る）· `hold/held-view.ts`（`view` 指示の表示用）。削除: `authorize.ts` · `failure-reply.ts` · `hold-store.ts` · `summarize-held.ts` と、各ストアの判定 · 正規化 · MAC の処理。旧 WASM 出口（`security_evaluate` · `hold_*` · `authorize` · `audit_append` など）も削除。
- テスト: Rust `bmxt-gate` 18 件（旧 `gate.test.ts` の振る舞い + 名簿 · 改ざん · 許可 · 付け直し）· `bmxt-vault` の `storage_state`。TS は製品 WASM でホストの実行を確かめる（`gate.test.ts` 10 · `grant-mac` 6 · `audit-store` 6 · `vault-flow` 12 · `host-effects` 4）。fuzz: `security_gate_step`（`run` は 1 つまで · スナップショットなしで保存しない · 拒否 / tick で実行しない · ロック中の承認で実行しない）· `security_gate_view`（ロック中は許可 · 記録が見えない）。
- CI: `check:security-host-blind`（セキュリティの TS でのワイヤ分類 · MAC の計算 · 保護された保存先への書き込み · 削除した判定関数の復活 · `AdmittedCommand` の発行を禁止）。`verify` の `cargo test` に `bmxt-vault` · `bmxt-gate` を追加。
- WASM: 634.4 KiB → **770.9 KiB**（上限は 640 → **1024 KiB** に変更。2026-12-20 利用者の決定「上限を1MB以内とせよ」）。
- 利用上の注意: 今ある名簿は封印されていないため、鍵がオープンの間に次のペアリングか自動メッシュの更新で封印されるまで、相手はすべて `unknown`（1 件ずつの承認）になる。e2e の `seedSecurityGrants` は封印済みの名簿を書く。

**38.K 展開計画（同じ方針を他の機能へ。順序と理由）**

1. [x] **名簿の更新（sync の roster merge）:** `upsertLocalRosterMember` の結合（前の名簿を引き継ぐ · 自分を足す · 並べる）を Rust へ。今は検証していない前の名簿を封印し直すため、引き継ぐのは検証済みの名簿だけ、という方針を Rust で決める。BMXt-gate の信頼の根に直結するため最優先。（2026-12-20 実装。下の「38.K-1 結果」）
2. [x] **金庫の操作（`vault-actions.ts` · `pending-join.ts` · `legacy-purge.ts`）:** パスワード変更 · 参加 · 旧データ削除の手順と可否を Rust の状態機械（保存値 → 指示）に。暗号は既に Rust、残るのは手順の判断。（2026-12-21 実装。下の「38.K-2/3 結果」）
3. [x] **パスワードの対話（`security/password-dialogue/password-dialogue.ts`）:** `password -set|-unlock|-change|-join|-reset` などの段階の遷移 · 入力の解釈 · 案内の選択を Rust へ。TS はパスワード欄（secret）· 表示だけ。パスワードの値は従来どおり secret 欄か CLI の TTY からだけ受け取り、Rust の状態（不透明な文字列）には入れない。（2026-12-20 追記。2026-12-21 実装）
4. [x] **sync のセットアップ / 接続の対話（`sync-dialogue.ts`）:** 段階の遷移 · 入力の解釈 · 案内の選択を Rust へ。TS はパスワード欄 · 表示 · ファイルの入出力だけ。（2026-12-21 実装。下の「38.K-4 結果」）
5. [x] **sync の窓口（`sync-service.ts` · `auto-mesh.ts`）:** 接続の可否 · 再接続 · メッシュの相手選びを Rust へ。WebRTC の呼び出しは TS に残す。（2026-12-21 実装。下の「38.K-5 結果」）
6. [x] **コマンドの実行の残り:** 既に `DispatchBundle` で Rust が計画を返す。TS に残る分岐（設定の取り込み · ピッカーの絞り込み後の処理など）を洗い出して移す。（2026-12-21 洗い出し済み。利用者の決定「8 項目すべてを順に · 必要なら WASM の上限を上げてよい」で同日実装。下の「38.K-6 結果」）
- 各段で `check:*-host-blind` 相当の検査を足し、TS に判断が戻らないことを CI で止める。WASM の大きさは各段で記録する（上限 1024 KiB）。

**38.K-1 結果（2026-12-20）**

- Rust `bmxt-gate::roster::roster_upsert(snapshot, self, member, now)` → JSON `gate_roster_upsert_json` → WASM `security_gate_roster_upsert` → TS `security-ops.ts` `upsertRosterMemberOp`。`local-roster-store.ts` の `upsertLocalRosterMember` は自端末の情報（`device-identity`）と端末をそのまま渡すだけ（`saveLocalRoster` は削除）。
- 規則（Rust）: 引き継ぐのは同じ Family の形の正しい名簿だけ。ブラウザ種別を引き継ぐのは MAC を検証できた名簿だけで、未封印 · 改ざん · ロック中の名簿の端末は一覧に残すが `unknown`（封印し直しで種別を洗浄しない）。届いた `unknown` は記録済みの種別を消さない（family-mesh 修正の移植）。自端末は常に自分の情報。Family ID は解錠中の金庫（seed あり）を優先、なければ届いた値。表示名は制御文字を除き 256 文字まで、`endpointHint` は 256 文字以内の制御文字なし文字列以外は `null`、`updatedAt` は Rust が `now` から ISO 形式で付ける。256 台を超えると `full`（保存しない）。不正な入力は `invalid`。
- テスト: Rust `bmxt-gate` 34 件（+7: 名簿 5 · ISO 時刻 · 表示名）。TS `gate.test.ts` 11 件（+1: 封印済み名簿へ `unknown` の告知を結合しても送り主は `browser`）。fuzz `security_gate_roster_upsert`（保存は roster だけ · 256 台以内 · ロック中は封印しない · 結合後に `browser` になるのは前から `browser` か、自端末 / 届いた端末が自分で種別を宣言した場合だけ）。
- CI: `check:security-host-blind` に `roster-compose`（TS で `SyncRosterDocument` / `SyncRosterMember` を組み立てる · `saveLocalRoster` の復活を禁止）と `roster-seal`（名簿の封印 / 結合の呼び出しは `security-ops.ts` だけ）を追加。対象は `shared/lib` 全体。
- WASM: 770.9 → **785.5 KiB**（上限 1024 KiB）。
- `pnpm run verify` ok（2026-12-20）: unit 1224/1224 · e2e chrome 37/37 · family-mesh 4/4。告知の種別 · 名前と監査の修正の後も ok: unit 1227/1227 · e2e chrome 37/37 · family-mesh 4/4 · WASM 785.8 KiB。
- [x] **相手の種別の出どころ（2026-12-20 利用者の決定「メッシュに参加した際の告知に載せる · ユーザ側で分かりやすい名前にも対応」）:** 以前は本番の経路がどれも相手を `browser: "unknown"` で記録し、`browser` の相手は e2e の封印済み名簿にしかいなかった。対応: `peer_announce`（接続のたびに各端末が自分について直接送る。`from` は `in-page-peer-host.ts` で DataChannel の相手と照合済み）に任意項目 `browser`（≤16）· `displayName`（≤64）を追加（`bmxt-sync-wire.json` → codegen。`wireProtocol` は 1 のまま、旧版は未知の項目を無視）。受け側 `install-peer-compat.ts` は `recordPeerSelfAnnounce(from, browser, displayName)` でそのまま Rust `roster_upsert` に渡す。Rust: 種別が無い · `unknown` · 知らない値は記録済みを残す（旧 `invalid` を緩めた）、表示名が無い · 空は記録済みの名前 → 端末 ID。Family のない金庫 · ロック中は `invalid`（保存しない）。名前は送り手が `sync -setname` で付け、変更時に `reannouncePeerCompat()` で即再告知。CLI は `browser: None`（`unknown` のまま）。受け側で相手に別名を付ける機能（受け側だけの呼び名）は未実装。
- [x] **既存の不具合の修正:** `BMXT_FUZZ_SMOKE_ITERS=30000` で `security_audit_append` が失敗（`kind` が `"dom_list "` の既存記録を検証せずに残す）。`bmxt_security::audit::append` が既存の記録も検証するよう修正。`bmxt-gate` の `load_audit` も検証できない記録を含む記録を改ざん扱い（`tamper` から始め直す）に。修正前は不正な記録が 1 件あると `AuditWriter` の追記が毎回黙って失敗していた。回帰入力 `bmxt-fuzz/regressions/security_audit_append/stored-kind-trailing-space`。30000 回の fuzz で全ターゲット ok。


**38.K-2/3 結果（2026-12-21）**

- **金庫の操作（2 段目）:** Rust `bmxt_vault::ops::run_vault_op(storage, op, secrets, env)` → JSON `vault_op_json` → WASM `vault_op` → TS `security/vault/vault-io.ts` `runVaultOp`。入力は生の保存値（`legacyMembership` · `sessionAvailable` · `vaultRecord` · `unlocked` · `pendingJoin`）、操作（`create` · `unlock` · `lock` · `change` · `ensure_family` · `join_family` · `issue_invite` · `session_open|close|state` · `stage_join` · `cancel_join` · `complete_join` · `pending_join` · `purge_legacy` · `reset`）、この呼び出しだけのパスワード 2 つ、乱数 96 バイト、時刻。出力は結果と閉じた効果（`store {slot, value}` · `rekey {previous, next}` · `joined_peer`）。断った操作は効果なし（何も保存しない）。状態ごとの可否と順序（legacy / none / newer のどのエラーか、パスワード確認 → 期限計算 → 保存）はすべて Rust。パスワード変更の MAC 付け直しは `rekey` 効果で既存の `rekeySecurityState` を先に呼ぶ。招待の取り出し（`scan_invite_token`）· 参加待ちの記録の解釈（10 分）も Rust。時刻の変換（`iso_from_ms` · `now_from_js`）は `bmxt_vault::clock` に移し、`bmxt-gate` はそれを使う。
- TS: `vault-io.ts`（保存値を読む · `kind` だけで効果を実行 · BMXt-gate の保存先は削除だけ（`runSecurityExclusive` 経由）· `family_membership` / `discovery_cache` / `setup_session` も削除だけ · 未知の効果は止める · 金庫専用の直列化 `runVaultExclusive`（`rekey` が `runSecurityExclusive` を使うため別の鎖））。`vault-actions.ts` は操作名とパスワードを渡すだけ（公開 API は維持、`pending-join.ts` · `legacy-purge.ts` · `vault-error-keys.ts` を削除、未使用の `waitForPendingJoin` も削除）。`vault-store.ts` は読み取りだけ。`vault-wasm.ts` は MAC と e2e 用 `vaultCreate` だけ。背景の `clearApprovalSession` → `closeApprovalSession`。`invite-peer.ts` は `JoinedPeer`（鍵なし）を受ける。`sync-service.ts` の `stageFailureLine` は未知のコードを `invalidInvite` に（4・5 段目で Rust へ）。
- **パスワードの対話（3 段目）:** Rust `bmxt_vault::password_dialogue::password_dialogue_step(state, event, storage, input, env)` → JSON `password_dialogue_json` → WASM `password_dialogue_step` / `password_dialogue_accepts`。段階の遷移 · 回答の解釈（確認語 `discard` / `reset`、3 回の失敗、2 回入力の一致）· 文言の i18n キーの選択 · 金庫のエラー → 文言 · 表示名の無害化は Rust。不透明な状態（JSON 文字列）にはパスワードを入れない。手順の間に要るパスワードは効果 `hold {slot: current|first}` で TS が保持し、`forget` · `dispose` で捨てる（次の呼び出しで引数として渡すだけ）。TS `password-dialogue.ts` は状態文字列と秘密の保持、行の描画（入れ子の行 · 箇条書き · 残り時間 `remainingMs` → 分 · 秒）だけ。`password-runtime.ts` は `isSecurityMessageKey`（`ns/security.ts` に追加、own key のみ）で `tSecurity` を引く。
- 振る舞いの変更（ドキュメントに記載）: 断った操作は何も保存しない（以前はセッション領域が無いと金庫の記録だけ書かれることがあった）。`password -change` は legacy / newer の間は断り、承認は信用できる解錠状態からだけ引き継ぐ。同じコンテキストの金庫操作は直列。
- テスト: Rust `bmxt-vault` 66 件（+28: 操作 15 · 対話 15 の `ops_tests.rs`（偽の KDF `insecure_test_derive_keys`、`cfg(test)` か feature `insecure-test-kdf`。拡張 / CLI では無効）。対話の全文言キーが `security.json` にあることも確認）· JSON 境界 1。TS `vault-flow.test.ts` 14 件（+2: reset · BMXt-gate の保存先への書き込み拒否）と `password-dialogue.test.ts` 17 件は製品 WASM + メモリ上の storage で、効果が正しく実行されることを確かめる形に置き換え。fuzz `vault_op`（断った操作は保存しない · パスワードが出ない · 金庫以外の保存先は削除だけ · `rekey` は `change` の先頭だけ · 現行の金庫は破棄しない · legacy の上に金庫を書かない）と `password_dialogue`（状態は JSON で秘密を含まない · 秘密が出ない · 質問は continue のときだけ · 終わりには必ず `forget` · 文言キーは既知）。30000 回で全ターゲット ok。回帰入力 `bmxt-fuzz/regressions/vault_op/purge-record-without-keygen`（`keyGen` の無い記録は旧世代 = legacy で破棄してよい。検査側の誤り）。
- CI: `check:security-host-blind` に `vault-slot-write`（金庫の保存先への書き込みは `vault-io.ts` だけ）· `vault-low-level`（`wasmVaultOpen` などの低水準呼び出しは `wasm-host.ts` だけ）· `vault-op-call`（`wasmVaultOp` · `wasmPasswordDialogueStep` は `vault-io.ts` だけ）· `vault-ts-decision`（旧判断関数の復活禁止）· `vault-ts-constant`（`PASSWORD_MAX_ATTEMPTS` などの規則の定数）· `vault-status-branch`（`security/vault` · `password-dialogue` での状態の分岐。表示用の `vault-guidance.ts` は除く）を追加。
- WASM: 785.8 → **880.0 KiB**（上限 1024 KiB）。低水準の金庫の WASM 出力（`vault_open` など）は `vault-wasm.test.ts` の互換フィクスチャ検査のため残した。
- `pnpm run verify` ok（2026-12-21）: unit 1231/1231 · e2e chrome 37/37 · family-mesh 4/4。
- 残り: 38.J の利用者側スモーク（pending → approve → 期限付き許可、`password -unlock/-lock`、`sync -allow/-deny`）に今回の対話（`password -set|-change|-join|-reset|-purge-legacy`）も加えて実機で確認する。4 段目（`sync-dialogue.ts`）以降は未着手。

**38.K-4 結果（2026-12-21）**

- 新しい crate **`bmxt-sync`**（sans-IO、`unsafe` 禁止）: `dialogue::sync_dialogue_step(state, event, storage)` → JSON `json_api::sync_dialogue_json` → WASM `sync_dialogue_step` → TS `wasmSyncDialogueStep`。`sync -setup` / `sync -connect` の段階（Family の有無 · 招待の発行 / 受け取り · 役割 · offer / answer の受け渡し · 接続待ち）、回答の解釈（選択肢 · 取消語 · 戻る）、貼り付けたコードとチケットファイルの読み取り（`codes.rs`: `bmxt-rtc1.` の取り出し · 長さ · 種類 · 役割違い · 旧形式）、文言キーの選択はすべて Rust。出力は `{state, turn, call, effects}`: 呼び出し（`has_family` · `create_invite` · `stage_invite` · `create_offer` · `create_answer` · `accept_answer` · `connect` · `copy_outbound` · `save_outbound` · `pick_file` · `password {op, lines}`）は 1 つずつ、効果は `set_active` · `clear_pending` · `watch_connected {peerDeviceId, generation}`。結果は検証してから使う（行 64 件 · 各 64000 文字、端末 ID 128 文字で制御文字なし、ファイル名 256 文字）。順序外の出来事や改ざんされた状態は失敗で閉じる。相手の表示名は描画時にも制御文字を除く。
- JSON は手書きの読み書き（serde の派生を使うと WASM が約 120 KiB 増えたため）。`[profile.release.package.bmxt-sync] opt-level = "z"`。
- TS `sync-dialogue.ts` は状態文字列 · 子対話（パスワード）の中継 · 直列化 · 呼び出しの実行 · 描画だけ（未知の呼び出し · 読めない応答は失敗で閉じる）。`sync-dialogue-runtime.ts` から TS のコード読み取りと `loadVaultStatus` を削除。`dialogue-answer.ts` の `sanitizeDialogueName` を削除（使い手なし）。`ns/cmd.ts` に `isCmdMessageKey`。
- テスト: Rust `bmxt-sync` 11 件（対話 9 · JSON 境界 2）。TS `sync-dialogue.test.ts` 16 件（製品 WASM · メモリ上の chrome.storage · 本物のパスワード対話）。fuzz `sync_dialogue`（状態は読み戻せる · 発言と呼び出しは同時に出ない · 呼び出しは `pending` のときだけ · 質問は continue のときだけ · 行のキーは既知で制御文字なし · 本文の行は入力にあった文字列だけ · 終わりには `clear_pending` と `set_active false`）、回帰入力 `regressions/sync_dialogue/tampered-peer-name`。
- CI: `check:sync-host-blind`（`sync-dialogue-call` · `-message` · `-decision` · `-reading` · `-status-branch`。旧ファイルでは 154 件検出）。`verify` の `cargo test` に `bmxt-sync`。
- WASM: 880.0 → **917.4 KiB**（上限 1024 KiB）。
- `pnpm run verify` ok（2026-12-21）: unit 1232/1232 · e2e chrome 37/37 · family-mesh 4/4。
- 気づいた点: `shared/crates/bmxt-fuzz/fuzz/Cargo.lock`（cargo-fuzz 用）は今回より前から古い（`bmxt-gate` · `bmxt-vault` の記載なし）。オフラインでは取り下げ済みの `pin-project-lite` のため更新できず、手を付けていない。

**38.K-5 結果（2026-12-21）**

- Rust `bmxt-sync` に `mesh.rs`（自動メッシュ）· `service.rs`（同期の窓口）· `decide.rs`（JSON 境界）を追加 → WASM `sync_decide(kind, inputJson)` → TS `sync/decide/sync-decide.ts`（型付きの薄い包み。読めない応答 · `{"error":"invalid_input"}` は例外で止める）。kind は 18: `mesh_peers` · `mesh_offer_start` · `mesh_offer_failed` · `mesh_signal` · `mesh_announce` · `mesh_connected` · `mesh_live` · `peer_name` · `connect_target` · `peer_gate` · `inbound_handshake` · `stage_failure` · `door_start` · `door_hello` · `door_answer` · `vault_reaction` · `session_targets` · `reachable_candidates`。
- 規則（Rust）: offer を出すのは端末 ID の小さい側。接続中 = `connected` かつ DataChannel が開いている（同じ端末の行が複数あれば最初の行）。処理中の offer は 60 秒、失敗は 5 秒後に最大 3 回。告知 · offer は 32 台まで。`mesh_signal` は sync OFF · 形の不正（SDP 32000 · ICE 64 件 × 4096 · Family id 8 文字以上）· 別 Family · 送り返し · 宛先が未接続 · 接続中の相手からの offer を破棄し、自分宛てでなければ転送、offer は受理、answer は適用。`sync -connect` は自分 · 空 · 128 文字超 · 制御文字を `badDeviceId`、名簿にも発見一覧にもいなければ `unknownMember`。届いた握手コードは 開けない理由（旧形式 · 旧世代 · 新世代 · 期限切れ）→ 再利用 → 役割 → Family → 宛先 の順で断る。localhost 待ち受けは sync OFF · Family なし · 封筒なし · 旧形式 · 自分を断る。金庫がロックされたら切断、Family のある金庫が開いたら（sync ON のとき）再接続。切断 · 再読み込みの対象（自分 · `pending-offer` を除く）も Rust。
- TS: `auto-mesh.ts` は peerHost と offer の記録から snapshot を作って Rust に渡し、返った指示（offer · 転送 · 受理 · 適用 · 告知 · 期限切れの記録の削除）を実行するだけ。各処理は `runSafely` で包み、Rust の失敗は警告して何もしない。`sync-service.ts` の接続の可否 · 握手コードの受け入れ · localhost 待ち受け · 金庫の反応 · 切断の対象は Rust の判断を使う。削除: `mesh-plan.ts` · `mesh-live.ts` · `mesh-offer-retry.ts` · `connect-role.ts` の関数（型だけ残す）· CLI の `hosts/cli/src/mesh_plan.rs`。
- CLI: `bus.rs` は `bmxt_sync::mesh` を使う（offer 先 · 告知 · signal の経路 · 接続の変化）。**振る舞いの変更:** 中継される signal に拡張と同じ上限（Family id 8 文字以上 · SDP 32000 · ICE 1〜4096 文字）。
- 表示の修正: 旧形式 · 旧世代 · 新世代 · 期限切れ · 再利用のコード、localhost の旧形式が生のキーのまま表示されていたのを `expand-sync-log.ts` で文章に。`cmd.sync.door.syncOff`（EN/JA）を追加。Rust のテストが `service.rs` の全トークンについて EN/JA のキーと展開の分岐があることを確かめる。
- テスト: Rust `bmxt-sync` 41 件（+30: メッシュ · 窓口 · JSON 境界 · トークンの i18n）。TS `sync-decide.test.ts` 13 件（製品 WASM。auto-mesh を偽の peerHost · bus · 発見一覧で動かし、offer の向き · 転送 · 別 Family の破棄を確認）。古い TS テスト 4 本は Rust へ移した。fuzz `sync_decide`（応答は JSON · エラーは `invalid_input` だけ · 行は既知の `cmd.sync.*` · 転送 / 受理は同じ Family かつ sync ON · 転送先は自分以外の接続中 · 接続中の相手からの offer は受理しない · offer は小さい側から未接続へ · 告知 · 切断の対象に自分が出ない · 接続先は名簿か発見一覧の端末 · 開いた握手は全検査を満たす · 再接続はオープンの Family 金庫と sync ON のときだけ）。30000 回で全ターゲット ok。fuzz の不変条件を書く中で、`live_ids` が同じ端末の 2 行目以降も見ていた点（`is_live` は最初の行）を揃えた。
- CI: `check:sync-host-blind` に `sync-decide-call`（`wasmSyncDecide` は `sync-decide.ts` だけ）· `sync-mesh-rule`（旧判断関数の復活禁止、`shared/lib` 全体）· `sync-mesh-limit`（メッシュの上限 · 再試行の定数）· `sync-service-refusal`（断りのトークン）· `sync-service-branch`（役割 · Family · 宛先 · 接続状態 · 金庫の状態 · HTTP の状態での分岐）を追加。窓口とメッシュの旧ファイルでは 105 件検出。
- WASM: 917.4 → **941.9 KiB**（上限 1024 KiB）。出力は `json!` を使わず手で組み立て、集合型（`HashSet` / `BTreeSet`）を避けた（使うと 951〜964 KiB）。
- `pnpm run verify` ok（2026-12-21）: unit 1235/1235 · e2e chrome 37/37 · family-mesh 4/4。

**38.K-6 洗い出し（2026-12-21、実装済み）**

TS に残る判断（`apply-ui-action.ts` · `dispatch/` · その呼び先）。優先順（判断の重さ × 安全への影響 ÷ 手間）:

1. **`sync -bookmark-send` の内容の解釈**（`apply-ui-action.ts` `parseBookmarkSendPayload` · `runSyncBookmarkSend`、約 80 行）: 他端末への書き込みなのに TS 側で URL を検証していない。Rust には `bmxt-cli-input/src/bookmark_send_payload.rs`（http(s) のみ · 親 / グループ名の無害化）があるが WASM に入っていない。→ `cmd/bookmark.rs` `run_send` が構造化した urls / group / parent を返す。
2. **sync OFF の門**（`isSyncMasterEnabled` · `refuseSyncOff` · `syncOffSegment` と 13 か所の `sync_*` の分岐）: 新しい `sync_*` の UiAction で付け忘れやすい。→ どの UiAction が sync ON を要るかを Rust が決める（`sync_decide` の kind か dispatch の文脈）。
3. **ブックマーク ID · URL の一覧 · 履歴の範囲**: TS の 200 件の上限が Rust の `collect_ids` に無い。`history_cmd.rs` `parse_iso_to_ms` は文字種だけ見て `Some(0)` を返す（実際の解釈は TS の `Date.parse`）。→ Rust で上限と ISO-8601 の解釈、ミリ秒で出力。パイプの消費側が TS で効果を組むため、TS の薄い検査は残す。
4. **設定の取り込み**（`settings-export.ts` `parseSettingsExportJson` · 層の解釈、約 140 行。`zip-store.ts` は項目数 · 合計サイズの上限なし）: 信頼できないファイル入力。Rust の `bmxt-ui-settings`（`settings_from_file` · `normalize_ui_settings`）は CLI だけが使い、拡張の WASM に入っていない。→ WASM に入れる（大きさの見積もりが要る）。
5. **`setting -set` の値の解釈**（`setting-set-args.ts`、約 120 行。`sync` の主スイッチを含む）: `bmxt-ui-settings::setting_set_patch_from_args` と重複。→ 4 と同じく WASM 経由。
6. **一覧の照合条件の再解釈**（`buildPlainListMatch` · `buildPickerListMatch` と 5 つの `*-list-parse.ts` · `device-list-scope.ts`、約 470 行）: Rust が既に解釈したコマンド行を TS がもう一度読む。端末の範囲（どの peer へ届くか）も決めている。→ `OpenPlainList` / `OpenPicker` の IR に照合条件をすべて載せ、TS の解釈を削除。
7. **モードの文字列**（`set_mode` · 保存先 · 履歴の復元モード、約 130 行）: manifest の閉じた列挙に。
8. **タブ picker の選択後**（`classifyPickerSelection` · `resolve-move-insert-slot.ts` · `resolve-family-send-dest.ts`、約 670 行）: ローカル / peer の対象と挿入位置。→ `bmxt-core/src/tabs_picker/` へ。

TS に残す（ホストの事実による防御）: `close-current-window` の BMXt ウィンドウ拒否、翻訳 · ホストアクセスの能力の確認、背景画像の MIME · サイズ、`parseOpenHttpUrl`（パイプの消費側と `open-entry.ts` は Rust を通らずに効果を組むため）。

**38.K-6 結果（2026-12-21）**

- **1. 送る内容:** `bmxt-core/src/send_payload.rs`（`send_payload_plan(kind, mode, payload)` → `{kind:"send", …}` / `{kind:"refuse", line}`）。`tab -send` は http(s) だけ · 20 件まで · グループ名 64 文字、`bookmark -send` は open / save / both の段取りと親 · グループの無害化も。`bmxt-cli-input` の 2 ファイルは再公開の shim、CLI の `adapter.rs` も `bookmark_send_steps`。TS `sync/decide/send-payload-plan.ts`、`parse-open-payload.ts` と `parseBookmarkSendPayload` を削除。
- **2. sync OFF の門:** `ui_gate.rs` `ui_action_refusal(kind, sync_enabled)`（13 の `sync_*`、`sync_audit` は除外）。生成された `ui_action.rs` を読むテストで、新しい `sync_*` の分類漏れを落とす。TS の 26 か所の分岐を削除し、`applyUiAction` / `applyUiActionForSegment` の先頭で 1 回だけ。
- **3. 上限と範囲:** `time_bound.rs`（エポックミリ秒 · UTC の日付 · `Z` / `±HH:MM` 付きの日時、1970〜9999 年）。`history -delete-range` はミリ秒を出し、`--to < --from` を断る。ブックマーク ID · 履歴 URL は 200 件まで。TS の効果は数字だけ受ける（`Date.parse` を削除）。パイプの受け手（`pipe_consumer.rs`）は `--parent` / `--group` を無害化し、bookmark-send の open / save も返す。TS の代替解析 `parseTsFallbackConsumer` を削除（Rust が読めなければ断る）。
- **4. 設定の取り込み:** `settings_import.rs`（`settings_import(text)` → 検証済みの値と画像の `{file, mime}`、拒否理由は従来の文言）。TS `parseSettingsExportJson`（非同期に）はファイルを読んで data URL にするだけ、外部フォルダの起動時検査も同じ Rust の答えを使う。`sanitize-bundle-bg-image-file-name.ts` を削除。保存値の正規化（`normalizeUiSettings`）は起動時に同期で呼ばれ WASM の準備前のため TS に残した。`zip-store.ts` の項目数 · 合計の上限は未設定（無圧縮のみで入力の大きさに比例。値は未決定）。
- **5. `setting -set`:** `setting_set.rs`（23 キー、拡張の draft の形の差分）。`bmxt-ui-settings` の検証関数はこれを使う（CLI の書体は `_` を受け付け、文字の大きさは `+12` を断る＝拡張と同じ）。
- **6. 一覧の照合:** `list_line.rs`（`list_match(listId, line, mode, showUrl)`）。`*-list-parse.ts` 7 本と `buildPlainListMatch` / `buildPickerListMatch` を削除し、`command-line/list-commands/list-line-match.ts` に集約。`search-list-device-scope.ts` と `fetch-cross-device-search.ts` の peer 行の範囲除去は、素の `search -list` の扱いが変わるため TS に残した。
- **7. モードの文字列:** manifest の項目型 `{ "enum": [...] }` を codegen に追加（TS は文字列リテラルの合併、Rust は生成の `ui_action_enum_violation`）。`ui()` は範囲外の値と `set_mode` の組み合わせ違い（`ui_gate::set_mode_pair_ok`）を内部エラーの行で止める。対象: `nav_confirm_close.target` · `set_mode.feature_id|mode` · `setting_storage.mode` · `setting_snapshot_storage.mode` · `sync_bookmark_send.mode` · `password_op.op` · `sync_peer_grant.action`。TS の正規化と `parseNavConfirmCloseTarget` を削除。効果（effects）の `dup_mode` · `flavor` などは別の codegen 経路のため未対応。
- **8. タブ picker の選択後:** `tabs_picker/selection.rs`（挿入位置 · 移動中でない次のタブ · ローカル / peer / 混在の分類 · Family の送信先）。`tabs_picker` は `pub mod`（fuzz から使うため `wasm` 機能の条件を外した）。TS は `picker-selection-core.ts` 経由で行を必要な項目だけに絞って渡す。既存の TS の振る舞いテストはそのまま製品 WASM で通る。`buildRemoteMoveOp*` は TS に残る。
- **表示の修正:** `sync.bookmarkSend.noUrls` が生のキーで出ていたのを文章に。
- テスト: Rust `bmxt-core` 180 件（新規: send_payload · ui_gate · time_bound · setting_set · settings_import · list_line · selection）。TS の新規 `send-payload-plan.test.ts` · `ui-action-refusal.test.ts` · `settings-import.test.ts`、既存テストに WASM の準備を追加（`tabs-list-parse` / `dom-list-parse` は `*-list-match.test.ts` に改名）。fuzz に `core_time_bound` · `core_setting_set`（拡張と CLI の判定一致も）· `core_settings_import` · `core_list_line` · `core_tabs_selection`、`cli_open_payload` · `cli_bookmark_send_payload` は計画との一致も確認。30000 回で全ターゲット ok。
- CI: 新しい `check:dispatch-host-blind`（`verify` に含む）。規則と旧ファイルでの検出数: 送る内容 · sync OFF · 範囲 · パイプ 58 件、`setting-set-value` 23 件、`settings-import-value` 29 件、`list-line-parse` 11 件、`ui-action-mode-string` 25 件、`picker-selection-rule` 22 件。各 Rust 呼び出しは 1 つの包みからだけ。
- WASM: 941.9 → **1007.6 KiB**（上限 1024 KiB、上げずに収まった）。
- `pnpm run verify` ok（2026-12-21）: unit 1241/1241 · e2e chrome 37/37 · e2e firefox 37/37 · family-mesh 4/4。

**38.L 承認 picker（2026-12-21、利用者の決定）**

承認パネル（プロンプト上の重ね表示）は目線と操作が混乱しやすいため、保留要求を picker の列へ移す。利用者の決定: 対象は全保留（CLI · MCP · 他ブラウザ）、要求の到着時は列と詳細バーを開くがフォーカスは移さない、承認は「既存の方法で picker に移動し、その中のプロンプトに必要なコマンドを打ち、対話式に進める」キーボード操作のみ、確認用の符号の入力（条件 3）を入れる。

- [x] **Rust（`bmxt-gate`）:** `HeldRecord.confirm_code`（4 文字、紛らわしい字を除いた 22 字から、乱数は `IdSource::next_bytes`）。`view` にだけ出し、送信元への `hold_notice` · 返信には出さない。`GateEvent::Approve` に `confirm`。gate は符号を照合してから `authorize`（不一致は監査 `blocked` · `confirm_mismatch`、保留は残る）。
- [x] **対話 `hold_prompt.rs`:** `prompt_step(state, event{line|cancel|result}, context{holds, selectedHoldId, approvalExpiresAtMs}, now)` → `{lines, ask, action}`。待機中は `approve` / `deny` / `help`。`approve` は選択 · 承認中 · 到着から 800 ms を確かめて符号を尋ね（3 回まで、`q` / `cancel` で中止）、ブラウザの peer には 1〜4 の許可範囲を尋ねる。状態はホストが持つので、符号と許可の段でも条件をすべて確かめ直す（偽の状態で飛ばせない）。JSON は手書き（serde の派生は WASM が約 45 KiB 増えた）。WASM 出力 `security_hold_prompt_step`。
- [x] **TS:** `security/hold-picker/`（`hold-prompt.ts` 形の検査 · `hold-prompt-runtime.ts` 唯一の承認 / 拒否の呼び出し元 · `hold-picker-state.ts` · `hold-picker-wrapper.tsx` · `hold-status-bar.tsx` · `use-hold-picker-auto-open.ts`）。slot `hold` を `PickerSlotId` · 詳細バー · mode toolbar · 列の並び · pane フォーカスに追加。新しく開いた列への自動フォーカスから `hold` を除外。保存しない（`PANE_FOCUS_VALUES` にも入れない）。詳細バーの Ctrl+C では閉じない（案内を出す）。待機中の要求がなくなると閉じる。Enter は `isTrusted` のときだけ送信。`HoldRequestPanel` と未使用の文言 · CSS を削除。
- [x] **CI:** `check:security-host-blind` に `hold-approve-call`（承認 / 拒否は `hold-prompt-runtime.ts` からだけ）· `hold-prompt-step-call` · `hold-ts-decision`（TS で符号を比べる · 遅延 · 回数の定数）。fuzz `security_hold_prompt`（承認は保留中の要求 · 一致する符号 · 承認中 · 遅延後 · 行の入力のときだけ）、`security_gate_step` に「符号なしで実行しない」を追加。
- [x] 文書（`sync.md` · `cli.md` EN+JA）· changelog（EN+JA）。
- テスト: Rust `bmxt-gate` 46 件（新規 11）· `bmxt-core` 180 件。TS 新規 `hold-prompt.test.ts`、`gate.test.ts` に符号の不一致、`host-effects.test.ts` に符号なしの表示を拒否。fuzz 30000 回で全ターゲット ok。
- WASM: 1007.6 → **1000.4 KiB**（`[profile.release.package.bmxt-gate] opt-level = "z"`。無しでは 1025.9 KiB で上限超え）。
- `pnpm run verify` ok（2026-12-21）: unit 1247 · e2e chrome 37 · e2e firefox 37 · family-mesh は :17653 使用中のためスキップ · WASM 1000.5 KiB。
- 残り（利用者側）: 実機スモーク（MCP の変更要求 → 列が開きフォーカスは動かない → → で列へ → `approve` → 符号 → 実行、`deny`、符号の誤り 3 回、承認中でないときの案内）。

**38.M `| browse` → `| picker`・WASM 上限 2 MiB（2026-12-21、利用者の決定）**

- 理由（利用者）: 開発時の呼び名 picker に統一する。browse は入力しづらく「ブラウザ」と取り違えやすい。
- `browse` / `| browse` は完全に廃止（別名なし・案内なし。未知のコマンド · 未知のパイプの受け手）。内部の識別子も picker に揃えた: manifest の `picker` コマンド（`cmd/picker.rs`）、`PipeConsumerClass::Picker`（JSON id `"picker"`）、i18n キー `cmd.picker.*` · `pipe.picker.*` · `setting.list.notice.usePicker` · `cmd.cli.*.picker*` · `tutorial.tabListPicker.*`、`picker-match.ts` · `picker-from-list.ts` · `close-picker-column.ts`、チュートリアル id `tab-list-picker`（保存済みの `tab-list-browse` の進捗は読み込み時に移す）。
- 残した browse: 一般動詞の用法（ブックマーク picker の `phase: "browse"`、CLI の `UrlPickerMode::Browse`、履歴の `clear_hist_browse`、`search.history.notice.browseCapped`、browse-all / browse-like の注記）と、過去の版の記録（change-report、welcome-content のリリースノート、README.llm の版の要約、changelog）。
- WASM 上限 1024 → 2048 KiB（`scripts/build-wasm.mjs` · `benchmark-launch-perf.mjs` · architecture / development の EN · JA · README.llm）。現在 1000.5 KiB。
- `pnpm run verify` ok（2026-12-21）: unit 1249（チュートリアル進捗の移行テスト 2 件を追加）· e2e chrome 37 · e2e firefox 37 · family-mesh は :17653 使用中のためスキップ。`cargo test -p bmxt-cli` 190 件 ok。

**38.N 承認 picker をサブプロンプトにする（2026-12-21、利用者の決定）**

- 理由（利用者）: 承認のためにメインのプロンプトで `password -session 5` を打つ必要があると、「どこで何をするか」を把握するだけで 60 秒を使い切り、操作の成功率も落ちる。picker の中で承認の操作を完結させる。
- 対話（Rust `bmxt_gate::hold_prompt`）: `approve` → 承認が閉じていれば分数（5 / 15、Enter で 5）→ 伏せ字の欄でパスワード（`secret` 出来事は文字列を持たない。パスワードは TS の DOM ノードだけにあり、`open_session` 操作のときだけ `openApprovalSession` へ渡す。見える行が来たら中止。誤り 3 回で終了。`crypto` 以外の誤りは `sessionFailed`）→ 確認用の符号 → ブラウザの peer は許可の選択 → 実行。手順の各段で要求の存在と 800 ms の待ちを確かめ直す。新しい段 `minutes` / `password` / `opening`。
- 時計の停止（決定: ttl = pause、pause_scope = full）: 対話の対象が変わると turn が `engage` / `release` を返し、ホストが gate の出来事 `engage` / `release` を送る。`HoldQueue::pause` / `resume`（合計 `SECURITY_HOLD_PAUSE_MAX_MS` 300 000 まで、再開は止めた時点の残り時間、停止中の期限より後にはしない）。止めるのは `waitExtends: true` の要求だけで、そのとき送信元へ `hold_notice` `paused` + `waitMs` を送る。失敗 · 列を閉じたときも `endHoldPromptDialogue` で再開。
- ワイヤ（任意フィールド、`wireProtocol` 1 のまま）: mutate 要求に `waitExtends`、`hold_notice` に `paused` と `waitMs`（≤ `SECURITY_HOLD_NOTICE_WAIT_MAX_MS` 360 000）。codegen が `set_wait_extends` / `wait_extends` を生成。
- 送信側: 拡張は `webrtc-session.sendCommand` で保留されうる要求に `waitExtends` を付け、`paused` で応答待ちを `waitMs` + 30 秒に張り直す（`replyTimers`）。CLI は `request_on` で付け、`PendingRpc.extend_to` で締め切りを延ばす。`EXEC_TIMEOUT` / `HUB_RPC_TIMEOUT` 120 → 420 秒。
- 表示: 詳細に「ここで答えている間は止めています（最大あと N 秒）」、行に「停止中 ≤N秒」。`security.hold.sessionNeeded` · `holdPrompt.sessionNeeded` の文言を picker 内で開く案内に変更。
- 検査: `check:security-host-blind` に `engageHeldRequest` / `releaseHeldRequest` の呼び出し元制限と `hold-ts-pause` を追加。ファズ `security_hold_queue`（pause / resume）· `security_gate_step`（engage / release は実行しない、`paused` は `waitExtends` のみ）· `security_hold_prompt`（`open_session` は `secret` からだけ、`secret` はパスワードの段だけ）。WASM 1000.5 → 1017.0 KiB。
- 検証（2026-12-21）: `pnpm run verify` EXIT 0（unit 1253 · e2e chrome 37 / firefox 37 合格。family-mesh は :17653 使用中で省略）。
- 未確認: Cursor の MCP クライアント側のツール呼び出しの打ち切り時間（BMXt からは決められない）。
- 残り（利用者側）: CLI の再ビルドと `bmxt` / `bmxt mcp` の再起動、拡張の再読み込み。実機スモーク（承認が閉じた状態で MCP の変更要求 → 列で `approve` → 5 → パスワード → 符号 → 実行、パスワード誤り、Esc 中止で時計の再開）。

**38.O 承認の列をプロンプトの見た目にする（2026-12-21、利用者の決定）**

- 理由（利用者のスクリーンショット）: 承認の列がプロンプトに見えない。入力欄がタブ picker の検索欄（枠付きの箱）のままで、案内は要求カードの中に埋もれ、やりとりの記録は入力するまで空だった。
- 変更: 列の下部をメインのプロンプトと同じ形の小さな端末にした（`bmxt-security-hold-term`）。最初の問いかけ（approve / deny / help）と承認の開閉 → やりとりの記録（自動で最下部へ）→ `hold> ` の入力行とキャレット → キーの案内。パスワードの段では同じ位置に伏せ字の欄。要求カードから承認の開閉の文を外した。
- 表示から外したもの（Rust `summary.rs`）: `waitExtends`（封筒扱い）と、値が未設定（`null` / `""`）の項目。
- 検証（2026-12-21）: `pnpm run verify` EXIT 0（unit 1253 · e2e chrome / firefox 各 37。family-mesh は :17653 使用中で省略）。WASM 1017.1 KiB。
- 未確認: 実機での見た目。

**38.P picker のサブプロンプト枠（2026-12-21、利用者の決定）**

- 理由（利用者）: picker の区画をメインと同じ完全なプロンプトとログとして扱い、picker 内コマンドの候補メニューも出して、対話式 UX の自在度を上げる。
- 構造（利用者の構想）: 1) picker 枠 `side-picker/subprompt/SubPromptPane.tsx`（+ 純粋関数 `subprompt-model.ts`）。2) 枠で使うアダプタ仕様 `subprompt-adapter.ts`（テンプレート `shared/manifest/templates/picker-subprompt-adapter.steps.md`）。3) 承認の列のアダプタ `security/hold-picker/hold-subprompt-adapter.ts`（置き場所は利用者の選択）。疎結合: 枠はコマンドを知らない。
- 候補: Rust `hold_prompt::prompt_candidates`（段ごと: `approve`/`deny`/`help` · 5/15/`cancel` · 符号の段は `cancel` のみ · 許可 1–4/`cancel` · パスワードの段はなし）。WASM `security_hold_prompt_candidates`、TS は fail-closed で復号。呼び出し元は `hold-prompt-runtime.ts` だけ（host-blind 検査）。
- 枠の決まり: 履歴なし（利用者の決定）。Enter は人の操作のみで行の内容だけ送る。Tab / Shift+Tab は埋める · 巡回するだけ。編集は列の隠し textarea の標準動作（←→ · Home/End · IME）でキャレットを描く。
- **GUI 例外:** 確定キー（Enter · Tab 補完）は、遅い環境で React の値が遅れることがあるため、入力欄の現在値を正本にする。対象はメインプロンプト · 承認列 · 一覧 picker の `/` と `:` · 設定の編集欄 · tab picker の改名 / 新規グループ / 新規タブ URL / ブックマーク欄 · nav の `/` ジャンプ。判断やブラウザ API 呼び出しは足さない。試験は打った文字が欄に入ったことを `readFieldValue` で確認してから Enter を送る。
- 検証（2026-12-21）: `pnpm run verify` EXIT 0（cargo test gate 59 · ファズ · unit 1259 · e2e chrome / firefox 各 37。family-mesh は :17653 使用中で省略）。WASM 1019.1 KiB。
- 未確認: 実機での見た目と操作（キャレット追従、Tab、候補の説明）。


**38.Q 承認の列を 1 つの端末にする（2026-12-21、利用者の決定）**

- 理由（利用者のスクリーンショット）: 列の上半分が GUI（一覧の行 · 要求カード）、下半分が小さな端末で中途半端。要求が届いたら picker で左右 2 ペインになるのは変えず、列の中をメインと同じ CUI のプロンプトにする。要求とその内容もログとして出す。
- 変更: `hold-log-lines.ts`（純粋関数）が保留中の要求をログ行にする（2 件以上は `*` 付きの一覧 → 選択中の要求の詳細 → 空行）。アダプタはそれを対話のログの先頭に置く。`SubPromptPane` は列いっぱいの 1 つのスクロール（ログ → 入力行 → 候補 → キー案内）で、ログが増える · 問いが変わると最下部へ。`HoldPickerWrapper` は `PickerListShell` を使わず、見出し · 隠し textarea · 枠だけ。アダプタ仕様に `logLabel`、行の調子に `head` / `code` / `muted`。カードの CSS（`bmxt-security-hold-*`）を削除。
- 検証（2026-12-21）: tsc · `check:security-host-blind` · unit 1259 · build（chrome / firefox）ok。
- 未確認: 実機での見た目。


**38.R picker 内プロンプトの候補メニューをメインと同じ操作にする（2026-12-21、利用者の決定）**

- 理由（利用者）: 候補を矢印キー上下で選べるようにし、メインのプロンプトの候補メニューの動作を踏襲する。
- 変更: `subprompt-model.ts` `menuKey`（純粋関数）と `SubPromptMenu.dismissed`。開いているとき ↓ / Tab 次（巡回）· ↑ 前（先頭で閉じる）· Shift+Tab 前 · Esc 閉じる · Enter 選択中の語を行に入れて閉じる（行が既にその語なら送信）。閉じているときは Tab で開き直し、ほかのキーは従来どおり（↑↓ は要求の選択、Esc は中止 → 行の消去 → 列を出る）。閉じた状態は Tab · 新しい問い（候補の変化）· 送信まで続く。`tabCandidate` を削除。キー案内（`holdPicker.hintIdle` / `hintAsking` EN+JA）とテンプレートの枠の決まりを更新。
- 注意: 分数の段で空のまま Enter は、まず候補 `5` を行に入れる（もう一度 Enter で 5 分）。
- 検証（2026-12-21）: tsc · unit 1261 · `check:security-host-blind` · build ok。
- 未確認: 実機での操作。


**38.S picker 内プロンプトの見やすさ（2026-12-21、利用者の決定）**

- 理由（利用者）: 符号の段が `符号!!!>` で分かりにくい。符号が見にくい。拡張のプロンプト全体の行間が詰まっている。
- 変更: 承認中の印 `!!!>` はメインのプロンプトだけ。サブプロンプト枠は常に `>`（伏せ字欄も `approvalActive={false}`、`SubPromptPane` の `approvalActive` を削除）。`security.holdPrompt.ask.code` を `[符号を入力してください]` / `[enter the confirmation code]`。符号の行（tone `code`）を 700 の太字、符号の段の入力文字も太字（アダプタの任意項目 `emphasizeInput`）。CSS 変数 `--bmxt-line-height: 1.5` を `.bmxt-root--terminal` とプロンプト行（`bmxt-prompt-line` · `-field` · `-mirror` · `-ime` · `-secret-input` · `-busy` · `-effect-origin`）· サブプロンプトの行に適用（mirror と textarea は同じ値でキャレット位置を保つ）。
- 検証（2026-12-21）: tsc · unit 1261 · `check:security-host-blind` · build ok。
- 未確認: 実機での見た目（行間 · キャレット位置 · 太字）。


**38.T picker 内プロンプトの入力と候補メニューの位置（2026-12-21、利用者の報告）**

- 報告（利用者）: 1) 候補メニューが出ているとき、文字を続けて入力できないことがある。2) 候補メニューがプロンプト外に出て見えないことがある。候補は最小限で全体をプロンプト内に入れ、ログは候補と入力行の高さ分だけ上へ逃げる。候補が消えても、上に逃げたログはスクロールしない限り下がらない。
- 原因: 1) 列の中（候補 · ログ）をクリックすると隠し textarea からフォーカスが外れ、列は既に有効なので `keyboardActive` が変わらず戻されなかった。2) 候補は入力行の下に描くが、最下部への追従はログ件数 · 問い · busy の変化だけだった。
- 変更（`SubPromptPane.tsx`）: キー入力時に隠し textarea へフォーカスを戻してから処理（文字はそのまま入る）、選択のないマウスアップでも戻す。候補の高さを測り（`bmxt-subprompt-menu-slot`、flow-root）、候補 · 行 · 予約の変化で最下部へ。候補が閉じたら最大の高さ分の空白（`bmxt-subprompt-reserve`、高さは CSP の動的シート）を入力行の下に残し、上方向のホイールで解放。候補の最大高さ `min(9.5em, 40vh)`。テンプレートの枠の決まりに追記。
- 検証（2026-12-21）: tsc · unit 1261 · `check:security-host-blind` · build ok。
- 未確認: 実機での操作（クリック後の入力、候補の表示位置、候補が閉じたときのログの位置）。


**38.U picker 内プロンプトの選択とコピペ（2026-12-21、利用者の報告）**

- 報告（利用者）: マウスでテキストを選択できない。選択とコピペをできるようにする。
- 原因: 1) 列の mousedown が `activatePaneFocus` → 次フレームで隠し textarea へフォーカスし、ドラッグ選択が消えた。2) §38.T のキー入力時のフォーカス戻しが Ctrl 単独でも働き、C の前に選択が消えた。3) Ctrl+C は枠が常に中止 · 行の消去として扱った。
- 変更: `session-picker-columns.tsx` — フォーカス中の列のログ · プロンプト行（`.bmxt-out-line` / `.bmxt-prompt-line`）への押下ではフォーカスを動かさない（メインのログと同じ）。`SubPromptPane.tsx` — 修飾キー単独ではフォーカスを戻さない、列で文字が選択されているときの Ctrl/Cmd+C はブラウザのコピーに任せる。CSS でログ · プロンプト行 · 候補の説明を `user-select: text`。貼り付けは Ctrl/Cmd+V で入力行へ（改行は除去 · 64 文字まで）。
- 検証（2026-12-21）: tsc · unit 1261 · `check:security-host-blind` · build ok。
- 未確認: 実機での選択 · コピー · 貼り付け。

**38.V タブ picker の取り込み（peer → ローカル）と破壊的操作の明示（2026-12-21、利用者の決定）**

- 報告（利用者）: `tab -list --peers | picker` で Firefox のタブを Chrome へ移動すると「移動先が同じリモートデバイス上にありません」で失敗する。
- 原因: picker の Family 移動はローカル → peer の送信（`tab -send`）だけで、peer → ローカルは未実装。リモート選択はすべて同じ peer 内の並べ替え（`buildRemoteMoveOpFromSlot`）へ流れていた。
- 決定（利用者）: 案A。既定ではタブを閉じず、`--close` などで明示した場合だけ閉じる。BMXt-wire でも「閉じる」「消す」は常にオプションで、明示したうえでの処理として厳しく規定する。
- 変更（初版）: picker 内で直接タブを開いていた（`family-pull.ts`）。
- 変更（利用者の指示「picker はコマンドを組み立てるだけ、動作の正本は Rust コアが解釈するコマンド」）: `tab -pull --device <id> --tab <tabId…> [--window <id>] [--before <tabId>] [--group <groupId>|--ungroup] [--close]` を追加（manifest `commands[]` の `-pull`、effect `tabs_pull`、`cmd/tabs.rs` の解析とテスト）。effect 処理 `tabs-pull.ts`: peer の `tabs_list`（read）で URL を引き、http(s) だけを背面タブで指定位置に開く。`close: "true"` のときだけ開けた分を `close_tabs`（別要求 · peer で保留）。picker は Rust `pullDest`（選択が 1 台の peer のタブだけ · 移動先行がローカル → peer tabId とローカルの挿入位置）から `buildTabPullCommandLine` で行を組み立てて送るだけ（`move --close` → `--close`）。`family-pull.ts` は削除。CLI は `tabs_pull` を拒否（`cmd.cli.tabs.pullNeedsBrowser`）。i18n `effect.tabsPull.*`、`cmd.tabs.usage.line11` · `cmd.tabs.error.pullUsage`、`familyLocalOnly` の文言。
- 規格: `docs/spec/bmxt-wire.md` · `docs/ja/spec/bmxt-wire.md` に §9.1（D1 明示の宣言 · D2 既定は非破壊 · D3 別の要求 · D4 成功した分だけ · D5 常に保留 · D6 印付け）。manifest の `destructive: true`（close_tabs · close_windows · close_group · bookmarks remove）、codegen の検査（true のみ · `policyPassive` と排他 · mutate 要求の union のみ）と出力（`SYNC_BUS_DESTRUCTIVE_OPS` · `DESTRUCTIVE_OPS`）、`bmxt-security` のテスト、`scripts/check-wire-destructive.mjs`（`verify` に追加）。
- 未確認: 実機での取り込み（位置 · グループ）と `move --close` の承認の流れ。ウィンドウ許可（time window）中は破壊的 op も保留せず実行される（§9 の既存規則のまま）。

**参照:** `shared/crates/bmxt-security/`（`policy.rs` · `hold.rs` · `grant.rs` · `json_api.rs`）· `shared/lib/features/security/`（`gate/gate.ts` · `runtime.ts` · `policy/policy-glue.ts` · `peer-grants/run-peer-grant-command.ts` · `vault/vault-actions.ts`）· `shared/lib/features/sync/adapters/webrtc-command-bus.ts` · `shared/manifest/bmxt-sync-wire.json` · `hosts/cli/src/security/`

### 39. テスト追加フェーズ（verify の抜けの補完 · プロパティテスト · モデル検査 · 形式検証）

**前提:** §34（BMXT-WIRE/1）· §36（`bmxt-vault`）· §38（BMXt-gate · `bmxt-gate`）· ローカル fuzz（`pnpm run fuzz`、CI 外）。

**目標:** 1) `pnpm run verify`（= CI）に入っていないテストを組み込み、全体を自動で確かめられる状態にする。2) fuzz の先として「異常な状態に到達しないこと」「手順の筋が通っていること」を確かめる 3 つの手法（プロパティテスト · TLA+ によるモデル検査 · Kani による形式検証）を段階的に入れる。

**調査で判明した前提（2026-12-21）**

| 項目 | 内容 |
|------|------|
| verify の Rust テスト | `cargo test -p` の対象は core · sync-wire · family · security · vault · gate · sync の 7 つ（+ `fuzz:smoke` で cli-input · fuzz）。**`bmxt-cli`（191 件 · `security/vault.rs` を含む）と `bmxt-ui-settings`（10 件）は対象外**。手元では全件成功（2026-12-21）。`release-cli.yml` もビルドのみ |
| テスト 0 件 | `bmxt-peer-rtc` |
| 静的解析 | `cargo fmt --check` · `cargo clippy` は未実施。`bmxt-family` に generic-array の非推奨警告 5 件（`seal.rs` · `setup_claim.rs` の `Nonce::from_slice` · `.as_slice()`） |
| e2e | `test:e2e:cli-setup` · `test:e2e:picker-peer` は環境変数つきの手動のみ。`family-mesh` は :17653 使用中（常駐 `bmxt` あり）だとスキップされ、手元の verify では毎回省略。gate の承認 · `password` 対話を画面から操作する e2e はない（`family-mesh` は vault を直接注入） |
| 純粋性 | `bmxt-gate` · `bmxt-vault` は `forbid(unsafe_code)` · 時刻は `now_ms` で受け取る。gate は `step(state, event, snapshot, ids, now_ms)` の形で状態機械テストに向く |
| 受信側の L3 / L5 | 冪等性キャッシュ（`sync/bus/idempotency-cache.ts`）とリース（`sync/bus/nav-remote-lease.ts`）は **TS にしかない**。CLI は送信のみで `idempotency_key: None` · `lease_ms: None`。TS↔Rust の差分テストは不可 → TS で参照モデルと突き合わせる |
| 仕様の食い違い | BMXT-WIRE/1 §6.5「同じ `idempotencyKey` で再送するので二重に適用されない」に対し、§4.2 はキーの記憶が 120 秒 · 256 件まで。再接続が 120 秒を超える · 間に 256 件を超えると二重適用があり得る |
| 算術 | `bmxt-family/src/seal.rs` の `expires_at: ms_to_iso(now_ms + ttl_ms)` が i64 の素の加算 |
| 既存のプロパティテスト | TS: `fast-check` 4.11.0 · `tests/property/` に 4 ファイル。Rust: なし |

**決定済み（2026-12-21、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 取り組む手法 | プロパティテスト · TLA+ · Kani の 3 つすべて |
| 順序 | 39.A（verify の抜けの補完）→ 39.B（プロパティテスト）→ 39.C（TLA+）/ 39.D（Kani） |
| 実行場所 | 39.A · 39.B は verify（= CI）に入れる。TLA+ · Kani は fuzz と同じくローカル実行（CI 外） |
| 依存の追加 | Rust の dev-dependency `proptest` のみ。TS は既存の `fast-check` を使う。**追加（2026-12-22、利用者の選択）:** 39.F 用に `bmxt-cli` の dev-dependency `portable-pty` |
| `settings_apply.data` の長さ | 仕様 §3（両言語とも UTF-16 code unit）に実装を合わせる（2026-12-22、利用者の選択） |

**工程（チェックリスト）**

- [x] **39.A1 Rust テストの追加:** `scripts/verify.mjs` の `cargo test` に `-p bmxt-cli -p bmxt-ui-settings`。TTY に依存するテスト（`security/password_tty.rs` 等）が CI の非 TTY で通るか確認し、通らなければ TTY がないときはスキップする書き方へ
- [x] **39.A2 静的解析:** `cargo fmt --all --check` · `cargo clippy --workspace --all-targets -- -D warnings` を verify へ。先に現状の警告を数えて解消（generic-array は `Nonce::from(iv)` 等へ）。多すぎる場合は CI のみで有効にし段階的に厳しくする
- [x] **39.A3 e2e の組み込み:** `test:e2e:cli-setup` · `test:e2e:picker-peer` を verify へ（条件は `family-mesh` と同じ: :17653 が空き · debug 版 `bmxt`）。スキップした e2e を最後に一覧表示。CI（`CI=true`）ではスキップを失敗にする
- [x] **39.A4 gate / vault の画面操作 e2e:** `tests/e2e/security-vault.test.ts`。単体ブラウザで `password` 対話（作成 · ロック · 解錠 · 誤パスワード）。保留の承認は `tests/e2e/helpers/family-mesh.ts` を使い、CLI daemon から保留対象を送って確認コードの誤り → 拒否 · 正しい → 実行。文言の照合は i18n キーで（skill `bmxt-i18n`）
- [x] **39.A5 `bmxt-peer-rtc` のテスト:** ネットワークを使わない部分（ICE candidate の JSON · エラー変換）の単体テスト。プロセス内で 2 つの `PeerSession` をつなぎ DataChannel が開くテストを試し、不安定なら `#[ignore]` で手動実行に
- [x] **39.A6 CI の時間:** `ci.yml` の `timeout-minutes: 35` を超えるなら e2e を別ジョブに分ける
- [x] **39.B1 Rust プロパティテスト（proptest）:** gate — `GateEvent` のランダム列（既存 / 存在しない holdId を混ぜ、時刻は単調増加）で「`hold_id` が重複しない」「確認コードの誤りで実行の効果が出ない」「期限後の `Tick` で `held` から消える」「`GateState` の JSON 往復で一致」。`ReplayGuard` — 期限内の同一 ID は `Replayed` · 期限後は受理 · 件数が上限内。`bmxt-sync` dialogue — どの入力列でもパニックしない · 終了状態へ到達可能。`compound.rs` — `should_run_after_operator` が `&&` / `||` の規則どおり
- [x] **39.B2 TS プロパティテスト（fast-check `fc.commands`）:** `tests/property/idempotency-cache.property.test.ts`（begin · complete · 時刻の進行を参照モデルと突き合わせ、120 秒 · 256 件の追い出しを含む）· `tests/property/nav-remote-lease.property.test.ts`（`node:test` の `mock.timers` で arm · renew · release · 期限切れが §6.2 どおり）
- [x] **39.C TLA+ モデル検査:** `docs/spec/tla/` に `BmxtWireL3.tla`（§4.2 · §4.3 · §6.5: 端末 2 台 · キー 1〜2 個 · 切断 · 5 秒の猶予 · 再接続 · 遅れて届く応答 · 再送）と `BmxtNavLease.tla`（§6.2: リースの作成 · 更新 · 期限切れ · 遅れて届く `apply_typing`）。性質: `NoDoubleApply` · `PendingFailsOnDisconnect` · `LeaseExpiryClearsTyping` · デッドロックなし。120 秒 · 256 件をモデルに入れて `NoDoubleApply` の反例を確認し、仕様の修正案（§6.5 に条件を明記 / 送信側の再送期限を 120 秒未満に制限）を出す。`scripts/tla.mjs` · `pnpm run tla`（`tla2tools.jar` はバージョン固定 · SHA-256 確認 · Java が必要なので verify 外）
- [x] **39.D Kani 形式検証:** 各 crate に `#[cfg(kani)] mod proofs`、`scripts/kani.mjs` · `pnpm run kani`（前提ツールの確認と導入案内 · CI 外）。対象: `seal.rs` の有効期限の計算（オーバーフローしない / エラーを返す。必要なら `checked_add` へ修正）· `bmxt-sync-wire` の分割転送の境界（`seq < total` · 上限。判定を純粋関数に切り出す）· `compound.rs` の判定関数 · `ReplayGuard` の容量（件数を絞って）。暗号処理 · serde_json は対象外とスクリプト冒頭に明記
- [x] **39.E 文書:** `tests/README.md`（「Rust テストは bmxt-core のみ」と読める記述を実態に合わせる · property / TLA+ / Kani の位置づけと実行コマンド）· `.cursorrules` の verify の手順の記述
- [x] **39.F CLI の端末パスワード入力の e2e（疑似端末）:** CLI はパスワードを `/dev/tty` からのみ読む（`security/password_tty.rs` の `require_tty` · `rpassword`）ため、現行の e2e は端末入力を通らない（`startMeshDaemon` は解錠済みの鍵を stdin で直接渡し、Family 系 e2e は拡張の storage へ解錠状態を注入）。「人が入力 → 解錠 → daemon への鍵の受け渡し → door の hub rpc」の境界は未検証で、実際に `setup_approve` がディスクから読み直したロック中の設定を使い「The key is locked」となる不具合があった（2026-12-21 修正: `dispatch_local` に door 所有者のメモリ上の設定を渡す）。テスト側で疑似端末（PTY）を開き、本物の端末からの入力として扱わせる（端末限定の安全策は緩めない）。確かめる内容（CLI に `password` サブコマンドはないため、実際の経路 = 初回起動の作成と `daemon -start` の解錠で確かめる）: 1) 作成（短すぎ · 不一致 → 再入力）2) 解錠（誤り → 再質問 · 回数上限で中止 · 正しい → 解錠）3) `bmxt daemon -start` で入力した鍵が daemon に渡り door が開く（door 経由の `setup_approve` は stdin 受け渡しの `cli-setup` e2e が担う）4) 入力したパスワードが標準出力 · `daemon.log` · 履歴に出ない。door を使うものは既存の door e2e と同じ条件（:17653 が空き · debug 版 `bmxt`）で verify へ。**要決定:** PTY の実現手段（TS 側の依存追加 · Rust の dev-dependency · OS 標準の `script` コマンド等。39 の決定「依存の追加は proptest のみ」の範囲外になるものは利用者の判断が必要）

**実施結果（2026-12-21 · 追補 2026-12-22）** — `[~]` は実装済みで未実行の部分があるもの

| 工程 | 結果 |
|------|------|
| 39.A1 | `RUST_TEST_PACKAGES` に ui-settings · peer-rtc · cli を追加（計 10 crate）。非 TTY でも全件成功 |
| 39.A2 | `cargo fmt --all --check` · `cargo clippy --workspace --all-targets -- -D warnings` を verify へ。既存の警告を解消（生成コードは `#[rustfmt::skip]`、許容する lint は workspace の `[workspace.lints]` に理由つきで集約）。generic-array の非推奨 0 件 |
| 39.A3 | door を使う e2e（family-mesh · picker-peer · cli-setup · security-hold）を verify へ。スキップは最後に一覧表示、`CI=true` では失敗 |
| 39.A4 | `security-vault.test.ts`（password の作成 · 解錠（誤り → 再質問）· Esc 中止、ログ · 履歴 · ミラーに出ないこと）は Chrome / Firefox とも 3/3 成功。`security-hold.test.ts`（2 ブラウザ + door: 拒否は実行されない · 承認 → 分 → 伏せ字のパスワード → 違う符号では実行されない → 表示した符号で実行）は常駐 `bmxt` を止めて実行し 2/2 成功（`pnpm run test:e2e:security-hold`） |
| 39.A5 | `bmxt-peer-rtc` に 7 件（ICE の sdpMid 正規化 · セッション ID · プロセス内 2 セッションの ping 往復 · 擬似時間でのチャネル未開通エラー）。3 回連続で安定 |
| 39.A6 | 直近の CI（main）は 6.6〜7.6 分。追加分を含めても 35 分に余裕があるため分割しない。超えたら door e2e を別ジョブへ |
| 39.B1 | proptest 9 件: gate（承認されて符号が正しいときだけ 1 件実行 · hold_id 一意 · 記録とキューの整合 · JSON 往復 · 期限 + 一時停止の上限後の Tick で全消去）· `ReplayGuard`（参照の表と一致 · 空 ID は記憶しない）· sync dialogue（どの列でも panic せず turn と call が同時に出ない）· compound（演算子の規則 · 演算子で連結した列の往復 · 引用内の演算子で分割しない · 任意の行で計画が整合） |
| 39.B2 | `idempotency-cache.property.test.ts`（参照モデルと突き合わせ · TTL 境界 · 上限）と `nav-remote-lease.property.test.ts`（`mock.timers`）。**不具合を発見 · 修正:** 冪等性キャッシュが新しいキーの追加時に 257 件になり得た（掃除の後に追加していた）→ 追加前に上限 − 1 まで追い出す。修正前のコードでテストが失敗することを確認 |
| 39.C | `docs/spec/tla/`（`BmxtWireL3` · `BmxtNavLease` · 設定 6 つ · `README.md`）と `pnpm run tla`（tla2tools v1.7.4 を SHA-256 固定で `.cache/tla/` に取得）。現行の §4.2 で `NoDoubleApply` の反例 2 つ（TTL 経過後の再送 · 上限での追い出し）、修正案（再送期限 < TTL · 上限時は追い出さず `busy`）で成立。リースは heartbeat + 遅延 < リース長で成立、等しいと反例。§4.3 の切断時の即時失敗 · 5 秒の猶予（`PendingFailsOnDisconnect`）と遅れて届く `apply_typing` は**未モデル化**（必要なら追加）。**修正を `bmxt-wire.md` §4.2 · §4.3 · §6.5 と実装に反映済み:** 定数 `IDEMPOTENCY_TTL_MS`（120 000）· `IDEMPOTENCY_MAX_KEYS`（256）· `IDEMPOTENCY_RETRY_WINDOW_MS`（90 000）を manifest から生成。受信側は TTL 内のキーを追い出さず、満杯なら新しいキーに `detail: "busy"`（応答は Rust の `idempotency_busy_reply_json` → WASM `wire_idempotency_busy_reply`）。送信側（リモート nav の確定）は再送期限を過ぎたら送らず `commit-outcome-unknown`（EN / JA の文言あり）。プロパティテストを `busy` のモデルへ変更（上限を超えても TTL 内の二重実行なし）|
| 39.D | `seal.rs` の有効期限を `envelope_expiry_ms`（`checked_add`、溢れたら `InvalidTtl`）へ修正。`settings_apply_chunk_check` を純粋関数に切り出し。`#[cfg(kani)] mod proofs` を family（期限 · 日付の分解）· sync-wire（分割の境界）· core（演算子 · 4 文字以下の行でパーサが panic しない）に追加し、同じ性質を `cargo test` で境界値 · 全列挙で実行。`pnpm run kani` を追加。**Kani は未導入のため証明は未実行**。`ReplayGuard` は HashMap と ISO 文字列の整形 · 解析を含み Kani 向きでないため、39.B1 の参照モデルのプロパティテストで代替 |
| 39.C 追補（2026-12-22） | 利用者の実行で全 6 モデルが表どおり。**§4.3 をモデル化:** `BmxtWireDisconnect`（`webrtc-command-bus.ts` の構造どおり: failed / closed で即時失敗 · disconnected の猶予タイマーと再接続での取り消し · 終わった要求への応答は捨てる）で `PendingFailsOnDisconnect` · `GraceIsBounded` · `OneOutcome` が成立。**遅れて届く `apply_typing` をモデル化:** 入力をメッセージとして表すと、現行の受信側（`apply-remote-nav-control.ts`: リースを延長できなくても操作を実行）は損失ありで `NoOrphanTyping` 違反（`BmxtNavLease_lossy` の期待値を「成立」→「違反」に変更。旧モデルは入力をリース有効中の内部動作として扱い、この経路を見落としていた）。現実の経路: リース 15 秒を超える切断 → 再接続後に §6.5 の確定の再送がリースなしで実行。修正案（リースを張った (送信元, タブ) でリースが有効でなければ `start` 以外は `no_lease` で実行しない）で成立（`BmxtNavLease_lossy_fixed`）。**未反映 · 要決定:** `nav_lease` 非対応の相手（リースなし）との互換を保つ規則の書き方 |
| 39.D 追補（2026-12-22） | 利用者の実行: sync-wire の分割境界 · family の有効期限 · 日付の分解（約 34 分）は成功、compound のパーサの証明はメモリを使い切り中断。演算子の証明が遅かった原因は文字列比較 `memcmp` の展開上限なし → `#[kani::unwind(3)]` で数秒。パーサの証明は 2 文字に縮めても 8 GB で CBMC が `Out of memory`（反例ではない）→ Kani から外し、4 文字以下の全列挙（`cargo test`）· proptest · fuzz で担保。`scripts/kani.mjs` をハーネス単位（`--harness … --exact`）にし、日付の分解は `--heavy` のときだけ。既定の `pnpm run kani` は 3 件 · 約 13 秒で成功 |
| 39.F（2026-12-22） | `hosts/cli/tests/pty_password.rs`（`portable-pty`、Unix のみ）: 初回起動の作成（短すぎ → 不一致 → 設定 → Family 作成）· 3 回の誤りで中止（daemon は起動しない）· `BMXT_E2E_CLI_PTY_DOOR=1` のとき誤り → 再質問 → 解錠 → `daemon -start` で daemon が door を開く。どれもパスワードが画面 · `config.json` · `daemon.log` に出ないことを確認。文言は CLI と同じ i18n JSON から読む。3 回連続で成功（各約 2.7 秒）。door のケースは verify の door 段階で実行（door 使用中はスキップ一覧へ）。Windows（ConPTY と rpassword の組み合わせ）は未検証のため対象外 |
| 気づいた点の対応（2026-12-22） | `settings_apply.data` の長さを Rust の受信検査でも UTF-16 code unit で数えるよう修正（TS は従来から `.length`）。CLI の送信側は UTF-8 120 000 バイトで分割のまま（1 フレームを `WIRE_SOFT_CAP_BYTES` 180 000 バイト以内に保つため。バイト数 ≥ UTF-16 長なので受信の上限も満たす）。仕様 §8 に注記。日本語 120 000 文字が受理され 1 文字超過で拒否されるテストを追加 |
| 別件の不具合修正（2026-12-21） | `setup_approve` がディスク上のロック中の設定を読み「The key is locked」→ `dispatch_local` に door 所有者のメモリ上の設定を渡す（端末 ID の一致を確認）。cli-setup e2e 2/2 |
| 39.E | `tests/README.md`（Rust テストの場所 · proptest · Kani · TLA+ · door e2e · コマンド）と `.cursorrules` の verify の記述を更新 |
| 遅れて届く nav 操作の対応（2026-12-22） | 利用者の決定: 相手の申告で判断（案 C）。ただし CLI は `nav_lease` を申告しながらリースを張らない（配布済み v0.4.1 も同じ）ため、`nav_lease` を基準にすると CLI の nav が全て断られる → **新しい申告項目 `nav_lease_ctl`**（操作側として overlay 操作の前に必ずリースを張る）を追加し、これを申告した送信元にだけ適用。受信側（`apply-remote-nav-control.ts`）はリースがなければ overlay 操作（`move` · `click` · `key` · `jump_query` · `apply_typing`）を `no_lease` で断り実行しない。path 系 · `start` · `stop` · `heartbeat` · `clear_typing` は対象外。`no_lease` は冪等性の表に記録しない（`IdempotencyCache.abandon`）ので同じキーで再送できる。操作側: 拡張（`nav-tab-driver.ts`）と CLI（`dom_nav_host.rs` の `nav -enter`）は `no_lease` でリース付き `start` を一度だけ送り直して再送。CLI は相手が `nav_lease` を申告していれば `leaseMs` 付きで開始し 5 秒ごとに heartbeat。定数 `NAV_LEASE_DEFAULT_MS` · `NAV_HEARTBEAT_MS` · `NAV_NO_LEASE_DETAIL` を manifest から生成。仕様 §5.2 · §6.2（EN / JA）· TLA README を更新（`BmxtNavLease_lossy` は従来の受信側のモデルとして残す）。単体テスト追加（TS 6 件 · Rust 3 件）。**Rust コア優先の例外:** 受信側のリースは受信ブラウザ上のタイマーでありコマンドの判断ではないため TS のみ（`nav-remote-lease.ts` の冒頭に記載）。張り直した overlay は開始位置から始まり、リース切れで解除された入力欄の選択は戻らない（確定は失敗として報告され、二重入力 · 取り残しは起きない） |

**気づいた点:** `settings_apply.data` の長さの数え方 → 2026-12-22 に対応済み（上表）。遅れて届く nav 操作 → 2026-12-22 に対応済み（上表）。

**文字数 · 大きさの単位を UTF-8 バイトに統一** → §40 で実装（2026-12-22）。

**参照:** `scripts/verify.mjs` · `.github/workflows/ci.yml` · `scripts/fuzz.mjs` · `tests/README.md` · `tests/property/` · `tests/e2e/`（`harness.ts` · `helpers/family-mesh.ts`）· `docs/spec/bmxt-wire.md`（§4.2 · §4.3 · §6.2 · §6.5）· `shared/crates/bmxt-gate/src/gate.rs` · `shared/crates/bmxt-family/src/`（`seal.rs` · `replay.rs`）· `shared/crates/bmxt-sync-wire/src/lib.rs` · `shared/crates/bmxt-core/src/compound.rs` · `shared/lib/features/sync/bus/`（`idempotency-cache.ts` · `nav-remote-lease.ts`）

### 40. 長さの単位を UTF-8 バイトに統一（2026-12-22）

**目標:** wire · ローカルのすべての長さの上限を UTF-8 バイトで数える（TS と Rust で数え方を揃え、Rust は `str::len` のまま使える）。日本語の入力量を減らさないため、自由な文章の上限は 3 倍にする（UTF-16 の 1 単位は UTF-8 で最大 3 バイト）。

| 決定（利用者） | 内容 |
|----------------|------|
| 単位 | すべて UTF-8 バイト |
| 範囲 | wire の仕様とローカルの上限の両方 |
| 互換 | `wireProtocol` を 2 に上げる。不一致は従来どおり警告のみで互換処理は持たない |
| wire の値 | 全フィールドの上限を 3 倍 |
| ローカルの値 | A 自由な文章の入力 · 保存の検査 → 3 倍 / B 固定形式の ASCII（base64 43 · MAC · コード · SDP · ID 類）→ 数値は据え置き、単位だけバイト / C 表示の切り詰め · D 処理の予算 → 3 倍 |

- [x] **40.1 共通部品:** TS `shared/lib/features/format/utf8-text.ts`（`utf8ByteLength` · `exceedsUtf8Bytes` · `clipUtf8` · `clipUtf8End` · `clipUtf8WithEllipsis` · `splitUtf8` · `toWellFormedText`、コピーせずに数え、コードポイントの境目でだけ切る）と Rust crate `shared/crates/bmxt-text`（`clip_utf8` · `clip_utf8_with_ellipsis` · `split_utf8`）。fast-check / 単体テスト付き
- [x] **40.2 wire:** manifest の `maxLen` → `maxBytes`（3 倍）· 定数の改名（`INBOUND_MESSAGE_MAX_BYTES` · `SETTINGS_APPLY_CHUNK_BYTES` · `IDEMPOTENCY_KEY_MAX_BYTES` 192 · `NAV_TEXT_MAX_BYTES` 24 000 · `SECURITY_REASON_MAX_BYTES` 900）· codegen（TS `wireStr({ maxBytes })` / Rust `.len()`）· `BMXT_WIRE_PROTOCOL` = 2。送信は `stringifyBusCommand` で対になっていないサロゲートを U+FFFD にしてから直列化（Rust 側がフレームごと拒否するのを防ぐ）。CLI の設定の分割は `bmxt_text::split_utf8`。fixture に境界のかな · 絵文字の例を追加
- [x] **40.3 ローカル A · B · C:** Rust（`bmxt-vault` · `bmxt-gate` · `bmxt-sync` · `bmxt-security` · `bmxt-core` · `bmxt-family` · CLI）と TS の上限をバイトで数えるよう変更。利用者に見える文言（セッション名 · フォルダ名 · 理由 · パスワード · ページ走査）を EN / JA とも「UTF-8 で N バイト（日本語ならおよそ M 文字）」に
- [x] **40.4 ローカル D（ページ抽出の予算）:** `ABSOLUTE_MAX_PAGE_EXTRACT_BYTES` 15 000 000 · `MAX_PAGE_TEXT_BYTES` 1 500 000 · `PAGE_SCAN_PREFIX_BYTES` 360 000 · 再試行の先頭 240 000 · Sheets 4 500 000（`clampPageExtractMaxBytes`）。content script の要求は `maxChars` → `maxBytes`（拡張と同梱なので互換不要）、長さの問い合わせは UTF-8 バイト数を返し、マッチ結果は `bodyLength` → `bodyBytes`。注入関数（`page-extract-message` · `collect-page-needle-matches-in-page` · `sheets-collect-in-page` · `injected-dom-show` 540 · `injected-dom-view-map` ラベル 144 / 描画 120）はモジュールを読み込めないため、UTF-8 の数え方を各関数内に複製（外スコープを持ち込めないという executeScript の制約）。抜粋の前後は 144 バイト、抜粋の上限は 1 500 バイト。複製した数え方は `tests/property/injected-utf8-parity.property.test.ts`（9 件）で共通部品 `clipUtf8` · `clipUtf8End` · `clipUtf8WithEllipsis` · `utf8ByteLength` と突き合わせる（偽の `document` · `window` · `XMLHttpRequest` · `location` を使用）。各複製の 4 バイト判定を壊す変異 9 種がすべて検出されることを確認済み
- [x] **40.5 仕様:** `docs/spec/bmxt-wire.md`（EN / JA）§3（UTF-8 バイト · 正しい形の文字列）· §4.2 · §5（版 2 と履歴）· §6.3 · §6.4 · §8 · `reason`
- [x] **40.6 規格名:** 現行の仕様 · コード · コメント · fixture の「BMXT-WIRE/1」を「BMXT-WIRE/2」に改名（規格名は `wireProtocol` の番号に合わせる、§5.1 に明記）。変更履歴 · 変更報告 · リリースノート · この todo の過去の記録は当時の名前のまま

**計画からのずれ（報告済み）:**

- フレームと分割の上限（`INBOUND_MESSAGE_MAX_BYTES` 200 000 · `WIRE_SOFT_CAP_BYTES` 180 000 · `SETTINGS_APPLY_CHUNK_BYTES` 120 000）は物理的な大きさなので 3 倍にしない
- パスワードの**最小長**（10）は強度の規則なので文字数（Unicode スカラー値）のまま。上限は 768 バイト
- tab-shot の base64（`TAB_SHOT_MAX_BASE64_BYTES` 1 500 000）は ASCII なので B として据え置き
- HTML の `maxLength`（UTF-16 単位）にはバイト上限の値をそのまま使う（バイト上限内の値は単位数がバイト数を超えないので、正しい値を妨げない。正確な検査はバイトで別に行う）

**参照:** `shared/lib/features/format/utf8-text.ts` · `shared/crates/bmxt-text/` · `shared/manifest/bmxt-sync-wire.json` · `scripts/codegen/sync-wire.mjs` · `shared/lib/features/sync/wire/stringify-bus-command.ts` · `docs/spec/bmxt-wire.md` §3 · §5.1

### 41. 設定 · snapshot の保存先 3 通り（内蔵 / FSA / CLI bridge）

**前提:** Firefox は File System Access API（`showDirectoryPicker`）を持たないため、現行の外部フォルダ保存と Obsidian Vault は Chromium 向け。拡張は native messaging を使わず、door HTTP も握手専用。CLI へディスク書き込みを頼む経路は、握手後の Family DataChannel に新設する。

**目標:** ブラウザに関係なく、設定と snapshot の保存先として **内蔵 storage** / **FSA**（Firefox 不可） / **bridge**（BMXt-CLI が固定ディレクトリへ書く）の 3 通りを選べるようにする。正本は常に拡張内 `chrome.storage.local`。

**現行との差分**

| 項目 | 現行 | 本節 |
|------|------|------|
| 設定の正本 | FSA 外部モードは起動時にディスクのバンドルを優先（`loadUiSettings` · `ui-settings-bootstrap.ts`） | 起動時は内部だけ読む。ディスクからの読み戻しは `setting -reload` など明示操作だけ |
| snapshot | 内蔵 · FSA バンドル · Vault のどれか一つ。外部へ移すと `bmxt_snapshots_v1` を消す | 常に `bmxt_snapshots_v1` へ書く。FSA / Vault / bridge はミラー。ローカル検索は内部に加え、接続中の CLI bridge snapshot も読む |
| 保存先モード | 設定 `internal` \| `external`。snapshot `bundled` \| `vault` | 設定に `bridge` を追加。snapshot は未指定なら設定に追従し、独立指定もできる |
| CLI inbound | browser RPC は `cli has no browser host` で拒否 | `storage_bridge` の書き込み / 読み戻しを受ける。`search_query` は bridge snapshot を検索して答える |

**決定済み（2026-12-26、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 正本 | 設定は `bmxt_ui_settings_v1`、snapshot は `bmxt_snapshots_v1`。保存先モードも拡張内キーにだけ置く |
| 保存 | 毎回内部へ書き、FSA / bridge はそのミラー |
| 読み込み | 起動時は内部。ディスクは `setting -reload` でだけ読み戻す |
| 3 通り | 内蔵 / FSA（Firefox 不可） / bridge。ブラウザ共通 |
| bridge の書き先 | ユーザーは選ばない。CLI 固定パス。Chrome / Brave / Firefox はサブディレクトリを分ける |
| snapshot | 未指定なら設定の保存先に追従。Obsidian 用に Vault は独立指定として残す（FSA、Firefox 不可） |

**保存先モデル**

設定 `bmxt_ui_settings_storage_v1`:

- `mode`: `internal` \| `external` \| `bridge`（現行 `external` は FSA のまま）
- `directoryName`: FSA 時の表示名。bridge / internal では `null`

snapshot `bmxt_snapshot_storage_v1`:

- `destination`: `bundled`（設定に追従） \| `vault`（Obsidian、FSA） \| `internal` \| `external` \| `bridge`（独立指定）
- 未知値は `bundled` に正規化。既存の `bundled` / `vault` はそのまま読める

解決後の実保存先:

| 指定 | 実体 |
|------|------|
| 設定 `internal` | 内部のみ |
| 設定 `external` | 内部 + FSA バンドル |
| 設定 `bridge` | 内部 + CLI ミラー |
| snapshot `bundled` | 設定モードに従う。内部 snapshot は常に残す。ディスク側は `snapshots/` へミラー |
| snapshot `vault` | 内部 + Vault の `BMXt/snapshots/`（FSA） |

コマンド（Rust が正本。picker は行を組み立てるだけ）:

- `setting -storage internal|external|bridge`
- `setting -snapshot-storage bundled|vault|internal|external|bridge`
- `setting -reload` は FSA または bridge のディスクから内部へ読み戻す。Vault の Markdown も対象
- `setting -pick-dir` / `setting -snapshot-pick-dir` は FSA 専用のまま

Firefox / FSA 不可環境で `external` または `vault` を選んだら、現行どおり FSA 不可の案内で止める。`bridge` は FSA を要求しない。CLI peer が未接続ならモード切替は失敗し、内部のままにする。

**CLI 固定ディレクトリ**

CLI 自身の UI 設定 `bmxt-cli-ui-settings/` とは分ける。

```
~/.config/bmxt/bridge/chrome/bmxt-ui-settings/
~/.config/bmxt/bridge/brave/bmxt-ui-settings/
~/.config/bmxt/bridge/firefox/bmxt-ui-settings/
  settings.json
  background-image.*
  picker-background-image.*
  snapshots/
    index.json
    *.md
```

ブラウザ種別は送信元の `peer_announce.browser`（`chrome` / `brave` / `firefox`）。欠落や未知は拒否する。パスは CLI が組み立て、拡張から任意パスは受け取らない。`..` や絶対パス、バンドル外ファイル名は拒否する。書き込みは既存 CLI 設定と同じく一時ファイル + rename。

**転送経路**

door HTTP と native messaging は使わない。握手後の Family DataChannel に新しい request を足す。

```
適用 → chrome.storage（正本） → FSA バンドル（external 時）
                              → Family DataChannel → CLI bridge ディレクトリ（bridge 時）
```

- 機能トークン `storage_bridge` を `shared/manifest/bmxt-sync-wire.json` に追加。古い CLI には送らない。任意の新タイプだけでは `wireProtocol` は上げない
- 書き込み: 拡張 → CLI。設定バンドルと snapshot ファイルをチャンク転送（`settings_apply` と同程度の上限）
- 読み戻し: `setting -reload` のとき CLI → 拡張
- 宛先は同一 PC の localhost door でつながった CLI peer のみ。他ブラウザ peer へは送らない
- CLI の inbound はいま browser RPC を拒否している（`hosts/cli/src/bus.rs`）。bridge 用ハンドラだけ新規に受ける
- ポリシー: CLI に承認 picker が無いので、Family 認証済み · `from == via` · localhost CLI · パス jail · サイズ上限で受ける。拡張側の門番は「CLI がブラウザを変える」向きのまま
- 内部保存が成功しミラーだけ失敗したら、現行の `externalWriteFailed` と同様に案内する。モードは落とさない

**工程（チェックリスト）**

- [x] **41.1 保存先モデル:** `bmxt_ui_settings_storage_v1` に `bridge`、`bmxt_snapshot_storage_v1` に独立指定を足し、正規化と後方互換を入れる。`loadUiSettings` / `ui-settings-bootstrap.ts` は内部を読む。FSA 欠落の recovery で内部をディスク内容で上書きしない
- [x] **41.2 コマンドと picker:** `shared/manifest/bmxt-codegen.json` の `setting_storage` / `setting_snapshot_storage` enum を拡張し `pnpm run codegen`。`shared/crates/bmxt-core/src/cmd/setting.rs` の閉集合を更新。picker は `setting-picker-rows.ts` と `build-setting-command-line.ts` で行を組み立てるだけ。FSA 行は FSA 利用可能時のみ。i18n EN+JA
- [x] **41.3 snapshot の正本:** `snapshot-storage.ts` は常に `bmxt_snapshots_v1` へ書く。FSA / Vault / bridge 切替で内部コピーを消さない。ミラー失敗でも内部保存は成功。ローカル検索は内部に加え、接続中 CLI の bridge snapshot を `storage_bridge` で読む
- [x] **41.4 wire と CLI bridge:** `storage_bridge` とチャンク転送を追加。CLI が `bridge/<browser>/bmxt-ui-settings/` へ jail して書く。読み戻しは `setting -reload`。パス解決は `bmxt-ui-settings` crate か CLI ホスト。inbound は `hosts/cli/src/bus.rs`
- [x] **41.5 reload · 文書 · テスト:** `setting -reload` を FSA / bridge / Vault に広げる。失敗時案内。`docs/commands/setting.md` / `snapshot.md` と JA 対訳、wire 仕様、CLI CONTRACT、privacy 文を更新。unit（モード正規化 · 内部正本 · reload だけがディスクを読む · snapshot が内部に残る · パス jail）、`cargo test -p bmxt-cli` と `bmxt-core` / `bmxt-sync-wire`、codegen / `check:generated` / `tsc`

**GUI 例外:** FSA 行（`storage-mode-external` · `snapshot-storage-vault` · `snapshot-storage-external`）は `showDirectoryPicker` が無い環境では出さない。コマンド行 `setting -storage external` / `setting -snapshot-storage vault|external` は残し、適用時に FSA 不可の案内で止める。理由はピッカー行の表示可否が GUI 上の API 有無に依存するため。

**検証（手元）**

- [ ] Firefox で `setting -storage bridge` → 設定変更 → `~/.config/bmxt/bridge/firefox/bmxt-ui-settings/settings.json`
- [ ] `snapshot -save` で同じディレクトリの `snapshots/` に Markdown が出る。内部 `bmxt_snapshots_v1` にも残る
- [ ] Chrome と Firefox を同時に bridge にしてもディレクトリが分かれる
- [ ] CLI 停止中は内部保存が続き、ミラー失敗を表示する
- [ ] `setting -reload` 以外では、ディスク上の手編集が起動時に内部を上書きしない
- [ ] Firefox の `search -list --snapshot` / `--peers` が CLI bridge 上の snapshot にヒットし、`--peers` が `cli has no browser host` で終わらない

**追記（2026-12-26）:** 拡張の `search` は CLI が管轄する bridge snapshot も検索する。新しいメッセージ型は足さない。ローカル検索は既存の `storage_bridge_list` / `storage_bridge_get`（feature `storage_bridge`）でこのブラウザの写しを読み、`--peers` / `--device` は既存の `search_query`（policyClass `read`）で CLI が全ブラウザ分の bridge snapshot を検索する。`wireProtocol` は上げない。

**追記（2026-12-26 · 所在）:** page ヒットと snapshot ヒットは同じ URL でも別行にする。ピッカーとプレーン行は所在を示す（開いているタブ · 内部 snapshot · CLI bridge · 履歴 · ブックマーク、`--peers` では端末名）。`SyncRemoteSearchHit` に任意の `path` / `store` を足す。`wireProtocol` は上げない。

**追記（2026-12-26 · 絶対パス）:** search ヒットの正本は事実の絶対パス。`history` / `bookmark` / `page` はそのパスのチャンネル。同じパスでもチャンネルとインスタンス鍵で別行にする。snapshot の絶対パスはファイル（`snapshot://store/path`）。URL 結合と、開タブによるチャンネル書き換えはしない。任意 wire 項目 `absolutePath` / `dateAdded` / `lastVisitTime` / `visitCount`。`wireProtocol` は上げない。

**追記（2026-12-26 · 共通同一性と snapshot を開く）:** bmxtRule でも絶対パス + チャンネル + インスタンス鍵を共通規則とする。`url` は URL 操作の参照。`markdown.file` の core は `absolutePath`。`search.hit` の remap は単一チャンネルの完全一致。`snapshot --open-url` / `--open-file` を追加。search ピッカーの snapshot 行は `→` でこの 2 動作を選ぶ。

**GUI 例外:** search ピッカーで snapshot 行の `→` が動作選択列を開くのは、キー操作と列レイアウトの GUI 制約。Enter は `snapshot --open-url|--open-file --store … --path …` を組み立てて送るだけ。

**追記（2026-12-26 · `--open-file` は CLI）:** 拡張の `snapshot --open-file` は同じ PC の CLI にファイルを開かせる。コマンド行は変わらない。feature `snapshot_file_open`。`snapshot_file_stage` は open-cache へチャンク書き、`snapshot_file_open` は jail 済み Markdown を `xdg-open`。CLI 未接続・未対応はプロンプトに EN+JA で理由を出す。`data:` URL へは戻さない。`--open-url` は拡張のまま。`wireProtocol` は上げない。

**参照:** `shared/lib/features/setting/settings.ts` · `shared/lib/features/setting/ui-settings-bootstrap.ts` · `shared/lib/features/snapshot/snapshot-storage.ts` · `shared/crates/bmxt-core/src/cmd/setting.rs` · `shared/manifest/bmxt-codegen.json` · `shared/manifest/bmxt-sync-wire.json` · `hosts/cli/src/bus.rs` · `shared/crates/bmxt-ui-settings/src/paths.rs` · `docs/commands/setting.md` · `docs/commands/snapshot.md` · `_context/cli-peer/CONTRACT.md`

### 42. 明示 URL の特性判定 snapshot（全文取得 / ビューポート縫合）

**後継:** 取得・統合・cache・標示の現行仕様は **§43**。本節は実装済みの第一仕様として残す。

**前提:** 現行の `snapshot -save` は、コマンド時点の https タブ全体 `innerText` を都度新しい Markdown として保存する手動機能。監視・差分・URL キー上書きは無い。本節は既定オフのオプション。既存の `-save` は変えない。BMXt は判定のためにも記録のためにもページを自動スクロールしない（peer の `dom -list --scroll-scan` とは別）。

**目標:** ユーザーが明示した絶対 URL のページだけを監視し、ページ特性から取得手法を機械判定する。最終成果物は **絶対 URL 1 つにつき Markdown 1 ファイル**。ウォッチ中は取得手法を常時標示し、手違いを防ぐ。

**現行との差分**

| 項目 | 現行 | 本節 |
|------|------|------|
| 起動 | `snapshot -save` の明示操作だけ | 登録 URL に限り、`-watch` 後はタブが開いている間に自動取得 |
| 対象 | 解決した 1 タブのその時点の全文 | 正規化した絶対 URL の完全一致タブだけ |
| 同一性 | 保存のたびに新しい日付付きファイル | URL から決まる安定名の 1 ファイル |
| 抽出 | `document.body.innerText` 全体 | `full-document` は DOM 上の全体テキスト。`viewport-stitch` は見えた範囲だけ |
| 保存 | 毎回新規。本文は 600_000 バイトで打ち切り | 同じファイルを更新。一度書いた文字は残す。監視ファイルは別上限。超えたら追記を止めて理由を出す |
| 表示 | 保存結果のログ | タブ title 先頭マーク · tab picker 行 · `-watch-list` · frontmatter |

**決定済み（2026-12-26、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 指定粒度 | 完全一致 URL。会話ごとにパスが変わるチャットは、その会話 URL を都度登録する |
| 最終成果物 | 絶対 URL 1 ページに 1 ファイル |
| 取得手法 | サイト名では分けない。ページから測れる事実だけで `full-document` または `viewport-stitch` を選ぶ |
| 全文が取れるページ | スクロールを待たず全体を残す。長い記事でも末尾までの操作は不要 |
| 全文が取れないページ | ビューポートスキャン。見えた範囲の断片を残し、前後の重なりで 1 ファイルへ縫合する。表示していない過去ログは対象外 |
| 不明時 | 開始時点で全文可否を証明できなければ、いったん `viewport-stitch`。欠けた全文を「全部取れた」と書かない |
| 抽出素材 | テキスト。現行 snapshot と同じ系統。サイト専用アダプタは第一実装では作らない |
| 標示 | ブラウザのタブ帯へ拡張専用アイコンを足す API は無い。ウォッチ中だけ `document.title` 先頭へ手法マークを付け、tab picker 行にも同じ手法を出す |
| 既存 save | `snapshot -save` の毎回新規ファイルは残す |

**コマンド（正本は Rust）**

短い別名は付けない。`-save` と違い、引数は Rust で検証する。実行は UiAction ではなく HostEffect `snapshot_watch`。監視は BMXt 窓が開いている間だけ動かす（当初の「窓が閉じていても service worker で続ける」は仕様確認漏れ。§48 で訂正）。CLI / `bmxt exec` はブラウザホスト無しとして拒否する。Family / MCP からの遠隔開始は範囲外。

- `snapshot -watch [<tabId>]` — 対象タブの現在の絶対 URL を登録し、計測結果から取得手法を決めて最初の保存を行う。タブ省略時の解決は現行 `-save` と同じ
- `snapshot -unwatch [<tabId>]` — 解除し、タイトルマークを外す。統合済みの 1 ファイルは残す
- `snapshot -unwatch --url <https-url>` — タブが無くても URL で解除
- `snapshot -watch-list` — 登録 URL、取得手法、統合ファイル名を出す

URL キーはタブ URL を正規化した `origin + pathname + search + hash` の文字列完全一致。同じ URL のタブが複数ある場合は、その URL の 1 ファイルへ直列に書く。

取得手法の閉集合は Rust が持つ。

- `full-document` — 対象文書のテキストが DOM 上で一通り取れる
- `viewport-stitch` — いま見えている範囲だけを断片化し、重なりで 1 ファイルへ縫合する

ページ側は数値と真偽の計測だけを返す。どの手法にするかは Rust の判定表が決める。ホスト層は計測と、決まった手法の実行だけを行う。

**ページ特性による機械判定**

ウォッチ開始時に登録タブだけを測る。測る事実の例: 主スクローラが `window` か内側の `overflow` か、`scrollHeight` と表示高、スクローラ全体の `innerText` と viewport 交差部分のテキスト量、全体テキストが viewport テキストを実質的に含むか、仮想リストの兆候（大きな `scrollHeight` に対して子ノード数が頭打ち、行が `position: absolute` や `transform` で使い回されている、など）。

- 全体テキストが取れ、仮想化の兆候が無い → `full-document`
- 内側スクローラがあり、見えている行しか DOM に残らない、または全体テキストが見えている範囲しか含まない → `viewport-stitch`。LLM の長いチャットログはここに入りやすい
- 開始時点で証明できない → `viewport-stitch`

監視中の再判定:

- `full-document` 中に、一度取った行が全体 `innerText` から消えた → `viewport-stitch` へ切り替え、タイトルマークと picker 表示を更新する。既に保存した文字は残す
- `viewport-stitch` から `full-document` へ戻すのは、全体テキストが再び一通り取れ、かつ以後のスクロールでも行が消えないと確認できたときだけ

「通常サイトは見た範囲だけ」は `viewport-stitch` のときの規則とする。

**full-document の取得**

- 対象スクローラ（または文書）の全体テキストを取る
- スクロールは記録条件にしない
- 本文の変化は debounce して取り直し、同じ URL の 1 ファイルを更新する。ファイルは縮めない。一度書いた文字は残し、新しい全体テキストにだけある行を重なり位置へ足す
- 断片ファイルは必須にしない。完成物の 1 ファイルを直接更新してよい

**viewport-stitch の取得**

スキャン対象は見えた範囲だけ。ユーザーが動かしたスクローラを対象にする。スクローラ表示域と viewport の交差に入るテキストを文書順に集める。判定は `isElementVisibleInViewport` と同系。画面外、およびその時点で DOM に無い過去ログは取らない。`-watch` 直後の現在表示も 1 断片取る。

スクロール粒度: 停止を待つ（目安 300–500ms）。前回から表示高のおよそ半分以上動いたときだけ再スキャンする。同じ可視テキストなら断片を増やさない。チャットの自動スクロールも同じ経路。画面内の文字だけが伸びた場合は、settle 後の可視変化でも 1 回スキャンする。

断片と統合:

1. スキャン 1 回ごとに個別 Markdown を監視用内部領域へ残す。`search -list --snapshot` の対象にはしない
2. 行の重なりで前後関係を判定し、絶対 URL ごとの 1 ファイルへ書き直す。取得時刻順の単純追記にはしない。途中から見て上へ戻っても正しい位置へ差し込む
3. 重なりが取れない飛びは、見ていない区間を捏造せず区切りを入れる
4. 統合ファイルは縮めない

`chrome.tabs.onUpdated` で URL が登録値から外れたら監視とタイトルマークを止める。同じ絶対 URL に戻れば再開する。休止タブは起こせない。

**取得手法の常時標示**

手法が決まった時点から解除まで出し続ける。

- ウォッチ中の一致タブだけ、`document.title` 先頭に短いマークを付ける。`full-document` と `viewport-stitch` でマークを分ける
- ページが title を書き換えたら付け直す
- `-unwatch`、URL 不一致、タブ終了で元の title に戻す
- snapshot の frontmatter `title` とファイル名にはマークを入れない。保存時に剥がす
- 履歴やブックマークにマーク付き title が残る可能性はある。ウォッチ中のタブに限る
- 統合 Markdown の frontmatter に `watch: exact-url` と `capture: full-document|viewport-stitch` を書く
- `snapshot -watch-list` と `-watch` 実行時のログにも手法を出す

**保存**

安定ファイル名は URL から決める（例: `watch-<host>-<urlhash>.md`）。正本は `bmxt_snapshots_v1`。ディスクは現行ミラー（bundled / internal / external / bridge / vault）。監視中の統合ファイルは内部 500 件の古い順削除から外す。FSA ミラーは service worker から権限再要求できないことがある。内部保存は常に行い、ミラー失敗は現行 `-save` と同じ扱いにする。新規キーは `bmxt_snapshot_watch_v1`。登録上限は少数（例: 20）。未登録ページでは本文を読まない・保存しない・title を触らない。新しい manifest 権限は足さない。

**実装の置き場**

- 監視登録・判定入力の受け渡し・断片・縫合・安定ファイル名: `shared/lib/features/snapshot/`
- 判定表: `shared/crates/bmxt-core/`
- 計測・可視抽出・スクロール検知・title マーク: 登録 URL のときだけ `shared/entrypoints/bmxt-nav-overlay.content`
- SW: `shared/entrypoints/background/index.ts`

**工程（チェックリスト）**

- [x] **42.1 コマンドと判定表:** `shared/manifest/bmxt-codegen.json` と `shared/crates/bmxt-core/src/cmd/snapshot.rs` に `-watch` / `-unwatch` / `-watch-list` を足す。取得手法の閉集合と判定表を Rust に置く。HostEffect `snapshot_watch`。`pnpm run codegen`。CLI はブラウザホスト無しとして拒否
- [x] **42.2 計測と取得:** 登録タブだけページ事実を測る。`full-document` は全体テキストを取り、変化を debounce して同じファイルを更新する。`viewport-stitch` は可視範囲をスキャンし断片を残す。未登録 URL は読まない
- [x] **42.3 縫合と保存:** 断片の行重なりで 1 ファイルへ統合する。安定ファイル名。`bmxt_snapshot_watch_v1`。正本は `bmxt_snapshots_v1`、ディスクは現行ミラー。監視ファイルは 500 件削除から外す。上限超過は追記停止
- [x] **42.4 標示:** ウォッチ中タブの `document.title` 先頭マーク、再付与、復元、保存時除去。`tab` picker 行に手法を出す。`-watch-list` と frontmatter にも書く
- [x] **42.5 文書 · テスト:** i18n EN+JA、`docs/commands/snapshot.md` と JA、`docs/commands.md`、README、`_context/map_command.csv`、`store/amo-privacy-en.txt`。unit（判定表 · URL 完全一致 · viewport 外除外 · スクロール閾値 · 縫合 · title マーク · 非監視 URL の無視 · Rust パース）。`pnpm run codegen` · `build:wasm` · `verify:manifest` · `cargo test -p bmxt-core` · `tsc` · unit

**GUI 例外:** `tab` picker のウォッチ中タブ行に取得手法を出すこと、およびタブ操作一覧で監視の開始／停止ラベルを切り替えることは、ライブ行の表示という GUI 制約。監視の開始・停止は picker が自分で実行しない。操作一覧は `snapshot -watch <tabId>` / `snapshot -unwatch <tabId>` の行を組み立てて送るだけ。

**既知の限界（第一実装で受け入れる）**

- テキストにはサイドバーやボタン文字が混ざりうる
- 仮想化ページで表示していない過去ログは復元しない
- 開始時に全文可否を証明できないページは、証明できるまで `viewport-stitch` になる
- 会話 URL が変われば再登録が必要
- タブや BMXt 窓が閉じている間、休止中、script 不可のページは記録しない
- サイトが title を強く管理する場合、マークの付け直しが遅れることがある

**検証（手元）**

- [ ] 未登録の https タブでは本文を保存せず、title も変わらない
- [ ] 全文が DOM にある記事で `snapshot -watch` すると、スクロールせず 1 ファイルができ、title に全文マークが付く
- [ ] 仮想化チャットで `snapshot -watch` すると範囲マークが付き、スクロールして見えた範囲だけが 1 ファイルへ縫合される
- [ ] 途中から見て上へ戻っても、重なりで 1 ファイルの順序が保たれる
- [ ] `snapshot -unwatch` で title が戻り、統合ファイルは残る
- [ ] `snapshot -watch-list` と tab picker 行に取得手法が出る
- [ ] 既存の `snapshot -save` は従来どおり毎回新しいファイルを作る

**参照:** `shared/lib/features/snapshot/snapshot-save-tab.ts` · `shared/lib/features/snapshot/snapshot-storage.ts` · `shared/crates/bmxt-core/src/cmd/snapshot.rs` · `shared/manifest/bmxt-codegen.json` · `shared/lib/features/page-dom/injected-dom-viewport-visible.ts` · `shared/entrypoints/bmxt-nav-overlay.content/index.ts` · `shared/entrypoints/background/index.ts` · `shared/lib/features/tabs/tab-picker-row-list.tsx` · `docs/commands/snapshot.md` · `store/amo-privacy-en.txt`

### 43. snapshot watch を全文取得と複数取得の順序組み立てへ統一（2026-12-28）

**前提:** §42 の実装は残っている。取得は `full-document` / `viewport-stitch` に分かれ、仮想化ページでは可視範囲だけを取り、行の重なりで縫合する。断片は `chrome.storage.local` の `bmxt_snapshot_watch_fragments_v1` にあり、専用ディレクトリではない。`search -list --snapshot` は断片を読まないが、CLI jail は `snapshots/<safe>.md` だけで `snapshots/cache/` を許していない。本節は §42 の監視コマンドを置き換える。`snapshot -save` は変えない。BMXt は記録のためにもページを自動スクロールしない。

**目標:** 登録した絶対 URL のページについて、スクロール停止または本文変化のたびに `document.body.innerText` 全体を取る。取得ごとの全文を突き合わせ、本文の前後関係を保ったまま絶対 URL ごとの 1 ファイルへ組み立てる。チャットログのどの位置を開いても、重なる行で位置を決め、時系列の完全なログをローカルに残す。同じ規則を他サイトの snapshot にも使う。

**現行（§42）との差分**

| 項目 | §42 | 本節 |
|------|------|------|
| 取得手法 | ページ事実で `full-document` または `viewport-stitch` | 単一。いつも `document.body.innerText` 全体 |
| スクロール時 | `viewport-stitch` は見えた範囲だけ | 停止後にページ内テキスト全体 |
| 本文変化 | 手法ごとに全文または可視範囲 | 全文を取り直す |
| 統合 | 前後の行重なり縫合 | 保存済みの各取得と今回全文から、順序を組み立て直す |
| キャッシュ | 内部キーの断片 Markdown。ディレクトリ無し | `snapshots/cache/` に取得ごとの全文 Markdown |
| search | 断片は対象外。統合 `watch-*.md` は対象 | `snapshots/cache/` は対象外。統合 `watch-*.md` は対象のまま |
| 標示 | `[BMXt full]` / `[BMXt view]` | 監視中マークは 1 種類 |

**決定済み（2026-12-28、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 抽出素材 | 常に `document.body.innerText` 全体。可視範囲だけの切り出しと、主スクローラ限定は使わない |
| 更新契機 | `-watch` 開始時、スクロール停止後、本文変化の debounce 後 |
| 取得手法 | `full-document` / `viewport-stitch` の二分は廃止 |
| 最終成果物 | 絶対 URL 1 つにつき統合 Markdown 1 ファイル。ファイルは縮めない |
| 統合 | 各 cache 取得と今回全文を順序付き部分列として突き合わせる。最新末尾が残る仮想化ページでも前後関係を復元する |
| キャッシュ | snapshot 用 Markdown。既存 `snapshots/` の下に `cache/` を内包する。利用者表現の `snapshot/cache` はこのパス |
| search | `search -list --snapshot` / `--all` / `--peers` は `snapshots/cache/` を検索しない |
| 自動スクロール | しない。見ていない仮想化履歴は、利用者がそこまで動かして全文に現れた分だけ取り込む |
| 混入 | サイドバーやボタン文字は第一実装で受け入れる |
| 既存 save | `snapshot -save` の毎回新規ファイルは残す |

**コマンド**

コマンド行と HostEffect 名は §42 のまま。短い別名は付けない。CLI / `bmxt exec` はブラウザホスト無しとして拒否する。

- `snapshot -watch [<tabId>]` — 対象タブの現在の絶対 URL を登録し、最初の全文を取り、統合ファイルと cache を書く
- `snapshot -unwatch [<tabId>]` — 解除し、タイトルマークを外す。統合ファイルは残す。当該 URL の cache と旧断片は消す
- `snapshot -unwatch --url <https-url>` — タブが無くても URL で解除
- `snapshot -watch-list` — 登録 URL と統合ファイル名を出す。手法の二分は出さない

URL キーは §42 と同じ正規化後の完全一致。同じ URL のタブが複数ある場合は、その URL の 1 ファイルへ直列に書く。

**取得**

登録 URL の一致タブだけ本文を読む。未登録ページでは本文を読まない・保存しない・title を触らない。

- 素材は `document.body.innerText`。上限は現行 watch と同じ系統（走査 1_500_000 バイト、統合本文 2_000_000 バイト）
- スクロールは capture 付きで受け、停止を待つ（目安 400ms）。指紋は全文で取る。半画面未満でも全文が変わっていれば取り直す
- 本文変化は debounce（目安 1500ms）のあと全文を取り直す。チャットの自動スクロールとストリーミングもこの経路
- 前回全文と指紋が同じなら cache も統合ファイルも書かない
- 可視ウォーク、仮想化判定、手法の再判定、mode 切替の再 arm は watch 経路から外す

`chrome.tabs.onUpdated` で URL が登録値から外れたら監視とタイトルマークを止める。同じ絶対 URL に戻れば再開する。休止タブは起こせない。

**マージ（正本は Rust）**

意味の正本は `shared/crates/bmxt-core/`。ホストは計測・cache 書き込み・統合ファイル保存・標示だけを行う。入力は `archive`（保存済み本文）、`previous`（前回の全文）、`current`（今回の全文）、および `captures`（当該 URL の cache 全文と今回全文）。`captures` があるときは、壊れた archive の並びを信じず、取得の並びから組み立て直す。`captures` が無いときだけ previous / current へ戻る。

- 各取得は、その時点の本文の順序付き部分列として扱う。仮想化で途中が抜けても、取得内の前後関係は使う
- 全取得に共通する先頭（サイドバーなど）は一度だけ出す
- 一度も分かれず、後続が一意で、両方とも複数回現れた隣接は確定隣接にする。確定した塊の途中へ、別取得の行を割り込ませない
- 最新末尾が残り、上へ戻って新しい先頭が出た取得は、その新しい行を以前の先頭より前へ置く
- ストリーミングで伸びた行は、短い接頭辞を長い行へ置き換える
- 取得同士が一行も共有しないときだけ、見ていない区間を捏造せず `<!-- bmxt watch gap -->` を入れる。最新末尾を共有する取得は gap 無しでつなぐ
- cache から落ちた行など、取得に無く archive にだけ残る行は消さない
- 結果の archive は縮めない

§42 の行重なり縫合（`snapshot-watch-stitch.ts`）は、この Rust マージへ置き換える。

**キャッシュ**

1 回の取得ごとに、その時点の全文を Markdown として残す。統合は当該 URL の cache 全文を時系列で読み、今回全文を足して組み立てる。cache が無いときだけ直前の cache または監視ストアの `lastFullText` を `previous` にする。

| 保存先 | cache の置き場 |
|------|------|
| 内部のみ | 同じ論理パス `snapshots/cache/` を内部 cache ストアへ。`bmxt_snapshots_v1` には入れない |
| 設定と同梱 / 外部フォルダ | `bmxt-ui-settings/snapshots/cache/` |
| CLI bridge | `~/.config/bmxt/bridge/<browser>/bmxt-ui-settings/snapshots/cache/` |
| Obsidian vault | `BMXt/snapshots/cache/` |

- cache は `snapshots/index.json` に載せない。`setting -reload` の overlay 対象にも入れない
- 内部一覧、bridge 一覧、CLI の `search_query` は `snapshots/` 直下の `.md` だけを対象にし、`cache/` を飛ばす
- CLI jail と `_context/cli-peer/CONTRACT.md` に `snapshots/cache/<safe>.md` を足す。`wireProtocol` は上げない。未対応 CLI では cache のディスクミラーだけ失敗し、内部 cache と統合ファイルは残す
- 旧 `bmxt_snapshot_watch_fragments_v1` への新規書き込みは止める
- cache 件数には上限を置く。超えたら古い cache から捨て、統合ファイルは捨てない
- 統合ファイルの安定名は §42 と同じ `watch-<host>-<urlhash>.md`。正本は `bmxt_snapshots_v1`。監視中の統合ファイルは内部 500 件の古い順削除から外す

**標示と互換**

- ウォッチ中の一致タブだけ、`document.title` 先頭に 1 種類のマークを付ける（例: `[BMXt watch] `）
- 既存の `[BMXt full]` / `[BMXt view]` は剥がせるように残す
- `tab` picker 行は監視中であることだけ出す。`full` / `view` の出し分けはしない
- 統合 Markdown の frontmatter は `watch: exact-url` と新しい `capture`（例: `body-diff`）。読み込みは旧 `full-document` / `viewport-stitch` も受け、次の保存で新値へ寄せる
- snapshot の frontmatter `title` とファイル名にはマークを入れない

**GUI 例外:** `tab` picker のウォッチ中タブ行に監視中を出すこと、およびタブ操作一覧で監視の開始／停止ラベルを切り替えることは、ライブ行の表示という GUI 制約。監視の開始・停止は picker が自分で実行しない。操作一覧は `snapshot -watch <tabId>` / `snapshot -unwatch <tabId>` の行を組み立てて送るだけ。

**実装の置き場**

- マージ: `shared/crates/bmxt-core/`（WASM 経由でホストが呼ぶ）
- 全文抽出・スクロール検知・title マーク: 登録 URL のときだけ `shared/entrypoints/bmxt-nav-overlay.content`
- cache・統合保存・監視登録: `shared/lib/features/snapshot/`
- search 除外: snapshot 一覧と `hosts/cli/src/bridge_search.rs`
- jail: `shared/crates/bmxt-ui-settings/src/bridge.rs`
- SW: `shared/entrypoints/background/index.ts`

**工程（チェックリスト）**

- [x] **43.1 マージ:** `bmxt-core` に複数取得からの順序組み立てを置く。ホストは cache 全文と今回全文を渡す。WASM と TS ホストから呼ぶ。`pnpm run build:wasm`
- [x] **43.2 全文取得:** watch の取得を `document.body.innerText` 全体に統一する。開始・スクロール停止・本文変化で取り直す。手法の二分と再判定を外す
- [x] **43.3 cache と search 除外:** 取得ごとの全文を `snapshots/cache/` へ書く。`bmxt_snapshots_v1` · `index.json` · `setting -reload` · `search -list --snapshot` / `--all` / `--peers` から外す。CLI jail に `snapshots/cache/<safe>.md` を足す
- [x] **43.4 統合保存:** URL ごと 1 ファイルを Rust マージ結果で更新する。上限超過は追記停止。`-unwatch` で cache と旧断片を消し、統合ファイルは残す
- [x] **43.5 標示 · 文書 · テスト:** title マーク 1 種類、picker、frontmatter、`-watch-list`。i18n EN+JA、`docs/commands/snapshot.md` と JA、`docs/commands.md`、`_context/cli-peer/CONTRACT.md`。unit（マージ各形 · cache が search / reload / index に出ない · jail は cache を書けるが `search_query` に出ない · 旧 capture 値の読み込み · title マーク）。`pnpm run build:wasm` · `cargo test -p bmxt-core` · `tsc` · unit

**既知の限界（本節で受け入れる）**

- テキストにはサイドバーやボタン文字が混ざりうる
- 仮想化ページで、まだ一度も全文に現れていない過去ログは復元しない
- 会話 URL が変われば再登録が必要
- タブや BMXt 窓が閉じている間、休止中、script 不可のページは記録しない
- サイトが title を強く管理する場合、マークの付け直しが遅れることがある
- `document.body.innerText` は内側スクローラ以外のページ枠も含む

**検証（手元）**

- [ ] 未登録の https タブでは本文を保存せず、title も変わらない
- [ ] `snapshot -watch` するとスクロール前に全文 1 ファイルができ、title に監視マークが付く
- [ ] スクロール停止後、または返信の伸長後に全文を取り直し、統合ファイルが時系列で伸びる
- [ ] 途中から見て上へ戻っても、cache の各取得を突き合わせて 1 ファイルの順序が保たれる
- [ ] 取得ごとの全文が `snapshots/cache/` に残り、`search -list --snapshot` と `--peers` には出ない
- [ ] 統合済み `watch-*.md` は `search -list --snapshot` に出る
- [ ] `snapshot -unwatch` で title が戻り、統合ファイルは残り、当該 cache は消える
- [ ] `snapshot -watch-list` と tab picker 行に監視中が出る
- [ ] 既存の `snapshot -save` は従来どおり毎回新しいファイルを作る

**参照:** `shared/lib/features/snapshot/snapshot-watch-runtime.ts` · `shared/lib/features/snapshot/snapshot-watch-in-page.ts` · `shared/lib/features/snapshot/snapshot-watch-content.ts` · `shared/lib/features/snapshot/snapshot-watch-cache.ts` · `shared/lib/features/snapshot/snapshot-watch-merge.ts` · `shared/lib/features/snapshot/snapshot-watch-stitch.ts` · `shared/lib/features/snapshot/snapshot-watch-fragments.ts` · `shared/lib/features/snapshot/snapshot-storage.ts` · `shared/crates/bmxt-core/src/snapshot_watch.rs` · `shared/crates/bmxt-core/src/snapshot_watch_merge.rs` · `shared/crates/bmxt-ui-settings/src/bridge.rs` · `hosts/cli/src/bridge_search.rs` · `shared/entrypoints/bmxt-nav-overlay.content/index.ts` · `docs/commands/snapshot.md` · `_context/cli-peer/CONTRACT.md`

### 44. BMXt snapshot 規格化（BMXT-SNAPSHOT/1 · 互換性区分 · 版の規則）（2026-12-28）

**前提:** §41（保存先 · CLI bridge）· §42（旧 watch 方式）· §43（現行 watch）。`snapshot -save` は公開済み。watch は公開前。

**目標:** snapshot のファイル形式、識別と配置、取得方式、watch の統合、上限、検索と CLI の扱いを 1 つの規格（BMXT-SNAPSHOT/1）にまとめる。要素ごとに互換性の区分を付け、仕様を変えるときに後方互換を保つかどうかを判断しやすくする。

**現状の問題**

| 項目 | 内容 |
|------|------|
| 仕様の散在 | §41〜§43、`docs/commands/snapshot.md`、`_context/cli-peer/CONTRACT.md` に分かれている |
| 版番号なし | frontmatter に規格の版が無い。内部ストアは `version: 1` 以外を空として読む |
| 二重の読み手 | frontmatter を拡張（`snapshot-markdown.ts`）と CLI（`bridge_search.rs`）が別々に読む。共通の検証サンプルが無い |
| 上限の食い違い | watch 統合本文は 2_000_000 バイトまで許すが、CLI bridge の `snapshots/*.md` は 700_000 バイトまで。cache は 1_500_000 バイトの本文に frontmatter が付き、bridge の 1_500_000 バイトを超えうる。走査上限は文字数で切っている |
| 知らない `capture` | 監視登録を黙って捨てる。取得方式を足すと、古い拡張機能ではその登録が消える |
| 保存 ID | watch の統合ファイルを更新するたびに `id` が新しくなる |
| 削除保護 | `watch-` で始まるファイルをすべて 500 件上限の削除から外している。`-unwatch` 後も残る |
| 旧 watch 方式 | §42 の判定表、縫合、断片ストア、旧 title マーク、旧 `capture` 値が残っている |
| 統合の弱点 | 重なりのない取得が混ざると、誤った位置に入るか、重なる取得までばらばらに連結される |

**互換性の区分**

| 区分 | 対象 | 既定の扱い |
|------|------|------------|
| 永続 | 保存済み Markdown、frontmatter の共通項目、ファイル名、配置、`snapshot://store/path` | 互換性を保つ。壊す場合は版を上げ、移行手段を用意する |
| 状態 | `bmxt_snapshot_watch_v1` の監視登録、`bmxt_snapshot_storage_v1` の保存先設定、`index.json` | 原則として引き継ぐ。読めない場合は利用者に知らせる |
| 一時 | `snapshots/cache/`、`bmxt_snapshot_watch_cache_v1`、title マーク、open-cache の写し | 破棄してよい |

変更のたびに、対象要素の区分、版を上げるか、旧データをどう扱うかを記録する。

**規格の範囲**

| 章 | 内容 |
|----|------|
| ファイル形式 | 共通 frontmatter `title` · `url` · `savedAt` · `source: bmxt`。watch は `watch: exact-url` · `capture`。本文はプレーンテキスト |
| 識別と配置 | `-save` は `YYYY-MM-DD-<slug>.md`（重複時は連番）。watch は `watch-v<版>-<方式>-<host>-<urlhash>.md`（正規化 URL の FNV-1a 32bit）。`snapshots/` · `snapshots/cache/` · `index.json` |
| 取得方式 | 既定は `document.body.innerText` 全体。追加方式は `capture` の値として登録する |
| watch の統合 | 約束だけを定める: 本文の前後関係を保つ、同じ箇所を重複させない、一度入った行を残す、位置を決められない飛びは `<!-- bmxt watch gap -->`。組み立て手順そのものは固定しない |
| 上限 | 本文サイズ、監視件数、cache 件数、内部保存件数、bridge のファイル上限を 1 表にまとめ、単位を UTF-8 バイトにそろえる |
| 検索と CLI | 検索 · reload · index の対象は `snapshots/` 直下の `.md`。`snapshots/cache/` は対象外。CLI bridge の許可パス |

**版の規則**

- frontmatter に `snapshotSpec: 1` を足す。版番号の無い既存ファイルは第 1 版として読む
- watch の統合ファイルと cache は、ファイル名にも同じ版番号を入れる
- 任意項目の追加、新しい `capture` 値の追加では版を上げない。読み手は知らない項目を無視する
- 共通項目の削除 · 改名 · 意味の変更、watch の URL 正規化やファイル名の決め方の変更では版を上げる
- 知らない新しい版のファイルは、検索と閲覧だけを許し、上書きしない
- 規格名は版番号に合わせて BMXT-SNAPSHOT/*N* とする

**決定済み（2026-12-28、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 進め方 | 先に本節へ計画を書く |
| 旧 watch 方式 | 規格制定時に互換処理を削る。対象は `full-document` · `viewport-stitch`、旧 title マーク `[BMXt full]` / `[BMXt view]`、旧断片ストア `bmxt_snapshot_watch_fragments_v1` |
| 知らない `capture` 値 | 登録を残して、その URL の監視を止める。`-watch-list` に停止中と出し、`-unwatch` で解除できる |
| 取得方式の切り替え | 方式ごとに別ファイルにする |
| 上限の食い違い | CLI 側の snapshot 上限を約 2,100,000 バイトへ上げる。cache は URL ごとの合計バイト数にも上限を置く |
| 保存の識別 | 規格バージョンをファイル名に含めて管理する |
| 削除保護 | 500 件上限の削除から外すのは監視中のファイルだけ |
| 知らない版のストア | 未知の `version` を空として扱わず、上書きを止める |
| 正本の置き方 | 規格文書に加えて、小さな定義ファイルと TS / Rust 共通の検証サンプルを作る。定義ファイルには上限、frontmatter の項目、`capture` の値、配置を載せる |

旧方式で保存された Markdown ファイル自体は、通常の snapshot として読めるままにする。

| 項目 | 決定 |
|------|------|
| watch のファイル名 | `watch-v<版>-<方式>-<host>-<urlhash>.md`。既定方式は `watch-v1-body-<host>-<urlhash>.md` |
| バージョンを含める範囲 | watch の統合ファイルと cache。cache は `watchcache-v<版>-<方式>-<urlhash>-<stamp>.md` とする。`-save` のファイル名は変えない |
| 内部の `id` | `index.json` の `id` はファイル名から決める |
| 監視の再開 | `-unwatch` 後に同じ URL を同じ版 · 同じ方式で再び `-watch` したら、残っている統合ファイルを引き継ぐ |
| 同時監視 | 1 つの URL で監視できる取得方式は 1 つ。方式を変えるときは先に `-unwatch` する |
| 版上げ時の引き継ぎ | 旧版の統合ファイルは残し、新版は新しく始める |
| cache の合計上限 | URL ごとに 50,000,000 バイト。件数上限 48 と併用し、超えたら古い cache から捨てる |

**表示中テキストだけを取る取得方式（検討中）**

一部のサイトは、画面に出していない別チャットのログを DOM に持つ。既定の全文取得は残し、`snapshot -watch [<tabId>] --visible`（仮称）で、実際に表示される状態のテキストだけを取る方式を検討する。

- 除外: `display: none` · `visibility: hidden` · `content-visibility: hidden` · `opacity: 0` · `hidden` · `inert` · `aria-hidden="true"` · 大きさ 0 · 親の `overflow` で完全に切り取られたもの · スクロールしても見えない位置へ追い出されたもの · 別パネルの裏に完全に隠れたもの
- 保持: スクロールすれば見える部分
- 取得結果は既存の cache と統合処理へ流す
- 採用するかどうか、オプション名、`capture` 値は未決

**工程（チェックリスト）**

- [x] **44.0 方針確定:** 互換性の区分、版の規則、未決事項を決める
- [x] **44.1 規格文書:** `docs/spec/bmxt-snapshot.md` と `docs/ja/spec/bmxt-snapshot.md` を書く。`docs/commands/snapshot.md` と `_context/cli-peer/CONTRACT.md` から参照する
- [x] **44.2 旧 watch 方式の削除:** `snapshot_watch.rs` と WASM の `snapshot_watch_classify`、`snapshot-watch-classify.ts` · `snapshot-watch-stitch.ts` · `snapshot-watch-fragments.ts` · `snapshot-watch-viewport.ts`、旧 `capture` 値と旧 title マーク、監視登録の `fragments` · `fullConfirmCount`、未使用の `snapshotWatchScrollMovedEnough` を外す。関連テストを更新する
- [x] **44.3 規格への適合:** 版番号、ファイル名、上限、知らない `capture` 値、削除保護、未知の版のストアを決定に合わせる
- [x] **44.4 統合の補修:** 重なりのない取得が混ざった場合の扱いを直す
- [x] **44.5 検証:** 定義ファイルと TS / Rust 共通の検証サンプルを置く。`pnpm run build:wasm` · `cargo test` · `tsc` · unit

**参照:** §41 · §42 · §43 · `shared/lib/features/snapshot/` · `shared/lib/features/extension-storage/keys.ts` · `shared/crates/bmxt-core/src/cmd/snapshot.rs` · `shared/crates/bmxt-core/src/snapshot_spec.rs` · `shared/crates/bmxt-core/src/snapshot_watch_merge.rs` · `shared/crates/bmxt-ui-settings/src/bridge.rs` · `hosts/cli/src/bridge_search.rs` · `docs/spec/bmxt-snapshot.md` · `shared/manifest/bmxt-snapshot.json` · `shared/manifest/snapshot-fixtures/conformance.json`

---

### 45. snapshot 取得ルール（要素選択 UI · URL 範囲 · ルールファイル）（2026-12-28）

**前提:** §43（watch の全文取得と統合）· §44（BMXT-SNAPSHOT/1）。既定の取得は `document.body.innerText` 全体で、画面に出ていない別チャットのログが混ざるサイトがある。

**目標:** 利用者がページ上で取得したい要素を直接選び、URL 範囲付きのルールファイルとして保存できるようにする。`--rule` を明示したときだけ、そのルールの範囲を取得する。

**決定済み（2026-12-28、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 位置づけ | 利用者による明示的な特例処理。§44 の「表示中テキストだけを取る取得方式」は検討中のまま残す |
| `-watch` への適用 | `--rule <id>` を付けたときだけ使う |
| `-save` への適用 | `--rule <id>` を付けたときだけ使う |
| 指定できる要素 | 取得する要素を複数と、除く要素 |
| 要素が見つからないとき | 取得を見送り、見つからないことを知らせる。全文取得へは切り替えない |
| 選択 UI の既定の URL 範囲 | `exact` |
| 監視中のルール編集 · 削除 | そのルールを使っている監視を止める |
| 進め方 | まず本節に計画を書く |

**コマンド**

| コマンド | 動作 |
|----------|------|
| `snapshot -rule-pick [<tabId>]` | 対象タブで要素選択 UI を開く |
| `snapshot -rule-set [--id <id>] --scope <範囲> --url <https-url> --include <セレクタ>… [--exclude <セレクタ>…]` | ルールを作成する。`--id` があれば更新する |
| `snapshot -rule-list` | ルールの id、範囲、URL を一覧する |
| `snapshot -rule-delete --id <id>` | ルールを削除する |
| `snapshot -watch [<tabId>] --rule <id>` | ルールの範囲で監視する |
| `snapshot -save [<tabId>] --rule <id>` | ルールの範囲を保存する |

- セレクタは空白や `>` を含むため、引用符で囲んで渡す。選択 UI が組み立てる行も同じ形にする
- `--rule` のルールが無い、または対象タブの URL がルールの範囲外なら、エラーにして何も保存しない
- `--rule` の候補には、対象 URL に一致するルールを範囲の狭い順に出す

**URL 範囲**

正規表現は使わない。

| `scope` | 一致する対象 |
|---------|--------------|
| `exact` | 正規化した URL が完全に同じ |
| `path` | 同じ origin で、パスがその区切り以下（`/app` は `/app/1` に一致し `/apple` には一致しない） |
| `host` | 同じ origin |
| `domain` | そのホスト名とサブドメイン（`https` のみ） |

**ルールファイル**

`snapshots/rules/<id>.json` に 1 ルール 1 ファイルで置く。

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

- `id` は `<host>-<乱数 8 桁>`。更新しても変えない
- 互換性の区分は永続。知らない `version` のルールは使わず、上書きもしない
- 内部ストア `bmxt_snapshot_rules_v1` を正本にし、snapshot と同じ保存先へミラーする。`setting -reload` で読み戻す
- CLI bridge の許可パスに `snapshots/rules/<safe>.json` を足す。検索の対象にはしない
- 上限の案: ルール 100 件、`include` · `exclude` 各 8 個、セレクタ 1 個 512 バイト、ファイル 8,192 バイト。`shared/manifest/bmxt-snapshot.json` に載せる
- 外部のルール一覧を自動で取り込む機能は持たない

**要素選択 UI**

- マウスを重ねた要素を枠で強調し、ホイールか矢印キーで親 · 子へ移る。クリックで取得する要素に加える
- 除く要素の指定に切り替えられる。取得されるテキストをプレビューする
- URL 範囲は現在の URL から 4 候補を出し、既定は `exact`
- 保存すると `snapshot -rule-set …` の行を組み立てて実行する。Esc で取り消す
- 選択 UI はコマンド行を組み立てるだけとし、保存処理を持たない。ページ上の強調とキー操作は GUI 上の事情として UI 側に置く
- セレクタは `id` · `role` · `data-testid` · `aria-label` · 意味のあるタグを優先し、自動生成らしいクラス名を避ける。`dom` の `0.1.2` 形式のパスは保存しない
- 対象は最上位の文書だけ。iframe と Shadow DOM の中は初版では対象外

**取得**

- `include` の各セレクタに一致した要素を文書順に並べ、その `innerText` をつなぐ。入れ子で重なる要素は外側だけを使う
- `exclude` に一致した要素の中身は除く。ページの DOM は書き換えない
- `include` のどれも一致しないときは取得しない。`-save` はエラーを返す。`-watch` は開始時ならエラー、監視中ならその回を見送り、`-watch-list` と title マークで知らせる
- 取得結果は既存の cache と統合処理へ流す

**watch との関係**

- 取得方式 `rule` を追加する。統合ファイルは `watch-v1-rule-<host>-<urlhash>.md`。規格の版は上げない
- 統合ファイル、cache、`-save` のファイルに任意項目 `rule` を足し、ルールの id を書く
- 監視登録にルールの id を持たせる
- ルールを更新 · 削除したら、そのルールで監視中の URL を `-unwatch` と同じ扱いで止め、止めた URL を出力する。統合ファイルは残す
- 再開時は、同じルール id かつ同じ内容で作られた統合ファイルだけを引き継ぐ。内容が違う場合は上書きせずエラーにする。判定のため、ルール内容のハッシュを任意項目 `ruleHash` に残す

**分担**

| 層 | 担当 |
|----|------|
| Rust コア | コマンドの解釈、ルールの検証、URL 範囲の一致判定、候補の並び順 |
| 拡張機能 | 要素選択 UI、セレクタの生成、テキスト抽出、保存とミラー |
| CLI | ルールファイルの bridge 保存。ページ操作を伴うコマンドは接続中のブラウザへ転送する（§46） |

**工程（チェックリスト）**

- [x] **45.0 方針確定:** 適用方法、範囲、見つからないときの扱いを決める
- [x] **45.1 コマンドと Rust コア:** `-rule-pick` · `-rule-set` · `-rule-list` · `-rule-delete` と `--rule` を追加し、ルールの検証と URL 範囲の判定を Rust に置く。`pnpm run codegen`
- [x] **45.2 保存:** `bmxt_snapshot_rules_v1`、ミラー、reload、CLI bridge の許可パス、規格定義への追加
- [x] **45.3 取得:** `-save` と `-watch` の `--rule`、`capture: rule`、見つからないときの通知、ルール変更時の監視停止
- [x] **45.4 選択 UI:** ページ上の強調、親 · 子の移動、複数選択と除外、プレビュー、URL 範囲の選択
- [x] **45.5 文書 · テスト:** BMXT-SNAPSHOT/1 と `docs/commands/snapshot.md` の EN + JA、i18n、共通の検証サンプル、unit · `cargo test` · `tsc`

**参照:** §43 · §44 · `docs/spec/bmxt-snapshot.md` · `shared/manifest/bmxt-snapshot.json` · `shared/crates/bmxt-core/src/cmd/snapshot.rs` · `shared/lib/features/snapshot/` · `shared/lib/features/bmxt-window/shell/useSnapshotSaveShell.ts` · `shared/crates/bmxt-ui-settings/src/bridge.rs`

### 46. snapshot の遠隔操作（CLI · MCP から同じコマンド行で実行）（2026-12-28）

**前提:** §43 · §44 · §45。CLI と MCP からは snapshot の監視 · 本文確認 · ルール作成ができなかった。

**目標:** 拡張のプロンプトで使う snapshot コマンドを、CLI · `bmxt exec` · MCP `bmxt_run` からも同じ行で実行できるようにする。

**決定済み（2026-12-28、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 範囲 | snapshot の遠隔操作を CLI と MCP に足す。CLI 自身の設定と Family 接続の操作は MCP / door から引き続き拒否する |
| 読み取り | 本文 · セレクタ候補 · プレビューは search と同じく接続中のピアに許す（`read`） |
| MCP での提供 | 専用ツールは増やさず、拡張と同じコマンド行を `bmxt_run` で実行する |
| `-rule-pick` | 対話 UI のためローカル専用のまま |

**コマンド**

- 追加: `snapshot -read --path <path>` · `snapshot -rule-candidates [<tabId>]` · `snapshot -rule-preview [<tabId>] --include <selector> [--exclude <selector>]`
- `-rule-pick` · `--open-url` · `--open-file` 以外に `--device <id>` を付けられる。CLI は接続中のブラウザが 1 台なら省略できる
- 変更は HostEffect `snapshot_ops`（write · peer）、読み取りは `snapshot_query`（read）。旧 `snapshot_watch` · `snapshot_rule` は統合した
- CLI の `--device` 無し `snapshot -save` は UiAction `snapshot_save` から `snapshot_ops` へ写して転送する

**分担**

| 層 | 担当 |
|----|------|
| Rust コア | コマンドの解釈、受信した wire op の再検証とローカル effect への変換（`snapshot_remote.rs`） |
| ワイヤ | `snapshot_query`（read、分割応答）· `snapshot_ops`（mutate）。feature `snapshot_remote` |
| 拡張機能 | ローカル実行、候補セレクタの収集、転送と受信 |
| CLI | 転送先の決定、応答の出力。ピア由来の失敗本文も stdout に出し、MCP の囲みに入れる |

**工程（チェックリスト）**

- [x] **46.1 コマンドと Rust コア:** 新サブコマンドと `--device`、受信 op の再検証
- [x] **46.2 ワイヤ:** `snapshot_query` · `snapshot_ops`、gate の失敗応答、`rule_delete` の破壊指定
- [x] **46.3 拡張機能:** ローカル実行の共通化、候補収集、送受信
- [x] **46.4 CLI · MCP:** 転送、hub rpc、MCP の説明
- [x] **46.5 文書 · テスト:** EN + JA の文書、i18n、unit · `cargo test`

**参照:** §45 · `shared/crates/bmxt-core/src/snapshot_remote.rs` · `hosts/cli/src/snapshot_remote.rs` · `shared/lib/features/snapshot/snapshot-remote-client.ts` · `shared/lib/features/sync/bus/apply-remote-snapshot.ts`

### 47. MCP からの snapshot 収集の改善（スクロール · 走査 · DOM パス）（2026-12-28）

**前提:** §43 · §45 · §46。Firefox の Gemini 会話を MCP から watchMode で集める作業で、次の問題が見つかった。

- スクロール専用のコマンドが無い。`dom -list --scroll-scan` は `window` を下へ動かすだけで、会話欄のような内側のスクロール領域は動かない
- `nav -move` は要素を中央へ寄せるだけで、要素のパスが要る。古い会話が上に追加されるとパスがずれ、途中を飛ばす
- 遠隔の `dom -list` はパスを出力しない。4,000 行で打ち切っても出力に表示しない
- `-rule-candidates` に同じ本文を指す長いセレクタが大量に並ぶ
- 停止中の旧方式の監視が残っていると、`-watch` の前に `-unwatch` が要る
- DOM · capture の拒否案内が `<この端末の ID>` のままになっている

**目標:** MCP から、遅延読み込みや仮想化のあるページのログを、取りこぼしを抑えて集められるようにする。

**改善案（コマンド名と引数は仮称）**

| # | 改善 | 内容 |
|---|------|------|
| 1 | スクロールコマンド | `nav -scroll --tab <id> --up\|--down [--selector <selector>] [--step <vh>] [--device <id>]`。`--selector` があればその要素か祖先のスクロール領域、無ければ主要なスクロール領域を動かす。現在位置と端に着いたかを返す |
| 2 | watch の走査 | `snapshot -scan <tabId> --up\|--down [--max <n>] [--device <id>]`。監視中のタブで、スクロール → 静止待ち → 取り込みを繰り返す。端に着くか上限に達したら止まり、回数と停止理由を返す。既定の `-watch` は自動スクロールしないままにする |
| 3 | DOM パスの表示 | `dom -list --paths` で各行にパスを付ける。打ち切ったときは出力に明示する |
| 4 | セレクタ候補の整理 | 同じ本文を指す候補をまとめ、短く安定したセレクタを優先する |
| 5 | 旧方式の監視の置き換え | 停止中の旧方式の監視がある URL で `-watch` したら、以前のファイルを残して新しい監視へ置き換える |
| 6 | 許可案内の ID 表示 | `security.sender.peerGrantDenied.dom` · `.capture` に送信側の実際の device ID を入れる |

**決定済み（2026-12-29、利用者の選択）**

| 項目 | 決定 |
|------|------|
| `nav -scroll` | `move_path` と同じく承認なし（`policyPassive`）。表示位置だけを動かす |
| `snapshot -scan` の歩幅 · 待ち | 既存を踏襲。歩幅は `dom --scroll-scan` と同じ既定 100vh、静止待ちは watch と同じ 400ms |
| `snapshot -scan` の上限 | 既定の回数上限は置かない。`--max <n>` を付けたときだけその回数で止める。端に着くか位置が動かなければ止まる |
| 走査の対象領域 | 監視中ルールの `--include` から自動で決める。ルールが無ければ主要なスクロール領域 |
| `dom -list --paths` | ローカルは `--paths` 指定時のみ。遠隔と MCP は既定でパスを付ける |
| 旧方式の監視 | 停止中の旧方式がある URL で `-watch` したら、以前のファイルを残して新しい監視へ自動で置き換える |

**分担**

| 層 | 担当 |
|----|------|
| Rust コア | 新コマンドの解釈と検証、走査の計画と上限 |
| ワイヤ | スクロールと走査の op、`dom_list` のパス指定。feature を足し、未対応のピアには送らない |
| 拡張機能 | スクロール領域の検出と移動、走査の実行、候補の整理 |
| CLI · MCP | 転送と結果の出力、MCP の説明 |

**工程（チェックリスト）**

- [x] **47.0 方針確定:** 未決事項を決める
- [x] **47.1 スクロールコマンド:** `nav -scroll` と内側のスクロール領域の検出
- [x] **47.2 watch の走査:** `snapshot -scan`
- [x] **47.3 DOM パス:** `dom -list --paths` と打ち切り表示
- [x] **47.4 候補の整理:** `-rule-candidates` の重複削減
- [x] **47.5 旧方式の置き換え:** 停止中の監視からの `-watch`
- [x] **47.6 許可案内:** 実際の device ID を表示
- [x] **47.7 文書 · テスト:** EN + JA の文書、i18n、unit · `cargo test` · e2e。§46 の遠隔操作の往復も door e2e で確かめる

**参照:** §43 · §45 · §46 · `shared/crates/bmxt-core/src/cmd/nav.rs` · `shared/crates/bmxt-core/src/cmd/dom.rs` · `shared/lib/features/page-dom/injected-dom-nav-path.ts` · `shared/lib/features/dom/dom-scroll-scan.ts` · `shared/lib/features/sync/bus/apply-remote-dom-list.ts` · `shared/lib/features/snapshot/snapshot-selector-candidates-in-page.ts` · `shared/lib/features/snapshot/snapshot-watch-runtime.ts` · `hosts/cli/src/security/hold_view.rs`

### 48. 接続の持ち主をプロンプト窓に固定し、watch を窓の稼働に合わせる（2026-12-29）

**前提:** 「プロンプトが開いている＝BMXt が動作する」。プロンプトが閉じていれば BMXt は OFF。

**問題:** 接続を作れるかを `RTCPeerConnection` の有無だけで判定していた。Firefox は background 頁にも `RTCPeerConnection` があるため、background で動く `snapshot -watch` などの bridge 処理が同じ device ID で CLI へ接続し、プロンプト窓の接続を置き換えていた（ピア表示のちらつき）。Chrome では同じ経路がミラー書き込みの失敗になっていた。

**方針**

| 項目 | 決定 |
|------|------|
| 接続の持ち主 | `bmxt.html` だけ。ほかの拡張ドキュメントからの接続作成は拒否する |
| background からの CLI 利用 | bridge の読み書きと `snapshot --open-file` を、常設ポート `bmxt-prompt-link` でプロンプト窓へ中継する。失敗理由はコンソールに出す |
| 同時接続 | `tryLocalhostDoor` の実行中に来た呼び出しは同じ結果を共有する |
| 再接続 · 保持ループ | ペイン単位で止めず、頁の生存中は続ける |
| 窓を閉じたときの watch | 休止する。ページの監視を止め、タイトルを戻し、閉じたあとに届いた取得は保存しない |
| 窓を開き直したときの watch | 登録を残し、自動で再開する（利用者の選択） |

これはホストの生存管理と輸送の配線なので TS に置く。コマンドの意味は変えていない。

**範囲外:** 2 つのプロンプト窓を同時に開いたときの取り合い、mesh の並行処理、CLI 側の古いイベント。

**工程（チェックリスト）**

- [x] **48.1 持ち主の限定:** `ensure-peer-document.ts` · `in-page-peer-host.ts`
- [x] **48.2 同時接続の一本化:** `single-flight.ts`
- [x] **48.3 中継:** `prompt-link/` · `cli-relay*.ts`
- [x] **48.4 watch の休止と再開:** `snapshot-watch-runtime.ts`
- [x] **48.5 文書 · テスト:** EN + JA の文書、unit、両ブラウザの e2e（`snapshot-watch-presence` · door e2e `bridge-relay`）

### 49. MCP · CLI の「1 度の認証」とプロンプトの活動ログ（2026-12-29）

**前提:** §35（受信側での保留承認）· §36（パスワード承認）· §38（BMXt-gate · 承認 picker）· §48（接続の持ち主はプロンプト窓）。

**現状**

- MCP · `bmxt exec` · door からの書き換えは、受信側では同じ CLI ピアからの要求として届き、区別できない。CLI は種別を名乗らないため、gate では `unknown` として一件ずつ保留される
- ブラウザ peer だけが期限付き許可（15 分 / 1 時間 / ブラウザ終了まで）を使える。この許可は `chrome.storage.session` にあり、プロンプト窓を閉じても残る
- `password -session 5|15` は人が承認できる時間枠であり、以降の要求を自動で通すものではない
- プロンプトのログに出るのは、その窓で実行したコマンド行と結果だけ。受信した要求と、保留 · 承認 · 拒否の経緯は出ない
- 監査ログ `sync -audit` はトークンだけを記録し、改ざん検知付きで保存する。活動ログとは役割が違う

**目標:** CLI · MCP からの書き換えについて、従来の都度承認に加えて「プロンプト窓を閉じるまで」の一括承認を選べるようにする。有効なあいだは要注視状態であることを画面で示し、処理の経緯をプロンプトのログに出し、テキストファイルへ保存できるようにする。

**§35 の見直し:** §35 は、無害な理由で得た包括許可が別の操作に流用されうるため、CLI には包括許可を出さないと決めた。本節では、既定を都度承認のまま残し、人の明示選択 · 窓メモリ限定 · 要注視表示 · 全件のログを条件にこの方針を改める。許可中は、同じ CLI ピアを通る `bmxt exec` · `curl` · `/v1/hub/rpc` の書き換えも自動で通る。

**決定済み（2026-12-29、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 認証の単位 | CLI を含め、ピアごとに認証する。あるピアへの許可はほかのピアに効かない |
| CLI · MCP | 承認時に「今回だけ」と「プロンプト窓を閉じるまで」から選ぶ。後者を選ぶと、そのピアからの以降の書き換えは自動で通る |
| ブラウザ peer | 既存の選択肢（今回だけ / 15 分 / 1 時間 / ブラウザ終了まで）を維持する |
| 要注視表示 | 「1 度の認証」が有効なあいだ、プロンプトの外枠に赤ボーダーを出す |
| 接続ピア表示 | 認証済みのピアは、名前の先頭に `*` を付ける |
| ログの範囲 | プロンプト窓のセッション活動全体（入力コマンドと結果、MCP · CLI · peer からの到着 · 保留 · 承認 · 自動パス · 実行） |
| ログの保存 | `setting` コマンドでログを別途テキストファイルへ全保存する |
| 破壊的操作 | 「1 度の認証」が有効でも、破壊的操作（wire の `destructive: true`）だけは毎回承認を求める |
| 切断 · 再接続 | ピアが切断した時点で許可を切る。再接続後は改めて承認する |
| 内部通信 | `ping` · `probe_capabilities` · 受け身の nav 操作 · `tabs_list` を含め、すべて記録する |
| 記録の上限 | 上限を設けず、すべて記録して保存する（`clear` で消した分 · 閉じたセッションの分を含む） |

**既定として置いた点**

| 項目 | 内容 |
|------|------|
| 対象の送信元 | ブラウザ以外（`unknown` を含む）。CLI は gate 上 `unknown` のため |
| `*` の対象 | 書き換えの自動パスが有効なピア全般（CLI の「1 度の認証」とブラウザの期限付き許可） |
| 赤ボーダーの対象 | CLI の「1 度の認証」が 1 件以上有効なとき。承認中の `!!!>` とは別に出す |
| `password -session` との関係 | 許可を与える時点でだけ必要。5 / 15 分の期限が切れても許可は続く |
| 終了条件 | プロンプト窓を閉じる · 再読み込み · ピアの切断 · `password -lock` · 利用者が取り消す |
| 保持場所 | 保留キューと同じ `GateState`（窓メモリ、最大 32 件）。storage にも設定の書き出しにも入れない |
| ブラウザの期限付き許可 | 破壊的操作と切断の扱いは従来のまま |
| 応答などの通信 | 応答や通知も記録対象に入れる。判定に許可を使わない通信では、ログのために storage を読みに行かない |
| 表示と記録 | 表示は従来どおり 1 セッション 5000 行まで。保存用には別の控えを上限なしで窓メモリに持つ。窓を長く開くほどメモリを使い、窓を閉じると消える |

**仕様**（実装は 2026-12-29）

- **承認の流れ:** `approve` →（承認が閉じていれば分数とパスワード）→ 確認用の符号 → `1` 今回だけ / `2` プロンプト窓を閉じるまで。許可トークンは `prompt_session`。付与は承認 picker のプロンプトからだけで、メインのプロンプト · 複合行 · door · MCP · peer からは与えられない
- **判定:** 送信元に合わないトークン（CLI への `hour1`、ブラウザへの `prompt_session`）は gate が捨てる。破壊的操作は許可中も保留し、「今回だけ」の承認に限る。`sync -remote-nav --off`、`dom` / `capture` の永続許可、非推移性、CLI 内部を変える行の拒否はそのまま
- **監査:** 付与と取り消し、自動パスを既存の監査ログにも残す
- **取り消し:** `WindowGrantBar` に「プロンプト窓を閉じるまで」の行と取り消しボタンを出す
- **ワイヤ:** 受信側の判断だけで完結し、メッセージは増やさない
- **ログ:** 受信した要求は、MCP で打った行ではなく wire の要求種別として届く。送信元 · 種別 · 判定 · 要約 · 実行結果を活動中のセッションへ追記する。ログが空のときだけ出るウェルカム表示との両立を確かめる。許可の開始と終了も記録する。パイプ途中の一覧表は従来どおり省く
- **ログに載せないもの:** パスワード · 伏せ字入力 · 確認用の符号 · ページ全文 · 招待や接続の符号。送信元由来の文字列は制御文字と改行を除いて長さを限り、素のテキストとして出す
- **保存コマンド:** `setting -log-export`（UiAction `setting_log_export`、write · local）。この窓を開いてからの全記録を `bmxt-prompt-log-YYYYMMDD-HHMMSS.txt` としてダウンロードする。内部の装飾記号は平文に戻す。権限は追加しない。door · MCP からは拒否し、CLI の REPL では拡張で実行するよう案内する

**分担**

| 層 | 担当 |
|----|------|
| Rust（`bmxt-security` · `bmxt-gate`） | 許可の可否と保持、自動パスの判定、承認対話、表示する許可一覧と赤ボーダーの有無、ログに出す gate の出来事 |
| Rust コア（`bmxt-core`） | `setting -log-export` の解釈 |
| 拡張機能 | gate の効果の実行、`*` · 赤ボーダー · 取り消しの表示、ログの整形と追記、ファイルの書き出し |
| CLI · MCP | MCP の説明文の更新（都度承認が既定で、人が選んだ場合だけ一括承認になる。拒否後の回避禁止は維持） |

**工程（チェックリスト）**

- [x] **49.0 方針確定:** 未決事項を決める
- [x] **49.1 契約:** `CONTRACT.md` と wire 仕様 §9 に反映する。§35 に本節への参照を付ける
- [x] **49.2 Rust の判定:** `grant.rs` · `policy.rs` · `gate.rs` に `prompt_session` の付与 · 判定 · 取り消し · 監査を足す（破壊的操作は保留のまま）
- [x] **49.3 承認対話:** `hold_prompt.rs` に選択肢と候補を足し、ホスト側の復号を追従させる
- [x] **49.4 寿命と取り消し:** 切断 · ロック · 取り消しで許可を消し、表示用の一覧を配る
- [x] **49.5 要注視表示:** `.bmxt-shell-root` の赤ボーダー、接続ピア名の `*`、`WindowGrantBar`、i18n EN + JA
- [x] **49.6 活動ログ:** gate の出来事と実行結果をプロンプトのログへ出し、保存用の控えを上限なしで持つ
- [x] **49.7 ログ保存:** manifest · codegen · `setting -log-export` · 平文化とダウンロード。複合行にも対応する
- [x] **49.8 検査:** `security_evaluate` · `security_gate_step` · `security_hold_prompt` のファズと `check:security-host-blind` を更新し、WASM の大きさ（上限 2048 KiB）を記録する — 1,282,298 → 1,310,628 バイト（約 1280 KiB、+28 KiB）
- [x] **49.9 文書 · テスト:** EN + JA の文書（sync · cli · setting · changelog · README）· `_context/map_command.csv` · MCP の説明文 · unit · `cargo test` · door e2e `security-hold`

**手元スモーク**（door e2e `security-hold` で `bmxt exec` を使って確認。`password -lock` による失効は Rust と unit で確認）

- [x] MCP の書き換えを「今回だけ」で承認すると、次の要求は再び保留される
- [x] 「プロンプト窓を閉じるまで」で承認すると赤ボーダーと `*` が出て、次の要求は保留されずに実行され、ログに残る
- [x] 許可中でも破壊的操作は保留される
- [x] 取り消し、CLI の再起動、または窓を開き直すと、表示が消えて再び保留になる
- [x] `clear` の後でも、それ以前のログが保存ファイルに入る
- [x] `setting -log-export` のファイルにパスワードと確認用の符号が入っていない

**参照:** §35 · §36 · §38 · §48 · `shared/crates/bmxt-security/src/grant.rs` · `shared/crates/bmxt-security/src/policy.rs` · `shared/crates/bmxt-gate/src/gate.rs` · `shared/crates/bmxt-gate/src/hold_prompt.rs` · `shared/lib/features/security/runtime.ts` · `shared/lib/features/security/ui/WindowGrantBar.tsx` · `shared/lib/features/sync/link/sync-link-status-bar.tsx` · `shared/lib/features/sync/adapters/webrtc-command-bus.ts` · `shared/lib/features/bmxt-window/terminal-sessions/use-terminal-sessions.ts` · `shared/crates/bmxt-core/src/cmd/setting.rs` · `hosts/cli/src/mcp/mod.rs`

### 50. 重要度によるプロンプトの活動ログの選別（2026-12-29）

**前提:** §38（BMXt-gate · 監査記録）· §49（プロンプトの活動ログと `setting -log-export`）。

**現状**

- gate が受けた通信と実行結果は、重要度の区別なく `[sync]` の行としてプロンプトへ流れる
- `ping` とその `ack`、`probe_capabilities`、`tabs_list`、`mesh_peers` · `mesh_signal`、`nav_control.heartbeat` などが続けて出るため、承認や拒否の行が埋もれる
- 表示用のログと保存用の控えは同じ追記処理（`appendLogLinesToActive`）で書かれ、分けて扱えない
- 実行結果は応答の種別（`nav_control_result` など）しか持たず、どの種類の要求への応答だったかを区別できない

**目標:** syslog や `journalctl -p` と同じく、各ログに重要度を付け、設定した閾値以上のものだけをプロンプトへ表示する。既定では定期的な内部通信を隠し、人の判断と異常は残す。

**方針（2026-12-29 確定）**

| 項目 | 内容 |
|------|------|
| 段階 | 重要な順に `warn` · `info` · `debug` · `trace` |
| 閾値 | 設定した段階と、それより重要な段階を表示する。`warn` なら警告だけ、`trace` ならすべてが出る |
| 既定 | `info` |
| 設定 | `setting -set log-level warn\|info\|debug\|trace\|default`。`default` は `info` に戻す。`off` は設けない |
| 保存先 | UI 設定の `logLevel`。`setting -list` · 設定 picker · 書き出し / 読み込みにも載せる。値が無い、または不正なときは `info` |
| 対象 | §49 の活動ログ（`[sync]` 行）だけ。入力したコマンド行とその結果、承認の対話は閾値に関係なく表示する |
| 選別の根拠 | Rust が付ける重要度。表示文字列へのパターン一致では判定しない |
| 保存用の控え | 重要度に関係なく全件を残す。`setting -log-export` は従来どおり窓を開いてからの全記録を書き出す |
| 切り替えの反映 | 切り替えた後に発生する行から適用する。表示済みの行は消さず、隠した過去の行をさかのぼって表示もしない |
| 行の書式 | 従来の `[sync] …` のまま。ウェルカム表示の判定は変えない |
| 既定への復帰 | 外観の `setting -reset-default` では変更しない |

**§49 との関係:** §49 の「全件のログ」は、保存用の控えに全件を残すことで満たす。自動パスを含む書き換えと許可を使った読み取りは `info` とし、既定の表示から外さない。監査ログ `sync -audit` はこの設定の影響を受けない。

**重要度の割り当て**

| 重要度 | 出来事 |
|--------|--------|
| `warn` | `resultFailed` · `rejected` · `refusedByGate` · `blocked` · `expired` · `ok=false` の `received` · `hold_notice` の `denied` / `expired` / `rejected` |
| `info` | `held` · `approved` · `denied` · `autoPassed` · 権限を使った `allowed`（DOM · 画面の取得）· `windowGranted` · `sessionStarted` · `sessionRevoked` · `sessionDisconnected` · `sessionLocked` · `hold_notice` の `held` / `approved` / `paused` |
| `debug` | `tabs_list` · `search_query` · `snapshot_query` と setup 系（`settings_apply` · `storage_bridge_*` · `snapshot_file_*`）の `allowed` · `duplicate` · これらの結果型（`*_result`）の成功した `received` |
| `trace` | `ping` · `probe_capabilities` · 受け身の nav 操作（`heartbeat` など）の `allowed` · `ack` · `probe_capabilities_result` · `tabs_changed` · `mesh_peers` · `mesh_signal` · `peer_announce` · 分割送信（`*_chunk`）の `received` |

- `allowed` の `info` は、既存の `audit_worthy` の判定と揃える
- 成功した `resultOk` は元の要求の重要度を引き継ぐ。承認を経た要求の結果は `info`。ただし `*_chunk` は `trace`
- `nav_control_result` の成功した `received` は、操作の種類が分からないため `trace`
- 未知のキーや型、対応する要求が見つからない `resultOk` は隠さず `info` とする
- door e2e の接続状態で、既定の表示に定期通信が残らないことを確かめた

**仕様**

- **コマンド:** 新しいサブコマンドは作らず、既存の `setting -set` にキーを足す。値は閉じた列挙で検証し、範囲外は拒否する。候補メニューと設定 picker に出す。picker は `setting -set log-level <値>` を組み立てるだけ
- **記録の形:** gate の `Effect::Log` に `level` を足す。`failed` による stdout / stderr の区別はそのまま
- **応答との対応:** `replied` に `replyTo` と `eof` を加え、実行に回した要求の `(送信元, id)` と重要度を `GateState` の `runningLogs` に最大 64 件まで覚えておく。最後の応答を記録したら消し、切断したピアの分も消す。記録を通らない分割送信の分は上限で古いものから捨てる
- **選別:** 閾値との比較は Rust が行う。拡張機能はその結果を受けて、表示と控えの両方へ書くか、控えだけへ書くかを実行する。送信元の表示名の記憶は選別より前に更新する
- **控えだけへの書き込み:** `use-terminal-sessions.ts` に、活動中のセッションの ID で保存用の控えだけへ追記する経路を足す。符号化は通常の追記と同じにする
- **互換:** 古い設定ファイルと書き出しはそのまま読める。ワイヤのメッセージは変えない
- **CLI:** `log-level` は値の保存と一覧表示だけに対応する。door · MCP からの変更は `setting` の既存の拒否に従う

**分担**

| 層 | 担当 |
|----|------|
| Rust（`bmxt-gate`） | 各出来事の重要度の決定、要求と応答の対応付け |
| Rust コア（`bmxt-core`） | `log-level` の解釈、設定の正規化、閾値による表示可否 |
| `bmxt-ui-settings` | CLI 側の候補 · 差分 · 読み書き |
| 拡張機能 | 表示と控えへの振り分け、設定の保持、`setting -list` と picker への表示、i18n EN + JA |

`bmxt-core` は機能設定によって `bmxt-gate` に依存しないため、段階の名前と順序が両者で一致することをテストで確かめる。

**範囲外:** カテゴリ別の絞り込み、表示文字列のパターン一致、繰り返し行の要約、実行中だけの一時的な切り替え、`setting -log-export` での絞り込み、監査ログの変更。

**工程（チェックリスト）**

- [x] **50.0 方針確定:** 段階 · 既定値 · 割り当ての表を確かめる
- [x] **50.1 重要度の付与:** `activity.rs` で各エントリに `level` を付け、`ACTIVITY_KEYS` と全ワイヤ型の割り当て漏れをテストする
- [x] **50.2 応答の対応付け:** `replied` に `replyTo` を渡し、`GateState` に上限付きの対応表を持たせる
- [x] **50.3 設定:** `log-level` キーと `logLevel` の正規化 · 候補 · 読み書き · 書き出し / 読み込み（`setting_set.rs` · `settings_import.rs` · `bmxt-ui-settings` · 拡張の setting 系）
- [x] **50.4 選別と振り分け:** 閾値判定を Rust から呼べるようにし、`activity-log.ts` · `use-activity-log.ts` · `use-terminal-sessions.ts` で表示と控えを分ける
- [x] **50.5 一覧 · picker:** `setting -list`、設定 picker の行と `build-setting-command-line.ts`、help と設定名の i18n EN + JA
- [x] **50.6 検査:** `security_gate_step` と設定入力のファズ、`check:security-host-blind` を更新する
- [x] **50.7 文書 · テスト:** EN + JA の文書（setting · sync · cli · changelog）· unit · `cargo test` · door e2e `security-hold` · picker e2e `picker-adapters`

**手元スモーク**（door e2e `security-hold` と picker e2e `picker-adapters`、unit で確認）

- [x] 既定のまま放置しても、`ping` · `ack` · `mesh_*` などの内部通信がプロンプトに流れない
- [x] 保留 · 承認 · 拒否 · 自動パス · セッションの開始と終了 · 失敗は既定で表示される
- [x] `setting -set log-level trace` にすると内部通信が表示され、`default` に戻すと再び隠れる
- [x] `setting -set log-level warn` でも、入力したコマンドとその結果は表示される
- [x] 既定で表示されなかった `trace` の行が `setting -log-export` のファイルには入っている
- [x] 窓を開き直しても設定が保たれ、古い設定ファイルの読み込みでは `info` になる

**参照:** §12 · §38 · §49 · `shared/crates/bmxt-gate/src/activity.rs` · `shared/crates/bmxt-gate/src/gate.rs` · `shared/crates/bmxt-security/src/audit.rs` · `shared/crates/bmxt-core/src/setting_set.rs` · `shared/crates/bmxt-core/src/settings_import.rs` · `shared/crates/bmxt-ui-settings/src/set_args.rs` · `shared/lib/features/security/gate/gate.ts` · `shared/lib/features/security/activity/activity-log.ts` · `shared/lib/features/bmxt-window/terminal-sessions/use-activity-log.ts` · `shared/lib/features/bmxt-window/terminal-sessions/use-terminal-sessions.ts` · `shared/lib/features/prompt-log/log-archive.ts`

---

### 51. 大容量ファイルの分割転送と snapshot の容量拡大（2026-12-29）

**前提:** §34（BMXT-WIRE）· §41（CLI bridge）· §43（watch）· §44（BMXT-SNAPSHOT/1）· §46（snapshot の遠隔操作）· §48（接続の持ち主はプロンプト窓）。

**現状**

- `storage_bridge_put` · `storage_bridge_get_chunk` · `snapshot_file_stage` · `settings_apply` は `SETTINGS_APPLY_CHUNK_BYTES`（120,000 バイト）ずつ送る
- CLI の `webrtc` 0.13.0 は SDP に `a=max-message-size` を書かないため、ブラウザ側の送信上限は 65,536 バイトになる。CLI 側も送信は 65,536 バイト、受信バッファは 65,535 バイトまで
- 元のファイルが約 49,000 バイトを超えると `RTCDataChannel.send()` が例外を投げ、`WebrtcPeerSession.sendCommand` がそれを隠して `false` を返す。画面には `storage bridge send failed` とだけ出る
- `storage_bridge_list_result` は分割されず、最大 520 件を 1 通で返す
- CLI は送り手ごとに組み立て中のファイルを 1 つだけ持つ。watch の自動保存と手動の保存が重なると `out_of_order` になる。切断しても組み立て中のデータは残る
- `snapshot -save` はビジー表示を使わず、実行中も次のコマンドを入力できる
- Ctrl+C はビジー表示を止めて結果を捨てるだけで、裏の転送は続く
- background からプロンプト窓への中継は、ファイル全体を 1 通で運び、120 秒で打ち切る
- snapshot の上限は `-save` 本文 600,000、watch 統合本文 2,000,000、1 回の取得 1,500,000 バイト。`-save` の取得は検索用の `MAX_PAGE_TEXT_BYTES`（1,500,000）を使い、1.2 秒で終わらないと先頭 240,000 バイトだけを読み直す
- 内部の snapshot、watch の登録、watch の cache は、それぞれ `chrome.storage.local` の 1 つのキーに全件を持ち、1 件の更新で全体を書き直す。watch の登録は `bodyText` と `lastFullText` を重ねて持つ
- 1 件を読む `loadSnapshotDocument` も全件を読み込む。検索は bridge 上の全ファイルを取り寄せてから重複を除く。bridge へ書く前には、版を確かめるためだけに既存ファイル全体を取り寄せる

**目標:** LLM の会話ログのような大きなページを 1 ファイル 50 MB 程度まで保存し、CLI bridge とやり取りできるようにする。利用者が実行した転送は進捗を表示し、終わるまで次のコマンドを受け付けない。途中で中断したら、送信中のファイルを破棄する。

**方針（2026-12-29 確定、利用者の選択）**

| 項目 | 決定 |
|------|------|
| 自動 · 遠隔の転送 | `snapshot -watch` の自動保存や、CLI · MCP から実行された保存は入力をロックしない。裏で順番待ちにして送る |
| 複数ファイルの中断 | 送信中の 1 件だけを破棄する。完了済みのファイルは残し、`index.json` もその時点まで更新しておく |
| 内部の正本 | bridge への送信を中断しても、拡張機能内の snapshot は残す |
| 容量 | 1 ファイル 50 MB 程度に上げ、内部保存をファイル単位に変える |
| 互換 | 新しい feature 名で判定し、対応していない古い CLI には更新を促すエラーを出す |
| 進め方 | 先に本節へ仕様を書く |

**転送の仕様**

| 項目 | 内容 |
|------|------|
| 対象 | CLI bridge の書き込みと読み出し、`snapshot --open-file` の配置、bridge のファイル一覧 |
| feature | `file_transfer`。CLI がこれを広告しない場合、bridge と `--open-file` の転送は行わず、CLI の更新を促す |
| チャンク | base64url で 48,000 文字（元データ 36,000 バイト）。4 の倍数にし、JSON のヘッダを含めて 1 通を 60,000 バイト以下に収める |
| チャンク数 | 最大 1,500。50 MB のファイルは約 1,400 チャンク |
| 開始 | `transferId`、送り先、全体のバイト数、SHA-256、チャンク数を先に伝える。受信側は送り先ごとの上限をこの時点で確かめる |
| 流れ | 順番どおりに送る。受信側は受け取った位置を返し、送信側は未確認のチャンクを最大 8 個までにする。送信バッファが高水位なら待つ |
| 確定 | 全チャンクがそろい、バイト数と SHA-256 が一致したら、一時ファイルに書いてから置き換える。一致しなければ破棄して失敗を返す |
| 読み出し | CLI からブラウザへも同じチャンク長と照合で返す。送信バッファを見ながら流す |
| 一覧 | ファイル一覧も分割して返す |
| 上書きの確認 | 既存ファイル全体を取り寄せず、CLI が frontmatter から規格の版を判定し、知らない版なら上書きを拒否する |
| `index.json` | snapshot の転送に index の 1 件分を添え、CLI がファイルの確定に続けて `index.json` を更新する。途中で止まって index に無いファイルが残った場合は、次の一覧か読み出しのときに frontmatter から補う |
| 待ち時間 | 転送全体ではなく、チャンクが進まない時間で打ち切る（60 秒） |
| 失敗の理由 | `sendCommand` の失敗を、未接続 · 送信バッファ超過 · サイズ超過 · その他に分けて返す。`snapshot -save` の失敗表示にも理由を添える |

**中断と破棄**

| きっかけ | 動作 |
|----------|------|
| プロンプトを閉じる | 接続が切れる。CLI はそのピアの組み立て中のデータをすべて捨てる |
| Ctrl+C | 送信側は次のチャンクを送らず、中止メッセージを CLI へ送る。CLI はその `transferId` のデータを捨てる。同じ操作の残りのファイルも送らない |
| 接続断 · 時間切れ · 検証失敗 | 受信側が組み立て中のデータを捨てる。自動で再開はしない |
| 保険 | 最後のチャンクから 60 秒進まない組み立ては CLI が捨てる |

- 破棄の単位は 1 ファイル。確定済みのファイルと、上書き前の古いファイルはそのまま残る
- 最後のチャンクが CLI に届いた後の中止は間に合わない。その場合は確定済みとして扱う
- 読み出しの中断では、ブラウザ側が受け取り途中のデータを捨て、CLI に送信の停止を伝える
- 中断したことはプロンプトに 1 行で知らせる

**順番待ち**

- プロンプト窓に転送の待ち行列を 1 つ置き、同時に流す転送は 1 本にする
- 利用者が実行した転送（前面）を、裏の転送より先に流す。実行中の裏の転送は、そのファイルが終わるまで待つ
- 裏の転送で同じ送り先が待っている場合は、新しい内容に置き換える
- 前面の転送かどうかは、コマンドの実行元から明示的に渡す。background から中継するときは、実行元の識別子を中継メッセージに載せる

**進捗表示と入力ロック**

- 前面の転送は既存の `command-busy` に進捗を流す。表示はファイル名、送信済み / 全体、複数ファイルなら何件目か
- 対象は `snapshot -save`（タブ picker からの複数保存を含む）、`snapshot -watch` の開始、`snapshot -scan`、`snapshot --open-file`、`setting -storage bridge`、`setting -snapshot-storage bridge`、`setting -reload`、設定変更に伴う bridge への書き込み
- `snapshot -save` にもビジー表示を付け、ページの取得から転送の完了まで入力をロックする
- 進捗はプロンプト窓の送信処理から、その実行元のビジー表示へ直接渡す
- 裏の転送は表示しない。失敗は従来どおりコンソールか結果の行に残す
- 文言は EN + JA

**background との中継**

- 大きなファイルの本体は中継メッセージに載せない。内部ストアの参照を渡し、プロンプト窓が直接読み書きする
- 参照で渡せないもの（設定の画像など）は分割して運ぶ
- 中継の待ち時間も、進捗が止まった時間で判定する
- Ctrl+C による中止を background 側の実行にも伝え、残りのファイルの転送を始めない

**snapshot の容量**

| 上限 | 現在 | 変更後 |
|------|------|--------|
| `SNAPSHOT_BODY_MAX_BYTES` | 600,000 | 50,000,000 |
| `SNAPSHOT_WATCH_BODY_MAX_BYTES` | 2,000,000 | 50,000,000 |
| `SNAPSHOT_WATCH_CAPTURE_MAX_BYTES` | 1,500,000 | 50,000,000 |
| `SNAPSHOT_FILE_MAX_BYTES` | 2,100,000 | 50,100,000 |
| `SNAPSHOT_CACHE_FILE_MAX_BYTES` | 1,600,000 | 50,100,000 |
| `SNAPSHOT_WATCH_CACHE_MAX_TOTAL_BYTES` | 50,000,000 | 100,000,000 |

- 上限の変更だけなので、`snapshotSpec` とファイル名の版は上げない。保存済みのファイルはそのまま読める
- 上限を超えたときの扱い（`-save` は切り詰め、watch は停止）は変えない
- 外部フォルダと Vault も同じ上限に従う

**ページの取得**

- `-save` は検索用の上限と切り離し、snapshot 用の取得経路を使う。検索の `MAX_PAGE_TEXT_BYTES` と `ABSOLUTE_MAX_PAGE_EXTRACT_BYTES` は変えない
- 時間切れのときに短い先頭だけを黙って保存しない。失敗として知らせる
- Chrome の拡張メッセージは 1 通 64 MiB までなので、取得した本文はページ側に一時保持し、分割して受け取る
- watch の取得メッセージで `text` と `facts.fullText` に同じ本文を重ねているのを 1 つにする

**内部保存**

- snapshot の本体と watch の cache は IndexedDB にファイル単位で保存する。一覧用のメタデータと本体を分け、件数や名前の確認では本体を読まない
- watch の登録からは `bodyText` と `lastFullText` を外し、統合ファイルと最新の cache を参照する
- 旧キー `bmxt_snapshots_v1` と `bmxt_snapshot_watch_v1` の内容は、初回に IndexedDB へ移す。移し終えたことを確かめてから旧キーを片付ける。途中で止まっても再実行できる
- 旧 cache `bmxt_snapshot_watch_cache_v1` は一時データなので破棄する
- 知らない版のストアを上書きしない規則は引き継ぐ
- 1 件の読み込みは、そのファイルだけを読む

**検索 · 表示 · 遠隔読み出し**

- 検索は 1 ファイルずつ読んで手放す。bridge 上のファイルは、内部に無いものだけを対象にする
- 空のパターンでの検索は、全行ではなく先頭の数行だけを返す。1 ファイルあたりの一致行にも上限を置く
- `snapshot -read` は表示する量に上限（2,000,000 バイト）を置き、超えた分は省略したことと `--open-file` での閲覧を案内する
- 遠隔の `snapshot -read` は `SNAPSHOT_QUERY_MAX_BYTES` を据え置き、省略したことを明示する。今のように黙って切り詰めない
- 移行と `setting -reload` は全件をメモリに載せず、1 件ずつ処理する

**watch の統合**

- 統合処理は WASM に JSON で全入力を渡している。50 MB 規模での時間とメモリを測り、実用にならなければ入力する cache の量を絞るか、処理を見直す
- 統合の約束（§44）は変えない
- 計測: 改修前は 5,000 行のスクロール 1 回に WASM で 23 秒 · 1.2 GB かかった。結果を変えずに二乗の処理を取り除き、改修後は 200,000 行（約 17 MB）をネイティブで 6.1 秒。1 回の統合に渡す cache は新しいものから 20,000,000 バイトまで（`SNAPSHOT_WATCH_MERGE_CACHE_MAX_BYTES`）に絞った
- `lastFingerprint` は本文そのものだったので、SHA-256 に置き換えた

**関連する修正**

- `settings_apply` も送信側のチャンクを小さくする。受信側の上限はそのままなので、古い相手とも通じる
- ほかのワイヤ型で 1 通が 65,536 バイトを超えうるものを洗い出す

**洗い出しの結果（今回は直していない）**

| 型 | 超えうる条件 |
|----|--------------|
| `tabs_list_result` | 最大 400 行を 1 通で返す。favicon を落とす判定も 180,000 バイト |
| `tab_capture_result` · `tab_capture_chunk` | 180,000 バイト以下なら 1 通で送る。seq 0 の `inventory` が大きいとチャンクも超える |
| `search_query_result` · `dom_list_result` | 送信予算が尽きたときの代替応答が 180,000 バイトまで |
| CLI の `search_query_result` · `search_query_chunk` | バイト数ではなく件数（50 件以下は 1 通、以降 25 件ずつ）で分けている |
| `open_tabs` · `open_tabs_result` · `bookmarks_import` · `bookmarks_ops`（`folder_add`） | 配列の件数と長さに上限が無い |
| `settings_apply` | 56,000 バイト × 100 チャンクで、送れる設定文書は約 5.6 MB まで。背景画像 2 枚が大きいと `settings document too large` になる。以前の 120,000 バイトのチャンクは CLI から送れなかった |
| `nav_control` · `nav_control_result` | 24,000 バイトの本文に制御文字が多く、JSON エスケープで膨らむ場合に限って超えうる |

**分担**

| 層 | 担当 |
|----|------|
| `bmxt-sync-wire` · manifest | 転送メッセージ、feature、チャンク長と上限 |
| Rust コア（`bmxt-core`） | 転送の状態遷移（開始 · 受信 · 確定 · 中止）、前面と裏の区別、表示上限の判定 |
| `bmxt-gate` | 新しいメッセージの許可と活動ログの重要度（チャンクは `trace`） |
| CLI | 組み立て、照合、確定、index の更新、切断時の破棄 |
| 拡張機能 | DataChannel の送受信、待ち行列、進捗表示、中止の伝達、IndexedDB、i18n EN + JA |

**範囲外:** 中断した転送の再開、圧縮、差分転送、ブラウザ同士のファイル転送、内部保存の合計容量の上限、`webrtc` クレートの差し替え。

**工程（チェックリスト）**

- [x] **51.0 方針確定:** 自動転送、複数ファイルの中断、内部の正本、容量、互換を決める
- [x] **51.1 ワイヤ:** `file_transfer` と転送メッセージ、チャンク長、feature 判定
- [x] **51.2 転送の状態遷移:** Rust コアの状態機械と WASM からの呼び出し
- [x] **51.3 CLI:** 組み立て · 照合 · 確定 · index 更新 · 中止と切断時の破棄 · 分割した読み出しと一覧
- [x] **51.4 拡張の送信:** 待ち行列、流れの制御、失敗理由、中継の見直し
- [x] **51.5 進捗と中止:** ビジー表示への接続、`snapshot -save` のロック、Ctrl+C での中止
- [x] **51.6 内部保存:** IndexedDB への移行と 1 件ずつの読み書き
- [x] **51.7 容量と取得:** 上限の引き上げ、snapshot 用の取得経路、watch の統合の計測
- [x] **51.8 検索 · 表示:** 1 件ずつの検索、表示と遠隔読み出しの上限
- [x] **51.9 文書 · テスト:** `bmxt-wire` · `bmxt-snapshot` · snapshot · setting · cli · changelog の EN + JA、unit、`cargo test`、door e2e `bridge-relay` で 64 KiB 超の往復と中断
  - 単体で `pnpm run test:e2e:bridge-relay` を実行するときは `BMXT_E2E_BMXT_BIN` に作業ツリーのビルドを指定する（未指定だと PATH 上の `bmxt` を使う）。
  - Firefox の中断ケースで一度だけ「BMXt-CLI is not connected」になった。以後 5 回は再現せず原因は未特定。再発時はエラーに `daemon.log` の末尾が出る。

**手元スモーク**

- [ ] 約 150 KB のページを `snapshot -save` すると bridge に保存される
- [ ] 数十 MB のページを保存すると進捗が表示され、終わるまで次のコマンドを入力できない
- [ ] 転送中に Ctrl+C を押すと、送信中のファイルは bridge に残らず、内部の snapshot は残る
- [ ] 転送中にプロンプトを閉じると、送信中のファイルは bridge に残らない
- [ ] 移行の途中で中断すると、完了済みのファイルは `index.json` に載っている
- [ ] watch の自動保存中もプロンプトに入力でき、手動の保存と重なっても失敗しない
- [ ] 古い CLI につなぐと更新を促す表示が出る
- [ ] 更新前に保存した snapshot がそのまま読める

**参照:** §34 · §41 · §43 · §44 · §46 · §48 · `shared/manifest/bmxt-sync-wire.json` · `shared/manifest/bmxt-snapshot.json` · `shared/lib/features/setting/storage-bridge-client.ts` · `shared/lib/features/setting/snapshot-file-open-client.ts` · `shared/lib/features/setting/cli-relay.ts` · `shared/lib/features/prompt-link/` · `shared/lib/features/sync/peer/webrtc-session.ts` · `shared/lib/features/bmxt-window/shell/command-busy/` · `shared/lib/features/bmxt-window/shell/useSnapshotSaveShell.ts` · `shared/lib/features/snapshot/` · `shared/lib/features/search/sources/snapshot-adapter.ts` · `hosts/cli/src/storage_bridge.rs` · `hosts/cli/src/snapshot_file_open.rs` · `shared/crates/bmxt-ui-settings/src/bridge.rs` · `shared/crates/bmxt-core/src/snapshot_watch_merge.rs`

### 52. カバレッジ起点のテスト拡張（2026-12-30）

**前提:** §39（テスト追加フェーズ）· `pnpm run coverage`（TypeScript は Node 標準、Rust は cargo-llvm-cov。ローカル専用）。

**現状（2026-12-30 の再計測）**

| 対象 | 結果 |
|------|------|
| TypeScript（unit / property） | 行 40.6%（44,855 / 110,485）。959 ファイル中 321 ファイルは一度も読み込まれていない。読み込んだファイルだけなら行は前回より上がった |
| Chrome e2e 合算 | 行 58.3%（64,398 / 110,485）。未読み込み 185 ファイル。`dispatch` 73.5%、`background` 27.7%。`.tsx` 68 と Firefox、https 上の content script は測っていない |
| Rust | 行 65.1%、関数 70.6%。分岐は stable では測れない。`hosts/cli` 33.9%。`bus.rs` 0.6%、`setup_wizard/mod.rs` · `picker/url.rs` は 0% |
| コマンド面 | `pnpm run check:command-surface` は 29 コマンド、56 効果で通る。スモークは安全な help / usage 行を追加した。`run_line` が出さない 6 効果は unit テストで確かめる |

**目標:** 全体の割合を上げることではなく、各コマンド、効果、入力境界、失敗経路を少なくとも 1 つの機械的テストで確かめる。画面とブラウザ API は e2e、純粋な判断は unit · property · Rust テストで確かめる。

**方針**

- カバレッジの割合ではなく、危険度の高い未検証部分から埋める
- 新しい依存は追加しない。Chrome API の偽物は既存の unit テストのやり方に合わせる
- 効果処理のテストは、Rust の計画どおりにブラウザ API を呼び、失敗を決められた文言で返すことを確かめる。意味の正本は Rust のテストに置く
- 破壊的操作と door を使う操作は、既存の family-mesh · security-hold などの e2e に任せる
- 合格ライン（`--min-lines`）は、e2e を含む計測が安定してから決める
- ミューテーションテストは依存の追加になるため、このフェーズでは実施せず、結果を見てから判断する

**工程（チェックリスト）**

- [x] **52.1 計測範囲と対応表:** `pnpm run coverage -- e2e` を追加し、Chrome の e2e 中に拡張ページの V8 カバレッジを取り、unit の結果と合算する。Firefox と `.tsx` は次段の検討として文書に書く。`scripts/check-command-surface.mjs` を追加し、マニフェストのコマンド、サブコマンド、効果が Rust テスト、unit、property、e2e、`scripts/fixtures/dispatch/effects.json` のいずれかで参照されていなければ失敗させる
- [x] **52.2 CLI:** 端末や door なしで確かめられる判断（入力の検証、拒否、エラー変換、保存形式の往復）を単体テストにする。次に、一時 `HOME` とローカルの偽の peer / door を使う統合テストを足す。既存の door e2e と重なる画面操作は繰り返さない。端末入力は既存の `hosts/cli/tests/pty_password.rs` の範囲に留め、Windows の疑似端末は対象外
  - 単体テストは追加済み（hub HTTP の解析、保存チャンク、Family なしの接続拒否、空の tab 一覧、DOM path、snapshot path、URL picker の空一覧と接続先なし）
  - 偽の door は `127.0.0.1:0` に bind し、本番の `:17653` は変えない（`post_hub_rpc_at` · `post_exec_at`）。storage bridge と snapshot file は一時ディレクトリと、空ハブに記録した偽の peer browser で put / get / list / stage と拒否経路を確かめる。生きた WebRTC peer は family-mesh e2e に任せる
- [x] **52.3 dispatch の効果処理:** `tests/unit/helpers/` に `tabs` · `windows` · `bookmarks` · `history` · `scripting` の偽物を置く。各効果について、不正な ID、存在しない対象、API の失敗、正常系を確かめる。遠隔の `device_id` は既存の sync テストの偽物を使う。`effects.json` の golden を、56 種類の効果が少なくとも 1 回現れるまで増やす
  - golden は `run_line` が出す効果をすべて含む。`search_bookmark` · `search_history` · `search_page` · `search_snapshot` · `bookmark_list` · `tabs_list` は `run_line` が出さないので、unit テストで成功と失敗を確かめる
- [x] **52.4 コマンド面:** `bmxt-core` で、各正本名とサブコマンドについて、受理される最小の行と usage になる不正な行を確かめる。e2e のスモークは、破壊的操作や door を必要としない行だけを増やす。スモークで見るのは、ログが出る、usage になる、候補が開く、という外形に留める
- [ ] **52.5 既存テストが厚い部分:** `bmxt-security` · `bmxt-vault` · `bmxt-gate` · `bmxt-sync` は、未実行のエラー経路だけを unit テストで足す。ローカルの `pnpm run fuzz -- all --time 300` を実行し、見つかった入力を回帰テストへ残す
  - エラー経路の unit テストは追加済み（vault の失敗コードと表示、grant の拒否、hold JSON の不正入力、gate JSON の fail-closed、招待 · 握手ファイル、sync decide の型違いと上限）。長い fuzz と、見つかった入力の回帰テストへの昇格は手元で行う
- [x] **52.6 文書:** `tests/README.md` と `docs/development.md` · `docs/ja/development.md` に、対応表の検査、e2e のカバレッジ、各段階の実行方法を書く

**進め方:** 52.1 を先に実装し、その計測結果を見て 52.2 以降の優先順位を決める。各段階のあと `pnpm run coverage` を再実行し、危険度の高い箇所の未実行が減ったかを見る。各段階の完了時に `pnpm test`、`cargo test`、既存の e2e が従来どおり通ることを確かめる。

**完了の目安**

- マニフェストのコマンド、サブコマンド、効果がすべて何らかのテストから参照される
- CLI の door、hub、保存、転送の失敗経路に単体テストがある
- 各 dispatch 効果に、成功と失敗の unit テストがある
- `pnpm test`、`cargo test`、既存の e2e が従来どおり通る

**参照:** `scripts/coverage.mjs` · `scripts/coverage/report.mjs` · `shared/manifest/bmxt-codegen.json` · `scripts/fixtures/dispatch/effects.json` · `tests/e2e/command-matrix.ts` · `tests/unit/features/tabs/move-tabs-contiguous.test.ts` · `tests/unit/features/security/fake-chrome-storage.ts` · `hosts/cli/src/` · `shared/lib/features/dispatch/handlers/effects/` · `hosts/cli/tests/pty_password.rs` · `tests/README.md`

---

## Archive（ポインタのみ）

| 旧節 | 要約 |
|------|------|
| §1–7 | side-picker 再構成 → `lib/features/side-picker/` |
| §8–9 | `ListResult` / `-list` レジストリ（`--picker` は廃止済み） |
| §10 | BMXt POSIX Profile（README 公開・conformance テスト） |
| §11 | 旧プレフィックス `picker`/`browse <list>` 時代。**`| browse` に置換**（本 Active 1） |
| §12 | nav インクリメンタル — 実装済・スモークは Active 3 |
| §13–14 | WASM prompt / complete SoT |
| §15 | float ホスト — 廃止（Phase 3 ドキュメント整理済み） |
| §16 | `tab -back` 等 → **§18 で独立 first に置換済み** |
| §17 | Host IR bmxt-host/2（当時 Phases A–E・完了） |
| §18–19 | `back`/`forward`/`reload`/`close` + `tab:` チップ — 実装済・スモークは Active 3 |

**語彙索引:** `shared/lib/features/command-line/inter-command/` · `shared/manifest/templates/` · README アーキテクチャ節 · `hosts/README.md`。
