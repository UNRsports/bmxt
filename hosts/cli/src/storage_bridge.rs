//! EN: Inbound `storage_bridge_*` handlers — jail writes/reads under `bridge/<browser>/`.
//! JA: inbound `storage_bridge_*`。`bridge/<browser>/` へ jail して読み書きする。

use std::collections::HashMap;

use base64::Engine;
use bmxt_sync_wire::{SETTINGS_APPLY_CHUNK_BYTES, SETTINGS_APPLY_MAX_CHUNKS};
use bmxt_ui_settings::{
    delete_bridge_file, is_allowed_bridge_rel_path, is_known_bridge_browser, list_bridge_files,
    max_bytes_for_rel_path, read_bridge_file, write_bridge_file,
};
use tokio::sync::Mutex;

use crate::bus::BusClient;
use crate::config::CliConfig;

const TRANSFER_ID_MAX: usize = 192;

struct PutAssembler {
    transfer_id: String,
    rel_path: String,
    browser: String,
    total: u32,
    next_seq: u32,
    bytes: Vec<u8>,
}

static PUT_ASSEMBLERS: std::sync::OnceLock<Mutex<HashMap<String, PutAssembler>>> =
    std::sync::OnceLock::new();

fn assemblers() -> &'static Mutex<HashMap<String, PutAssembler>> {
    PUT_ASSEMBLERS.get_or_init(|| Mutex::new(HashMap::new()))
}

fn decode_chunk(data: &str) -> Result<Vec<u8>, &'static str> {
    if data.is_empty() {
        return Ok(Vec::new());
    }
    base64::engine::general_purpose::URL_SAFE_NO_PAD
        .decode(data.as_bytes())
        .map_err(|_| "invalid_chunk")
}

fn encode_chunk(bytes: &[u8]) -> String {
    base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(bytes)
}

fn split_encoded(encoded: &str) -> Vec<String> {
    if encoded.is_empty() {
        return vec![String::new()];
    }
    encoded
        .as_bytes()
        .chunks(SETTINGS_APPLY_CHUNK_BYTES)
        .map(|part| String::from_utf8_lossy(part).into_owned())
        .collect()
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

pub async fn handle_put(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    from: String,
    browser: String,
    transfer_id: String,
    rel_path: String,
    seq: u32,
    total: u32,
    data: String,
) {
    let announced = hub.peer_browser(via_remote).await;
    if !browser_matches_announce(announced.as_deref(), &browser) {
        crate::repl_log::line(&format!(
            "storage_bridge put rejected: browser_mismatch announced={:?} requested={}",
            announced, browser
        ));
        hub.reply_storage_bridge_put(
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
        || !is_allowed_bridge_rel_path(&rel_path)
    {
        assemblers().lock().await.remove(&from);
        crate::repl_log::line("storage_bridge put rejected: invalid_chunk");
        hub.reply_storage_bridge_put(via_remote, id, false, Some("invalid_chunk".into()), false)
            .await;
        return;
    }
    let decoded = match decode_chunk(&data) {
        Ok(bytes) => bytes,
        Err(detail) => {
            assemblers().lock().await.remove(&from);
            hub.reply_storage_bridge_put(via_remote, id, false, Some(detail.into()), false)
                .await;
            return;
        }
    };
    let max = max_bytes_for_rel_path(&rel_path).unwrap_or(0);
    let complete;
    {
        let mut guard = assemblers().lock().await;
        if seq == 0 {
            guard.insert(
                from.clone(),
                PutAssembler {
                    transfer_id: transfer_id.clone(),
                    rel_path: rel_path.clone(),
                    browser: browser.clone(),
                    total,
                    next_seq: 0,
                    bytes: Vec::new(),
                },
            );
        }
        let Some(state) = guard.get_mut(&from) else {
            drop(guard);
            crate::repl_log::line("storage_bridge put rejected: out_of_order");
            hub.reply_storage_bridge_put(via_remote, id, false, Some("out_of_order".into()), false)
                .await;
            return;
        };
        if state.transfer_id != transfer_id
            || state.rel_path != rel_path
            || state.browser != browser
            || state.total != total
            || state.next_seq != seq
        {
            guard.remove(&from);
            drop(guard);
            crate::repl_log::line("storage_bridge put rejected: out_of_order");
            hub.reply_storage_bridge_put(via_remote, id, false, Some("out_of_order".into()), false)
                .await;
            return;
        }
        state.bytes.extend_from_slice(&decoded);
        if state.bytes.len() > max {
            guard.remove(&from);
            drop(guard);
            hub.reply_storage_bridge_put(via_remote, id, false, Some("too_large".into()), false)
                .await;
            return;
        }
        state.next_seq = seq.saturating_add(1);
        complete = state.next_seq == state.total;
        if complete {
            let finished = guard.remove(&from);
            drop(guard);
            let Some(finished) = finished else {
                hub.reply_storage_bridge_put(
                    via_remote,
                    id,
                    false,
                    Some("invalid_chunk".into()),
                    false,
                )
                .await;
                return;
            };
            let config_dir = match CliConfig::config_dir() {
                Ok(dir) => dir,
                Err(_) => {
                    hub.reply_storage_bridge_put(
                        via_remote,
                        id,
                        false,
                        Some("no_config_dir".into()),
                        false,
                    )
                    .await;
                    return;
                }
            };
            let write_result = if finished.bytes.is_empty() && finished.rel_path != "settings.json"
            {
                delete_bridge_file(&config_dir, &finished.browser, &finished.rel_path)
            } else {
                write_bridge_file(
                    &config_dir,
                    &finished.browser,
                    &finished.rel_path,
                    &finished.bytes,
                )
            };
            match write_result {
                Ok(()) => {
                    hub.reply_storage_bridge_put(via_remote, id, true, None, true)
                        .await;
                }
                Err(err) => {
                    crate::repl_log::line(&format!(
                        "storage_bridge put failed for {}: {err}",
                        finished.rel_path
                    ));
                    hub.reply_storage_bridge_put(
                        via_remote,
                        id,
                        false,
                        Some(err.to_string()),
                        false,
                    )
                    .await;
                }
            }
            return;
        }
    }
    hub.reply_storage_bridge_put(via_remote, id, true, None, false)
        .await;
}

pub async fn handle_get(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    browser: String,
    rel_path: String,
) {
    let announced = hub.peer_browser(via_remote).await;
    if !browser_matches_announce(announced.as_deref(), &browser) {
        hub.reply_storage_bridge_get(
            via_remote,
            id.clone(),
            false,
            Some("browser_mismatch".into()),
            0,
        )
        .await;
        return;
    }
    if !is_allowed_bridge_rel_path(&rel_path) {
        hub.reply_storage_bridge_get(via_remote, id, false, Some("path_rejected".into()), 0)
            .await;
        return;
    }
    let config_dir = match CliConfig::config_dir() {
        Ok(dir) => dir,
        Err(_) => {
            hub.reply_storage_bridge_get(via_remote, id, false, Some("no_config_dir".into()), 0)
                .await;
            return;
        }
    };
    let bytes = match read_bridge_file(&config_dir, &browser, &rel_path) {
        Ok(Some(bytes)) => bytes,
        Ok(None) => {
            hub.reply_storage_bridge_get(via_remote, id, true, None, 0)
                .await;
            return;
        }
        Err(err) => {
            hub.reply_storage_bridge_get(via_remote, id, false, Some(err.to_string()), 0)
                .await;
            return;
        }
    };
    let encoded = encode_chunk(&bytes);
    let chunks = split_encoded(&encoded);
    if chunks.len() as u32 > SETTINGS_APPLY_MAX_CHUNKS {
        hub.reply_storage_bridge_get(via_remote, id, false, Some("too_large".into()), 0)
            .await;
        return;
    }
    hub.reply_storage_bridge_get(via_remote, id.clone(), true, None, chunks.len() as u32)
        .await;
    let last = chunks.len().saturating_sub(1);
    for (seq, data) in chunks.into_iter().enumerate() {
        hub.reply_storage_bridge_get_chunk(
            via_remote,
            id.clone(),
            true,
            None,
            seq as u32,
            seq == last,
            data,
        )
        .await;
    }
}

pub async fn handle_list(hub: &BusClient, via_remote: &str, id: String, browser: String) {
    let announced = hub.peer_browser(via_remote).await;
    if !browser_matches_announce(announced.as_deref(), &browser) {
        hub.reply_storage_bridge_list(
            via_remote,
            id,
            false,
            Some("browser_mismatch".into()),
            Vec::new(),
        )
        .await;
        return;
    }
    let config_dir = match CliConfig::config_dir() {
        Ok(dir) => dir,
        Err(_) => {
            hub.reply_storage_bridge_list(
                via_remote,
                id,
                false,
                Some("no_config_dir".into()),
                Vec::new(),
            )
            .await;
            return;
        }
    };
    match list_bridge_files(&config_dir, &browser) {
        Ok(files) => {
            hub.reply_storage_bridge_list(via_remote, id, true, None, files)
                .await;
        }
        Err(err) => {
            hub.reply_storage_bridge_list(via_remote, id, false, Some(err.to_string()), Vec::new())
                .await;
        }
    }
}
