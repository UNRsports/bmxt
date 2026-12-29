# lifecycle

<a id="bmxt-process-lifecycle-ja"></a>

### BMXt プロセスのライフサイクル（`clear` / ウィンドウ閉じ / `exit`）

**BMXt ウィンドウを閉じる**（×）または **最後の 1 セッション**で **`exit`** すると、**BMXt UI ページ上のメモリ状態**（セッションログ、ピッカー列、タブツリー開閉）が終了します。Service Worker は必要に応じ **旧プロセス用キー**を **`chrome.storage.local`** から削除します。**プロンプトのコマンド履歴**（`bmxt_cmd_history`）は残り、次回起動後も ↑/↓ で辿れます。履歴も消すには **`reset-bmxt`** ショートカットを使います。BMXt を再度開くと **空のターミナル** で始まり、履歴だけ復元されます。

| 操作 | セッションログ（UI） | 開いているピッカー列・`paneFocus` | タブツリー開閉 | コマンド履歴 |
|------|----------------------|-----------------------------------|----------------|--------------|
| **`clear`** | 表示から消去（アクティブセッション）。`setting -log-export` 用には残る | 保持 | 保持 | 保持 |
| **BMXt ウィンドウを閉じる** | **すべて消去**（UI 破棄） | **消去** | **消去** | **保持** |
| **BMXt ウィンドウを再度開く** | 空の新規 | 消去 | 消去 | **復元** |
| **`exit`**（複数セッション） | アクティブセッション除去・別セッションへ切替 | 当該セッションのピッカー消去 | 保持 | 保持 |
| **`exit`**（最後の 1 セッション） | **すべて消去** | **消去** | **消去** | **保持** |
| **`reset-bmxt` ショートカット** | 消去（UI に通知） | 消去 | 消去 | **消去** |

**旧プロセススコープ storage キー**（**最後の 1 ペイン**の **`exit`** または BMXt ウィンドウ × — **掃除用**。実行中のログ正本**ではない**）:

| キー | 旧来の役割（掃除） |
|------|---------------------|
| `bmxt_terminal_sessions_v1` | 旧オンディスクセッションブロブ（v5） |
| `bmxt_process_ui_v1` | 旧ピッカー／`paneFocus` スナップショット |
| `bmxt_tab_picker_fold_v1` | 旧タブピッカーツリー開閉 |

**プロセス終了時も消さないもの**（ユーザー／ブラウザメタデータ）: コマンド履歴（`bmxt_cmd_history` — **`reset-bmxt`** 時のみ消去）、ウィンドウ表示名、UI 設定（`bmxt_ui_settings_v1` — 言語・外観；save 時に常に更新）、UI 設定**保存先モード**（`bmxt_ui_settings_storage_v1` — 拡張機能内／外部／CLI bridge）、snapshot・取得ルール・監視登録（IndexedDB `bmxt_snapshots`、`bmxt_snapshot_storage_v1`、`bmxt_snapshot_rules_v1`）、翻訳アシスト設定、タブ／search ピッカー設定（`page-active`）、最後の通常ウィンドウ id、welcome／バージョン追跡キー。**0.6.9** より前の旧 SQLite キャッシュキー（`bmxt_search_cache_db_v1`、`bmxt_job_db_v1`）は `chrome.storage.local` に残ることがあるが、新規書き込みはしない（拡張機能アンインストールで消去）。

**実装:** UI セッション — **`use-terminal-sessions.ts`**、**`session-state-ops.ts`**、**`session-patches.ts`**；storage 掃除 — **`state-storage.ts`** の `removeAllTerminalSessionsFromStorage`；ピッカー／ペイン — **`use-process-ui-persistence.ts`**；タブツリー開閉 — **`tab-picker-fold-state.ts`**（ウィンドウ存続中はメモリ）。

**補足:** **`tab -exit -list`**（および他の **`* -exit -list`**）は当該ピッカー列を閉じるだけで、BMXt プロセスを終了したりタブツリー開閉状態を消したりしません。

**ターミナルセッションとピッカー列:** **2 つ以上**のターミナルセッションがあるとき、BMXt ウィンドウにフォーカスがあれば **Ctrl+← / Ctrl+→** でアクティブセッションを循環します。アクティブセッション内では **Ctrl+← / Ctrl+→** で **ターミナル → tabs → search → dom → setting**（開いている列のみ）を移動します。詳細は **[ピッカー UI（横並び列）](picker-and-tabs.md#picker-ui-ja)** と **[`session`](session.md#session-ja)**。

**Family 接続と snapshot 監視**は、BMXt ウィンドウが開いている間だけ動きます。Family / CLI への接続を持つのはプロンプト頁だけで、background の処理が CLI bridge や `snapshot --open-file` を使うときはプロンプト頁に依頼します。ウィンドウを閉じると接続が切れ、[`snapshot -watch`](snapshot.md) は休止します。監視の登録は残り、開き直すと再開します。ウィンドウを閉じると CLI への[一括許可](sync.md#sync-prompt-session)も終わり、転送中のファイルは破棄されます。

<a id="terminal-session-state-ja"></a>

### ターミナルセッション状態（UI が正本）

BMXt ウィンドウが開いている間、**拡張 UI ページがターミナルセッション状態の正本**です。Service Worker は Chrome API 副作用を実行し **patch** を返すだけで、**アイドル停止後もログを保持しません**。

| データ | 正本 | 存続 |
|--------|------|------|
| ログ、`order`、`activeId`、`namesById` | **BMXt UI**（`useTerminalSessions`） | ウィンドウ存続中 |
| `setting -log-export` 用のログ記録 | **BMXt UI**（`lib/features/prompt-log/`） | ウィンドウ存続中 |
| 開いているピッカー、`paneFocus`、詳細バー、nav armed | **BMXt UI**（`useProcessUiPersistence`） | ウィンドウ存続中 |
| タブピッカー開閉／ハイライト（セッション内） | **BMXt UI**（メモリヘルパ） | ウィンドウ存続中 |
| プロンプトコマンド履歴 | **`chrome.storage.local`**（`bmxt_cmd_history`） | ウィンドウ close 後も保持 |
| UI 設定、page-active | **`chrome.storage.local`** | ウィンドウ close 後も保持 |
| snapshot、監視登録、watch の cache | **IndexedDB**（`bmxt_snapshots`） | ウィンドウ close 後も保持 |

**理由:** Manifest V3 では Service Worker はアイドルで停止しうる。**長寿命の UI ページ**にログを置くことで、SW コールドスタート後も状態が消えません。将来の **マルチウィンドウ**化でも境界が明確になります。

**`RUN_CMD` フロー**（フォールバック — 例: `close`、`help`、`session -new`）:

1. UI が **`RUN_CMD`**（`line`、`sessionId`、`sessionOrderLength`）を送信。
2. SW が **`runDispatch`** / **`applyHostEffects`** を実行。
3. SW が **`{ ok: true, patches: SessionPatch[], closeWindow? }`** を返す（`SESSION_SNAPSHOT` 推送なし）。
4. UI が **`applyRunCmdPatches`** でローカル適用（`appendLog`、`createSession`、`exitSession` 等）。

**UI ローカルコマンド**（**`RUN_CMD` より前**の **`bmxt-shell.tsx`**）— 例: **`<list-command> | picker`**、**`* -exit -list`**、**`session -list`** / **`setting -list`**（プレーン）、**`session -switch`**、**`translate -on`**、**`nav -enter`** — は React state を直接更新。**プレーン**の **`tab -list`**、**`dom -list`**、**`search -list`** は **`RUN_CMD`** と **`-list` レジストリ**経由（**[`-list` 出力レジストリ](../architecture.md#list-commands-registry-ja)** 参照）。

**メッセージ:** **`SESSION_INIT`** / **`SESSION_SNAPSHOT`** / **`SESSION_UI_*`** は**廃止**。SW → UI のセッション通知は **`SESSION_CLEAR`**（**`host`**: **`"popup"`** | **`"all"`**。ポップアップ閉鎖は popup のみ；**`reset-bmxt`** は **`"all"`**）。

**モジュール:** **`session-state-ops.ts`**、**`session-patches.ts`**、**`use-terminal-sessions.ts`**、**`session-runtime-client.ts`**、**`background-services.ts`**。

**SW アイドル:** UI 状態は変わらない。次の **`RUN_CMD`** も **既存の session id** に patch を適用する。

