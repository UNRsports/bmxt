# sync

<a id="sync-ja"></a>

### `sync`（Family ローカル同期 · 同一 PC · コマンドバス）

**0.9.0 以降。**

**目標:** ブラウザ／プロファイルごとにユニークな **device id** を付け、**Family**（共有シード／招待。平文の預かり先は作らない）に参加し、同一 PC 上のピア間で低遅延の **WebRTC DataChannel コマンドバス**を載せる。

| 段 | 範囲 | 手段 |
|----|------|------|
| **6a** | 同一 PC · Chrome ↔ Firefox | Family 招待（`sync -pair` / `-setup`）+ `chrome.storage.local` 名簿 |
| **6b** | 同一 LAN · Family | 手入力 / QR 発見。直結優先（将来） |
| **6c** | 同一 PC（プロトコルは後から拡張可） | **コピペ／ファイル握手**（`bmxt-rtc1.`）+ **WebRTC DataChannel**（host ICE のみ）。休眠時はメモリキューのみ |
| **§11（CLI localhost 待ち受け）** | 同一 PC · CLI 起動時 | **localhost HTTP 待ち受け** `http://127.0.0.1:17653/`（loopback のみ・Family 認証付き hello + offer/answer）。BMXt プロンプト起動で拡張が自動リトライ。コピペ／ファイルはフォールバックとして存続 |

**接続後の現状:** ピアへの `sync -ping`。横断 **`tab -list` / `search -list`**（および同じ search スコープ経由の **`bookmark -list` / `history -list`**）を `--device` / `--peers` で。URL 送信は **`tab -send`** / `tab -list | tab -send <deviceId>`（`--close` 可）。ブックマーク送信は **`bookmark -send <deviceId> [--open|--save|--both]`**（タブ open および／またはピア側 **`bookmarks_import`**）。ピア側ブックマーク変更は **`bookmarks_ops`**（create / create_folder / remove / move — 拡張 + CLI）。tab picker の **`:move`** で **リモート窓／タブ／グループ行** を宛先にするとコピー送信（**`move --close`** で移動相当）。同一ピア内のリモート行操作は **`tabs_ops`**（リモートのグループ作成／新窓は未対応）。**端末 CLI peer** は取得元／送信先ブラウザを独立して選べ、**`nav_control`** / **`dom_list`** / **`probe_capabilities`** で peer の **`nav`** / **`dom`** を遠隔駆動できる（**[端末 CLI peer](cli.md#terminal-cli-peer-ja)**）。DataChannel 接続中はプロンプト下に接続ピア名の vim 風ステータス行を常時表示。最終の ICE／トンネル開通中は双方が **接続中...** を出しコマンド入力をロックする。**別 PC** で DataChannel 本線を維持するなら大枠はシグナリング（Firebase 等）+ WebRTC（STUN、不通時 TURN）。**Drive / FSA 作業ディレクトリは同期本線ではない。**

<a id="sync-security"></a>

**変更は受信側ブラウザでの承認が必要（§35）:** ピアからの状態変更（タブを開く・閉じる・アクティブ化・移動、`nav -click|-type`、ブックマーク変更など。CLI セットアップの設定プッシュは除く）はすべて **保留** され、BMXt プロンプト下の承認パネルに表示される。そこで **承認** を押すまで実行されない。**拒否** または 60 秒の時間切れでは送信元に案内行が返る。Family 内の他ブラウザに対しては **期限付き許可**（15 分・1 時間・ブラウザを閉じるまで）も選べ、有効な許可は緑のバーに表示され取り消せる。CLI peer と不明な端末は一件ずつの承認のみ。承認は転送されない（ある peer が別の端末の代わりに承認することはできない）。

他ブラウザのページ読み取りは別の永続設定で、**既定は拒否**。読まれる側のブラウザでのみ入力できる:

| コマンド | 効果 |
|----------|------|
| `sync -allow <deviceId> --dom` | その端末にこのブラウザでの `dom -list` を許可 |
| `sync -allow <deviceId> --capture` | その端末にこのブラウザの `tab -shot` 取得を許可 |
| `sync -allow <deviceId> --all` | 両方 |
| `sync -deny <deviceId> [--dom\|--capture\|--all]` | 取り消し（既定 `--all`） |

`sync -members` に端末ごとの読み取り許可が表示される。拡張と CLI は同時に更新すること。§35 未対応の peer は更新案内付きで拒否される。

**Family 一覧追従（`tabs_changed`）:** Family 経由のタブ変更（`open_tabs` / `tabs_ops`、および `--close` によるローカル閉じ）が成功すると、**いま接続中の全 Family ピア**へ軽量シグナル **`tabs_changed`** を广播する（送信元自身の購読者にも通知）。ペイロードの **`first`** は **第一コマンド選別符号**（現状は常に **`tab`**。旧ピアが欠落させたら **`tab`** 扱い）。受信側は符号が一致する開中 picker だけを再取得する（tab picker は **`first: "tab"`** のみ反応）。未接続ピアには届かない（次の `--peers` / `--device` 一覧で再取得）。

**リモート nav の受け付け（`sync -remote-nav [--on|--off]`）:** Family ピアが **`nav -enter --device <id> --tab <id>`** でこのブラウザのタブを操作することを許可するかを切り替える。フラグなしで現在の状態を表示。既定は **on**。off のときは受信した `nav_control` を `remote_nav_disabled` で拒否し、このブラウザの `peer_announce` から capability **`nav_remote_accept`** を外す（変更時に即再告知）。リース・heartbeat・確定の冪等性・切断時の扱いは **[BMXT-WIRE/1](../spec/bmxt-wire.md)** を参照。

**既定はローカル。** 任意第三者への `fetch` は禁止（`check:no-fetch`。例外は allowlist された **localhost 待ち受けクライアント**のみ）。CSP **`connect-src`** は **`'self'`** に加え CLI localhost 待ち受けの固定オリジンのみ（`http://127.0.0.1:17653` · `http://localhost:17653`）。Firefox **`data_collection_permissions: none`** は維持。ページ内操作（**nav** / **`dom`** / **`search --page`**）は従来どおり **https のみ**（一般 `http://` DOM は不可。localhost 向け host は接続確立専用）。

**UX:** 初回 Family 参加は **`sync -setup`**（または `-pair`）。握手 UI は **`shared/lib/features/sync/wizard/`** の専用ウィザード（長いログダンプは本線にしない）。**COPY** で Family 招待（`bmxt1.…`）または握手（`bmxt-rtc1.…`）をクリップボードへ。相手はウィザードの貼付欄へコード本体を入れる。握手完了でウィザードは自動で閉じる。切断後は両側 **`sync -connect <peerDeviceId>`** のウィザード往復、**または** CLI localhost 待ち受け起動中に BMXt プロンプトを開き直して Family 認証付き自動再接続（**0.96.3**: ローカルハブ自動再接続・**`setting` `sync-enabled`** の ON/OFF は即時反映）。プロンプト上部の帯 UI で接続中ハブ種類を表示し、**`sync -status`** に拡張↔CLI バージョン整合行を含む。setting picker の sync は案内・表示名編集・同期有効化を扱う。

**配置:** **`shared/lib/features/sync/`**（wizard · link status · bus RPC）。Wasm **`UiAction`**（`sync_setup` … `sync_open`、**`sync_bookmark_send`**）を薄い facade 経由で適用。I/O は **スタビライザー**（discovery / peer / bus / memory queue）経由。バス RPC は `tabs_list` / `search_query` / `open_tabs` / **`bookmarks_import`** / **`bookmarks_ops`** / **`tabs_ops`** / **`tabs_changed`**（`first` + `reason`）/ **`probe_capabilities`** / **`dom_list`** / **`nav_control`** など。

**peer 宿主**は **BMXt プロンプト窓**（`bmxt.html`）のみ（offscreen / 専用 peer タブなし）。DataChannel はその窓が開いている間（および明示的再握手で差し替えるまで）維持する。ICE は **ホスト候補のみ**（ローカル経路に公開 STUN/TURN なし）。

**メッシュ:** 接続 UX は「Family 内の生きている誰か1台と握手」のまま。直結後は既存 DataChannel 上の in-band（`mesh_peers` / `mesh_signal`）で **フルメッシュを自動補完**し、どのプロンプトからも他の接続済み peer へ直接届ける（タブ操作のハブ中継はしない）。

