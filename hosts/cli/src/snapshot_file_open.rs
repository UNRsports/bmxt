//! EN: Inbound `snapshot_file_stage` / `snapshot_file_open` — jail, then `xdg-open`.
//! JA: inbound `snapshot_file_stage` / `snapshot_file_open`。jail してから `xdg-open`。

use std::collections::HashMap;
use std::path::PathBuf;

use base64::Engine;
use bmxt_sync_wire::{SETTINGS_APPLY_CHUNK_BYTES, SETTINGS_APPLY_MAX_CHUNKS};
use bmxt_ui_settings::{is_known_bridge_browser, is_snapshot_md_name, SNAPSHOT_MD_MAX_BYTES};
use tokio::sync::Mutex;

use crate::bus::BusClient;
use crate::config::CliConfig;
use crate::snapshot_open::{
    resolve_delegated_snapshot_path, write_open_cache_snapshot, xdg_open_path,
};

const TRANSFER_ID_MAX: usize = 192;

struct StageAssembler {
    transfer_id: String,
    file_name: String,
    browser: String,
    total: u32,
    next_seq: u32,
    bytes: Vec<u8>,
}

static STAGE_ASSEMBLERS: std::sync::OnceLock<Mutex<HashMap<String, StageAssembler>>> =
    std::sync::OnceLock::new();

fn assemblers() -> &'static Mutex<HashMap<String, StageAssembler>> {
    STAGE_ASSEMBLERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn decode_chunk(data: &str) -> Result<Vec<u8>, &'static str> {
    if data.is_empty() {
        return Ok(Vec::new());
    }
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(data.as_bytes())
        .map_err(|_| "invalid_chunk")
}

fn browser_matches_announce(announced: Option<&str>, requested: &str) -> bool {
    if !is_known_bridge_browser(requested) {
        return false;
    }
    match announced {
        Some(value) => value == requested,
        None => false,
    }
}

pub async fn handle_stage(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    from: String,
    browser: String,
    transfer_id: String,
    file_name: String,
    seq: u32,
    total: u32,
    data: String,
) {
    let config_dir = CliConfig::config_dir().map_err(|_| ());
    handle_stage_at(
        hub,
        via_remote,
        id,
        from,
        browser,
        transfer_id,
        file_name,
        seq,
        total,
        data,
        config_dir,
    )
    .await;
}

async fn handle_stage_at(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    from: String,
    browser: String,
    transfer_id: String,
    file_name: String,
    seq: u32,
    total: u32,
    data: String,
    config_dir: Result<PathBuf, ()>,
) {
    let announced = hub.peer_browser(via_remote).await;
    if !browser_matches_announce(announced.as_deref(), &browser) {
        hub.reply_snapshot_file_stage(
            via_remote,
            id,
            false,
            Some("browser_mismatch".into()),
            false,
        )
        .await;
        return;
    }
    if transfer_id.is_empty()
        || transfer_id.len() > TRANSFER_ID_MAX
        || total == 0
        || total > SETTINGS_APPLY_MAX_CHUNKS
        || seq >= total
        || data.len() > SETTINGS_APPLY_CHUNK_BYTES
        || !is_snapshot_md_name(&file_name)
    {
        assemblers().lock().await.remove(&from);
        hub.reply_snapshot_file_stage(via_remote, id, false, Some("invalid_chunk".into()), false)
            .await;
        return;
    }
    let decoded = match decode_chunk(&data) {
        Ok(bytes) => bytes,
        Err(detail) => {
            assemblers().lock().await.remove(&from);
            hub.reply_snapshot_file_stage(via_remote, id, false, Some(detail.into()), false)
                .await;
            return;
        }
    };
    let complete;
    {
        let mut guard = assemblers().lock().await;
        if seq == 0 {
            guard.insert(
                from.clone(),
                StageAssembler {
                    transfer_id: transfer_id.clone(),
                    file_name: file_name.clone(),
                    browser: browser.clone(),
                    total,
                    next_seq: 0,
                    bytes: Vec::new(),
                },
            );
        }
        let Some(state) = guard.get_mut(&from) else {
            drop(guard);
            hub.reply_snapshot_file_stage(
                via_remote,
                id,
                false,
                Some("out_of_order".into()),
                false,
            )
            .await;
            return;
        };
        if state.transfer_id != transfer_id
            || state.file_name != file_name
            || state.browser != browser
            || state.total != total
            || state.next_seq != seq
        {
            guard.remove(&from);
            drop(guard);
            hub.reply_snapshot_file_stage(
                via_remote,
                id,
                false,
                Some("out_of_order".into()),
                false,
            )
            .await;
            return;
        }
        state.bytes.extend_from_slice(&decoded);
        if state.bytes.len() > SNAPSHOT_MD_MAX_BYTES {
            guard.remove(&from);
            drop(guard);
            hub.reply_snapshot_file_stage(via_remote, id, false, Some("too_large".into()), false)
                .await;
            return;
        }
        state.next_seq = seq.saturating_add(1);
        complete = state.next_seq == state.total;
        if complete {
            let finished = guard.remove(&from);
            drop(guard);
            let Some(finished) = finished else {
                hub.reply_snapshot_file_stage(
                    via_remote,
                    id,
                    false,
                    Some("invalid_chunk".into()),
                    false,
                )
                .await;
                return;
            };
            let Ok(config_dir) = config_dir else {
                hub.reply_snapshot_file_stage(
                    via_remote,
                    id,
                    false,
                    Some("no_config_dir".into()),
                    false,
                )
                .await;
                return;
            };
            match write_open_cache_snapshot(
                &config_dir,
                &finished.browser,
                &finished.file_name,
                &finished.bytes,
            ) {
                Ok(_) => {
                    hub.reply_snapshot_file_stage(via_remote, id, true, None, true)
                        .await;
                }
                Err(err) => {
                    hub.reply_snapshot_file_stage(via_remote, id, false, Some(err), false)
                        .await;
                }
            }
            return;
        }
    }
    hub.reply_snapshot_file_stage(via_remote, id, true, None, false)
        .await;
}

pub async fn handle_open(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    browser: String,
    store: String,
    path: String,
) {
    let config_dir = CliConfig::config_dir().map_err(|_| ());
    handle_open_at(hub, via_remote, id, browser, store, path, config_dir).await;
}

async fn handle_open_at(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    browser: String,
    store: String,
    path: String,
    config_dir: Result<PathBuf, ()>,
) {
    let announced = hub.peer_browser(via_remote).await;
    if !browser_matches_announce(announced.as_deref(), &browser) {
        hub.reply_snapshot_file_open(via_remote, id, false, Some("browser_mismatch".into()), None)
            .await;
        return;
    }
    if store != "internal" && store != "bridge" {
        hub.reply_snapshot_file_open(via_remote, id, false, Some("path_rejected".into()), None)
            .await;
        return;
    }
    let Ok(config_dir) = config_dir else {
        hub.reply_snapshot_file_open(via_remote, id, false, Some("no_config_dir".into()), None)
            .await;
        return;
    };
    let resolved = match resolve_delegated_snapshot_path(&config_dir, &browser, &store, &path) {
        Ok(found) => found,
        Err(reason) => {
            hub.reply_snapshot_file_open(via_remote, id, false, Some(reason), None)
                .await;
            return;
        }
    };
    match xdg_open_path(&resolved) {
        Ok(()) => {
            let opened = resolved.to_string_lossy().into_owned();
            hub.reply_snapshot_file_open(via_remote, id, true, None, Some(opened))
                .await;
        }
        Err(_) => {
            hub.reply_snapshot_file_open(via_remote, id, false, Some("open_failed".into()), None)
                .await;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunk_and_browser_checks_reject_bad_input() {
        assert_eq!(decode_chunk("").expect("empty"), Vec::<u8>::new());
        assert_eq!(decode_chunk("!!!").unwrap_err(), "invalid_chunk");
        assert!(browser_matches_announce(Some("chrome"), "chrome"));
        assert!(!browser_matches_announce(Some("firefox"), "chrome"));
        assert!(!browser_matches_announce(None, "chrome"));
        assert!(!browser_matches_announce(Some("chrome"), "safari"));
    }

    #[tokio::test]
    async fn fake_peer_stage_writes_open_cache_and_open_rejects_bad_paths() {
        let dir = std::env::temp_dir().join(format!("bmxt-sfo-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).expect("tempdir");
        let hub = BusClient::create_hub("self-device".into(), "desk".into(), "family".into()).await;
        hub.remember_browser_for_test("peer-chrome", "chrome").await;

        handle_stage_at(
            &hub,
            "peer-chrome",
            "stage-1".into(),
            "from-a".into(),
            "chrome".into(),
            "t1".into(),
            "note.md".into(),
            0,
            1,
            encode_chunk_for_test(b"# Note\n"),
            Ok(dir.clone()),
        )
        .await;
        let cached = dir
            .join("open-cache")
            .join("chrome")
            .join("snapshots")
            .join("note.md");
        assert_eq!(std::fs::read(&cached).expect("cached"), b"# Note\n");

        handle_stage_at(
            &hub,
            "peer-chrome",
            "stage-bad".into(),
            "from-a".into(),
            "chrome".into(),
            "t2".into(),
            "../note.md".into(),
            0,
            1,
            encode_chunk_for_test(b"# Bad\n"),
            Ok(dir.clone()),
        )
        .await;
        assert!(!dir.join("note.md").exists());

        handle_open_at(
            &hub,
            "peer-chrome",
            "open-store".into(),
            "chrome".into(),
            "disk".into(),
            "note.md".into(),
            Ok(dir.clone()),
        )
        .await;
        handle_open_at(
            &hub,
            "peer-chrome",
            "open-missing".into(),
            "chrome".into(),
            "internal".into(),
            "missing.md".into(),
            Ok(dir.clone()),
        )
        .await;
        handle_open_at(
            &hub,
            "other-peer",
            "open-mismatch".into(),
            "chrome".into(),
            "internal".into(),
            "note.md".into(),
            Ok(dir.clone()),
        )
        .await;
        let _ = std::fs::remove_dir_all(&dir);
    }

    fn encode_chunk_for_test(bytes: &[u8]) -> String {
        use base64::Engine;
        base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
    }
}
