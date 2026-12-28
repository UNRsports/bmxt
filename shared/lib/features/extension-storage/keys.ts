/**
 * chrome.storage.local で BMXt が共有するキーと上限。
 * Service Worker（background）と BMXt タブ UI の両方から参照する。
 */

/** 旧単一ログキー（`TERMINAL_SESSIONS_KEY` へ移行後は未使用）。 */
export const SESSION_LOG_KEY = "bmxt_log"

/** 複数ターミナル: ログ + セッション順 + アクティブ ID（v4）。 */
export const TERMINAL_SESSIONS_KEY = "bmxt_terminal_sessions_v1"

/** 移行のみ: 旧 v2 と併用していたフォーカス ID。 */
export const ACTIVE_TERMINAL_SESSION_KEY = "bmxt_active_terminal_session"

/** 移行のみ: 旧 split ツリー + フォーカス中リーフ ID。 */
export const SPLIT_LAYOUT_KEY = "bmxt_split_layout_v1"

export const CMD_HISTORY_KEY = "bmxt_cmd_history"

/** IME token-candidate menu MRU (all tiers; newest first). */
export const TOKEN_CANDIDATE_MRU_KEY = "bmxt_token_candidate_mru_v1"

export const LAST_NORMAL_WINDOW_KEY = "bmxt_last_normal_window"

/** BMXt UI ウィンドウ ID（SW 再起動後もフォーカスできるよう background が保持）。 */
export const BMXT_WINDOW_ID_KEY = "bmxt_shell_window_id"

/** BMXt UI ポップアップ窓の最後の outer サイズ（width / height）。 */
export const BMXT_WINDOW_BOUNDS_KEY = "bmxt_shell_window_bounds"

/** タブピッカー用: Chrome ウィンドウ ID → ユーザー定義の表示名。 */
export const WINDOW_DISPLAY_NAMES_KEY = "bmxt_window_display_names_v1"

/** ユーザーが最後にリリースノートを見た拡張機能バージョン（`manifest.json` / package の version と一致）。 */
export const LAST_SEEN_EXTENSION_VERSION_KEY = "bmxt_last_seen_extension_version"

/** インストール／更新時に welcome ページを最後に自動表示した拡張機能バージョン。 */
export const LAST_SEEN_WELCOME_VERSION_KEY = "bmxt_last_seen_welcome_version"

/** Nav typing / translate editor — Chrome 内蔵 Translator（ja↔en 往復表示）。 */
export const TYPING_TRANSLATE_KEY = "bmxt_typing_translate_v1"

/** Nav incremental jump — learned identity keys per page origin. */
export const NAV_LEARNED_TARGETS_KEY = "bmxt_nav_learned_targets_v1"

/** Tab picker: collapsed window / group tree per session (`exit` full close until persisted). */
export const TAB_PICKER_FOLD_STATE_KEY = "bmxt_tab_picker_fold_v1"

/** Tab picker: page-active preview mode (`--auto` / `--manual`). */
export const TABS_PICKER_SETTINGS_KEY = "bmxt_tabs_picker_settings_v1"

/** Search list picker: page-active preview mode (`--auto` / `--manual`). */
export const SEARCH_PICKER_SETTINGS_KEY = "bmxt_search_picker_settings_v1"

/** DOM list picker: page-active jump preview mode (`--auto` / `--manual`). */
export const DOM_PICKER_SETTINGS_KEY = "bmxt_dom_picker_settings_v1"

/** @deprecated Legacy SQLite blob — removed; cleared via settings reset. */
export const SEARCH_CACHE_DB_KEY = "bmxt_search_cache_db_v1"

/** @deprecated Migrated into `SEARCH_CACHE_DB_KEY`. */
export const SEARCH_CACHE_HISTORY_KEY = "bmxt_search_cache_history_v1"

/** @deprecated Migrated into `SEARCH_CACHE_DB_KEY`. */
export const SEARCH_CACHE_BOOKMARK_KEY = "bmxt_search_cache_bookmark_v1"

/** @deprecated Migrated into `SEARCH_CACHE_DB_KEY`. */
export const SEARCH_CACHE_PAGE_KEY = "bmxt_search_cache_page_v1"

/** Global UI: display locale and terminal appearance. */
export const UI_SETTINGS_KEY = "bmxt_ui_settings_v1"

/** Snapshot of UI settings taken right before a `bmxt setup` push overwrote them (todo §33.5). */
export const UI_SETTINGS_PRE_SETUP_BACKUP_KEY = "bmxt_ui_settings_pre_setup_backup_v1"

/** UI settings storage mode (internal chrome.storage vs external directory). */
export const UI_SETTINGS_STORAGE_CONFIG_KEY = "bmxt_ui_settings_storage_v1"

/** Saved page snapshots (Markdown); mirrors UI settings storage mode. */
export const SNAPSHOTS_STORAGE_KEY = "bmxt_snapshots_v1"

/** Snapshot destination: bundled with UI settings vs separate Obsidian vault folder. */
export const SNAPSHOT_STORAGE_CONFIG_KEY = "bmxt_snapshot_storage_v1"

/** Exact-URL snapshot watch registry, capture mode, and viewport fragments. */
export const SNAPSHOT_WATCH_STORAGE_KEY = "bmxt_snapshot_watch_v1"

/** Internal-only viewport-stitch fragment Markdown. Not listed by search -list --snapshot. */
export const SNAPSHOT_WATCH_FRAGMENTS_KEY = "bmxt_snapshot_watch_fragments_v1"

/** Internal snapshot watch cache Markdown under logical path snapshots/cache/. Not searched. */
export const SNAPSHOT_WATCH_CACHE_KEY = "bmxt_snapshot_watch_cache_v1"

/** Max watched absolute URLs. */
export const MAX_SNAPSHOT_WATCH_ENTRIES = 20

/** Max UTF-8 bytes for one watched Markdown archive. */
export const MAX_SNAPSHOT_WATCH_BODY_BYTES = 2_000_000

/** Max stored viewport fragments per watched URL. */
export const MAX_SNAPSHOT_WATCH_FRAGMENTS = 48

/** Max stored full-text cache files per watched URL. */
export const MAX_SNAPSHOT_WATCH_CACHE_FILES = 48

/** Max Markdown body characters per snapshot (internal storage). */
export const MAX_SNAPSHOT_BODY_BYTES = 600_000

/** Max snapshot files kept in internal storage. */
export const MAX_INTERNAL_SNAPSHOT_FILES = 500

/** Per-leaf picker columns + pane focus (cleared on last-pane `exit` or BMXt window close). */
export const PROCESS_UI_STATE_KEY = "bmxt_process_ui_v1"

/** @deprecated Legacy SQLite blob — removed; in-memory job audit only. */
export const JOB_DB_KEY = "bmxt_job_db_v1"

/** Interactive tutorial progress (completed / skipped / step index). */
export const TUTORIAL_PROGRESS_KEY = "bmxt_tutorial_progress_v1"

/**
 * EN: When true, next BMXt prompt open should print the browser capability report.
 * JA: true のとき次のプロンプト窓オープンでブラウザ能力レポートを表示する。
 */
export const CAPABILITY_REPORT_PENDING_KEY = "bmxt_capability_report_pending_v1"

/** Family sync: per-browser device identity (`shared/lib/features/sync/`). */
export const SYNC_DEVICE_IDENTITY_KEY = "bmxt_sync_device_v1"

/**
 * @deprecated Pre-§36 plain-text Family membership (familyId + seed). Read only to detect old
 * data for the confirmed purge; never written.
 */
export const SYNC_FAMILY_MEMBERSHIP_KEY = "bmxt_sync_family_v1"

/**
 * Security (§36): password-sealed vault `{ version: 1, doc: VaultDoc, joinedAt }`.
 * chrome.storage.local; never exported with settings nor pushed by `settings_apply`.
 */
export const SECURITY_VAULT_KEY = "bmxt_security_vault_v1"

/**
 * Security (§36): unlocked keys + Family secret + approval session expiry.
 * chrome.storage.session only (trusted contexts; cleared when the browser session ends).
 */
export const SECURITY_UNLOCKED_KEY = "bmxt_security_unlocked_v1"

/**
 * Security (§36): `bmxt-inv2.` invite waiting for the password in the vault panel
 * (`sync -pair` never receives the password). chrome.storage.session only.
 */
export const SECURITY_PENDING_JOIN_KEY = "bmxt_security_pending_join_v1"

/**
 * Security (§36): grant MAC mismatch notice `{ v: 1, scopes, detectedAtMs }` shown in the prompt
 * window until dismissed. chrome.storage.session only.
 */
export const SECURITY_GRANT_ALERT_KEY = "bmxt_security_grant_alert_v1"

/** Family sync: manual/QR discovery cache. */
export const SYNC_DISCOVERY_CACHE_KEY = "bmxt_sync_discovery_v1"

/** Family sync: local roster (chrome.storage; replaces FSA roster.json). */
export const SYNC_ROSTER_STORAGE_KEY = "bmxt_sync_roster_v1"

/** Family sync: receiver policy for peer `nav_control` (`{ accept: boolean }`; default accept). */
export const SYNC_REMOTE_NAV_KEY = "bmxt_sync_remote_nav_v1"

/**
 * Security (§35): per-peer read grants `{ version: 1, peers: { [deviceId]: { dom, capture } } }`.
 * chrome.storage.local; never exported with settings nor pushed by `settings_apply`.
 */
export const SECURITY_PEER_GRANTS_KEY = "bmxt_security_peer_grants_v1"

/**
 * Security (§35): browser-sender mutate window grants `{ [deviceId]: { expiresAtMs | null } }`.
 * chrome.storage.session (cleared when the browser session ends).
 */
export const SECURITY_WINDOW_GRANTS_KEY = "bmxt_security_window_grants_v1"

/**
 * Security (§38 BMXt-gate): audit log `{ version: 1, records: AuditRecord[], mac }`.
 * chrome.storage.local; tokens only (no request content); MAC under the vault grants key.
 */
export const SECURITY_AUDIT_KEY = "bmxt_security_audit_v1"

/** Remote nav: last URL seen per (peer deviceId, tabId) for drift warnings on `nav -enter --device`. */
export const NAV_REMOTE_TAB_URLS_KEY = "bmxt_nav_remote_tab_urls_v1"

export const MAX_SESSION_LOG_LINES = 5000
export const MAX_CMD_HISTORY_LINES = 300
