//! EN: Multi-peer bus hub — inbound RPC, Family mesh (mesh_peers / mesh_signal), REPL RPC.
//! JA: 複数ピア・バスハブ。inbound RPC、Family メッシュ、REPL RPC。

use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use anyhow::{anyhow, Result};
use base64::Engine;
use bmxt_peer_rtc::{PeerSession, PeerSessionEvent};
use bmxt_sync_wire::{
    evaluate_compat, normalize_peer_features, BookmarkImportItem, CompatAdvert, CompatVerdict,
    MeshPeerEntry, SyncBookmarksOp, SyncBusCommand, SyncNavControlOp, SyncRemoteTabRow,
    SyncSnapshotOp, SyncSnapshotQueryOp, SyncTabsOp, BMXT_COMPAT_FEATURES, BMXT_WIRE_PROTOCOL,
    DISCONNECTED_GRACE_MS, SNAPSHOT_QUERY_MAX_BYTES,
};
use rand::RngCore;
use tokio::sync::{broadcast, mpsc, oneshot, Mutex};

use crate::hub_rpc;
use bmxt_sync::mesh::{
    connected_change, mesh_signal_route, peers_to_announce, peers_to_offer_mesh, MeshDrop,
    MeshPeerAnnounce, MeshRoute, MeshSignalContext, MeshSignalView, MAX_MESH_PEERS,
    MESH_OFFER_BUSY_TTL_MS,
};

use crate::msgs::t_cli;
use crate::security::{hold_view, send_policy};

const MESH_OFFER_BUSY_TTL: Duration = Duration::from_millis(MESH_OFFER_BUSY_TTL_MS);
const CLI_NO_BROWSER: &str = "cli has no browser host";
/** EN: Same default as extension `FAMILY_SIGNAL_FIRST_DEFAULT_TAB`. */
const TABS_CHANGED_FIRST_TAB: &str = "tab";
const TABS_CHANGED_BROADCAST_CAP: usize = 64;

/**
 * EN: Inbound Family `tabs_changed` notice for open CLI pickers.
 * JA: 開いている CLI picker 向けの inbound Family `tabs_changed` 通知。
 */
#[derive(Debug, Clone)]
pub struct TabsChangedNotice {
    /** EN: Signaling peer device id (diagnostics / future filter). */
    pub from: String,
    pub first: String,
}

impl TabsChangedNotice {
    /** EN: True when a tab-command picker should refresh (extension parity). */
    pub fn targets_tab_picker(&self) -> bool {
        self.first == TABS_CHANGED_FIRST_TAB
    }
}

struct TaggedEvent {
    via_remote: String,
    event: PeerSessionEvent,
}

struct PendingRpc {
    tx: oneshot::Sender<SyncBusCommand>,
    /// EN: Peer the request went to; replies / hold notices from anyone else are ignored.
    remote: String,
    /// EN: Set when that peer reported the request as held for approval (§35).
    held: bool,
    /// EN: Later reply deadline after that peer reported `paused` (user answering there).
    extend_to: Option<tokio::time::Instant>,
}

/** EN: Live search stream events for CLI progress + final aggregation. */
enum SearchStreamEvent {
    /** EN: A chunk arrived (hits already appended into the pending buffer). */
    Progress {
        seq: u32,
        hits_so_far: usize,
        detail: Option<String>,
    },
    Done {
        ok: bool,
        detail: Option<String>,
        hits: Vec<bmxt_sync_wire::SyncRemoteSearchHit>,
    },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SearchProgressPhase {
    Querying,
    Receiving,
    Done,
    Failed,
}

/** EN: Progress snapshot for Interactive CLI bars. */
#[derive(Debug, Clone)]
pub struct SearchProgress {
    pub peer_id: String,
    pub peer_index: usize,
    pub peer_total: usize,
    pub hits_so_far: usize,
    pub chunk_seq: Option<u32>,
    pub detail: Option<String>,
    pub phase: SearchProgressPhase,
}

/** EN: Search hit tagged with the inventory peer that produced it. */
#[derive(Debug, Clone)]
pub struct PeerTaggedSearchHit {
    pub peer_device_id: String,
    pub peer_display_name: String,
    pub hit: bmxt_sync_wire::SyncRemoteSearchHit,
}

/** EN: Accumulate search_query_chunk until eof (extension bus parity). */
struct PendingSearchRpc {
    hits: Vec<bmxt_sync_wire::SyncRemoteSearchHit>,
    next_seq: u32,
    event_tx: mpsc::UnboundedSender<SearchStreamEvent>,
}

enum DomStreamEvent {
    Done {
        ok: bool,
        detail: Option<String>,
        lines: Vec<String>,
    },
}

/** EN: Accumulate dom_list_chunk until eof (extension bus parity). */
struct PendingDomRpc {
    lines: Vec<String>,
    next_seq: u32,
    event_tx: mpsc::UnboundedSender<DomStreamEvent>,
}

enum TabCaptureStreamEvent {
    Done {
        ok: bool,
        detail: Option<String>,
        mime: String,
        data: String,
        inventory: String,
    },
}

/** EN: Accumulate tab_capture_chunk until eof (extension bus parity). */
struct PendingTabCaptureRpc {
    mime: String,
    inventory: String,
    data_parts: Vec<String>,
    next_seq: u32,
    event_tx: mpsc::UnboundedSender<TabCaptureStreamEvent>,
}

/// EN: Outcome of a peer snapshot request. `text` is the reply body or the result lines.
#[derive(Debug, Clone, serde::Serialize, serde::Deserialize)]
pub struct SnapshotReply {
    pub ok: bool,
    pub text: String,
}

struct PendingSnapshotRpc {
    remote: String,
    text: String,
    next_seq: u32,
    done: oneshot::Sender<(bool, Option<String>, String)>,
}

/// EN: Feature a peer advertises when it serves `snapshot_query` / `snapshot_ops`.
pub const SNAPSHOT_REMOTE_FEATURE: &str = "snapshot_remote";

struct HubInner {
    self_id: String,
    display_name: String,
    family_id: String,
    /// remote device id → session
    by_remote: HashMap<String, Arc<PeerSession>>,
    /// session id → remote device id
    remote_by_session: HashMap<String, String>,
    connected: HashSet<String>,
    /// EN: Transient `disconnected` grace generation by remote. Same id means the timer is current.
    /// JA: 一時的な `disconnected` の猶予世代。同じ id ならそのタイマーが現行。
    disconnect_grace: HashMap<String, u64>,
    disconnect_grace_gen: u64,
    display_by_remote: HashMap<String, String>,
    pending_rpc: HashMap<String, PendingRpc>,
    pending_search: HashMap<String, PendingSearchRpc>,
    pending_dom: HashMap<String, PendingDomRpc>,
    pending_tab_capture: HashMap<String, PendingTabCaptureRpc>,
    pending_snapshot: HashMap<String, PendingSnapshotRpc>,
    /// remote → introducer (relay) device id
    relay_by_remote: HashMap<String, String>,
    offer_busy_until: HashMap<String, Instant>,
    last_connected_key: String,
    event_tx: mpsc::UnboundedSender<TaggedEvent>,
    tabs_changed_tx: broadcast::Sender<TabsChangedNotice>,
    /** EN: Monotonic epoch for controller hub-rpc `tabs_changed_poll`. */
    tabs_changed_gen: u64,
    /** EN: Notices queued since last poll drain (hub-rpc consumers). */
    tabs_changed_pending: Vec<TabsChangedNotice>,
    /** EN: True after `close_all` — do not claim the listener is still running. */
    shutting_down: bool,
    /** EN: §29 peer_announce / remembered compat adverts by remote device id. */
    peer_compat: HashMap<String, CompatAdvert>,
    /** EN: todo §41 — browser kind from peer_announce (`chrome` | `brave` | `firefox`). */
    peer_browser: HashMap<String, String>,
}

/** EN: Stop handle for daemon-proxy tabs_changed poller. */
struct DaemonProxyState {
    stop: AtomicBool,
}

#[derive(Clone)]
pub struct BusClient {
    inner: Arc<Mutex<HubInner>>,
    tabs_changed_tx: broadcast::Sender<TabsChangedNotice>,
    /** EN: When set, peer ops go to door `/v1/hub/rpc` (REPL controller attach). */
    daemon_proxy: Option<Arc<DaemonProxyState>>,
}

impl BusClient {
    /**
     * EN: Take the first live session (after sync-connect) and start mesh + inbound servicing.
     * JA: sync-connect 後の最初のセッションを受け取り、メッシュと inbound 処理を開始する。
     */
    /**
     * EN: Empty hub (localhost listener may attach peers before any manual connection setup).
     * JA: 空ハブ（手動接続前に localhost 待ち受けが peer を attach しうる）。
     */
    pub async fn create_hub(self_id: String, display_name: String, family_id: String) -> Self {
        let (event_tx, event_rx) = mpsc::unbounded_channel();
        let (tabs_changed_tx, _) = broadcast::channel(TABS_CHANGED_BROADCAST_CAP);
        let inner = Arc::new(Mutex::new(HubInner {
            self_id,
            display_name,
            family_id,
            by_remote: HashMap::new(),
            remote_by_session: HashMap::new(),
            connected: HashSet::new(),
            disconnect_grace: HashMap::new(),
            disconnect_grace_gen: 0,
            display_by_remote: HashMap::new(),
            pending_rpc: HashMap::new(),
            pending_search: HashMap::new(),
            pending_dom: HashMap::new(),
            pending_tab_capture: HashMap::new(),
            pending_snapshot: HashMap::new(),
            relay_by_remote: HashMap::new(),
            offer_busy_until: HashMap::new(),
            last_connected_key: String::new(),
            event_tx,
            tabs_changed_tx: tabs_changed_tx.clone(),
            tabs_changed_gen: 0,
            tabs_changed_pending: Vec::new(),
            shutting_down: false,
            peer_compat: HashMap::new(),
            peer_browser: HashMap::new(),
        }));
        let client = Self {
            inner: Arc::clone(&inner),
            tabs_changed_tx,
            daemon_proxy: None,
        };
        tokio::spawn(dispatch_loop(Arc::clone(&inner), event_rx));
        client
    }

    /**
     * EN: Controller attach — peer ops via door `/v1/hub/rpc` (no local WebRTC hub).
     * JA: コントローラ attach。peer 操作は door `/v1/hub/rpc`（本地 WebRTC hub なし）。
     */
    pub async fn connect_daemon_proxy() -> Self {
        let (event_tx, event_rx) = mpsc::unbounded_channel();
        let (tabs_changed_tx, _) = broadcast::channel(TABS_CHANGED_BROADCAST_CAP);
        // EN: Stub local inner (unused for peer I/O); keeps dispatch_loop shape.
        let inner = Arc::new(Mutex::new(HubInner {
            self_id: String::new(),
            display_name: String::new(),
            family_id: String::new(),
            by_remote: HashMap::new(),
            remote_by_session: HashMap::new(),
            connected: HashSet::new(),
            disconnect_grace: HashMap::new(),
            disconnect_grace_gen: 0,
            display_by_remote: HashMap::new(),
            pending_rpc: HashMap::new(),
            pending_search: HashMap::new(),
            pending_dom: HashMap::new(),
            pending_tab_capture: HashMap::new(),
            pending_snapshot: HashMap::new(),
            relay_by_remote: HashMap::new(),
            offer_busy_until: HashMap::new(),
            last_connected_key: String::new(),
            event_tx,
            tabs_changed_tx: tabs_changed_tx.clone(),
            tabs_changed_gen: 0,
            tabs_changed_pending: Vec::new(),
            shutting_down: false,
            peer_compat: HashMap::new(),
            peer_browser: HashMap::new(),
        }));
        let proxy = Arc::new(DaemonProxyState {
            stop: AtomicBool::new(false),
        });
        let client = Self {
            inner: Arc::clone(&inner),
            tabs_changed_tx: tabs_changed_tx.clone(),
            daemon_proxy: Some(Arc::clone(&proxy)),
        };
        // EN: Drain stub event channel so it does not grow if unused.
        tokio::spawn(async move {
            let mut event_rx = event_rx;
            while event_rx.recv().await.is_some() {}
        });
        tokio::spawn(daemon_proxy_tabs_changed_loop(
            Arc::clone(&proxy),
            tabs_changed_tx,
        ));
        client
    }

    /** EN: True when this client forwards peer ops to the daemon door. */
    pub fn is_daemon_proxy(&self) -> bool {
        self.daemon_proxy.is_some()
    }

    /**
     * EN: Subscribe to inbound Family `tabs_changed` (for live tab picker refresh).
     * JA: inbound Family `tabs_changed` を購読する（tab picker ライブ更新用）。
     */
    pub fn subscribe_tabs_changed(&self) -> broadcast::Receiver<TabsChangedNotice> {
        self.tabs_changed_tx.subscribe()
    }

    /**
     * EN: Drain queued `tabs_changed` notices newer than `since_epoch` (hub-rpc).
     * JA: `since_epoch` より新しい `tabs_changed` を排出し epoch を返す（hub-rpc）。
     */
    pub async fn tabs_changed_poll(&self, since_epoch: u64) -> (u64, Vec<TabsChangedNotice>) {
        let mut guard = self.inner.lock().await;
        let epoch = guard.tabs_changed_gen;
        if epoch == since_epoch || guard.tabs_changed_pending.is_empty() {
            return (epoch, Vec::new());
        }
        let notices = std::mem::take(&mut guard.tabs_changed_pending);
        (epoch, notices)
    }

    #[allow(dead_code)] // EN: Convenience when constructing a hub with the first peer already live.
    pub async fn start(
        self_id: String,
        display_name: String,
        family_id: String,
        session: PeerSession,
        events: mpsc::UnboundedReceiver<PeerSessionEvent>,
        remote_device_id: String,
        remote_display_name: String,
        early_events: Vec<PeerSessionEvent>,
    ) -> Self {
        let client = Self::create_hub(self_id, display_name, family_id).await;
        client
            .attach_peer(
                session,
                events,
                remote_device_id,
                remote_display_name,
                early_events,
            )
            .await;
        client
    }

    /**
     * EN: Register a live (or soon-live) peer session on this hub.
     * JA: 本ハブに生存（または直後に開く）peer セッションを登録する。
     */
    pub async fn attach_peer(
        &self,
        session: PeerSession,
        events: mpsc::UnboundedReceiver<PeerSessionEvent>,
        remote_device_id: String,
        remote_display_name: String,
        early_events: Vec<PeerSessionEvent>,
    ) {
        if self.is_daemon_proxy() {
            // EN: Tunnel ownership stays on the daemon — controller must not attach WebRTC.
            return;
        }
        let remote = remote_device_id.trim().to_string();
        if remote.is_empty() {
            return;
        }
        let session = Arc::new(session);
        let name = if remote_display_name.trim().is_empty() {
            remote.clone()
        } else {
            remote_display_name.trim().to_string()
        };
        let event_tx = {
            let mut guard = self.inner.lock().await;
            guard
                .remote_by_session
                .insert(session.session_id.clone(), remote.clone());
            guard.by_remote.insert(remote.clone(), Arc::clone(&session));
            guard.display_by_remote.insert(remote.clone(), name);
            guard.event_tx.clone()
        };
        for event in early_events {
            let _ = event_tx.send(TaggedEvent {
                via_remote: remote.clone(),
                event,
            });
        }
        spawn_forwarder(remote.clone(), events, event_tx);
        {
            let mut guard = self.inner.lock().await;
            if session.data_channel_is_open().await {
                guard.connected.insert(remote.clone());
            }
            drop(guard);
        }
        on_connected_set_changed(Arc::clone(&self.inner)).await;
        // EN: Door attach always re-advertise siblings to this peer (not only on set growth).
        // JA: door 接続のたびに、集合増加時以外でも兄弟一覧をこの peer へ再広告する。
        announce_to_neighbor(Arc::clone(&self.inner), &remote).await;
        send_peer_announce(Arc::clone(&self.inner), &remote).await;
    }

    pub async fn is_connected_to(&self, remote_device_id: &str) -> bool {
        if self.is_daemon_proxy() {
            return hub_rpc::is_connected_to(remote_device_id)
                .await
                .unwrap_or(false);
        }
        let guard = self.inner.lock().await;
        guard.connected.contains(remote_device_id.trim())
    }

    /** EN: True when a WebRTC session is still bound, including a transient ICE drop. */
    pub async fn has_session(&self, remote_device_id: &str) -> bool {
        if self.is_daemon_proxy() {
            return self.is_connected_to(remote_device_id).await;
        }
        let guard = self.inner.lock().await;
        guard.by_remote.contains_key(remote_device_id.trim())
    }

    /**
     * EN: Drop one peer session (door re-handshake replace). Triggers mesh set change.
     * JA: 1 peer セッションを破棄（door 再握手の差し替え）。mesh 集合変更を起こす。
     */
    pub async fn drop_peer(&self, remote_device_id: &str) {
        if self.is_daemon_proxy() {
            let _ = hub_rpc::drop_peer(remote_device_id).await;
            return;
        }
        let remote = remote_device_id.trim().to_string();
        if remote.is_empty() {
            return;
        }
        let session = {
            let mut guard = self.inner.lock().await;
            guard.connected.remove(&remote);
            guard.disconnect_grace.remove(&remote);
            guard.offer_busy_until.remove(&remote);
            guard.peer_compat.remove(&remote);
            guard.display_by_remote.remove(&remote);
            if let Some(session) = guard.by_remote.remove(&remote) {
                guard.remote_by_session.remove(&session.session_id);
                Some(session)
            } else {
                None
            }
        };
        if let Some(session) = session {
            session.close().await;
        }
        on_connected_set_changed(Arc::clone(&self.inner)).await;
    }

    pub async fn close_all(&self) {
        if let Some(proxy) = &self.daemon_proxy {
            // EN: Controller quit must not tear down daemon / browser tunnels.
            proxy.stop.store(true, Ordering::SeqCst);
            return;
        }
        let sessions: Vec<Arc<PeerSession>> = {
            let mut guard = self.inner.lock().await;
            // EN: Exit/quit path — closed events must not print "listener keeps running".
            guard.shutting_down = true;
            guard.peer_compat.clear();
            guard.disconnect_grace.clear();
            guard.by_remote.values().cloned().collect()
        };
        for session in sessions {
            session.close().await;
        }
    }

    /**
     * EN: Drop all peer WebRTC sessions but keep the hub / door listener alive
     *     (`setting -set sync off`). Unlike `close_all`, does not set shutting_down.
     * JA: peer WebRTC だけ切る（door / hub は残す）。`close_all` と違い shutting_down は立てない。
     */
    pub async fn disconnect_all_peers(&self) -> usize {
        if self.is_daemon_proxy() {
            return hub_rpc::disconnect_all_peers().await.unwrap_or(0);
        }
        let sessions: Vec<(String, Arc<PeerSession>)> = {
            let mut guard = self.inner.lock().await;
            let rows: Vec<(String, Arc<PeerSession>)> = guard.by_remote.drain().collect();
            for (id, session) in &rows {
                guard.connected.remove(id);
                guard.disconnect_grace.remove(id);
                guard.offer_busy_until.remove(id);
                guard.display_by_remote.remove(id);
                guard.peer_compat.remove(id);
                guard.peer_browser.remove(id);
                guard.remote_by_session.remove(&session.session_id);
            }
            rows
        };
        let closed = sessions.len();
        for (id, session) in sessions {
            crate::file_transfer::drop_peer(&id).await;
            session.close().await;
        }
        closed
    }

    /**
     * EN: §29 remembered peer compat advert (from peer_announce), if any.
     * JA: §29 で記憶した peer 互換広告（peer_announce 由来）。
     */
    pub async fn peer_compat_for(&self, remote_id: &str) -> Option<CompatAdvert> {
        if self.is_daemon_proxy() {
            return hub_rpc::peer_compat_for(remote_id).await.ok().flatten();
        }
        let guard = self.inner.lock().await;
        guard.peer_compat.get(remote_id.trim()).cloned()
    }

    /** EN: Browser kind recorded from `peer_announce.browser` for storage_bridge jail. */
    pub async fn peer_browser(&self, remote_id: &str) -> Option<String> {
        let guard = self.inner.lock().await;
        guard.peer_browser.get(remote_id.trim()).cloned()
    }

    /**
     * EN: Record a peer browser kind without a live WebRTC session.
     *     Unit tests use this as a fake peer: replies still need a session, but the jail checks run.
     * JA: 生きた WebRTC セッションなしでピアのブラウザ種別を記録する。
     *     unit テストはこれを偽の peer として使う。返答にはセッションが要るが、jail の検査は走る。
     */
    #[cfg(test)]
    pub(crate) async fn remember_browser_for_test(&self, remote_id: &str, browser: &str) {
        let mut guard = self.inner.lock().await;
        guard
            .peer_browser
            .insert(remote_id.trim().to_string(), browser.to_string());
    }

    /// EN: This hub's device id and the live session to `remote_id`.
    pub(crate) async fn session_for(&self, remote_id: &str) -> Option<(String, Arc<PeerSession>)> {
        let guard = self.inner.lock().await;
        let session = guard.by_remote.get(remote_id).cloned()?;
        Some((guard.self_id.clone(), session))
    }

    pub async fn reply_storage_bridge_put(
        &self,
        via_remote: &str,
        reply_to: String,
        ok: bool,
        detail: Option<String>,
        written: bool,
    ) {
        let (self_id, session) = {
            let guard = self.inner.lock().await;
            (
                guard.self_id.clone(),
                guard.by_remote.get(via_remote).cloned(),
            )
        };
        let Some(session) = session else {
            return;
        };
        let reply = SyncBusCommand::StorageBridgePutResult {
            id: new_id("sbput-r"),
            reply_to,
            from: self_id,
            ok,
            detail,
            written,
        };
        let _ = session.send_command(&reply).await;
    }

    pub async fn reply_storage_bridge_get(
        &self,
        via_remote: &str,
        reply_to: String,
        ok: bool,
        detail: Option<String>,
        total: u32,
    ) {
        let (self_id, session) = {
            let guard = self.inner.lock().await;
            (
                guard.self_id.clone(),
                guard.by_remote.get(via_remote).cloned(),
            )
        };
        let Some(session) = session else {
            return;
        };
        let reply = SyncBusCommand::StorageBridgeGetResult {
            id: new_id("sbget-r"),
            reply_to,
            from: self_id,
            ok,
            detail,
            total,
        };
        let _ = session.send_command(&reply).await;
    }

    pub async fn reply_storage_bridge_get_chunk(
        &self,
        via_remote: &str,
        reply_to: String,
        ok: bool,
        detail: Option<String>,
        seq: u32,
        eof: bool,
        data: String,
    ) {
        let (self_id, session) = {
            let guard = self.inner.lock().await;
            (
                guard.self_id.clone(),
                guard.by_remote.get(via_remote).cloned(),
            )
        };
        let Some(session) = session else {
            return;
        };
        let reply = SyncBusCommand::StorageBridgeGetChunk {
            id: new_id("sbchk"),
            reply_to,
            from: self_id,
            ok,
            detail,
            seq,
            eof,
            data,
        };
        let _ = session.send_command(&reply).await;
    }

    pub async fn reply_storage_bridge_list(
        &self,
        via_remote: &str,
        reply_to: String,
        ok: bool,
        detail: Option<String>,
        files: Vec<String>,
    ) {
        let (self_id, session) = {
            let guard = self.inner.lock().await;
            (
                guard.self_id.clone(),
                guard.by_remote.get(via_remote).cloned(),
            )
        };
        let Some(session) = session else {
            return;
        };
        let reply = SyncBusCommand::StorageBridgeListResult {
            id: new_id("sblist-r"),
            reply_to,
            from: self_id,
            ok,
            detail,
            files,
        };
        let _ = session.send_command(&reply).await;
    }

    pub async fn reply_snapshot_file_stage(
        &self,
        via_remote: &str,
        reply_to: String,
        ok: bool,
        detail: Option<String>,
        written: bool,
    ) {
        let (self_id, session) = {
            let guard = self.inner.lock().await;
            (
                guard.self_id.clone(),
                guard.by_remote.get(via_remote).cloned(),
            )
        };
        let Some(session) = session else {
            return;
        };
        let reply = SyncBusCommand::SnapshotFileStageResult {
            id: new_id("sfs-r"),
            reply_to,
            from: self_id,
            ok,
            detail,
            written,
        };
        let _ = session.send_command(&reply).await;
    }

    pub async fn reply_snapshot_file_open(
        &self,
        via_remote: &str,
        reply_to: String,
        ok: bool,
        detail: Option<String>,
        opened_path: Option<String>,
    ) {
        let (self_id, session) = {
            let guard = self.inner.lock().await;
            (
                guard.self_id.clone(),
                guard.by_remote.get(via_remote).cloned(),
            )
        };
        let Some(session) = session else {
            return;
        };
        let reply = SyncBusCommand::SnapshotFileOpenResult {
            id: new_id("sfo-r"),
            reply_to,
            from: self_id,
            ok,
            detail,
            opened_path,
        };
        let _ = session.send_command(&reply).await;
    }

    pub async fn list_connected(&self) -> Vec<(String, String)> {
        if self.is_daemon_proxy() {
            return hub_rpc::list_connected().await.unwrap_or_default();
        }
        let guard = self.inner.lock().await;
        let mut out = Vec::new();
        for id in &guard.connected {
            let name = guard
                .display_by_remote
                .get(id)
                .cloned()
                .unwrap_or_else(|| id.clone());
            out.push((id.clone(), name));
        }
        out.sort_by(|a, b| a.0.cmp(&b.0));
        out
    }

    async fn self_id(&self) -> String {
        self.inner.lock().await.self_id.clone()
    }

    /// EN: Display name for guidance lines (falls back to the device id).
    async fn peer_label(&self, remote_id: &str) -> String {
        let guard = self.inner.lock().await;
        guard
            .display_by_remote
            .get(remote_id)
            .cloned()
            .unwrap_or_else(|| remote_id.to_string())
    }

    async fn request_on(&self, remote_id: &str, cmd: SyncBusCommand) -> Result<SyncBusCommand> {
        if self.is_daemon_proxy() {
            return Err(anyhow!("request_on is local-hub only"));
        }
        let mut cmd = cmd;
        let id = cmd.id().to_string();
        let holds = send_policy::receiver_holds(&cmd);
        if holds {
            cmd.set_wait_extends(true);
        }
        let (tx, rx) = oneshot::channel();
        let (session, device) = {
            let mut guard = self.inner.lock().await;
            let session = guard
                .by_remote
                .get(remote_id)
                .cloned()
                .ok_or_else(|| anyhow!("not connected to {remote_id}"))?;
            let device = guard
                .display_by_remote
                .get(remote_id)
                .cloned()
                .unwrap_or_else(|| remote_id.to_string());
            if holds {
                let features = guard
                    .peer_compat
                    .get(remote_id)
                    .and_then(|advert| advert.features.clone());
                if !send_policy::peer_holds_mutations(features.as_deref()) {
                    return Err(anyhow!(hold_view::peer_outdated_text(&device)));
                }
            }
            guard.pending_rpc.insert(
                id.clone(),
                PendingRpc {
                    tx,
                    remote: remote_id.to_string(),
                    held: false,
                    extend_to: None,
                },
            );
            (session, device)
        };
        if let Err(err) = session.send_command(&cmd).await {
            let mut guard = self.inner.lock().await;
            guard.pending_rpc.remove(&id);
            return Err(anyhow!(err));
        }
        let wait = Duration::from_millis(send_policy::reply_timeout_ms(&cmd));
        match self.wait_reply(&id, wait, rx).await {
            Ok(Ok(resp)) => {
                if let Some(detail) = hold_view::security_failure_detail(&resp) {
                    if let Some(text) =
                        hold_view::guidance_text_with_local(&detail, &device, &self.self_id().await)
                    {
                        return Err(anyhow!(text));
                    }
                }
                Ok(resp)
            }
            Ok(Err(_)) => Err(anyhow!("RPC canceled waiting for {id}")),
            Err(_) => {
                let mut guard = self.inner.lock().await;
                let pending = guard.pending_rpc.remove(&id);
                let was_held = pending.map(|p| p.held).unwrap_or(false);
                if was_held {
                    if let Some(text) = hold_view::guidance_text_with_local(
                        "hold_expired",
                        &device,
                        &self.self_id().await,
                    ) {
                        return Err(anyhow!(text));
                    }
                }
                Err(anyhow!("RPC timeout waiting for {id}"))
            }
        }
    }

    /// EN: Wait for the reply to `id`; the deadline moves later when the peer reports `paused`.
    /// JA: `id` の応答を待つ。相手が `paused` を知らせたら締め切りを後ろへずらす。
    async fn wait_reply(
        &self,
        id: &str,
        wait: Duration,
        mut rx: oneshot::Receiver<SyncBusCommand>,
    ) -> Result<std::result::Result<SyncBusCommand, oneshot::error::RecvError>, ()> {
        let mut deadline = tokio::time::Instant::now() + wait;
        loop {
            match tokio::time::timeout_at(deadline, &mut rx).await {
                Ok(received) => return Ok(received),
                Err(_) => {
                    let extended = {
                        let guard = self.inner.lock().await;
                        guard.pending_rpc.get(id).and_then(|p| p.extend_to)
                    };
                    match extended {
                        Some(later) if later > deadline => deadline = later,
                        _ => return Err(()),
                    }
                }
            }
        }
    }

    pub async fn ping_one(&self, from: &str, remote_id: &str) -> Result<SyncBusCommand> {
        if self.is_daemon_proxy() {
            return hub_rpc::ping_one(from, remote_id).await;
        }
        let id = new_id("ping");
        let at = chrono::Utc::now().timestamp_millis();
        self.request_on(
            remote_id,
            SyncBusCommand::Ping {
                id,
                from: from.to_string(),
                at,
            },
        )
        .await
    }

    #[allow(dead_code)] // EN: Kept for multi-peer diagnostics / future REPL helpers.
    pub async fn ping_all(&self, from: &str) -> Result<Vec<(String, SyncBusCommand)>> {
        let remotes = self.connected_ids().await;
        if remotes.is_empty() {
            return Err(anyhow!("no connected peers"));
        }
        let mut out = Vec::new();
        for remote in remotes {
            let ack = self.ping_one(from, &remote).await?;
            out.push((remote, ack));
        }
        Ok(out)
    }

    pub async fn tabs_all(
        &self,
        from: &str,
        show_url: bool,
    ) -> Result<Vec<(String, String, Vec<SyncRemoteTabRow>)>> {
        if self.is_daemon_proxy() {
            return hub_rpc::tabs_all(from, show_url).await;
        }
        let remotes = self.connected_ids().await;
        if remotes.is_empty() {
            return Err(anyhow!("no connected peers"));
        }
        let mut out = Vec::new();
        for remote in remotes {
            let name = {
                let guard = self.inner.lock().await;
                guard
                    .display_by_remote
                    .get(&remote)
                    .cloned()
                    .unwrap_or_else(|| remote.clone())
            };
            let id = new_id("tabs");
            let resp = self
                .request_on(
                    &remote,
                    SyncBusCommand::TabsList {
                        id,
                        from: from.to_string(),
                        show_url,
                    },
                )
                .await?;
            match resp {
                SyncBusCommand::TabsListResult {
                    ok, detail, rows, ..
                } => {
                    if !ok {
                        eprintln!(
                            "warn: tabs_list from {name} failed: {}",
                            detail.unwrap_or_default()
                        );
                        continue;
                    }
                    out.push((remote, name, rows));
                }
                other => {
                    eprintln!("warn: unexpected tabs reply from {name}: {other:?}");
                }
            }
        }
        Ok(out)
    }

    async fn first_remote(&self) -> Result<String> {
        let remotes = self.connected_ids().await;
        remotes
            .into_iter()
            .next()
            .ok_or_else(|| anyhow!("no connected peers"))
    }

    /**
     * EN: Run tabs_ops on a specific peer (tab ids are per-browser — never guess first_remote).
     * JA: 指定 peer へ tabs_ops（tab id はブラウザごと。first_remote 推測はしない）。
     */
    pub async fn tabs_ops_on(&self, from: &str, remote: &str, op: SyncTabsOp) -> Result<()> {
        if self.is_daemon_proxy() {
            return hub_rpc::tabs_ops_on(from, remote, op).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("tabs_ops: empty remote device id"));
        }
        let id = new_id("ops");
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::TabsOps {
                    id,
                    from: from.to_string(),
                    op,
                    idempotency_key: None,
                    reason: crate::security::current_reason(),
                    wait_extends: None,
                },
            )
            .await?;
        match resp {
            SyncBusCommand::TabsOpsResult { ok, detail, .. } => {
                if !ok {
                    return Err(anyhow!(detail.unwrap_or_else(|| "tabs_ops failed".into())));
                }
                Ok(())
            }
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    /** EN: Legacy helper — prefer `tabs_ops_on` when the owning peer is known. */
    pub async fn tabs_ops(&self, from: &str, op: SyncTabsOp) -> Result<()> {
        if self.is_daemon_proxy() {
            return hub_rpc::tabs_ops(from, op).await;
        }
        let remote = self.first_remote().await?;
        self.tabs_ops_on(from, &remote, op).await
    }

    /**
     * EN: Resolve a connected peer by exact device id or unique id prefix.
     * JA: 接続中 peer を device id 完全一致、または一意な id 接頭辞で解決する。
     */
    pub async fn resolve_remote_id(&self, needle: &str) -> Result<String> {
        if self.is_daemon_proxy() {
            return hub_rpc::resolve_remote_id(needle).await;
        }
        let needle = needle.trim();
        if needle.is_empty() {
            return Err(anyhow!("empty device id"));
        }
        let peers = self.list_connected().await;
        if let Some((id, _)) = peers.iter().find(|(id, _)| id == needle) {
            return Ok(id.clone());
        }
        let prefix_hits: Vec<&(String, String)> = peers
            .iter()
            .filter(|(id, _)| id.starts_with(needle))
            .collect();
        match prefix_hits.as_slice() {
            [(id, _)] => Ok(id.clone()),
            [] => Err(anyhow!("not connected to {needle}")),
            many => {
                let ids: Vec<&str> = many.iter().map(|(id, _)| id.as_str()).collect();
                Err(anyhow!(
                    "ambiguous device id prefix {needle:?} matches: {}",
                    ids.join(", ")
                ))
            }
        }
    }

    /**
     * EN: open_tabs on a specific peer (optional group title / window).
     * JA: 指定 peer へ open_tabs（任意のグループ名 / window）。
     */
    pub async fn open_tabs_on(
        &self,
        from: &str,
        remote_id: &str,
        urls: Vec<String>,
        group_title: Option<String>,
        window_id: Option<i64>,
    ) -> Result<(Vec<String>, Option<String>)> {
        if self.is_daemon_proxy() {
            return hub_rpc::open_tabs_on(from, remote_id, urls, group_title, window_id).await;
        }
        let remote = remote_id.trim();
        if remote.is_empty() {
            return Err(anyhow!("open_tabs: empty remote device id"));
        }
        let id = new_id("open");
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::OpenTabs {
                    id,
                    from: from.to_string(),
                    urls,
                    group_title,
                    group_color: None,
                    window_id,
                    idempotency_key: None,
                    reason: crate::security::current_reason(),
                    wait_extends: None,
                },
            )
            .await?;
        match resp {
            SyncBusCommand::OpenTabsResult {
                ok,
                detail,
                opened_urls,
                ..
            } => {
                if !ok {
                    return Err(anyhow!(detail.unwrap_or_else(|| "open_tabs failed".into())));
                }
                Ok((opened_urls, detail))
            }
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    pub async fn open_tabs(
        &self,
        from: &str,
        urls: Vec<String>,
        window_id: Option<i64>,
    ) -> Result<Vec<String>> {
        if self.is_daemon_proxy() {
            return hub_rpc::open_tabs(from, urls, window_id).await;
        }
        let remote = self.first_remote().await?;
        let (opened, _) = self
            .open_tabs_on(from, &remote, urls, None, window_id)
            .await?;
        Ok(opened)
    }

    /**
     * EN: bookmarks_import on a specific peer (save mode of bookmark -send).
     * JA: 指定 peer へ bookmarks_import（bookmark -send の save）。
     */
    pub async fn bookmarks_import_on(
        &self,
        from: &str,
        remote: &str,
        parent_id: Option<String>,
        items: Vec<BookmarkImportItem>,
    ) -> Result<u32> {
        if self.is_daemon_proxy() {
            return hub_rpc::bookmarks_import_on(from, remote, parent_id, items).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("bookmarks_import: empty remote device id"));
        }
        let id = new_id("bmimp");
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::BookmarksImport {
                    id,
                    from: from.to_string(),
                    parent_id,
                    items,
                    idempotency_key: None,
                    reason: crate::security::current_reason(),
                    wait_extends: None,
                },
            )
            .await?;
        match resp {
            SyncBusCommand::BookmarksImportResult {
                ok,
                detail,
                created,
                ..
            } => {
                if !ok {
                    return Err(anyhow!(
                        detail.unwrap_or_else(|| "bookmarks_import failed".into())
                    ));
                }
                Ok(created)
            }
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    /**
     * EN: `bmxt setup` settings push — split `document` into `settings_apply` chunks (char-safe,
     *     byte-capped) and send them in order; the peer applies on the last chunk. Local hub only
     *     (the daemon builds the document itself; see `setup_push`).
     * JA: `bmxt setup` の設定 push。`document` を `settings_apply` チャンク（文字境界・バイト上限）に
     *     分けて順に送り、受信側は最終チャンクで適用する。ローカルハブ専用。
     */
    pub async fn settings_apply_on(
        &self,
        from: &str,
        remote: &str,
        setup_session_id: &str,
        document: &str,
    ) -> Result<Option<String>> {
        if self.is_daemon_proxy() {
            return Err(anyhow!("settings_apply is local-hub only"));
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("settings_apply: empty remote device id"));
        }
        let chunks = crate::file_transfer::split_settings_document(document);
        let total =
            u32::try_from(chunks.len()).map_err(|_| anyhow!("settings document too large"))?;
        if total == 0 || total > bmxt_sync_wire::SETTINGS_APPLY_MAX_CHUNKS {
            return Err(anyhow!("settings document too large"));
        }
        let transfer_id = new_id("setx");
        let mut last_detail: Option<String> = None;
        for (index, chunk) in chunks.into_iter().enumerate() {
            let seq = index as u32;
            let resp = self
                .request_on(
                    remote,
                    SyncBusCommand::SettingsApply {
                        id: new_id("setap"),
                        from: from.to_string(),
                        setup_session_id: setup_session_id.to_string(),
                        transfer_id: transfer_id.clone(),
                        seq,
                        total,
                        data: chunk.to_string(),
                        idempotency_key: None,
                    },
                )
                .await?;
            match resp {
                SyncBusCommand::SettingsApplyResult {
                    ok,
                    detail,
                    applied,
                    ..
                } => {
                    if !ok {
                        return Err(anyhow!(
                            detail.unwrap_or_else(|| "settings_apply failed".into())
                        ));
                    }
                    if seq + 1 == total && !applied {
                        return Err(anyhow!("settings_apply: peer did not apply"));
                    }
                    last_detail = detail;
                }
                other => return Err(anyhow!("unexpected reply: {other:?}")),
            }
        }
        Ok(last_detail)
    }

    /**
     * EN: bookmarks_ops on a specific peer (create / folder / remove / move).
     * JA: 指定 peer へ bookmarks_ops（作成／フォルダ／削除／移動）。
     */
    pub async fn bookmarks_ops_on(
        &self,
        from: &str,
        remote: &str,
        op: SyncBookmarksOp,
    ) -> Result<()> {
        if self.is_daemon_proxy() {
            return hub_rpc::bookmarks_ops_on(from, remote, op).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("bookmarks_ops: empty remote device id"));
        }
        let id = new_id("bmops");
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::BookmarksOps {
                    id,
                    from: from.to_string(),
                    op,
                    idempotency_key: None,
                    reason: crate::security::current_reason(),
                    wait_extends: None,
                },
            )
            .await?;
        match resp {
            SyncBusCommand::BookmarksOpsResult { ok, detail, .. } => {
                if !ok {
                    return Err(anyhow!(
                        detail.unwrap_or_else(|| "bookmarks_ops failed".into())
                    ));
                }
                Ok(())
            }
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    /** EN: Legacy helper — prefer `bookmarks_ops_on` when the peer is known. */
    pub async fn bookmarks_ops(&self, from: &str, op: SyncBookmarksOp) -> Result<()> {
        if self.is_daemon_proxy() {
            return hub_rpc::bookmarks_ops(from, op).await;
        }
        let remote = self.first_remote().await?;
        self.bookmarks_ops_on(from, &remote, op).await
    }

    async fn require_feature(&self, remote: &str, feature: &str) -> Result<()> {
        let advert = self.peer_compat_for(remote).await;
        let supported = advert
            .and_then(|a| a.features)
            .map(|list| list.iter().any(|f| f == feature))
            .unwrap_or(false);
        if supported {
            return Ok(());
        }
        let device = self.peer_label(remote).await;
        Err(anyhow!(crate::msgs::t_cli(
            "cmd.sync.feature.needUpdate",
            &[("device", &device), ("feature", feature)]
        )))
    }

    pub async fn peer_supports(&self, remote: &str, feature: &str) -> bool {
        let advert = self.peer_compat_for(remote).await;
        advert
            .and_then(|a| a.features)
            .map(|list| list.iter().any(|f| f == feature))
            .unwrap_or(false)
    }

    async fn require_snapshot_remote(&self, remote: &str) -> Result<()> {
        let advert = self.peer_compat_for(remote).await;
        let supported = advert
            .and_then(|a| a.features)
            .map(|list| list.iter().any(|f| f == SNAPSHOT_REMOTE_FEATURE))
            .unwrap_or(false);
        if supported {
            return Ok(());
        }
        let device = self.peer_label(remote).await;
        Err(anyhow!(crate::msgs::t_cli(
            "cmd.snapshot.remote.updatePeer",
            &[("device", &device)]
        )))
    }

    async fn snapshot_reply(
        &self,
        remote: &str,
        ok: bool,
        detail: Option<String>,
        text: String,
    ) -> Result<SnapshotReply> {
        if ok || !text.is_empty() {
            return Ok(SnapshotReply { ok, text });
        }
        let raw = detail.unwrap_or_else(|| "snapshot request failed".into());
        let device = self.peer_label(remote).await;
        if let Some(guidance) =
            hold_view::guidance_text_with_local(&raw, &device, &self.self_id().await)
        {
            return Err(anyhow!(guidance));
        }
        // EN: Unknown details come from the peer, so they travel as page-derived text.
        Ok(SnapshotReply {
            ok: false,
            text: raw,
        })
    }

    pub async fn snapshot_query_on(
        &self,
        from: &str,
        remote: &str,
        op: SyncSnapshotQueryOp,
        locale: &str,
    ) -> Result<SnapshotReply> {
        if self.is_daemon_proxy() {
            return hub_rpc::snapshot_query_on(from, remote, op, locale).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("snapshot_query: empty remote device id"));
        }
        self.require_snapshot_remote(remote).await?;
        const SNAPSHOT_STREAM_TIMEOUT_MS: u64 = 90_000;
        let id = new_id("snapq");
        let (done, rx) = oneshot::channel();
        let session = {
            let mut guard = self.inner.lock().await;
            let session = guard
                .by_remote
                .get(remote)
                .cloned()
                .ok_or_else(|| anyhow!("not connected to {remote}"))?;
            guard.pending_snapshot.insert(
                id.clone(),
                PendingSnapshotRpc {
                    remote: remote.to_string(),
                    text: String::new(),
                    next_seq: 0,
                    done,
                },
            );
            session
        };
        let cmd = SyncBusCommand::SnapshotQuery {
            id: id.clone(),
            from: from.to_string(),
            op,
            locale: locale.to_string(),
        };
        if let Err(err) = session.send_command(&cmd).await {
            self.inner.lock().await.pending_snapshot.remove(&id);
            return Err(anyhow!(err));
        }
        let wait = Duration::from_millis(SNAPSHOT_STREAM_TIMEOUT_MS);
        let (ok, detail, text) = match tokio::time::timeout(wait, rx).await {
            Ok(Ok(reply)) => reply,
            Ok(Err(_)) => return Err(anyhow!("RPC canceled waiting for {id}")),
            Err(_) => {
                self.inner.lock().await.pending_snapshot.remove(&id);
                return Err(anyhow!("RPC timeout waiting for {id}"));
            }
        };
        self.snapshot_reply(remote, ok, detail, text).await
    }

    pub async fn snapshot_ops_on(
        &self,
        from: &str,
        remote: &str,
        op: SyncSnapshotOp,
        locale: &str,
    ) -> Result<SnapshotReply> {
        if self.is_daemon_proxy() {
            return hub_rpc::snapshot_ops_on(from, remote, op, locale).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("snapshot_ops: empty remote device id"));
        }
        self.require_snapshot_remote(remote).await?;
        if matches!(op, SyncSnapshotOp::Scan { .. }) {
            self.require_feature(remote, "snapshot_scan").await?;
        }
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::SnapshotOps {
                    id: new_id("snapops"),
                    from: from.to_string(),
                    op,
                    locale: locale.to_string(),
                    idempotency_key: None,
                    reason: crate::security::current_reason(),
                    wait_extends: None,
                },
            )
            .await?;
        match resp {
            SyncBusCommand::SnapshotOpsResult {
                ok, detail, text, ..
            } => self.snapshot_reply(remote, ok, detail, text).await,
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    pub async fn probe_capabilities_on(
        &self,
        from: &str,
        remote: &str,
        locale: &str,
    ) -> Result<Vec<String>> {
        if self.is_daemon_proxy() {
            return hub_rpc::probe_capabilities_on(from, remote, locale).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("probe_capabilities: empty remote device id"));
        }
        let id = new_id("probe");
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::ProbeCapabilities {
                    id,
                    from: from.to_string(),
                    locale: locale.to_string(),
                },
            )
            .await?;
        match resp {
            SyncBusCommand::ProbeCapabilitiesResult {
                ok, detail, lines, ..
            } => {
                if !ok {
                    return Err(anyhow!(
                        detail.unwrap_or_else(|| "probe_capabilities failed".into())
                    ));
                }
                Ok(lines)
            }
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    pub async fn dom_list_on(
        &self,
        from: &str,
        remote: &str,
        tab_id: i64,
        scope: &str,
        flavor: &str,
        show_tag: bool,
        pattern: &str,
        scroll_scan: bool,
        scroll_step_vh: Option<u32>,
        scroll_max: Option<u32>,
        scroll_stable: Option<u32>,
        paths: bool,
    ) -> Result<Vec<String>> {
        if self.is_daemon_proxy() {
            return hub_rpc::dom_list_on(
                from,
                remote,
                tab_id,
                scope,
                flavor,
                show_tag,
                pattern,
                scroll_scan,
                scroll_step_vh,
                scroll_max,
                scroll_stable,
                paths,
            )
            .await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("dom_list: empty remote device id"));
        }
        // EN: Chunk streams need longer than a single RPC round-trip (search parity).
        // JA: チャンクストリームは単発 RPC より長い（search と揃える）。
        const DOM_STREAM_TIMEOUT_MS: u64 = 90_000;
        let id = new_id("dom");
        let (event_tx, mut event_rx) = mpsc::unbounded_channel();
        let session = {
            let mut guard = self.inner.lock().await;
            let session = guard
                .by_remote
                .get(remote)
                .cloned()
                .ok_or_else(|| anyhow!("not connected to {remote}"))?;
            guard.pending_dom.insert(
                id.clone(),
                PendingDomRpc {
                    lines: Vec::new(),
                    next_seq: 0,
                    event_tx,
                },
            );
            session
        };
        let cmd = SyncBusCommand::DomList {
            id: id.clone(),
            from: from.to_string(),
            tab_id,
            scope: scope.to_string(),
            flavor: flavor.to_string(),
            show_tag,
            pattern: pattern.to_string(),
            scroll_scan,
            scroll_step_vh,
            scroll_max,
            scroll_stable,
            paths,
        };
        if let Err(err) = session.send_command(&cmd).await {
            let mut guard = self.inner.lock().await;
            guard.pending_dom.remove(&id);
            return Err(anyhow!(err));
        }

        let wait = Duration::from_millis(DOM_STREAM_TIMEOUT_MS);
        let (ok, detail, lines) = match tokio::time::timeout(wait, event_rx.recv()).await {
            Ok(Some(DomStreamEvent::Done { ok, detail, lines })) => (ok, detail, lines),
            Ok(None) => {
                let mut guard = self.inner.lock().await;
                guard.pending_dom.remove(&id);
                return Err(anyhow!("RPC canceled waiting for {id}"));
            }
            Err(_) => {
                let mut guard = self.inner.lock().await;
                guard.pending_dom.remove(&id);
                return Err(anyhow!("RPC timeout waiting for {id}"));
            }
        };

        if !ok {
            let raw = detail.unwrap_or_else(|| "dom_list failed".into());
            let device = self.peer_label(remote).await;
            let text = hold_view::guidance_text_with_local(&raw, &device, &self.self_id().await)
                .unwrap_or(raw);
            return Err(anyhow!(text));
        }
        Ok(lines)
    }

    /**
     * EN: Peer DOM view-map JPEG + inventory (`tab -shot --device --tab`).
     * JA: peer DOM 模式図 JPEG + inventory（`tab -shot --device --tab`）。
     */
    pub async fn tab_capture_on(
        &self,
        from: &str,
        remote: &str,
        tab_id: i64,
        quality: u32,
    ) -> Result<(String, String, String)> {
        if self.is_daemon_proxy() {
            return hub_rpc::tab_capture_on(from, remote, tab_id, quality).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("tab_capture: empty remote device id"));
        }
        const TAB_CAPTURE_STREAM_TIMEOUT_MS: u64 = 90_000;
        let id = new_id("shot");
        let (event_tx, mut event_rx) = mpsc::unbounded_channel();
        let session = {
            let mut guard = self.inner.lock().await;
            let session = guard
                .by_remote
                .get(remote)
                .cloned()
                .ok_or_else(|| anyhow!("not connected to {remote}"))?;
            guard.pending_tab_capture.insert(
                id.clone(),
                PendingTabCaptureRpc {
                    mime: String::new(),
                    inventory: String::new(),
                    data_parts: Vec::new(),
                    next_seq: 0,
                    event_tx,
                },
            );
            session
        };
        let cmd = SyncBusCommand::TabCapture {
            id: id.clone(),
            from: from.to_string(),
            tab_id,
            quality,
        };
        if let Err(err) = session.send_command(&cmd).await {
            let mut guard = self.inner.lock().await;
            guard.pending_tab_capture.remove(&id);
            return Err(anyhow!(err));
        }

        let wait = Duration::from_millis(TAB_CAPTURE_STREAM_TIMEOUT_MS);
        let (ok, detail, mime, data, inventory) =
            match tokio::time::timeout(wait, event_rx.recv()).await {
                Ok(Some(TabCaptureStreamEvent::Done {
                    ok,
                    detail,
                    mime,
                    data,
                    inventory,
                })) => (ok, detail, mime, data, inventory),
                Ok(None) => {
                    let mut guard = self.inner.lock().await;
                    guard.pending_tab_capture.remove(&id);
                    return Err(anyhow!("RPC canceled waiting for {id}"));
                }
                Err(_) => {
                    let mut guard = self.inner.lock().await;
                    guard.pending_tab_capture.remove(&id);
                    return Err(anyhow!("RPC timeout waiting for {id}"));
                }
            };

        if !ok {
            let raw = detail.unwrap_or_else(|| "tab_capture failed".into());
            let device = self.peer_label(remote).await;
            let text = hold_view::guidance_text_with_local(&raw, &device, &self.self_id().await)
                .unwrap_or(raw);
            return Err(anyhow!(text));
        }
        Ok((mime, data, inventory))
    }

    pub async fn nav_control_on(
        &self,
        from: &str,
        remote: &str,
        tab_id: i64,
        op: SyncNavControlOp,
    ) -> Result<Option<String>> {
        if self.is_daemon_proxy() {
            return hub_rpc::nav_control_on(from, remote, tab_id, op).await;
        }
        let remote = remote.trim();
        if remote.is_empty() {
            return Err(anyhow!("nav_control: empty remote device id"));
        }
        if matches!(op, SyncNavControlOp::Scroll { .. }) {
            self.require_feature(remote, "nav_scroll").await?;
        }
        let id = new_id("nav");
        let resp = self
            .request_on(
                remote,
                SyncBusCommand::NavControl {
                    id,
                    from: from.to_string(),
                    tab_id,
                    op,
                    idempotency_key: None,
                    reason: crate::security::current_reason(),
                    wait_extends: None,
                },
            )
            .await?;
        match resp {
            SyncBusCommand::NavControlResult { ok, detail, .. } => {
                if !ok {
                    return Err(anyhow!(
                        detail.unwrap_or_else(|| "nav_control failed".into())
                    ));
                }
                Ok(detail)
            }
            other => Err(anyhow!("unexpected reply: {other:?}")),
        }
    }

    /**
     * EN: Peer search with optional progress callback (chunk / peer boundaries).
     *     `remote_filter`: `None` = all connected; `Some(ids)` = those remotes only.
     * JA: 進捗コールバック付き peer search。`remote_filter` が `None` なら全接続、
     *     `Some(ids)` なら指定 peer のみ（取得元の選択）。
     */
    pub async fn search_query_with_progress<F>(
        &self,
        from: &str,
        dispatch_line: String,
        remote_filter: Option<Vec<String>>,
        mut on_progress: F,
    ) -> Result<Vec<PeerTaggedSearchHit>>
    where
        F: FnMut(SearchProgress),
    {
        if self.is_daemon_proxy() {
            // EN: Progress bar omitted over hub-rpc — one Done snapshot after completion.
            let hits = hub_rpc::search_query(from, dispatch_line, remote_filter.clone()).await?;
            on_progress(SearchProgress {
                peer_id: String::new(),
                peer_index: 0,
                peer_total: 1,
                hits_so_far: hits.len(),
                chunk_seq: None,
                detail: None,
                phase: SearchProgressPhase::Done,
            });
            return Ok(hits);
        }
        let remotes = if let Some(filter) = remote_filter {
            if filter.is_empty() {
                return Err(anyhow!("no search target peers"));
            }
            filter
        } else {
            let all = self.connected_ids().await;
            if all.is_empty() {
                return Err(anyhow!("no connected peers"));
            }
            all
        };
        // EN: Chunk streams need longer than a single RPC round-trip (parity with extension).
        // JA: チャンクストリームは単発 RPC より長い（拡張側と揃える）。
        const SEARCH_STREAM_TIMEOUT_MS: u64 = 90_000;
        let peer_total = remotes.len();
        let mut all_hits = Vec::new();
        for (peer_index, remote) in remotes.into_iter().enumerate() {
            on_progress(SearchProgress {
                peer_id: remote.clone(),
                peer_index,
                peer_total,
                hits_so_far: 0,
                chunk_seq: None,
                detail: None,
                phase: SearchProgressPhase::Querying,
            });
            let id = new_id("search");
            let (event_tx, mut event_rx) = mpsc::unbounded_channel();
            let session = {
                let mut guard = self.inner.lock().await;
                let session = guard
                    .by_remote
                    .get(&remote)
                    .cloned()
                    .ok_or_else(|| anyhow!("not connected to {remote}"))?;
                guard.pending_search.insert(
                    id.clone(),
                    PendingSearchRpc {
                        hits: Vec::new(),
                        next_seq: 0,
                        event_tx,
                    },
                );
                session
            };
            let cmd = SyncBusCommand::SearchQuery {
                id: id.clone(),
                from: from.to_string(),
                dispatch_line: dispatch_line.clone(),
            };
            if let Err(err) = session.send_command(&cmd).await {
                let mut guard = self.inner.lock().await;
                guard.pending_search.remove(&id);
                return Err(anyhow!(err));
            }

            let deadline =
                tokio::time::Instant::now() + Duration::from_millis(SEARCH_STREAM_TIMEOUT_MS);
            let (ok, detail, hits) = loop {
                let left = deadline.saturating_duration_since(tokio::time::Instant::now());
                if left.is_zero() {
                    let mut guard = self.inner.lock().await;
                    guard.pending_search.remove(&id);
                    return Err(anyhow!("search RPC timeout waiting for {id}"));
                }
                match tokio::time::timeout(left, event_rx.recv()).await {
                    Ok(Some(SearchStreamEvent::Progress {
                        seq,
                        hits_so_far,
                        detail,
                    })) => {
                        on_progress(SearchProgress {
                            peer_id: remote.clone(),
                            peer_index,
                            peer_total,
                            hits_so_far,
                            chunk_seq: Some(seq),
                            detail,
                            phase: SearchProgressPhase::Receiving,
                        });
                    }
                    Ok(Some(SearchStreamEvent::Done { ok, detail, hits })) => {
                        break (ok, detail, hits);
                    }
                    Ok(None) => {
                        let mut guard = self.inner.lock().await;
                        guard.pending_search.remove(&id);
                        return Err(anyhow!("search RPC canceled waiting for {id}"));
                    }
                    Err(_) => {
                        let mut guard = self.inner.lock().await;
                        guard.pending_search.remove(&id);
                        return Err(anyhow!("search RPC timeout waiting for {id}"));
                    }
                }
            };

            if !ok {
                eprintln!(
                    "warn: search on {remote} failed: {}",
                    detail.clone().unwrap_or_default()
                );
                on_progress(SearchProgress {
                    peer_id: remote.clone(),
                    peer_index,
                    peer_total,
                    hits_so_far: 0,
                    chunk_seq: None,
                    detail,
                    phase: SearchProgressPhase::Failed,
                });
                continue;
            }
            if let Some(ref d) = detail {
                if d.contains("truncated") {
                    eprintln!("warn: search on {remote} truncated: {d}");
                }
            }
            let hits_len = hits.len();
            on_progress(SearchProgress {
                peer_id: remote.clone(),
                peer_index,
                peer_total,
                hits_so_far: hits_len,
                chunk_seq: None,
                detail,
                phase: SearchProgressPhase::Done,
            });
            let peer_display_name = {
                let guard = self.inner.lock().await;
                guard
                    .display_by_remote
                    .get(&remote)
                    .cloned()
                    .unwrap_or_else(|| remote.clone())
            };
            for hit in hits {
                all_hits.push(PeerTaggedSearchHit {
                    peer_device_id: remote.clone(),
                    peer_display_name: peer_display_name.clone(),
                    hit,
                });
            }
        }
        Ok(all_hits)
    }

    async fn connected_ids(&self) -> Vec<String> {
        let guard = self.inner.lock().await;
        let mut ids: Vec<String> = guard.connected.iter().cloned().collect();
        ids.sort();
        ids
    }
}

fn spawn_forwarder(
    via_remote: String,
    mut events: mpsc::UnboundedReceiver<PeerSessionEvent>,
    tx: mpsc::UnboundedSender<TaggedEvent>,
) {
    tokio::spawn(async move {
        while let Some(event) = events.recv().await {
            if tx
                .send(TaggedEvent {
                    via_remote: via_remote.clone(),
                    event,
                })
                .is_err()
            {
                break;
            }
        }
    });
}

async fn dispatch_loop(
    inner: Arc<Mutex<HubInner>>,
    mut events: mpsc::UnboundedReceiver<TaggedEvent>,
) {
    while let Some(tagged) = events.recv().await {
        match tagged.event {
            PeerSessionEvent::ConnectionState(state) => {
                // EN: Skip checking/connecting noise; ExternalPrinter keeps BMXt> caret.
                if state == "connected" || state == "failed" || state == "closed" {
                    crate::repl_log::line(&format!("connection[{}]: {state}", tagged.via_remote));
                }
                let mut changed = false;
                let mut drop_session: Option<Arc<PeerSession>> = None;
                let mut became_idle = false;
                let mut grace_gen: Option<u64> = None;
                let shutting_down;
                {
                    let mut guard = inner.lock().await;
                    shutting_down = guard.shutting_down;
                    if state == "connected" {
                        guard.disconnect_grace.remove(&tagged.via_remote);
                        changed = guard.connected.insert(tagged.via_remote.clone());
                    } else if state == "disconnected" {
                        // EN: Keep the session and connected membership during DISCONNECTED_GRACE_MS
                        //     (browser maps this to signaling and waits the same grace).
                        // JA: DISCONNECTED_GRACE_MS のあいだはセッションと connected を残す
                        //     （ブラウザは signaling に写して同じ猶予を待つ）。
                        if !guard.disconnect_grace.contains_key(&tagged.via_remote) {
                            guard.disconnect_grace_gen =
                                guard.disconnect_grace_gen.saturating_add(1);
                            let gen = guard.disconnect_grace_gen;
                            guard
                                .disconnect_grace
                                .insert(tagged.via_remote.clone(), gen);
                            grace_gen = Some(gen);
                        }
                    } else if state == "failed" || state == "closed" {
                        guard.disconnect_grace.remove(&tagged.via_remote);
                        changed = guard.connected.remove(&tagged.via_remote);
                        guard.offer_busy_until.remove(&tagged.via_remote);
                        guard.peer_compat.remove(&tagged.via_remote);
                        if let Some(session) = guard.by_remote.remove(&tagged.via_remote) {
                            guard.remote_by_session.remove(&session.session_id);
                            drop_session = Some(session);
                        }
                        became_idle = changed && guard.connected.is_empty();
                    }
                }
                if let Some(gen) = grace_gen {
                    let inner_grace = Arc::clone(&inner);
                    let remote = tagged.via_remote.clone();
                    tokio::spawn(async move {
                        tokio::time::sleep(Duration::from_millis(DISCONNECTED_GRACE_MS)).await;
                        expire_disconnect_grace(inner_grace, remote, gen).await;
                    });
                }
                if let Some(session) = drop_session {
                    session.close().await;
                }
                // EN: Only when peers drop while the REPL stays up — not on quit/exit.
                if became_idle && !shutting_down {
                    let key = if crate::door::is_door_listening() {
                        "cmd.cli.door.peerTunnelClosed"
                    } else {
                        "cmd.cli.door.peerTunnelClosedPeerOnly"
                    };
                    crate::repl_log::line(&t_cli(key, &[("detail", state.as_str())]));
                }
                if changed {
                    on_connected_set_changed(Arc::clone(&inner)).await;
                }
            }
            PeerSessionEvent::IceConnectionState(state) => {
                if state == "closed" || state == "failed" || state == "disconnected" {
                    crate::repl_log::line(&format!("ice[{}]: {state}", tagged.via_remote));
                }
                if state == "disconnected" {
                    let session = {
                        let guard = inner.lock().await;
                        guard.by_remote.get(&tagged.via_remote).cloned()
                    };
                    if let Some(session) = session {
                        // EN: Match the browser: restart ICE and keep the PC.
                        // JA: ブラウザと同じく ICE を restart し、PC は残す。
                        let _ = session.restart_ice().await;
                    }
                }
            }
            PeerSessionEvent::DataChannelOpen => {
                crate::repl_log::line(&format!("datachannel[{}]: open", tagged.via_remote));
                let changed = {
                    let mut guard = inner.lock().await;
                    guard.connected.insert(tagged.via_remote.clone())
                };
                if changed {
                    on_connected_set_changed(Arc::clone(&inner)).await;
                }
            }
            PeerSessionEvent::Command(cmd) => {
                handle_command(Arc::clone(&inner), &tagged.via_remote, cmd).await;
            }
        }
    }
}

async fn handle_command(inner: Arc<Mutex<HubInner>>, via_remote: &str, cmd: SyncBusCommand) {
    // EN: BMXT-WIRE/2 L2 sender binding — `from` must name the DataChannel peer it arrived on.
    // JA: BMXT-WIRE/2 L2 送信元照合 — `from` は到着した DataChannel の相手と一致しなければならない。
    if cmd.from() != via_remote {
        crate::repl_log::line(&format!(
            "bmxt-wire: drop {} (from {} != via {via_remote})",
            cmd.type_name(),
            cmd.from()
        ));
        return;
    }
    // EN: search/dom result+chunk → pending_* (accumulate until eof).
    // JA: search/dom 結果は pending_* で eof まで蓄積する。
    match &cmd {
        SyncBusCommand::SearchQueryResult {
            reply_to,
            ok,
            detail,
            hits,
            ..
        } => {
            let mut guard = inner.lock().await;
            if let Some(pending) = guard.pending_search.remove(reply_to) {
                let _ = pending.event_tx.send(SearchStreamEvent::Done {
                    ok: *ok,
                    detail: detail.clone(),
                    hits: hits.clone(),
                });
                return;
            }
        }
        SyncBusCommand::SearchQueryChunk {
            reply_to,
            ok,
            detail,
            seq,
            eof,
            hits,
            ..
        } => {
            let mut guard = inner.lock().await;
            if guard.pending_search.contains_key(reply_to) {
                if let Some(pending) = guard.pending_search.get_mut(reply_to) {
                    if *seq == pending.next_seq {
                        pending.hits.extend(hits.iter().cloned());
                        pending.next_seq = seq.saturating_add(1);
                    }
                    let hits_so_far = pending.hits.len();
                    let _ = pending.event_tx.send(SearchStreamEvent::Progress {
                        seq: *seq,
                        hits_so_far,
                        detail: detail.clone(),
                    });
                }
                if *eof || !*ok {
                    if let Some(pending) = guard.pending_search.remove(reply_to) {
                        let _ = pending.event_tx.send(SearchStreamEvent::Done {
                            ok: *ok,
                            detail: detail.clone(),
                            hits: pending.hits,
                        });
                    }
                }
                return;
            }
        }
        SyncBusCommand::DomListResult {
            reply_to,
            ok,
            detail,
            lines,
            ..
        } => {
            let mut guard = inner.lock().await;
            if let Some(pending) = guard.pending_dom.remove(reply_to) {
                let _ = pending.event_tx.send(DomStreamEvent::Done {
                    ok: *ok,
                    detail: detail.clone(),
                    lines: lines.clone(),
                });
                return;
            }
        }
        SyncBusCommand::DomListChunk {
            reply_to,
            ok,
            detail,
            seq,
            eof,
            lines,
            ..
        } => {
            let mut guard = inner.lock().await;
            if guard.pending_dom.contains_key(reply_to) {
                if let Some(pending) = guard.pending_dom.get_mut(reply_to) {
                    if *seq == pending.next_seq {
                        pending.lines.extend(lines.iter().cloned());
                        pending.next_seq = seq.saturating_add(1);
                    }
                }
                if *eof || !*ok {
                    if let Some(pending) = guard.pending_dom.remove(reply_to) {
                        let _ = pending.event_tx.send(DomStreamEvent::Done {
                            ok: *ok,
                            detail: detail.clone(),
                            lines: pending.lines,
                        });
                    }
                }
                return;
            }
        }
        SyncBusCommand::SnapshotQueryResult {
            reply_to,
            ok,
            detail,
            text,
            ..
        } => {
            let mut guard = inner.lock().await;
            let from_target = guard
                .pending_snapshot
                .get(reply_to)
                .map(|pending| pending.remote == via_remote)
                .unwrap_or(false);
            if from_target {
                if let Some(pending) = guard.pending_snapshot.remove(reply_to) {
                    let _ = pending.done.send((*ok, detail.clone(), text.clone()));
                }
                return;
            }
        }
        SyncBusCommand::SnapshotQueryChunk {
            reply_to,
            ok,
            detail,
            seq,
            eof,
            text,
            ..
        } => {
            let mut guard = inner.lock().await;
            let from_target = guard
                .pending_snapshot
                .get(reply_to)
                .map(|pending| pending.remote == via_remote)
                .unwrap_or(false);
            if from_target {
                let mut failure: Option<&str> = None;
                if let Some(pending) = guard.pending_snapshot.get_mut(reply_to) {
                    if *seq != pending.next_seq {
                        failure = Some("out_of_order");
                    } else if pending.text.len() + text.len() > SNAPSHOT_QUERY_MAX_BYTES {
                        failure = Some("too_large");
                    } else {
                        pending.text.push_str(text);
                        pending.next_seq = seq.saturating_add(1);
                    }
                }
                if failure.is_some() || *eof || !*ok {
                    if let Some(pending) = guard.pending_snapshot.remove(reply_to) {
                        let reply = match failure {
                            Some(reason) => (false, Some(reason.to_string()), String::new()),
                            None if !*ok => (false, detail.clone(), String::new()),
                            None => (true, detail.clone(), pending.text),
                        };
                        let _ = pending.done.send(reply);
                    }
                }
                return;
            }
        }
        SyncBusCommand::TabCaptureResult {
            reply_to,
            ok,
            detail,
            mime,
            data,
            inventory,
            ..
        } => {
            let mut guard = inner.lock().await;
            if let Some(pending) = guard.pending_tab_capture.remove(reply_to) {
                let _ = pending.event_tx.send(TabCaptureStreamEvent::Done {
                    ok: *ok,
                    detail: detail.clone(),
                    mime: mime.clone(),
                    data: data.clone(),
                    inventory: inventory.clone(),
                });
                return;
            }
        }
        SyncBusCommand::TabCaptureChunk {
            reply_to,
            ok,
            detail,
            seq,
            eof,
            mime,
            data,
            inventory,
            ..
        } => {
            let mut guard = inner.lock().await;
            if guard.pending_tab_capture.contains_key(reply_to) {
                if let Some(pending) = guard.pending_tab_capture.get_mut(reply_to) {
                    if *seq == pending.next_seq {
                        if *seq == 0 && !mime.is_empty() {
                            pending.mime = mime.clone();
                        }
                        if *seq == 0 && !inventory.is_empty() {
                            pending.inventory = inventory.clone();
                        }
                        pending.data_parts.push(data.clone());
                        pending.next_seq = seq.saturating_add(1);
                    }
                }
                if *eof || !*ok {
                    if let Some(pending) = guard.pending_tab_capture.remove(reply_to) {
                        let _ = pending.event_tx.send(TabCaptureStreamEvent::Done {
                            ok: *ok,
                            detail: detail.clone(),
                            mime: pending.mime,
                            data: pending.data_parts.concat(),
                            inventory: pending.inventory,
                        });
                    }
                }
                return;
            }
        }
        SyncBusCommand::HoldNotice {
            from,
            hold_for,
            state,
            wait_ms,
            ..
        } => {
            // EN: Informational only — the final outcome still arrives as the normal *_result.
            let mut guard = inner.lock().await;
            let mut newly_held = false;
            if let Some(pending) = guard.pending_rpc.get_mut(hold_for.as_str()) {
                if pending.remote == via_remote && from == via_remote && state == "held" {
                    newly_held = !pending.held;
                    pending.held = true;
                }
                // EN: The user is answering this request in the receiver's approval picker.
                if pending.remote == via_remote && from == via_remote && state == "paused" {
                    if let Some(wait_ms) = wait_ms {
                        let extra = send_policy::paused_reply_timeout_ms(*wait_ms);
                        pending.held = true;
                        pending.extend_to =
                            Some(tokio::time::Instant::now() + Duration::from_millis(extra));
                    }
                }
            }
            if newly_held {
                let device = guard
                    .display_by_remote
                    .get(via_remote)
                    .cloned()
                    .unwrap_or_else(|| via_remote.to_string());
                drop(guard);
                crate::repl_log::line(&hold_view::held_text(&device));
            }
            return;
        }
        _ => {}
    }

    if let Some(reply_to) = reply_to_of(&cmd) {
        let mut guard = inner.lock().await;
        let from_target = guard
            .pending_rpc
            .get(reply_to)
            .map(|pending| pending.remote == via_remote)
            .unwrap_or(false);
        if from_target {
            if let Some(pending) = guard.pending_rpc.remove(reply_to) {
                let _ = pending.tx.send(cmd);
            }
            return;
        }
    }

    match cmd {
        SyncBusCommand::Ping { id, .. } => {
            let (self_id, session) = {
                let guard = inner.lock().await;
                let session = guard.by_remote.get(via_remote).cloned();
                (guard.self_id.clone(), session)
            };
            let Some(session) = session else {
                return;
            };
            let ack = SyncBusCommand::Ack {
                id: new_id("ack"),
                reply_to: id,
                from: self_id,
                at: chrono::Utc::now().timestamp_millis(),
            };
            let _ = session.send_command(&ack).await;
        }
        SyncBusCommand::TabsList { id, .. } => {
            // EN: CLI has no browser tabs — reply empty success so extension --peers does not hang.
            let (self_id, session) = {
                let guard = inner.lock().await;
                let session = guard.by_remote.get(via_remote).cloned();
                (guard.self_id.clone(), session)
            };
            let Some(session) = session else {
                return;
            };
            let reply = SyncBusCommand::TabsListResult {
                id: new_id("tabs-r"),
                reply_to: id,
                from: self_id,
                ok: true,
                detail: None,
                rows: Vec::new(),
            };
            let _ = session.send_command(&reply).await;
        }
        SyncBusCommand::OpenTabs { id, .. } => {
            reply_fail_open(inner, via_remote, id).await;
        }
        SyncBusCommand::TabsOps { id, .. } => {
            reply_fail_ops(inner, via_remote, id).await;
        }
        SyncBusCommand::BookmarksImport { id, .. } => {
            reply_fail_bookmarks_import(inner, via_remote, id).await;
        }
        SyncBusCommand::BookmarksOps { id, .. } => {
            reply_fail_bookmarks_ops(inner, via_remote, id).await;
        }
        SyncBusCommand::SettingsApply { id, .. } => {
            reply_fail_settings_apply(inner, via_remote, id).await;
        }
        SyncBusCommand::ProbeCapabilities { id, .. } => {
            reply_fail_probe(inner, via_remote, id).await;
        }
        SyncBusCommand::DomList { id, .. } => {
            reply_fail_dom_list(inner, via_remote, id).await;
        }
        SyncBusCommand::SnapshotQuery { id, .. } => {
            reply_fail_snapshot(inner, via_remote, id, false).await;
        }
        SyncBusCommand::SnapshotOps { id, .. } => {
            reply_fail_snapshot(inner, via_remote, id, true).await;
        }
        SyncBusCommand::NavControl { id, .. } => {
            reply_fail_nav_control(inner, via_remote, id).await;
        }
        SyncBusCommand::SearchQuery {
            id, dispatch_line, ..
        } => {
            // EN: CLI has no browser inventory. `search_query` searches CLI-managed
            //     bridge snapshots (BMXT-WIRE/2 L5). Other scopes return empty success
            //     so extension `--peers` is not reported as a failed browser.
            // JA: CLI にブラウザ在庫は無い。`search_query` は CLI 管轄の bridge snapshot を検索する。
            //     他スコープは空の成功を返し、拡張の `--peers` を失敗扱いにしない。
            reply_bridge_search(inner, via_remote, id, dispatch_line).await;
        }
        SyncBusCommand::StorageBridgePut {
            id,
            from,
            browser,
            transfer_id,
            rel_path,
            seq,
            total,
            data,
            ..
        } => {
            let hub = BusClient {
                inner: Arc::clone(&inner),
                tabs_changed_tx: {
                    let guard = inner.lock().await;
                    guard.tabs_changed_tx.clone()
                },
                daemon_proxy: None,
            };
            crate::storage_bridge::handle_put(
                &hub,
                via_remote,
                id,
                from,
                browser,
                transfer_id,
                rel_path,
                seq,
                total,
                data,
            )
            .await;
        }
        SyncBusCommand::StorageBridgeGet {
            id,
            browser,
            rel_path,
            ..
        } => {
            let hub = BusClient {
                inner: Arc::clone(&inner),
                tabs_changed_tx: {
                    let guard = inner.lock().await;
                    guard.tabs_changed_tx.clone()
                },
                daemon_proxy: None,
            };
            crate::storage_bridge::handle_get(&hub, via_remote, id, browser, rel_path).await;
        }
        SyncBusCommand::StorageBridgeList { id, browser, .. } => {
            let hub = BusClient {
                inner: Arc::clone(&inner),
                tabs_changed_tx: {
                    let guard = inner.lock().await;
                    guard.tabs_changed_tx.clone()
                },
                daemon_proxy: None,
            };
            crate::storage_bridge::handle_list(&hub, via_remote, id, browser).await;
        }
        SyncBusCommand::SnapshotFileStage {
            id,
            from,
            browser,
            transfer_id,
            file_name,
            seq,
            total,
            data,
            ..
        } => {
            let hub = BusClient {
                inner: Arc::clone(&inner),
                tabs_changed_tx: {
                    let guard = inner.lock().await;
                    guard.tabs_changed_tx.clone()
                },
                daemon_proxy: None,
            };
            crate::snapshot_file_open::handle_stage(
                &hub,
                via_remote,
                id,
                from,
                browser,
                transfer_id,
                file_name,
                seq,
                total,
                data,
            )
            .await;
        }
        SyncBusCommand::FileTransferBegin { .. }
        | SyncBusCommand::FileTransferChunk { .. }
        | SyncBusCommand::FileTransferAbort { .. }
        | SyncBusCommand::FileTransferGet { .. } => {
            let hub = BusClient {
                inner: Arc::clone(&inner),
                tabs_changed_tx: {
                    let guard = inner.lock().await;
                    guard.tabs_changed_tx.clone()
                },
                daemon_proxy: None,
            };
            crate::file_transfer::handle(&hub, via_remote, cmd).await;
        }
        SyncBusCommand::SnapshotFileOpen {
            id,
            browser,
            store,
            path,
            ..
        } => {
            let hub = BusClient {
                inner: Arc::clone(&inner),
                tabs_changed_tx: {
                    let guard = inner.lock().await;
                    guard.tabs_changed_tx.clone()
                },
                daemon_proxy: None,
            };
            crate::snapshot_file_open::handle_open(&hub, via_remote, id, browser, store, path)
                .await;
        }
        SyncBusCommand::MeshPeers { peers, from, .. } => {
            handle_mesh_peers(inner, via_remote, from, peers).await;
        }
        SyncBusCommand::MeshSignal { .. } => {
            handle_mesh_signal(inner, via_remote, cmd).await;
        }
        SyncBusCommand::PeerAnnounce {
            from,
            wire_protocol,
            product_version,
            features,
            browser,
            ..
        } => {
            handle_peer_announce(
                inner,
                via_remote,
                from,
                wire_protocol,
                product_version,
                features,
                browser,
            )
            .await;
        }
        SyncBusCommand::TabsChanged { from, first, .. } => {
            let notice = TabsChangedNotice {
                from,
                first: if first.trim().is_empty() {
                    TABS_CHANGED_FIRST_TAB.to_string()
                } else {
                    first
                },
            };
            if notice.targets_tab_picker() {
                let tx = {
                    let mut guard = inner.lock().await;
                    guard.tabs_changed_gen = guard.tabs_changed_gen.saturating_add(1);
                    if guard.tabs_changed_pending.len() < 64 {
                        guard.tabs_changed_pending.push(notice.clone());
                    }
                    guard.tabs_changed_tx.clone()
                };
                let _ = tx.send(notice);
            }
        }
        _ => {}
    }
}

async fn reply_fail_open(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::OpenTabsResult {
        id: new_id("open-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
        opened_urls: Vec::new(),
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_ops(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::TabsOpsResult {
        id: new_id("ops-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_bookmarks_import(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::BookmarksImportResult {
        id: new_id("bmimp-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
        created: 0,
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_bookmarks_ops(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::BookmarksOpsResult {
        id: new_id("bmops-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_settings_apply(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::SettingsApplyResult {
        id: new_id("setap-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
        applied: false,
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_snapshot(
    inner: Arc<Mutex<HubInner>>,
    via_remote: &str,
    id: String,
    change: bool,
) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = if change {
        SyncBusCommand::SnapshotOpsResult {
            id: new_id("snapops-r"),
            reply_to: id,
            from: self_id,
            ok: false,
            detail: Some(CLI_NO_BROWSER.into()),
            text: String::new(),
        }
    } else {
        SyncBusCommand::SnapshotQueryResult {
            id: new_id("snapq-r"),
            reply_to: id,
            from: self_id,
            ok: false,
            detail: Some(CLI_NO_BROWSER.into()),
            text: String::new(),
        }
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_probe(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::ProbeCapabilitiesResult {
        id: new_id("probe-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
        lines: Vec::new(),
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_dom_list(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::DomListResult {
        id: new_id("dom-r"),
        reply_to: id,
        from: self_id,
        ok: false,
        detail: Some(CLI_NO_BROWSER.into()),
        lines: Vec::new(),
    };
    let _ = session.send_command(&reply).await;
}

async fn reply_fail_nav_control(inner: Arc<Mutex<HubInner>>, via_remote: &str, id: String) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let reply = SyncBusCommand::nav_control_result_basic(
        new_id("nav-r"),
        id,
        self_id,
        false,
        Some(CLI_NO_BROWSER.into()),
    );
    let _ = session.send_command(&reply).await;
}

async fn reply_bridge_search(
    inner: Arc<Mutex<HubInner>>,
    via_remote: &str,
    id: String,
    dispatch_line: String,
) {
    let (self_id, session) = {
        let guard = inner.lock().await;
        (
            guard.self_id.clone(),
            guard.by_remote.get(via_remote).cloned(),
        )
    };
    let Some(session) = session else {
        return;
    };
    let answer = match crate::config::CliConfig::config_dir() {
        Ok(config_dir) => {
            crate::bridge_search::search_bridge_snapshots(&config_dir, &dispatch_line)
        }
        Err(_) => crate::bridge_search::BridgeSearchAnswer {
            ok: false,
            detail: "no_config_dir".to_string(),
            hits: Vec::new(),
        },
    };
    // EN: Tiny hit sets use one result. Larger sets stream `search_query_chunk` (eof closes).
    // JA: 少ないヒットは単発結果。多いときは `search_query_chunk` で送り、eof で閉じる。
    if answer.hits.len() <= 50 {
        let reply = SyncBusCommand::SearchQueryResult {
            id: new_id("search-r"),
            reply_to: id,
            from: self_id,
            ok: answer.ok,
            detail: Some(answer.detail),
            hits: answer.hits,
        };
        let _ = session.send_command(&reply).await;
        return;
    }
    let chunk_size = 25;
    let total = answer.hits.len().div_ceil(chunk_size);
    for (seq, chunk) in answer.hits.chunks(chunk_size).enumerate() {
        let eof = seq + 1 == total;
        let reply = SyncBusCommand::SearchQueryChunk {
            id: new_id("search-c"),
            reply_to: id.clone(),
            from: self_id.clone(),
            ok: answer.ok,
            detail: Some(format!(
                "{};chunk={}/{};hits={}",
                answer.detail,
                seq + 1,
                total,
                answer.hits.len()
            )),
            seq: seq as u32,
            eof,
            hits: chunk.to_vec(),
        };
        let _ = session.send_command(&reply).await;
    }
}

fn busy_set(guard: &mut HubInner) -> HashSet<String> {
    let now = Instant::now();
    guard.offer_busy_until.retain(|_, until| *until > now);
    let mut set = guard
        .offer_busy_until
        .keys()
        .cloned()
        .collect::<HashSet<_>>();
    // EN: Only live DataChannel peers block remesh — not every by_remote zombie.
    // JA: 生存 DataChannel の peer だけ remesh を止める（by_remote ゾンビは含めない）。
    for id in &guard.connected {
        set.insert(id.clone());
    }
    set
}

async fn send_to(inner: &HubInner, remote_id: &str, cmd: &SyncBusCommand) -> bool {
    let Some(session) = inner.by_remote.get(remote_id) else {
        return false;
    };
    session.send_command(cmd).await.is_ok()
}

/** EN: Send our connected set to `neighbor_id`; returns how many peers were announced. */
async fn announce_to_neighbor(inner: Arc<Mutex<HubInner>>, neighbor_id: &str) -> usize {
    let (command, count) = {
        let guard = inner.lock().await;
        let connected: Vec<String> = guard.connected.iter().cloned().collect();
        let peers = peers_to_announce(&guard.self_id, neighbor_id, &connected);
        let named: Vec<MeshPeerEntry> = peers
            .into_iter()
            .map(|device_id| {
                let display_name = guard
                    .display_by_remote
                    .get(&device_id)
                    .cloned()
                    .unwrap_or_else(|| device_id.clone());
                MeshPeerEntry {
                    device_id,
                    display_name,
                }
            })
            .collect();
        let count = named.len();
        let command = SyncBusCommand::MeshPeers {
            id: new_id("mesh-peers"),
            from: guard.self_id.clone(),
            peers: named,
        };
        (command, count)
    };
    let guard = inner.lock().await;
    let _ = send_to(&guard, neighbor_id, &command).await;
    count
}

async fn send_peer_announce(inner: Arc<Mutex<HubInner>>, neighbor_id: &str) {
    let command = {
        let guard = inner.lock().await;
        SyncBusCommand::PeerAnnounce {
            id: new_id("peer-announce"),
            from: guard.self_id.clone(),
            wire_protocol: BMXT_WIRE_PROTOCOL,
            product_version: env!("CARGO_PKG_VERSION").to_string(),
            features: BMXT_COMPAT_FEATURES
                .iter()
                .map(|s| (*s).to_string())
                .collect(),
            capabilities: None,
            browser: None,
            display_name: None,
        }
    };
    let guard = inner.lock().await;
    let _ = send_to(&guard, neighbor_id, &command).await;
}

async fn handle_peer_announce(
    inner: Arc<Mutex<HubInner>>,
    via_remote: &str,
    from: String,
    wire_protocol: u32,
    product_version: String,
    features: Vec<String>,
    browser: Option<String>,
) {
    let device_id = if from.trim().len() >= 8 {
        from.trim().to_string()
    } else {
        via_remote.trim().to_string()
    };
    if device_id.len() < 8 {
        return;
    }
    let advert = CompatAdvert {
        wire_protocol: Some(wire_protocol),
        product_version: {
            let trimmed = product_version.trim();
            if trimmed.is_empty() {
                None
            } else {
                Some(trimmed.to_string())
            }
        },
        features: Some(normalize_peer_features(&features)),
    };
    let verdict = evaluate_compat(&advert);
    {
        let mut guard = inner.lock().await;
        guard.peer_compat.insert(device_id.clone(), advert);
        if let Some(kind) = browser.as_deref() {
            if bmxt_ui_settings::is_known_bridge_browser(kind) {
                guard
                    .peer_browser
                    .insert(device_id.clone(), kind.to_string());
            }
        }
        let label = guard
            .display_by_remote
            .get(&device_id)
            .cloned()
            .unwrap_or_else(|| device_id.clone());
        remember_peer(&mut guard, &device_id, &label).await;
        drop(guard);
        log_compat_verdict(&device_id, &label, &verdict);
    }
}

fn log_compat_verdict(device_id: &str, label: &str, verdict: &CompatVerdict) {
    let peer = if label.trim().is_empty() {
        device_id
    } else {
        label
    };
    if verdict.ok {
        return;
    }
    if verdict.legacy_peer {
        crate::repl_log::line(&t_cli("cmd.sync.compat.warn.legacy", &[("peer", peer)]));
    }
    if verdict.wire_mismatch {
        crate::repl_log::line(&t_cli(
            "cmd.sync.compat.warn.wire",
            &[
                ("local", &BMXT_WIRE_PROTOCOL.to_string()),
                (
                    "peerWire",
                    &verdict
                        .peer_wire_protocol
                        .map(|w| w.to_string())
                        .unwrap_or_else(|| "?".into()),
                ),
                ("peer", peer),
            ],
        ));
    }
    if !verdict.missing_features.is_empty() {
        let features = verdict.missing_features.join(", ");
        crate::repl_log::line(&t_cli(
            "cmd.sync.compat.warn.features",
            &[("features", features.as_str()), ("peer", peer)],
        ));
    }
}

async fn expire_disconnect_grace(inner: Arc<Mutex<HubInner>>, remote: String, gen: u64) {
    let (drop_session, changed, became_idle, shutting_down) = {
        let mut guard = inner.lock().await;
        if guard.disconnect_grace.get(&remote) != Some(&gen) {
            return;
        }
        guard.disconnect_grace.remove(&remote);
        let changed = guard.connected.remove(&remote);
        guard.offer_busy_until.remove(&remote);
        guard.peer_compat.remove(&remote);
        let drop_session = if let Some(session) = guard.by_remote.remove(&remote) {
            guard.remote_by_session.remove(&session.session_id);
            Some(session)
        } else {
            None
        };
        let became_idle = changed && guard.connected.is_empty();
        (drop_session, changed, became_idle, guard.shutting_down)
    };
    if let Some(session) = drop_session {
        session.close().await;
    }
    if became_idle && !shutting_down {
        let key = if crate::door::is_door_listening() {
            "cmd.cli.door.peerTunnelClosed"
        } else {
            "cmd.cli.door.peerTunnelClosedPeerOnly"
        };
        crate::repl_log::line(&t_cli(key, &[("detail", "disconnected")]));
    }
    if changed {
        on_connected_set_changed(inner).await;
    }
}

async fn on_connected_set_changed(inner: Arc<Mutex<HubInner>>) {
    let (newcomers, existing, dropped) = {
        let mut guard = inner.lock().await;
        let connected: Vec<String> = guard.connected.iter().cloned().collect();
        let change = connected_change(&connected, &guard.last_connected_key);
        if !change.changed {
            return;
        }
        guard.last_connected_key = change.key;
        (change.newcomers, change.existing, change.dropped)
    };
    if newcomers.is_empty() && dropped.is_empty() {
        return;
    }
    for peer in &dropped {
        crate::file_transfer::drop_peer(peer).await;
    }
    crate::repl_log::line(&format!(
        "mesh: connected set changed; newcomers={} dropped={}",
        newcomers.join(","),
        dropped.join(",")
    ));
    tokio::time::sleep(Duration::from_millis(150)).await;
    for newbie in &newcomers {
        announce_to_neighbor(Arc::clone(&inner), newbie).await;
        send_peer_announce(Arc::clone(&inner), newbie).await;
    }
    for peer in &existing {
        // EN: Tell survivors about newcomers, or re-advertise after a drop.
        // JA: 新規を残存へ知らせる／脱落後に残存同士で再広告する。
        announce_to_neighbor(Arc::clone(&inner), peer).await;
    }
}

async fn remember_peer(inner: &mut HubInner, device_id: &str, display_name: &str) {
    let name = if display_name.trim().is_empty() {
        device_id.to_string()
    } else {
        display_name.trim().to_string()
    };
    inner.display_by_remote.insert(device_id.to_string(), name);
}

async fn handle_mesh_peers(
    inner: Arc<Mutex<HubInner>>,
    introducer: &str,
    _from: String,
    peers: Vec<MeshPeerEntry>,
) {
    let announced: Vec<MeshPeerAnnounce> = peers
        .into_iter()
        .take(MAX_MESH_PEERS)
        .map(|p| MeshPeerAnnounce {
            device_id: p.device_id,
            display_name: p.display_name,
        })
        .collect();
    let targets = {
        let mut guard = inner.lock().await;
        for peer in &announced {
            if peer.device_id == guard.self_id {
                continue;
            }
            guard
                .relay_by_remote
                .insert(peer.device_id.clone(), introducer.to_string());
            remember_peer(&mut guard, &peer.device_id, &peer.display_name).await;
        }
        let busy = busy_set(&mut guard);
        peers_to_offer_mesh(&guard.self_id, &announced, &|id| busy.contains(id))
    };
    for target in targets {
        start_directed_offer(
            Arc::clone(&inner),
            target.device_id,
            target.display_name,
            introducer.to_string(),
        )
        .await;
    }
    // EN: Remesh nudge — even an empty mesh_peers from a browser means "tell me siblings".
    //     Star topology: browsers only see CLI, so their announce payload is empty; the
    //     introducer must reply with its live connected set so A↔B directed mesh can start.
    // JA: remesh 促し。ブラウザは CLI しか見えないため mesh_peers が空になりがち。
    //     導入役が自分の生存 connected を送り返し、A↔B directed mesh を起動させる。
    // EN: Browsers re-nudge on every door retry (~12 s) while linked; log only replies that
    //     carry something (otherwise a lone browser floods the REPL with identical lines).
    // JA: ブラウザは接続中も door 再試行（約 12 秒）ごとに促しを送る。中身のある返信だけ
    //     ログに出す（ブラウザ 1 台だと同じ行が REPL に溢れるため）。
    let replied = announce_to_neighbor(Arc::clone(&inner), introducer).await;
    if replied > 0 || !announced.is_empty() {
        crate::repl_log::line(&format!(
            "mesh: reply announce → {introducer} (nudge; announced={}, replied={replied})",
            announced.len()
        ));
    }
}

async fn start_directed_offer(
    inner: Arc<Mutex<HubInner>>,
    remote_device_id: String,
    remote_display_name: String,
    relay_device_id: String,
) {
    {
        let mut guard = inner.lock().await;
        if remote_device_id == guard.self_id {
            return;
        }
        if busy_set(&mut guard).contains(&remote_device_id) {
            return;
        }
        guard.offer_busy_until.insert(
            remote_device_id.clone(),
            Instant::now() + MESH_OFFER_BUSY_TTL,
        );
        guard
            .relay_by_remote
            .insert(remote_device_id.clone(), relay_device_id.clone());
        remember_peer(&mut guard, &remote_device_id, &remote_display_name).await;
    }

    let (session, events) = match PeerSession::create(remote_device_id.clone(), None).await {
        Ok(pair) => pair,
        Err(err) => {
            eprintln!("mesh: create_offer session failed: {err}");
            let mut guard = inner.lock().await;
            guard.offer_busy_until.remove(&remote_device_id);
            return;
        }
    };
    let bundle = match session.create_offer().await {
        Ok(b) => b,
        Err(err) => {
            eprintln!("mesh: create_offer failed: {err}");
            let mut guard = inner.lock().await;
            guard.offer_busy_until.remove(&remote_device_id);
            return;
        }
    };

    let signal = {
        let mut guard = inner.lock().await;
        let session = Arc::new(session);
        guard
            .remote_by_session
            .insert(session.session_id.clone(), remote_device_id.clone());
        guard
            .by_remote
            .insert(remote_device_id.clone(), Arc::clone(&session));
        let event_tx = guard.event_tx.clone();
        spawn_forwarder(remote_device_id.clone(), events, event_tx);
        SyncBusCommand::MeshSignal {
            id: new_id("mesh-offer"),
            from: guard.self_id.clone(),
            target_device_id: remote_device_id.clone(),
            origin_device_id: guard.self_id.clone(),
            origin_display_name: guard.display_name.clone(),
            family_id: guard.family_id.clone(),
            role: "offer".into(),
            session_id: session.session_id.clone(),
            sdp: bundle.sdp,
            ice: bundle.ice,
        }
    };

    let sent = {
        let guard = inner.lock().await;
        send_to(&guard, &relay_device_id, &signal).await
    };
    if !sent {
        eprintln!("mesh: failed to send directed offer via {relay_device_id}");
        let mut guard = inner.lock().await;
        guard.offer_busy_until.remove(&remote_device_id);
        if let Some(session) = guard.by_remote.remove(&remote_device_id) {
            guard.remote_by_session.remove(&session.session_id);
            drop(guard);
            session.close().await;
        }
    } else {
        eprintln!("mesh: directed offer → {remote_device_id} via {relay_device_id}");
    }
}

async fn handle_mesh_signal(
    inner: Arc<Mutex<HubInner>>,
    via_remote: &str,
    command: SyncBusCommand,
) {
    let SyncBusCommand::MeshSignal {
        target_device_id,
        origin_device_id,
        origin_display_name,
        family_id,
        role,
        session_id,
        sdp,
        ice,
        ..
    } = command
    else {
        return;
    };

    // EN: Same routing rules as the extension (`bmxt_sync::mesh`, todo §38.K-5).
    // JA: 拡張と同じ経路の規則（`bmxt_sync::mesh`、todo §38.K-5）。
    let (self_id, route) = {
        let guard = inner.lock().await;
        let view = MeshSignalView {
            target_device_id: &target_device_id,
            origin_device_id: &origin_device_id,
            session_id: &session_id,
            family_id: &family_id,
            role: &role,
            sdp: &sdp,
            ice: &ice,
        };
        let own_family = if guard.family_id.is_empty() {
            None
        } else {
            Some(guard.family_id.as_str())
        };
        let ctx = MeshSignalContext {
            self_device_id: &guard.self_id,
            family_id: own_family,
            via_device_id: via_remote,
            target_live: guard.connected.contains(&target_device_id),
            origin_live: guard.connected.contains(&origin_device_id),
        };
        (guard.self_id.clone(), mesh_signal_route(&view, &ctx))
    };

    if let MeshRoute::Drop(reason) = route {
        if reason == MeshDrop::TargetNotLive {
            crate::repl_log::line(&format!(
                "mesh: hop dropped {role} origin={origin_device_id} → {target_device_id} (target not live)"
            ));
        }
        return;
    }

    // EN: One-hop forward if we are not the final target.
    if route == MeshRoute::Forward {
        let hop = SyncBusCommand::MeshSignal {
            id: new_id("mesh-hop"),
            from: self_id,
            target_device_id: target_device_id.clone(),
            origin_device_id: origin_device_id.clone(),
            origin_display_name: origin_display_name.clone(),
            family_id: family_id.clone(),
            role: role.clone(),
            session_id: session_id.clone(),
            sdp: sdp.clone(),
            ice: ice.clone(),
        };
        let guard = inner.lock().await;
        let hop_ok = send_to(&guard, &target_device_id, &hop).await;
        if hop_ok {
            crate::repl_log::line(&format!(
                "mesh: hop {role} origin={origin_device_id} → {target_device_id} via {via_remote}"
            ));
        } else {
            crate::repl_log::line(&format!(
                "mesh: hop failed {role} origin={origin_device_id} → {target_device_id} via {via_remote}"
            ));
        }
        return;
    }

    if route == MeshRoute::AcceptOffer {
        {
            let mut guard = inner.lock().await;
            remember_peer(&mut guard, &origin_device_id, &origin_display_name).await;
            guard
                .relay_by_remote
                .insert(origin_device_id.clone(), via_remote.to_string());
        }

        let (session, events) =
            match PeerSession::create(origin_device_id.clone(), Some(session_id.clone())).await {
                Ok(pair) => pair,
                Err(err) => {
                    eprintln!("mesh: accept session failed: {err}");
                    return;
                }
            };
        let bundle = match session.accept_offer(&sdp, &ice).await {
            Ok(b) => b,
            Err(err) => {
                eprintln!("mesh: accept_offer failed: {err}");
                return;
            }
        };

        let answer = {
            let mut guard = inner.lock().await;
            let session = Arc::new(session);
            guard
                .remote_by_session
                .insert(session.session_id.clone(), origin_device_id.clone());
            guard
                .by_remote
                .insert(origin_device_id.clone(), Arc::clone(&session));
            let event_tx = guard.event_tx.clone();
            spawn_forwarder(origin_device_id.clone(), events, event_tx);
            SyncBusCommand::MeshSignal {
                id: new_id("mesh-answer"),
                from: guard.self_id.clone(),
                target_device_id: origin_device_id.clone(),
                origin_device_id: guard.self_id.clone(),
                origin_display_name: guard.display_name.clone(),
                family_id: guard.family_id.clone(),
                role: "answer".into(),
                session_id: session.session_id.clone(),
                sdp: bundle.sdp,
                ice: bundle.ice,
            }
        };
        let guard = inner.lock().await;
        let _ = send_to(&guard, via_remote, &answer).await;
        eprintln!("mesh: accepted offer from {origin_device_id}; answer via {via_remote}");
        return;
    }

    // answer
    let session = {
        let guard = inner.lock().await;
        let remote = guard
            .remote_by_session
            .get(&session_id)
            .cloned()
            .unwrap_or_else(|| origin_device_id.clone());
        guard.by_remote.get(&remote).cloned()
    };
    let Some(session) = session else {
        eprintln!("mesh: answer for unknown session {session_id}");
        let mut guard = inner.lock().await;
        guard.offer_busy_until.remove(&origin_device_id);
        return;
    };
    if let Err(err) = session.apply_answer(&sdp, &ice).await {
        eprintln!("mesh: apply_answer failed: {err}");
        let mut guard = inner.lock().await;
        guard.offer_busy_until.remove(&origin_device_id);
        return;
    }
    {
        let mut guard = inner.lock().await;
        guard.offer_busy_until.remove(&origin_device_id);
        remember_peer(&mut guard, &origin_device_id, &origin_display_name).await;
        guard
            .by_remote
            .insert(origin_device_id.clone(), Arc::clone(&session));
        guard
            .remote_by_session
            .insert(session.session_id.clone(), origin_device_id.clone());
    }
    eprintln!("mesh: applied answer from {origin_device_id}");
}

fn reply_to_of(cmd: &SyncBusCommand) -> Option<&str> {
    match cmd {
        SyncBusCommand::Ack { reply_to, .. }
        | SyncBusCommand::OpenTabsResult { reply_to, .. }
        | SyncBusCommand::TabsListResult { reply_to, .. }
        | SyncBusCommand::SearchQueryResult { reply_to, .. }
        | SyncBusCommand::SearchQueryChunk { reply_to, .. }
        | SyncBusCommand::TabsOpsResult { reply_to, .. }
        | SyncBusCommand::BookmarksImportResult { reply_to, .. }
        | SyncBusCommand::BookmarksOpsResult { reply_to, .. }
        | SyncBusCommand::SettingsApplyResult { reply_to, .. }
        | SyncBusCommand::ProbeCapabilitiesResult { reply_to, .. }
        | SyncBusCommand::DomListResult { reply_to, .. }
        | SyncBusCommand::DomListChunk { reply_to, .. }
        | SyncBusCommand::TabCaptureResult { reply_to, .. }
        | SyncBusCommand::TabCaptureChunk { reply_to, .. }
        | SyncBusCommand::SnapshotOpsResult { reply_to, .. }
        | SyncBusCommand::NavControlResult { reply_to, .. } => Some(reply_to),
        _ => None,
    }
}

pub(crate) fn new_id(prefix: &str) -> String {
    let mut bytes = [0u8; 8];
    rand::thread_rng().fill_bytes(&mut bytes);
    let suffix = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes);
    format!("{prefix}-{suffix}")
}

/**
 * EN: Poll daemon hub for `tabs_changed` and fan out on the local broadcast.
 * JA: daemon hub の `tabs_changed` を poll し本地 broadcast へ流す。
 */
async fn daemon_proxy_tabs_changed_loop(
    proxy: Arc<DaemonProxyState>,
    tabs_changed_tx: broadcast::Sender<TabsChangedNotice>,
) {
    let mut epoch = 0_u64;
    loop {
        if proxy.stop.load(Ordering::SeqCst) {
            break;
        }
        tokio::time::sleep(Duration::from_millis(400)).await;
        if proxy.stop.load(Ordering::SeqCst) {
            break;
        }
        match hub_rpc::tabs_changed_poll(epoch).await {
            Ok((next_epoch, notices)) => {
                epoch = next_epoch;
                for notice in notices {
                    let _ = tabs_changed_tx.send(notice);
                }
            }
            Err(_) => {
                // EN: Door may be briefly down during daemon restart — keep polling.
            }
        }
    }
}

#[cfg(test)]
mod settings_apply_tests {
    #[test]
    fn chunks_fit_the_wire_cap_and_keep_characters_whole() {
        let document = "設定{\"a\":\"🍣\"}".repeat(20_000);
        let chunks = bmxt_text::split_utf8(&document, bmxt_sync_wire::SETTINGS_APPLY_CHUNK_BYTES)
            .expect("chunk size is above one character");
        assert!(chunks
            .iter()
            .all(|c| c.len() <= bmxt_sync_wire::SETTINGS_APPLY_CHUNK_BYTES));
        assert_eq!(chunks.concat(), document);
        const {
            assert!(
                bmxt_sync_wire::SETTINGS_APPLY_CHUNK_BYTES < bmxt_sync_wire::WIRE_SOFT_CAP_BYTES
            )
        };
    }
}
