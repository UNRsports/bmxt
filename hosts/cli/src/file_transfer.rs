//! EN: Inbound `file_transfer_*` handlers (todo §51): assemble uploads in memory, verify and
//!     commit them, and stream bridge files back to the browser.
//! JA: inbound `file_transfer_*`（todo §51）。アップロードをメモリ上で組み立て、照合して確定し、
//!     bridge のファイルをブラウザへ送り返す。

use std::collections::HashMap;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};
use std::time::{Duration, Instant};

use base64::Engine;
use bmxt_core::file_transfer::{chunk_count, is_sha256_hex, Phase, ReceiveState, CHUNK_RAW_BYTES};
use bmxt_core::snapshot_spec::is_listed_snapshot_rel_path;
use bmxt_peer_rtc::PeerSession;
use bmxt_sync_wire::{SyncBusCommand, FILE_TRANSFER_IDLE_TIMEOUT_MS};
use bmxt_ui_settings::{
    check_bridge_overwrite, delete_bridge_file, is_known_bridge_browser, is_snapshot_md_name,
    list_bridge_files, max_bytes_for_rel_path, read_bridge_file, record_snapshot_in_index,
    repair_snapshot_index, write_bridge_file, SNAPSHOT_INDEX_REL_PATH, SNAPSHOT_MD_MAX_BYTES,
};
use sha2::{Digest, Sha256};
use tokio::sync::Mutex;

use crate::bus::{new_id, BusClient};
use crate::config::CliConfig;
use crate::snapshot_open::write_open_cache_snapshot;

/// EN: Queued bytes on the DataChannel above which a download stream waits.
const STREAM_BUFFER_HIGH: usize = 256 * 1024;

#[derive(Debug, Clone, PartialEq, Eq)]
enum Target {
    Bridge,
    OpenCache,
}

#[derive(Debug, Clone)]
struct IndexFields {
    title: String,
    url: String,
    saved_at: String,
}

#[derive(Debug, Clone)]
struct Destination {
    browser: String,
    target: Target,
    path: String,
    index: Option<IndexFields>,
}

struct Upload {
    transfer_id: String,
    session_id: String,
    destination: Destination,
    sha256: String,
    state: ReceiveState,
    bytes: Vec<u8>,
    touched: Instant,
}

struct Download {
    transfer_id: String,
    stopped: Arc<AtomicBool>,
}

#[derive(Default)]
struct Transfers {
    uploads: HashMap<String, Upload>,
    downloads: HashMap<String, Download>,
}

fn transfers() -> &'static Mutex<Transfers> {
    static TRANSFERS: OnceLock<Mutex<Transfers>> = OnceLock::new();
    TRANSFERS.get_or_init(|| Mutex::new(Transfers::default()))
}

fn idle_limit() -> Duration {
    Duration::from_millis(FILE_TRANSFER_IDLE_TIMEOUT_MS)
}

fn sha256_hex(bytes: &[u8]) -> String {
    let digest = Sha256::digest(bytes);
    let mut out = String::with_capacity(64);
    for byte in digest {
        out.push_str(&format!("{byte:02x}"));
    }
    out
}

fn encode_chunk(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn decode_chunk(data: &str) -> Result<Vec<u8>, &'static str> {
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(data.as_bytes())
        .map_err(|_| "invalid_chunk")
}

fn browser_matches(announced: Option<&str>, requested: &str) -> bool {
    is_known_bridge_browser(requested) && announced == Some(requested)
}

/// EN: Drop every unfinished transfer of a peer that went away.
pub async fn drop_peer(peer: &str) {
    let mut guard = transfers().lock().await;
    guard.uploads.remove(peer);
    if let Some(download) = guard.downloads.remove(peer) {
        download.stopped.store(true, Ordering::SeqCst);
    }
}

fn expire_idle(uploads: &mut HashMap<String, Upload>, now: Instant) {
    uploads.retain(|_, upload| now.saturating_duration_since(upload.touched) < idle_limit());
}

/// EN: Watch one upload until it ends, discarding it when it stops moving.
fn watch_idle(peer: String, transfer_id: String) {
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(Duration::from_secs(5)).await;
            let mut guard = transfers().lock().await;
            expire_idle(&mut guard.uploads, Instant::now());
            let alive = guard
                .uploads
                .get(&peer)
                .is_some_and(|upload| upload.transfer_id == transfer_id);
            if !alive {
                return;
            }
        }
    });
}

fn destination_limit(destination: &Destination) -> Result<u32, &'static str> {
    let limit = match destination.target {
        Target::Bridge => max_bytes_for_rel_path(&destination.path).ok_or("path_rejected")?,
        Target::OpenCache => {
            if !is_snapshot_md_name(&destination.path) {
                return Err("path_rejected");
            }
            SNAPSHOT_MD_MAX_BYTES
        }
    };
    if destination.index.is_some()
        && (destination.target != Target::Bridge || !is_listed_snapshot_rel_path(&destination.path))
    {
        return Err("path_rejected");
    }
    u32::try_from(limit).map_err(|_| "too_large")
}

fn check_destination(config_dir: &Path, destination: &Destination) -> Result<(), String> {
    if destination.target == Target::Bridge {
        check_bridge_overwrite(config_dir, &destination.browser, &destination.path)?;
    }
    Ok(())
}

fn commit(config_dir: &Path, destination: &Destination, bytes: &[u8]) -> Result<(), String> {
    let Destination {
        browser,
        target,
        path,
        index,
    } = destination;
    match target {
        Target::OpenCache => {
            write_open_cache_snapshot(config_dir, browser, path, bytes).map(|_| ())
        }
        Target::Bridge => {
            check_bridge_overwrite(config_dir, browser, path)?;
            if bytes.is_empty() && path != "settings.json" {
                return delete_bridge_file(config_dir, browser, path).map_err(|e| e.to_string());
            }
            write_bridge_file(config_dir, browser, path, bytes).map_err(|e| e.to_string())?;
            if let Some(index) = index {
                record_snapshot_in_index(
                    config_dir,
                    browser,
                    path,
                    &index.title,
                    &index.url,
                    &index.saved_at,
                )
                .map_err(|e| e.to_string())?;
            }
            Ok(())
        }
    }
}

fn verify_and_commit(config_dir: &Path, mut upload: Upload) -> Result<(), String> {
    let matches = sha256_hex(&upload.bytes) == upload.sha256;
    upload.state.verify(matches).map_err(str::to_string)?;
    commit(config_dir, &upload.destination, &upload.bytes)
}

struct Link {
    self_id: String,
    session: Arc<PeerSession>,
}

impl Link {
    async fn send(&self, command: SyncBusCommand) -> bool {
        self.session.send_command(&command).await.is_ok()
    }

    async fn begin_result(&self, reply_to: String, result: Result<bool, String>) {
        let (ok, detail, written) = split(result);
        self.send(SyncBusCommand::FileTransferBeginResult {
            id: new_id("ftb-r"),
            reply_to,
            from: self.self_id.clone(),
            ok,
            detail,
            written,
        })
        .await;
    }

    async fn chunk_result(&self, reply_to: String, received: u32, result: Result<bool, String>) {
        let (ok, detail, written) = split(result);
        self.send(SyncBusCommand::FileTransferChunkResult {
            id: new_id("ftc-r"),
            reply_to,
            from: self.self_id.clone(),
            ok,
            detail,
            received,
            written,
        })
        .await;
    }

    async fn get_failure(&self, reply_to: String, detail: String) {
        self.send(SyncBusCommand::FileTransferGetResult {
            id: new_id("ftg-r"),
            reply_to,
            from: self.self_id.clone(),
            ok: false,
            detail: Some(detail),
            present: false,
            size: 0,
            sha256: String::new(),
            total: 0,
        })
        .await;
    }
}

fn split(result: Result<bool, String>) -> (bool, Option<String>, bool) {
    match result {
        Ok(written) => (true, None, written),
        Err(detail) => (false, Some(detail), false),
    }
}

fn config_dir() -> Result<std::path::PathBuf, String> {
    CliConfig::config_dir().map_err(|_| "no_config_dir".to_string())
}

pub async fn handle(hub: &BusClient, via_remote: &str, command: SyncBusCommand) {
    let Some((self_id, session)) = hub.session_for(via_remote).await else {
        return;
    };
    let link = Link { self_id, session };
    match command {
        SyncBusCommand::FileTransferBegin {
            id,
            browser,
            transfer_id,
            target,
            path,
            size,
            sha256,
            total,
            index_title,
            index_url,
            index_saved_at,
            ..
        } => {
            let announced = hub.peer_browser(via_remote).await;
            if !browser_matches(announced.as_deref(), &browser) {
                link.begin_result(id, Err("browser_mismatch".into())).await;
                return;
            }
            let target = match target.as_str() {
                "bridge" => Target::Bridge,
                "open_cache" => Target::OpenCache,
                _ => {
                    link.begin_result(id, Err("path_rejected".into())).await;
                    return;
                }
            };
            let index = match (index_title, index_url, index_saved_at) {
                (Some(title), Some(url), Some(saved_at)) => Some(IndexFields {
                    title,
                    url,
                    saved_at,
                }),
                (None, None, None) => None,
                _ => {
                    link.begin_result(id, Err("invalid_chunk".into())).await;
                    return;
                }
            };
            let destination = Destination {
                browser,
                target,
                path,
                index,
            };
            let result = match config_dir() {
                Ok(dir) => {
                    begin_upload(
                        &dir,
                        via_remote,
                        &link.session.session_id,
                        transfer_id,
                        destination,
                        size,
                        sha256,
                        total,
                    )
                    .await
                }
                Err(detail) => Err(detail),
            };
            link.begin_result(id, result).await;
        }
        SyncBusCommand::FileTransferChunk {
            id,
            transfer_id,
            seq,
            data,
            ..
        } => {
            let (received, result) = match config_dir() {
                Ok(dir) => {
                    accept_chunk(
                        &dir,
                        via_remote,
                        &link.session.session_id,
                        &transfer_id,
                        seq,
                        &data,
                    )
                    .await
                }
                Err(detail) => (0, Err(detail)),
            };
            link.chunk_result(id, received, result).await;
        }
        SyncBusCommand::FileTransferAbort {
            id, transfer_id, ..
        } => {
            abort(via_remote, &transfer_id).await;
            link.send(SyncBusCommand::FileTransferAbortResult {
                id: new_id("fta-r"),
                reply_to: id,
                from: link.self_id.clone(),
                ok: true,
                detail: None,
            })
            .await;
        }
        SyncBusCommand::FileTransferGet {
            id,
            browser,
            transfer_id,
            source,
            path,
            ..
        } => {
            let announced = hub.peer_browser(via_remote).await;
            if !browser_matches(announced.as_deref(), &browser) {
                link.get_failure(id, "browser_mismatch".into()).await;
                return;
            }
            let loaded = config_dir().and_then(|dir| load_source(&dir, &browser, &source, &path));
            let bytes = match loaded {
                Ok(bytes) => bytes,
                Err(detail) => {
                    link.get_failure(id, detail).await;
                    return;
                }
            };
            let stopped = Arc::new(AtomicBool::new(false));
            {
                let mut guard = transfers().lock().await;
                let download = Download {
                    transfer_id: transfer_id.clone(),
                    stopped: Arc::clone(&stopped),
                };
                if let Some(previous) = guard.downloads.insert(via_remote.to_string(), download) {
                    previous.stopped.store(true, Ordering::SeqCst);
                }
            }
            let peer = via_remote.to_string();
            // EN: Stream off the event loop so an abort can arrive while it runs.
            tokio::spawn(async move {
                stream_download(&link, id, bytes, &stopped).await;
                let mut guard = transfers().lock().await;
                let current = guard
                    .downloads
                    .get(&peer)
                    .is_some_and(|download| download.transfer_id == transfer_id);
                if current {
                    guard.downloads.remove(&peer);
                }
            });
        }
        _ => {}
    }
}

#[allow(clippy::too_many_arguments)]
async fn begin_upload(
    config_dir: &Path,
    peer: &str,
    session_id: &str,
    transfer_id: String,
    destination: Destination,
    size: u32,
    sha256: String,
    total: u32,
) -> Result<bool, String> {
    transfers().lock().await.uploads.remove(peer);
    if !is_sha256_hex(&sha256) {
        return Err("invalid_chunk".into());
    }
    let limit = destination_limit(&destination).map_err(str::to_string)?;
    let state = ReceiveState::begin(size, total, limit).map_err(str::to_string)?;
    check_destination(config_dir, &destination)?;
    let upload = Upload {
        transfer_id: transfer_id.clone(),
        session_id: session_id.to_string(),
        destination,
        sha256,
        state,
        bytes: Vec::with_capacity(size as usize),
        touched: Instant::now(),
    };
    if state.phase == Phase::Verifying {
        verify_and_commit(config_dir, upload)?;
        return Ok(true);
    }
    transfers()
        .lock()
        .await
        .uploads
        .insert(peer.to_string(), upload);
    watch_idle(peer.to_string(), transfer_id);
    Ok(false)
}

async fn accept_chunk(
    config_dir: &Path,
    peer: &str,
    session_id: &str,
    transfer_id: &str,
    seq: u32,
    data: &str,
) -> (u32, Result<bool, String>) {
    let mut guard = transfers().lock().await;
    expire_idle(&mut guard.uploads, Instant::now());
    let Some(upload) = guard.uploads.get_mut(peer) else {
        return (0, Err("no_transfer".into()));
    };
    if upload.transfer_id != transfer_id || upload.session_id != session_id {
        return (0, Err("no_transfer".into()));
    }
    let accepted = decode_chunk(data).and_then(|bytes| {
        let len = u32::try_from(bytes.len()).map_err(|_| "invalid_chunk")?;
        let phase = upload.state.accept(seq, len)?;
        upload.bytes.extend_from_slice(&bytes);
        upload.touched = Instant::now();
        Ok(phase)
    });
    let received = upload.state.next_seq;
    match accepted {
        Err(detail) => {
            guard.uploads.remove(peer);
            (received, Err(detail.into()))
        }
        Ok(Phase::Verifying) => {
            let Some(upload) = guard.uploads.remove(peer) else {
                return (0, Err("no_transfer".into()));
            };
            drop(guard);
            (
                received,
                verify_and_commit(config_dir, upload).map(|()| true),
            )
        }
        Ok(_) => (received, Ok(false)),
    }
}

async fn abort(peer: &str, transfer_id: &str) {
    let mut guard = transfers().lock().await;
    let upload_matches = guard
        .uploads
        .get(peer)
        .is_some_and(|upload| upload.transfer_id == transfer_id);
    if upload_matches {
        guard.uploads.remove(peer);
    }
    let download_matches = guard
        .downloads
        .get(peer)
        .is_some_and(|download| download.transfer_id == transfer_id);
    if download_matches {
        if let Some(download) = guard.downloads.remove(peer) {
            download.stopped.store(true, Ordering::SeqCst);
        }
    }
}

/// EN: A failed repair leaves the index as it was; the read itself still answers.
fn repair_index_quietly(config_dir: &Path, browser: &str) {
    if let Err(err) = repair_snapshot_index(config_dir, browser) {
        crate::repl_log::line(&format!("file_transfer: index repair failed: {err}"));
    }
}

fn load_source(
    config_dir: &Path,
    browser: &str,
    source: &str,
    path: &str,
) -> Result<Option<Vec<u8>>, String> {
    match source {
        "list" => {
            if !path.is_empty() {
                return Err("path_rejected".into());
            }
            repair_index_quietly(config_dir, browser);
            let files = list_bridge_files(config_dir, browser).map_err(|e| e.to_string())?;
            serde_json::to_vec(&files)
                .map(Some)
                .map_err(|e| e.to_string())
        }
        "file" => {
            if max_bytes_for_rel_path(path).is_none() {
                return Err("path_rejected".into());
            }
            if path == SNAPSHOT_INDEX_REL_PATH {
                repair_index_quietly(config_dir, browser);
            }
            read_bridge_file(config_dir, browser, path).map_err(|e| e.to_string())
        }
        _ => Err("path_rejected".into()),
    }
}

async fn wait_for_buffer(session: &PeerSession, stopped: &AtomicBool) -> bool {
    let started = Instant::now();
    loop {
        if stopped.load(Ordering::SeqCst) {
            return false;
        }
        match session.buffered_amount().await {
            None => return false,
            Some(buffered) if buffered <= STREAM_BUFFER_HIGH => return true,
            Some(_) => {}
        }
        if started.elapsed() >= idle_limit() {
            return false;
        }
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
}

async fn stream_download(
    link: &Link,
    reply_to: String,
    bytes: Option<Vec<u8>>,
    stopped: &AtomicBool,
) {
    let Some(bytes) = bytes else {
        link.send(SyncBusCommand::FileTransferGetResult {
            id: new_id("ftg-r"),
            reply_to,
            from: link.self_id.clone(),
            ok: true,
            detail: None,
            present: false,
            size: 0,
            sha256: String::new(),
            total: 0,
        })
        .await;
        return;
    };
    let Ok(size) = u32::try_from(bytes.len()) else {
        link.get_failure(reply_to, "too_large".into()).await;
        return;
    };
    let Some(total) = chunk_count(size) else {
        link.get_failure(reply_to, "too_large".into()).await;
        return;
    };
    let head = SyncBusCommand::FileTransferGetResult {
        id: new_id("ftg-r"),
        reply_to: reply_to.clone(),
        from: link.self_id.clone(),
        ok: true,
        detail: None,
        present: true,
        size,
        sha256: sha256_hex(&bytes),
        total,
    };
    if !link.send(head).await {
        return;
    }
    for (index, chunk) in bytes.chunks(CHUNK_RAW_BYTES as usize).enumerate() {
        if !wait_for_buffer(&link.session, stopped).await {
            return;
        }
        let seq = index as u32;
        let frame = SyncBusCommand::FileTransferGetChunk {
            id: new_id("ftg-c"),
            reply_to: reply_to.clone(),
            from: link.self_id.clone(),
            ok: true,
            detail: None,
            seq,
            eof: seq + 1 == total,
            data: encode_chunk(chunk),
        };
        if !link.send(frame).await {
            return;
        }
    }
}

/// EN: Split a `settings_apply` document so each JSON-escaped chunk fits one DataChannel frame.
pub fn split_settings_document(document: &str) -> Vec<&str> {
    let budget = bmxt_sync_wire::SETTINGS_APPLY_SEND_CHUNK_BYTES;
    let mut chunks = Vec::new();
    let mut start = 0usize;
    let mut used = 0usize;
    for (offset, ch) in document.char_indices() {
        let cost = match ch {
            '"' | '\\' | '\n' | '\r' | '\t' | '\u{8}' | '\u{c}' => 2,
            c if (c as u32) < 0x20 => 6,
            c => c.len_utf8(),
        };
        if used + cost > budget && offset > start {
            chunks.push(&document[start..offset]);
            start = offset;
            used = 0;
        }
        used += cost;
    }
    if start < document.len() {
        chunks.push(&document[start..]);
    }
    chunks
}

#[cfg(test)]
mod tests {
    use super::*;

    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new(name: &str) -> TempDir {
            let dir = std::env::temp_dir().join(format!("bmxt-ft-{name}-{}", new_id("t")));
            std::fs::create_dir_all(&dir).expect("tempdir");
            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    fn bridge(path: &str) -> Destination {
        Destination {
            browser: "firefox".into(),
            target: Target::Bridge,
            path: path.into(),
            index: None,
        }
    }

    async fn start(
        dir: &Path,
        peer: &str,
        destination: Destination,
        body: &[u8],
    ) -> Result<bool, String> {
        let size = body.len() as u32;
        begin_upload(
            dir,
            peer,
            "s",
            "t1".into(),
            destination,
            size,
            sha256_hex(body),
            chunk_count(size).expect("count"),
        )
        .await
    }

    #[test]
    fn core_and_wire_agree_on_the_chunk_layout() {
        assert_eq!(
            CHUNK_RAW_BYTES as usize,
            bmxt_sync_wire::FILE_TRANSFER_CHUNK_RAW_BYTES
        );
        assert_eq!(
            bmxt_core::file_transfer::MAX_CHUNKS,
            bmxt_sync_wire::FILE_TRANSFER_MAX_CHUNKS
        );
        assert_eq!(
            bmxt_core::file_transfer::WINDOW,
            bmxt_sync_wire::FILE_TRANSFER_WINDOW
        );
        let data = encode_chunk(&vec![0u8; CHUNK_RAW_BYTES as usize]);
        assert_eq!(data.len(), bmxt_sync_wire::FILE_TRANSFER_CHUNK_CHARS);
        let frame = SyncBusCommand::FileTransferChunk {
            id: "i".repeat(32),
            from: "f".repeat(64),
            transfer_id: "t".repeat(64),
            seq: 0,
            data,
            idempotency_key: None,
        };
        let text = frame.to_text().expect("frame");
        assert!(text.len() <= bmxt_sync_wire::DATA_CHANNEL_FRAME_MAX_BYTES);
    }

    #[tokio::test]
    async fn commits_a_large_snapshot_and_records_its_index() {
        let dir = TempDir::new("commit");
        let body = vec![b'x'; 200_000];
        let mut destination = bridge("snapshots/big.md");
        destination.index = Some(IndexFields {
            title: "Big".into(),
            url: "https://e.test/".into(),
            saved_at: "2026-12-29T00:00:00.000Z".into(),
        });
        assert_eq!(
            start(&dir.0, "p-commit", destination, &body).await,
            Ok(false)
        );
        let chunks: Vec<&[u8]> = body.chunks(CHUNK_RAW_BYTES as usize).collect();
        for (seq, chunk) in chunks.iter().enumerate() {
            let (received, result) = accept_chunk(
                &dir.0,
                "p-commit",
                "s",
                "t1",
                seq as u32,
                &encode_chunk(chunk),
            )
            .await;
            assert_eq!(received, seq as u32 + 1);
            assert_eq!(result, Ok(seq + 1 == chunks.len()));
        }
        let stored = read_bridge_file(&dir.0, "firefox", "snapshots/big.md").expect("read");
        assert_eq!(stored, Some(body));
        let index = read_bridge_file(&dir.0, "firefox", SNAPSHOT_INDEX_REL_PATH)
            .expect("index")
            .expect("present");
        assert!(String::from_utf8_lossy(&index).contains("\"big.md\""));
    }

    #[tokio::test]
    async fn abort_disconnect_and_mismatch_leave_nothing() {
        let dir = TempDir::new("abort");
        let body = vec![b'y'; 80_000];
        let first = encode_chunk(&body[..CHUNK_RAW_BYTES as usize]);

        start(&dir.0, "p-abort", bridge("snapshots/a.md"), &body)
            .await
            .expect("begin");
        accept_chunk(&dir.0, "p-abort", "s", "t1", 0, &first)
            .await
            .1
            .expect("chunk");
        abort("p-abort", "t1").await;
        let (_, result) = accept_chunk(&dir.0, "p-abort", "s", "t1", 1, &first).await;
        assert_eq!(result, Err("no_transfer".into()));

        start(&dir.0, "p-drop", bridge("snapshots/a.md"), &body)
            .await
            .expect("begin");
        drop_peer("p-drop").await;
        let (_, result) = accept_chunk(&dir.0, "p-drop", "s", "t1", 0, &first).await;
        assert_eq!(result, Err("no_transfer".into()));

        let small = b"hello";
        begin_upload(
            &dir.0,
            "p-bad",
            "s",
            "t1".into(),
            bridge("snapshots/a.md"),
            5,
            sha256_hex(b"other"),
            1,
        )
        .await
        .expect("begin");
        let (_, result) = accept_chunk(&dir.0, "p-bad", "s", "t1", 0, &encode_chunk(small)).await;
        assert_eq!(result, Err("digest_mismatch".into()));

        assert_eq!(
            read_bridge_file(&dir.0, "firefox", "snapshots/a.md").expect("read"),
            None
        );
    }

    #[tokio::test]
    async fn idle_uploads_expire_and_limits_apply_at_begin() {
        let dir = TempDir::new("idle");
        start(&dir.0, "p-idle", bridge("snapshots/a.md"), b"abc")
            .await
            .expect("begin");
        let upload = transfers()
            .lock()
            .await
            .uploads
            .remove("p-idle")
            .expect("upload");
        let mut uploads = HashMap::from([("p-idle".to_string(), upload)]);
        expire_idle(&mut uploads, Instant::now());
        assert!(uploads.contains_key("p-idle"));
        expire_idle(&mut uploads, Instant::now() + idle_limit());
        assert!(uploads.is_empty());
        let too_big = begin_upload(
            &dir.0,
            "p-big",
            "s",
            "t1".into(),
            bridge("settings.json"),
            700_000,
            sha256_hex(b""),
            chunk_count(700_000).expect("count"),
        )
        .await;
        assert_eq!(too_big, Err("too_large".into()));
        assert_eq!(
            start(&dir.0, "p-path", bridge("../x"), b"a").await,
            Err("path_rejected".into())
        );
    }

    #[test]
    fn settings_chunks_fit_a_frame_after_escaping() {
        let document = "{\"k\":\"値\\n\"}".repeat(30_000);
        let chunks = split_settings_document(&document);
        assert_eq!(chunks.concat(), document);
        for chunk in chunks {
            let escaped = serde_json::to_string(chunk).expect("json");
            assert!(escaped.len() <= bmxt_sync_wire::SETTINGS_APPLY_SEND_CHUNK_BYTES + 2);
        }
    }
}
