//! EN: Closed SyncBusCommand wire types (extension `types.ts` SoT).
//! JA: 閉じた SyncBusCommand ワイヤ型（拡張 `types.ts` が正本）。

mod compat;

pub use compat::{
    evaluate_compat, local_compat_advert, normalize_peer_features, CompatAdvert, CompatVerdict,
};

use serde::{Deserialize, Serialize};
use thiserror::Error;

/** EN: Soft cap aligned with SEARCH_WIRE_SOFT_CAP_BYTES. */
pub const WIRE_SOFT_CAP_BYTES: usize = 180_000;
pub const SYNC_REMOTE_QUERY_TIMEOUT_MS: u64 = 20_000;
pub const INBOUND_MESSAGE_MAX_CHARS: usize = 200_000;
pub const DATA_CHANNEL_LABEL: &str = "bmxt-sync";
/** EN: `settings_apply` chunk payload cap (chars, ASCII JSON/base64) — below the soft cap. */
pub const SETTINGS_APPLY_CHUNK_CHARS: usize = 120_000;
/** EN: Max chunks per settings transfer (≈ 12 MB document incl. images). */
pub const SETTINGS_APPLY_MAX_CHUNKS: u32 = 100;

/**
 * EN: Integer wire protocol for CLI↔extension compat (§29). Bump only on breaking bus semantics.
 * JA: CLI↔拡張互換用ワイヤ版（§29）。バス意味の破壊時のみ上げる。
 */
pub const BMXT_WIRE_PROTOCOL: u32 = 1;

/**
 * EN: Closed feature vocabulary advertised by this build (keep in sync with TS `BMXT_COMPAT_FEATURES`).
 * JA: 本ビルドが広告する閉じた機能語彙（TS `BMXT_COMPAT_FEATURES` と同期）。
 */
pub const BMXT_COMPAT_FEATURES: &[&str] = &[
    "tabs_list",
    "tabs_ops",
    "open_tabs",
    "search_query",
    "bookmarks_ops",
    "bookmarks_import",
    "dom_list",
    "nav_control",
    "probe_capabilities",
    "mesh_peers",
    "peer_announce",
    "tab_capture",
    "envelope_v2",
    "setup_session",
    "settings_apply",
];

#[derive(Debug, Error)]
pub enum WireError {
    #[error("json error: {0}")]
    Json(#[from] serde_json::Error),
    #[error("message too large")]
    TooLarge,
    #[error("invalid bus command")]
    Invalid,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum SyncBusCommand {
    #[serde(rename = "ping")]
    Ping {
        id: String,
        from: String,
        at: i64,
    },
    #[serde(rename = "ack")]
    Ack {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        at: i64,
    },
    #[serde(rename = "open_tabs")]
    OpenTabs {
        id: String,
        from: String,
        urls: Vec<String>,
        #[serde(rename = "groupTitle")]
        group_title: Option<String>,
        #[serde(rename = "groupColor", default, skip_serializing_if = "Option::is_none")]
        group_color: Option<String>,
        #[serde(rename = "windowId")]
        window_id: Option<i64>,
    },
    #[serde(rename = "open_tabs_result")]
    OpenTabsResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        #[serde(rename = "openedUrls")]
        opened_urls: Vec<String>,
    },
    #[serde(rename = "tabs_list")]
    TabsList {
        id: String,
        from: String,
        #[serde(rename = "showUrl")]
        show_url: bool,
    },
    #[serde(rename = "tabs_list_result")]
    TabsListResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        rows: Vec<SyncRemoteTabRow>,
    },
    #[serde(rename = "search_query")]
    SearchQuery {
        id: String,
        from: String,
        #[serde(rename = "dispatchLine")]
        dispatch_line: String,
    },
    #[serde(rename = "search_query_result")]
    SearchQueryResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        hits: Vec<SyncRemoteSearchHit>,
    },
    #[serde(rename = "search_query_chunk")]
    SearchQueryChunk {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        seq: u32,
        eof: bool,
        hits: Vec<SyncRemoteSearchHit>,
    },
    #[serde(rename = "tabs_ops")]
    TabsOps {
        id: String,
        from: String,
        op: SyncTabsOp,
    },
    #[serde(rename = "tabs_ops_result")]
    TabsOpsResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
    },
    #[serde(rename = "tabs_changed")]
    TabsChanged {
        id: String,
        from: String,
        at: i64,
        reason: TabsChangedReason,
        #[serde(default = "default_first_tab")]
        first: String,
    },
    #[serde(rename = "bookmarks_import")]
    BookmarksImport {
        id: String,
        from: String,
        #[serde(rename = "parentId")]
        parent_id: Option<String>,
        items: Vec<BookmarkImportItem>,
    },
    #[serde(rename = "bookmarks_import_result")]
    BookmarksImportResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        created: u32,
    },
    #[serde(rename = "bookmarks_ops")]
    BookmarksOps {
        id: String,
        from: String,
        op: SyncBookmarksOp,
    },
    #[serde(rename = "bookmarks_ops_result")]
    BookmarksOpsResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
    },
    /**
     * EN: `bmxt setup` settings push (todo §33). One chunk of a JSON transfer document; the peer
     *     applies on the last chunk only while `setupSessionId` is its active setup session.
     * JA: `bmxt setup` の設定 push（todo §33）。JSON 転送文書の 1 チャンク。受信側は最終チャンクで、
     *     `setupSessionId` が有効なセットアップセッションの場合のみ適用する。
     */
    #[serde(rename = "settings_apply")]
    SettingsApply {
        id: String,
        from: String,
        #[serde(rename = "setupSessionId")]
        setup_session_id: String,
        #[serde(rename = "transferId")]
        transfer_id: String,
        seq: u32,
        total: u32,
        data: String,
    },
    #[serde(rename = "settings_apply_result")]
    SettingsApplyResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        #[serde(default)]
        applied: bool,
    },
    /** EN: Ask peer to run browser capability probe (aboutbmxt -system). */
    #[serde(rename = "probe_capabilities")]
    ProbeCapabilities {
        id: String,
        from: String,
        /** EN: Locale hint (`en` / `ja`); peer may ignore. */
        locale: String,
    },
    #[serde(rename = "probe_capabilities_result")]
    ProbeCapabilitiesResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        lines: Vec<String>,
    },
    /** EN: Capture DOM lines for a peer tab (CLI oneshot / wizard). */
    #[serde(rename = "dom_list")]
    DomList {
        id: String,
        from: String,
        #[serde(rename = "tabId")]
        tab_id: i64,
        /** EN: `document` | `viewport` */
        scope: String,
        /** EN: `--html` | `--react` */
        flavor: String,
        #[serde(rename = "showTag")]
        show_tag: bool,
        pattern: String,
        /** EN: Lazy-load observe: scroll + re-capture until fingerprint stable. */
        #[serde(default, rename = "scrollScan")]
        scroll_scan: bool,
        #[serde(default, rename = "scrollStepVh")]
        scroll_step_vh: Option<u32>,
        #[serde(default, rename = "scrollMax")]
        scroll_max: Option<u32>,
        #[serde(default, rename = "scrollStable")]
        scroll_stable: Option<u32>,
    },
    #[serde(rename = "dom_list_result")]
    DomListResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        lines: Vec<String>,
    },
    /** EN: Ordered DOM line fragment (eof closes the stream for replyTo). */
    #[serde(rename = "dom_list_chunk")]
    DomListChunk {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        seq: u32,
        eof: bool,
        lines: Vec<String>,
    },
    /** EN: Peer DOM view-map JPEG + path inventory (MCP / `tab -shot`). */
    #[serde(rename = "tab_capture")]
    TabCapture {
        id: String,
        from: String,
        #[serde(rename = "tabId")]
        tab_id: i64,
        /** EN: JPEG quality 0..=100 (caller clamps; default 60). */
        quality: u32,
    },
    #[serde(rename = "tab_capture_result")]
    TabCaptureResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        /** EN: MIME type when ok (e.g. `image/jpeg`). */
        mime: String,
        /** EN: Full base64 payload when small enough for one message. */
        data: String,
        /**
         * EN: Newline-joined `tab-shot-target:` inventory (paths for nav).
         * JA: 改行結合の `tab-shot-target:` inventory（nav 用 path）。
         */
        #[serde(default)]
        inventory: String,
    },
    /** EN: Ordered base64 fragment (eof closes the stream for replyTo). */
    #[serde(rename = "tab_capture_chunk")]
    TabCaptureChunk {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
        seq: u32,
        eof: bool,
        /** EN: MIME on first chunk (seq 0); later chunks may repeat or leave empty. */
        mime: String,
        /** EN: Base64 fragment (concatenate in seq order). */
        data: String,
        /**
         * EN: Inventory on first chunk only (seq 0); empty on later fragments.
         * JA: inventory は先頭チャンク（seq 0）のみ。以降は空。
         */
        #[serde(default)]
        inventory: String,
    },
    /** EN: Drive peer nav overlay (CLI key loop / arm / disarm). */
    #[serde(rename = "nav_control")]
    NavControl {
        id: String,
        from: String,
        #[serde(rename = "tabId")]
        tab_id: i64,
        op: SyncNavControlOp,
    },
    #[serde(rename = "nav_control_result")]
    NavControlResult {
        id: String,
        #[serde(rename = "replyTo")]
        reply_to: String,
        from: String,
        ok: bool,
        detail: Option<String>,
    },
    #[serde(rename = "mesh_peers")]
    MeshPeers {
        id: String,
        from: String,
        peers: Vec<MeshPeerEntry>,
    },
    #[serde(rename = "mesh_signal")]
    MeshSignal {
        id: String,
        from: String,
        #[serde(rename = "targetDeviceId")]
        target_device_id: String,
        #[serde(rename = "originDeviceId")]
        origin_device_id: String,
        #[serde(rename = "originDisplayName")]
        origin_display_name: String,
        #[serde(rename = "familyId")]
        family_id: String,
        role: String,
        #[serde(rename = "sessionId")]
        session_id: String,
        sdp: String,
        ice: Vec<String>,
    },
    /** EN: Advertise wire protocol + features for CLI↔extension compat (§29). */
    #[serde(rename = "peer_announce")]
    PeerAnnounce {
        id: String,
        from: String,
        #[serde(rename = "wireProtocol")]
        wire_protocol: u32,
        #[serde(rename = "productVersion")]
        product_version: String,
        features: Vec<String>,
    },
}

fn default_first_tab() -> String {
    "tab".to_string()
}

fn default_true() -> bool {
    true
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "lowercase")]
pub enum SyncRemoteTabRow {
    Window {
        #[serde(rename = "windowId")]
        window_id: i64,
        title: String,
        focused: bool,
    },
    Group {
        #[serde(rename = "windowId")]
        window_id: i64,
        #[serde(rename = "groupId")]
        group_id: Option<i64>,
        label: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        title: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        color: Option<String>,
    },
    Tab {
        #[serde(rename = "tabId")]
        tab_id: i64,
        #[serde(rename = "windowId")]
        window_id: i64,
        #[serde(rename = "groupId")]
        group_id: Option<i64>,
        title: String,
        url: String,
        active: bool,
        #[serde(rename = "favIconUrl", default, skip_serializing_if = "Option::is_none")]
        fav_icon_url: Option<String>,
        /// EN: Omitted by older peers (treat as false).
        #[serde(default, skip_serializing_if = "Option::is_none")]
        pinned: Option<bool>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SyncRemoteSearchHit {
    pub index: i64,
    pub source: String,
    pub title: String,
    pub url: String,
    pub tab_id: Option<i64>,
    pub hit_count: i64,
    pub pattern: String,
    pub window_id: Option<i64>,
    /** EN: Present when source is bookmark (peer remove/move). */
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub bookmark_id: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub parent_id: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum TabsChangedReason {
    OpenTabs,
    TabsOps,
    LocalClose,
    LocalInventory,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MeshPeerEntry {
    pub device_id: String,
    pub display_name: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncTabsOp {
    #[serde(rename = "move")]
    Move {
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
        #[serde(rename = "windowId")]
        window_id: i64,
        index: i64,
        #[serde(rename = "beforeTabId")]
        before_tab_id: Option<i64>,
        #[serde(rename = "groupId")]
        group_id: Option<i64>,
        ungroup: bool,
        #[serde(rename = "groupAfter")]
        group_after: bool,
    },
    #[serde(rename = "activate")]
    Activate {
        #[serde(rename = "tabId")]
        tab_id: i64,
        #[serde(rename = "windowId")]
        window_id: i64,
        /// EN: Focus OS window. Omitted/default true keeps legacy senders focusing.
        #[serde(rename = "focusWindow", default = "default_true")]
        focus_window: bool,
    },
    #[serde(rename = "close_tabs")]
    CloseTabs {
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
    },
    #[serde(rename = "close_windows")]
    CloseWindows {
        #[serde(rename = "windowIds")]
        window_ids: Vec<i64>,
    },
    #[serde(rename = "close_group")]
    CloseGroup {
        #[serde(rename = "groupId")]
        group_id: i64,
    },
    #[serde(rename = "reload")]
    Reload {
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
    },
    #[serde(rename = "pin")]
    Pin {
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
        pinned: bool,
    },
    #[serde(rename = "focus_window")]
    FocusWindow {
        #[serde(rename = "windowId")]
        window_id: i64,
    },
    #[serde(rename = "create_tab")]
    CreateTab {
        #[serde(rename = "windowId")]
        window_id: Option<i64>,
        url: Option<String>,
        active: bool,
    },
    #[serde(rename = "group_add")]
    GroupAdd {
        #[serde(rename = "groupId")]
        group_id: i64,
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
    },
    #[serde(rename = "group_new")]
    GroupNew {
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
        title: String,
        color: String,
    },
    #[serde(rename = "new_window")]
    NewWindow {
        #[serde(rename = "tabIds")]
        tab_ids: Vec<i64>,
        #[serde(rename = "groupIds")]
        group_ids: Vec<i64>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BookmarkImportItem {
    pub url: String,
    pub title: String,
}

/**
 * EN: Peer-local bookmark mutations (mirrors tabs_ops for bookmarks).
 * JA: ピア上のブックマーク操作（tabs_ops の bookmark 版）。
 */
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncBookmarksOp {
    #[serde(rename = "create")]
    Create {
        url: String,
        title: String,
        #[serde(rename = "parentId")]
        parent_id: Option<String>,
    },
    #[serde(rename = "create_folder")]
    CreateFolder {
        title: String,
        #[serde(rename = "parentId")]
        parent_id: Option<String>,
    },
    #[serde(rename = "remove")]
    Remove {
        #[serde(rename = "bookmarkIds")]
        bookmark_ids: Vec<String>,
    },
    #[serde(rename = "move")]
    Move {
        #[serde(rename = "bookmarkIds")]
        bookmark_ids: Vec<String>,
        #[serde(rename = "parentId")]
        parent_id: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        index: Option<i64>,
    },
    /// EN: Create a folder then add entries (url + optional title) in one peer op.
    #[serde(rename = "folder_add")]
    FolderAdd {
        title: String,
        #[serde(rename = "parentId")]
        parent_id: Option<String>,
        /// EN: `force` | `skip` | empty (default refuse-on-dup semantics on peer).
        #[serde(rename = "dupMode", default)]
        dup_mode: String,
        /// EN: Lines of `url` or `url\\ttitle`.
        entries: Vec<BookmarkImportItem>,
    },
}

/**
 * EN: Peer nav overlay control ops (mirrors nav-tab-bridge / run-nav-inject).
 * JA: ピア nav overlay 制御（nav-tab-bridge / run-nav-inject 相当）。
 */
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum SyncNavControlOp {
    #[serde(rename = "start")]
    Start {
        #[serde(rename = "useCenter", default)]
        use_center: bool,
    },
    #[serde(rename = "stop")]
    Stop,
    #[serde(rename = "move")]
    Move {
        dx: i64,
        dy: i64,
        #[serde(rename = "freeMove", default)]
        free_move: bool,
    },
    #[serde(rename = "click")]
    Click,
    #[serde(rename = "key")]
    Key {
        key: String,
        code: String,
        #[serde(rename = "ctrlKey", default)]
        ctrl_key: bool,
        #[serde(rename = "shiftKey", default)]
        shift_key: bool,
        #[serde(rename = "altKey", default)]
        alt_key: bool,
        #[serde(rename = "metaKey", default)]
        meta_key: bool,
    },
    #[serde(rename = "jump_query")]
    JumpQuery {
        query: String,
        #[serde(default)]
        preview: bool,
    },
    #[serde(rename = "apply_typing")]
    ApplyTyping { text: String },
    #[serde(rename = "clear_typing")]
    ClearTyping,
    /// EN: Resolve child-index path on the peer page, then click (coords stay peer-local).
    #[serde(rename = "click_path")]
    ClickPath {
        path: Vec<i64>,
    },
    #[serde(rename = "move_path")]
    MovePath {
        path: Vec<i64>,
    },
    #[serde(rename = "type_path")]
    TypePath {
        path: Vec<i64>,
        text: String,
    },
}

impl SyncBusCommand {
    pub fn parse_text(text: &str) -> Result<Self, WireError> {
        if text.is_empty() || text.chars().count() > INBOUND_MESSAGE_MAX_CHARS {
            return Err(WireError::TooLarge);
        }
        if text.len() > WIRE_SOFT_CAP_BYTES * 2 {
            // EN: UTF-8 byte soft guard before full parse.
            return Err(WireError::TooLarge);
        }
        let cmd: SyncBusCommand = serde_json::from_str(text)?;
        cmd.validate()?;
        Ok(cmd)
    }

    pub fn to_text(&self) -> Result<String, WireError> {
        self.validate()?;
        let text = serde_json::to_string(self)?;
        if text.len() > WIRE_SOFT_CAP_BYTES {
            return Err(WireError::TooLarge);
        }
        Ok(text)
    }

    pub fn validate(&self) -> Result<(), WireError> {
        match self {
            SyncBusCommand::Ping { id, from, .. }
            | SyncBusCommand::Ack { id, from, .. }
            | SyncBusCommand::OpenTabs { id, from, .. }
            | SyncBusCommand::OpenTabsResult { id, from, .. }
            | SyncBusCommand::TabsList { id, from, .. }
            | SyncBusCommand::TabsListResult { id, from, .. }
            | SyncBusCommand::SearchQuery { id, from, .. }
            | SyncBusCommand::SearchQueryResult { id, from, .. }
            | SyncBusCommand::SearchQueryChunk { id, from, .. }
            | SyncBusCommand::TabsOps { id, from, .. }
            | SyncBusCommand::TabsOpsResult { id, from, .. }
            | SyncBusCommand::TabsChanged { id, from, .. }
            | SyncBusCommand::BookmarksImport { id, from, .. }
            | SyncBusCommand::BookmarksImportResult { id, from, .. }
            | SyncBusCommand::BookmarksOps { id, from, .. }
            | SyncBusCommand::BookmarksOpsResult { id, from, .. }
            | SyncBusCommand::SettingsApplyResult { id, from, .. }
            | SyncBusCommand::ProbeCapabilities { id, from, .. }
            | SyncBusCommand::ProbeCapabilitiesResult { id, from, .. }
            | SyncBusCommand::DomList { id, from, .. }
            | SyncBusCommand::DomListResult { id, from, .. }
            | SyncBusCommand::DomListChunk { id, from, .. }
            | SyncBusCommand::TabCapture { id, from, .. }
            | SyncBusCommand::TabCaptureResult { id, from, .. }
            | SyncBusCommand::TabCaptureChunk { id, from, .. }
            | SyncBusCommand::NavControl { id, from, .. }
            | SyncBusCommand::NavControlResult { id, from, .. }
            | SyncBusCommand::MeshPeers { id, from, .. }
            | SyncBusCommand::MeshSignal { id, from, .. }
            | SyncBusCommand::PeerAnnounce { id, from, .. } => {
                if id.is_empty() || from.is_empty() {
                    return Err(WireError::Invalid);
                }
            }
            SyncBusCommand::SettingsApply {
                id,
                from,
                setup_session_id,
                transfer_id,
                seq,
                total,
                data,
            } => {
                if id.is_empty() || from.is_empty() || setup_session_id.is_empty() || transfer_id.is_empty() {
                    return Err(WireError::Invalid);
                }
                if *total == 0 || *total > SETTINGS_APPLY_MAX_CHUNKS || *seq >= *total {
                    return Err(WireError::Invalid);
                }
                if data.len() > SETTINGS_APPLY_CHUNK_CHARS {
                    return Err(WireError::TooLarge);
                }
            }
        }
        Ok(())
    }

    pub fn id(&self) -> &str {
        match self {
            SyncBusCommand::Ping { id, .. }
            | SyncBusCommand::Ack { id, .. }
            | SyncBusCommand::OpenTabs { id, .. }
            | SyncBusCommand::OpenTabsResult { id, .. }
            | SyncBusCommand::TabsList { id, .. }
            | SyncBusCommand::TabsListResult { id, .. }
            | SyncBusCommand::SearchQuery { id, .. }
            | SyncBusCommand::SearchQueryResult { id, .. }
            | SyncBusCommand::SearchQueryChunk { id, .. }
            | SyncBusCommand::TabsOps { id, .. }
            | SyncBusCommand::TabsOpsResult { id, .. }
            | SyncBusCommand::TabsChanged { id, .. }
            | SyncBusCommand::BookmarksImport { id, .. }
            | SyncBusCommand::BookmarksImportResult { id, .. }
            | SyncBusCommand::BookmarksOps { id, .. }
            | SyncBusCommand::BookmarksOpsResult { id, .. }
            | SyncBusCommand::SettingsApply { id, .. }
            | SyncBusCommand::SettingsApplyResult { id, .. }
            | SyncBusCommand::ProbeCapabilities { id, .. }
            | SyncBusCommand::ProbeCapabilitiesResult { id, .. }
            | SyncBusCommand::DomList { id, .. }
            | SyncBusCommand::DomListResult { id, .. }
            | SyncBusCommand::DomListChunk { id, .. }
            | SyncBusCommand::TabCapture { id, .. }
            | SyncBusCommand::TabCaptureResult { id, .. }
            | SyncBusCommand::TabCaptureChunk { id, .. }
            | SyncBusCommand::NavControl { id, .. }
            | SyncBusCommand::NavControlResult { id, .. }
            | SyncBusCommand::MeshPeers { id, .. }
            | SyncBusCommand::MeshSignal { id, .. }
            | SyncBusCommand::PeerAnnounce { id, .. } => id,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    #[test]
    fn parse_ping_ack_fixtures() {
        let ping_raw = include_str!("../../../../_context/cli-peer/fixtures/ping.json");
        let ping = SyncBusCommand::parse_text(ping_raw.trim()).expect("ping");
        match &ping {
            SyncBusCommand::Ping { id, .. } => assert_eq!(id, "ping-fixture-001"),
            other => panic!("expected ping, got {other:?}"),
        }
        let round = ping.to_text().expect("to_text");
        let again = SyncBusCommand::parse_text(&round).expect("reparse");
        assert_eq!(ping, again);

        let ack_raw = include_str!("../../../../_context/cli-peer/fixtures/ack.json");
        let ack = SyncBusCommand::parse_text(ack_raw.trim()).expect("ack");
        match ack {
            SyncBusCommand::Ack { reply_to, .. } => {
                assert_eq!(reply_to, "ping-fixture-001");
            }
            other => panic!("expected ack, got {other:?}"),
        }
    }

    #[test]
    fn settings_apply_round_trip_and_bounds() {
        let raw = r#"{"type":"settings_apply","id":"a","from":"cli","setupSessionId":"s","transferId":"t","seq":0,"total":2,"data":"{}"}"#;
        let cmd = SyncBusCommand::parse_text(raw).expect("settings_apply");
        assert_eq!(SyncBusCommand::parse_text(&cmd.to_text().unwrap()).unwrap(), cmd);

        let bad_seq = raw.replace("\"seq\":0", "\"seq\":2");
        assert!(SyncBusCommand::parse_text(&bad_seq).is_err());
        let zero_total = raw.replace("\"total\":2", "\"total\":0");
        assert!(SyncBusCommand::parse_text(&zero_total).is_err());
        let no_session = raw.replace("\"setupSessionId\":\"s\"", "\"setupSessionId\":\"\"");
        assert!(SyncBusCommand::parse_text(&no_session).is_err());

        let result = r#"{"type":"settings_apply_result","id":"r","replyTo":"a","from":"ext","ok":true,"detail":null,"applied":true}"#;
        match SyncBusCommand::parse_text(result).expect("result") {
            SyncBusCommand::SettingsApplyResult { applied, .. } => assert!(applied),
            other => panic!("unexpected {other:?}"),
        }
    }
}
