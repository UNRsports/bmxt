# sync

<a id="sync-ja"></a>

### `sync`（Family ローカル同期 · 同一 PC · コマンドバス）

**0.9.0 以降。**

**目標:** ブラウザ／プロファイルごとにユニークな **device id** を付け、**Family**（共有の Family 鍵。BMXt のパスワードで暗号化して保存する — **[パスワード保護](#sync-password)** 参照。外部へは送らない）に参加し、同一 PC 上のピア間で低遅延の **WebRTC DataChannel コマンドバス**を載せる。

| 段 | 範囲 | 手段 |
|----|------|------|
| **6a** | 同一 PC · Chrome ↔ Firefox | Family 招待（`sync -pair` / `-setup`）+ `chrome.storage.local` 名簿 |
| **6b** | 同一 LAN · Family | 手入力 / QR 発見。直結優先（将来） |
| **6c** | 同一 PC（プロトコルは後から拡張可） | **コピペ／ファイル握手**（`bmxt-rtc1.`）+ **WebRTC DataChannel**（host ICE のみ）。休眠時はメモリキューのみ |
| **§11（CLI localhost 待ち受け）** | 同一 PC · CLI 起動時 | **localhost HTTP 待ち受け** `http://127.0.0.1:17653/`（loopback のみ・Family 認証付き hello + offer/answer）。BMXt プロンプト起動で拡張が自動リトライ。コピペ／ファイルはフォールバックとして存続 |

**接続後の現状:** ピアへの `sync -ping`。横断 **`tab -list` / `search -list`**（および同じ search スコープ経由の **`bookmark -list` / `history -list`**）を `--device` / `--peers` で。URL 送信は **`tab -send`** / `tab -list | tab -send <deviceId>`（`--close` 可）。ブックマーク送信は **`bookmark -send <deviceId> [--open|--save|--both]`**（タブ open および／またはピア側 **`bookmarks_import`**）。ピア側ブックマーク変更は **`bookmarks_ops`**（create / create_folder / remove / move — 拡張 + CLI）。tab picker の **`:move`** で **リモート窓／タブ／グループ行** を宛先にするとコピー送信（**`move --close`** で移動相当）。同一ピア内のリモート行操作は **`tabs_ops`**（リモートのグループ作成／新窓は未対応）。**端末 CLI peer** は取得元／送信先ブラウザを独立して選べ、**`nav_control`** / **`dom_list`** / **`probe_capabilities`** で peer の **`nav`** / **`dom`** を遠隔駆動できる（**[端末 CLI peer](cli.md#terminal-cli-peer-ja)**）。0.97.2 以降は **`snapshot … --device <id>`** でピアの snapshot コマンドを実行でき（**`snapshot_query`** / **`snapshot_ops`**）、**`nav -scroll`** でピアのページをスクロールでき、CLI が **CLI bridge** の写しを保管し（**`storage_bridge`**）、snapshot ファイルを開く（**`snapshot_file_open`**）。これらの接続を持つのはプロンプト窓だけ。DataChannel 接続中はプロンプト下に接続ピア名の vim 風ステータス行を常時表示。最終の ICE／トンネル開通中は双方が **接続中...** を出しコマンド入力をロックする。**別 PC** で DataChannel 本線を維持するなら大枠はシグナリング（Firebase 等）+ WebRTC（STUN、不通時 TURN）。**Drive / FSA 作業ディレクトリは同期本線ではない。**

<a id="sync-security"></a>

**BMXt-gate（§35 / §38）:** 他の端末からこのブラウザへ届く要求は、何かが実行される前に必ず門番 **BMXt-gate** を通る。SELinux と同じ考え方で、判定（許可 · 保留 · 拒否、および人がいま許可を与えてよいか）はすべて Rust の 1 つの規則（`bmxt-security`。状態機械 `bmxt-gate` が動かす）で行う。規則にない種別 · 不正な入力 · 門番自身の失敗は拒否する。処理側は門番を通った要求しか受け取れないため、受信経路を増やしても門番を飛ばせない。判定はすべて監査記録に残す。**判断は Rust、TypeScript は表示と実行だけ（§38.E–H）:** 保存された許可 · 名簿 · 監査記録の読み取りと MAC の確認、保留の列 · 期限 · 承認 · 返す応答はすべて Rust が決める。拡張の TypeScript は保存値を読んで Rust に渡し、Rust が返した指示（実行 · 応答 · 保存 · 表示）をそのとおり行うだけ。TypeScript が再び判断を始めると CI（`check:security-host-blind`）が失敗する。

**変更は受信側ブラウザでの承認が必要（§35）:** ピアからの状態変更（タブを開く・閉じる・アクティブ化・移動、`nav -click|-type`、ブックマーク変更、snapshot の変更など。CLI セットアップの設定プッシュは除く）はすべて **保留** され、**承認 picker**（`hold` の列と詳細バー）に並ぶ。列はプロンプトの横に開くが、フォーカスは移らない。承認はキーボードだけで、列の中で行う。ほかの picker と同じように移動し（プロンプト末尾で → で詳細バー、もう一度 → で列）、↑↓ で要求を選び、列の専用プロンプトで `approve` と打ち、その要求に表示された **確認用の符号** を入力する（Enter を押しただけでは承認されない。届いた直後の要求も承認できない）。承認には承認中であることが要る。閉じていれば `approve` がその列の中で開く（分数 5 か 15 を打ち、Enter で 5。続けて伏せ字の欄にパスワードを入れる。表示も履歴にも残らない）。そのまま確認用の符号へ進むので、メインのプロンプトへ戻る必要はない。列のプロンプトはメインと同じように編集でき（←→ · Home/End · IME）、各段で使える語を候補メニューに出し、選択中の語の短い説明を添える。Tab で行を埋めて巡回し、Enter は行にある内容だけを送る。確認用の符号とパスワードは候補に出さず、列で打った内容は履歴に残らない。`deny` は承認中でなくても拒否できる。列で要求に答えている間、その要求の 60 秒の時計は止まる（合計で最大 5 分延長）。対象は `hold_notice` の `paused` で待ち時間を延ばす送信元（現行の CLI とブラウザ）で、対話が終わるか中止すると、止めた時点の残り時間で再開する。承認するまで何も実行されない。**拒否**（`deny`）または時間切れでは送信元に案内行が返る。`approve` はメインのプロンプト · 複合行 · door · MCP · peer のコマンドではない。Family 内の他ブラウザに対しては **期限付き許可**（15 分・1 時間・ブラウザを閉じるまで）も選べ、有効な許可は緑のバーに表示され取り消せる。CLI peer と不明な端末については[下記](#sync-prompt-session)を参照。相手をブラウザとして扱うかは、**パスワードから導いた鍵で封印した** Family 名簿で決まる（§38.F）。鍵がロック中に書かれた名簿や、後から書き換えられた名簿では、すべての peer が「不明」（CLI peer と同じ扱い）になる。鍵がオープンの間に次のペアリングか自動メッシュの更新で名簿が封印し直されると元に戻る。名簿の更新は Rust が結合する（§38.K）。封印し直すときに端末のブラウザ種別を引き継ぐのは前の名簿を検証できた場合だけで、検証できない名簿にあった端末は次に接続するまで「不明」のまま。各ブラウザは接続のたびに、自分の種類と表示名を相手に告げる（`peer_announce`）。CLI は種類を告げないので「不明」のまま。`sync -setname <名前>` でこのブラウザに分かりやすい名前を付けると、接続中の相手にすぐ伝わり、承認 picker や `sync -members` にその名前が出る。承認は転送されない（ある peer が別の端末の代わりに承認することはできない）。

<a id="sync-prompt-session"></a>

**CLI · MCP への一括許可（§49）:** CLI peer（`bmxt exec` と MCP を含む）と不明な端末からの変更は、既定では一件ずつ承認する。確認用の符号のあとで、`1`（今回だけ実行）か `2`（**このプロンプト窓を閉じるまで**、その端末からの変更を確認なしで許可）を選ぶ。

- `2` を選ぶと、その CLI peer を通って届く変更は、MCP · `bmxt exec` · `curl` · hub RPC のどれから来たものでも **すべて** 確認なしで実行される。CLI を動かしているものを信頼できるあいだだけ使う。
- 対象はその 1 台だけ。閉じる · 削除する操作（wire §9.1 の破壊的操作）は許可中も保留し、一件ずつ承認する。ページの読み取り（`sync -allow`）と `sync -remote-nav --off` には影響しない。
- 有効なあいだはプロンプト窓を **赤い枠** で囲む。接続ピアの帯で名前の前に `*` が付いた端末からの変更は確認なしで実行される（この許可と期限付き許可の両方）。有効な許可は緑のバーに並び、そこで取り消せる。
- 承認中（`password -session`）である必要があるのは許可を与えるときだけで、5 分または 15 分が過ぎても許可は続く。プロンプト窓を閉じる · 再読み込みする · 端末が切断する · 鍵をロックする（`password -lock`）· 取り消す、のいずれかで終わる。再接続した端末には改めて承認が要る。
- 許可は窓のメモリにだけあり、保存も書き出しもしない。与えられるのは承認 picker からだけで、コマンド · door · MCP · peer からは与えられない。

**プロンプトのログに出る活動（§49）:** `[sync] ` で始まる行に、ほかの端末からこの窓へ届いた通信を記録する。要求ごとに送信元 · 種別 · 短い要約 · 判定（許可 · 自動承認 · 保留 · 承認 · 拒否 · 期限切れ）· 結果を出し、応答や `ping` などの定常通信と、許可の開始 · 終了も出す。表示するのは内部の要求種別で、送信側で打たれたコマンド行ではない。パスワード · 確認用の符号 · ページへ入力する文字 · ページやファイルの本文は載せない。要約には URL や題名が入ることがある。ログは [`setting -log-export`](setting.md) で保存できる。

**表示する量（§50）:** `[sync]` の各行には重要度があり、プロンプトには [`setting -set log-level`](setting.md) で決めた段階以上だけを出す。既定の `info` では承認 · 書き換え · 許可を使ったページ読み取り · 失敗を表示し、`ping` · `tabs_list` · メッシュの通信などの定常的な行は隠す。すべて見るには `trace`、問題だけを見るには `warn` にする。隠した行も `setting -log-export` では保存され、`sync -audit` は影響を受けない。

他ブラウザのページ読み取りは別の永続設定で、**既定は拒否**。読まれる側のブラウザでのみ入力できる:

| コマンド | 効果 |
|----------|------|
| `sync -allow <deviceId> --dom` | その端末にこのブラウザでの `dom -list` を許可 |
| `sync -allow <deviceId> --capture` | その端末にこのブラウザの `tab -shot` 取得を許可 |
| `sync -allow <deviceId> --all` | 両方 |
| `sync -deny <deviceId> [--dom\|--capture\|--all]` | 取り消し（既定 `--all`） |

`sync -members` に端末ごとの読み取り許可が表示される。読み取りが拒否されたときは、許可すべき端末 ID が案内に出る。snapshot の読み取り（`snapshot_query`）は、この許可なしで search と同じく接続中の Family メンバーに応答する。拡張と CLI は同時に更新すること。§35 未対応の peer は更新案内付きで拒否される。

<a id="sync-audit-ja"></a>

**監査記録（`sync -audit`、§38）:** BMXt-gate は判定ごとに 1 件を記録する。時刻 · 送り主の端末 · 要求の種別 · 判定（許可 · 保留 · 拒否 · 承認 · 却下 · 期限切れ · 受付不可 · 許可付与 · 許可取消 · 承認なしで阻止 · 改ざん検知）· 承認（`!!!>`）中だったか（`!!!` で表示）· 理由の記号。CLI への一括許可は `grant:prompt_session`、それで通した要求は `prompt_session`、終了は `prompt_session:revoked` か `prompt_session:disconnected` として残す。応答 · 通常の読み取り · 受け身の操作（heartbeat など）は記録しない。記録に残るのはこれらの記号だけで、URL · 入力した文字列 · ページの中身は残さない。保存形式は表示言語によらず同じで、表示するときに判定の名前だけを訳す。`sync -audit` は新しい順に 50 件を表示する（記録は最大 500 件 · 30 日まで保持）。記録にはパスワードから導いた鍵で MAC を付ける。鍵がロック中は読み書きできない。書き換えられた記録は破棄し、「改ざん検知」の記録から始め直す。ブラウザの BMXt ウィンドウで実行すること（CLI は監査記録を持たない）。

<a id="sync-password"></a>

**パスワード保護（§36）:** Family 鍵と招待は、人だけが知る **BMXt のパスワード** で暗号化する（Argon2id → AES-256-GCM。10 文字以上、制御文字なし）。**全端末（各ブラウザと CLI）で同じパスワード** を使う。招待はこのパスワードで暗号化され、参加する側で入力を求められる。拡張では **`password`** コマンドでパスワードを扱う（todo §37）。パスワードを引数では受け取らず、その質問の間だけプロンプト行が専用の **パスワード欄**（`type=password`、人のキー操作のみ）に替わる。そこに入力した内容は表示 · ログ · 履歴 · 補完のどれにも残らない。CLI は端末で尋ねる（`/dev/tty`、エコーなし）。プロンプト行・CLI の引数・環境変数・door・MCP では受け付けない。パスワードをエージェントに伝えないこと。

<a id="password"></a>

**用語:** **鍵** は **ロック中** か **オープン**（ログインしている状態に相当。オープンの間は Family 同期が動く）。**承認** はパスワードで短時間開く状態で、その間だけ他の端末やエージェントからこのブラウザへの変更を通し、新しい許可を与えられる。自分のコマンドが強くなるわけではない。承認中はプロンプトの記号が `>` から `!!!>` に変わり、ログの控え行にも入力したときの記号が残る（言語によらず同じ形）。

| コマンド | 動作 |
|----------|------|
| `password -status` | 鍵（ロック中 / オープン）、Family、承認の残り時間、招待の参加待ち |
| `password -set` | 未設定のときにパスワードを設定する（2 回入力） |
| `password -unlock` / `password -lock` | 鍵をオープン / ロック（ロックすると承認も終わり、接続を切る） |
| `password -change` | パスワードを変更する（現在のパスワード → 新しいパスワードを 2 回）。既存の許可も保護し直す |
| `password -session 5` / `password -session 15` | 承認を 5 分または 15 分開く。プロンプトが `!!!>` になる（BMXt の窓を閉じると終わる） |
| `password -join` | `sync -pair <コード>` で預けた招待に、招待した側のパスワードで参加する |
| `password -purge-legacy` | 更新後に旧来の平文データを破棄する（確認に `discard` と入力） |
| `password -reset` | パスワードを忘れたとき: 金庫 · Family · 名簿 · 許可 · 参加待ちを破棄し（確認に `reset` と入力）、新しいパスワードを設定する |

どの対話も Esc（文字の質問では `q` / `cancel` も可）で終わる。複合行（`&&` / `||` / `;`）で使えるのは `password -status` と `password -lock` だけ。CLI では `password` を実行せず案内を表示する。

これらの対話の手順と金庫の操作はすべて Rust（`bmxt-vault`、§38.K）が判断する。拡張は質問を表示し、Rust が返した内容を保存するだけ。入力したパスワードはその 1 手の間だけ渡し、対話の状態には残さない。同じブラウザのコンテキストでは金庫の操作を 1 つずつ実行し、断られた操作（パスワード違い · 旧データ · 新しい世代のデータ · セッション保存領域なし）は何も保存しない。`password -change` は、鍵がオープンだったときだけ承認を引き継ぐ。旧データや新しい世代のデータが残っている間は `password -unlock` と同じく断る。

| 状態 | 動作 |
|------|------|
| 未設定 / 鍵 ロック中 | Family 同期は止まる。帯と `sync -status` に実行するコマンド（`password -set` / `password -unlock`）を表示。ブラウザを再起動すると鍵は再びロック中になる（オープン中の鍵は `chrome.storage.session` にだけ置く） |
| 鍵 オープン | 同期が動く。`password -lock` で即座に切断 |
| 承認（5 / 15 分、プロンプト `!!!>`） | `password -session 5` または `password -session 15` で開く。保留中の要求の **承認**・期限付き許可・`sync -allow` は承認中だけ。**拒否** と `sync -deny` はいつでも可。承認はこの BMXt の窓に属し、時間切れ · BMXt の窓を閉じる · `password -lock` のいずれかで終わり、プロンプトは `>` に戻る（鍵はオープンのまま） |

- 招待は **`bmxt-inv2.…`**。`sync -pair <コード>` は招待を預けるだけで、参加は `password -join` で招待した側のパスワードを入力して行う（パスワード未設定のブラウザは、同じパスワードがそのまま設定される）。`sync -setup` ではこの手順を対話の中で行う。旧 `bmxt1.…` は案内付きで拒否。新しい BMXt のコードには更新を案内する。
- 読み取り許可（`sync -allow`）と期限付き許可には、パスワードから導いた鍵で MAC を付ける。ロック中は許可なしとして扱う。保存された許可が書き換えられていた場合も許可なしとして扱い、警告の帯を出す。必要なら `sync -allow` で付け直す。パスワードを変更すると既存の許可の MAC も付け直す。
- **CLI:** `bmxt`・`bmxt setup`・`bmxt daemon -start`・`sync -pair` は端末でパスワードを尋ねる。`bmxt daemon -start` は解錠済みの鍵をパイプで一度だけバックグラウンドの daemon に渡す。**ログイン時の自動起動では解錠しない:** 自動起動した daemon はロックのまま案内を出して終了する。ログイン後に端末で `bmxt daemon -start` を実行すること。`bmxt exec` と `bmxt mcp` はパスワードを尋ねず、人が解錠済みの常駐プロセスを使う。端末が無い場合、パスワードが必要なコマンドは拒否する。

**以前の版からの更新（破壊的変更）:** 旧来の平文の Family 鍵は **移行せず破棄** する（既に読まれた可能性を否定できないため）。初回起動時に拡張はプロンプト上の帯で `password -purge-legacy` の実行を案内し（破棄するものと残すものを一覧表示）、CLI は端末で確認を求める。確認するまで何も消さず、同期もしない。破棄対象 — 拡張: Family への参加情報・名簿・発見キャッシュ・読み取り許可・期限付き許可。CLI: `config.json` の `familyId` / `seedB64`・招待 / オファー / 応答のチケットファイル・`door-token`（作り直す）。残るもの: 端末 ID・表示名・UI 設定・CLI の履歴。必要なら先にバックアップ: `setting -export`（拡張）と `~/.config/bmxt/bmxt-cli-ui-settings/settings.json` のコピー（CLI）。どちらも鍵を含まない。その後パスワードを設定し、1 台で新しい Family を作り、他の全端末は新しい `bmxt-inv2.` 招待（または `bmxt setup`）で参加し直す。拡張と CLI は同時に更新すること。

<a id="sync-password-forgotten"></a>

**パスワードを忘れた場合:** 復旧できない（保存データからパスワードを確かめる手段を持たないため）。全端末で Family を作り直す:

1. **拡張:** `password -reset` を実行し、確認に `reset` と入力する。金庫 · Family への参加情報 · 名簿 · 読み取り許可 · 期限付き許可 · 発見キャッシュ · 参加待ちを消し（端末 ID · 表示名 · UI 設定 · 履歴は残る）、続けて新しいパスワードを尋ねる。
2. **CLI:** daemon / REPL を止め、`~/.config/bmxt/config.json` から `"vault"` の項目を削除する（`deviceId` と `displayName` は残す）。端末で `bmxt` を実行して新しいパスワードを設定する。
3. 1 台で新しい Family を作り、他の端末は新しい招待（または `bmxt setup`）で参加する。

**Family 一覧追従（`tabs_changed`）:** Family 経由のタブ変更（`open_tabs` / `tabs_ops`、および `--close` によるローカル閉じ）が成功すると、**いま接続中の全 Family ピア**へ軽量シグナル **`tabs_changed`** を广播する（送信元自身の購読者にも通知）。ペイロードの **`first`** は **第一コマンド選別符号**（現状は常に **`tab`**。旧ピアが欠落させたら **`tab`** 扱い）。受信側は符号が一致する開中 picker だけを再取得する（tab picker は **`first: "tab"`** のみ反応）。未接続ピアには届かない（次の `--peers` / `--device` 一覧で再取得）。

**リモート nav の受け付け（`sync -remote-nav [--on|--off]`）:** Family ピアが **`nav -enter --device <id> --tab <id>`** でこのブラウザのタブを操作することを許可するかを切り替える。フラグなしで現在の状態を表示。既定は **on**。off のときは受信した `nav_control` を `remote_nav_disabled` で拒否し、このブラウザの `peer_announce` から capability **`nav_remote_accept`** を外す（変更時に即再告知）。リース・heartbeat・確定の冪等性・切断時の扱いは **[BMXT-WIRE/2](../spec/bmxt-wire.md)** を参照。

**既定はローカル。** 任意第三者への `fetch` は禁止（`check:no-fetch`。例外は allowlist された **localhost 待ち受けクライアント**のみ）。CSP **`connect-src`** は **`'self'`** に加え CLI localhost 待ち受けの固定オリジンのみ（`http://127.0.0.1:17653` · `http://localhost:17653`）。Firefox **`data_collection_permissions: none`** は維持。ページ内操作（**nav** / **`dom`** / **`search --page`**）は従来どおり **https のみ**（一般 `http://` DOM は不可。localhost 向け host は接続確立専用）。

**UX:** 初回 Family 参加は **`sync -setup`**（または `-pair`）。**プロンプトの対話**（todo §37、`shared/lib/features/sync/dialogue/`）で進む: 番号で選ぶ（Family の作成 / 参加 / このまま、続いて offer / answer の役割）→ コードの受け渡し。自分が作ったコードは `c` でクリップボードへコピー、`s` でチケットファイルに保存。相手のコードは本体（`bmxt-inv2.…` / `bmxt-rtc1.…`）をプロンプト行に貼り付けて Enter、または `o` で相手のチケットファイルを開く。コードの全文はログに残さない（接頭辞と文字数のみ）。金庫がロック中または未設定なら、対話の中で先にパスワード欄で尋ねる。招待で参加するときは招待した側のパスワードを尋ねる。`b` で戻る、Esc または `q` で中止。握手が完了すると対話は自動で終わる。手順 · 回答や貼り付けたコード · チケットファイルの解釈 · 文言はすべて Rust（`bmxt-sync`、§38.K）が判断する。拡張は質問を表示し、Rust が求めること（招待 · offer · answer の作成、コピー、ファイルの保存 · 選択、パスワード欄）を実行するだけ。切断後は両側 **`sync -connect <peerDeviceId>`** で同じ対話、**または** CLI localhost 待ち受け起動中に BMXt プロンプトを開き直して Family 認証付き自動再接続（**0.96.3**: ローカルハブ自動再接続・**`setting` `sync-enabled`** の ON/OFF は即時反映）。プロンプト上部の帯 UI で接続中ハブ種類を表示し、**`sync -status`** に拡張↔CLI バージョン整合行を含む。setting picker の sync は案内・表示名編集・同期有効化を扱う。

**配置:** **`shared/lib/features/sync/`**（setup / connect の対話 · link status · bus RPC）。Wasm **`UiAction`**（`sync_setup` … `sync_open`、**`sync_bookmark_send`**）を薄い facade 経由で適用。I/O は **スタビライザー**（discovery / peer / bus / memory queue）経由。バス RPC は `tabs_list` / `search_query` / `open_tabs` / **`bookmarks_import`** / **`bookmarks_ops`** / **`tabs_ops`** / **`tabs_changed`**（`first` + `reason`）/ **`probe_capabilities`** / **`dom_list`** / **`nav_control`** など。

**peer 宿主**は **BMXt プロンプト窓**（`bmxt.html`）のみ（offscreen / 専用 peer タブなし）。DataChannel はその窓が開いている間（および明示的再握手で差し替えるまで）維持する。ICE は **ホスト候補のみ**（ローカル経路に公開 STUN/TURN なし）。

**メッシュ:** 接続 UX は「Family 内の生きている誰か1台と握手」のまま。直結後は既存 DataChannel 上の in-band（`mesh_peers` / `mesh_signal`）で **フルメッシュを自動補完**し、どのプロンプトからも他の接続済み peer へ直接届ける（タブ操作のハブ中継はしない）。誰が誰へ offer を出すか、どの peer を接続中とみなすか、失敗した offer の再試行回数、中継された `mesh_signal` を転送 · 受理 · 破棄のどれにするかは Rust（`bmxt-sync`、§38.K）が判断し、拡張と CLI で同じ規則を使う。`sync -connect` の相手として認めるか、届いた握手コードを受け入れるか、localhost 待ち受けへ接続してよいかも同じ。拡張は Rust が求める WebRTC の呼び出しを実行するだけで、TypeScript が再び判断を始めると CI（`check:sync-host-blind`）が失敗する。

