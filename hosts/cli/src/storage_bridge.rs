//! EN: Inbound `storage_bridge_*` handlers — jail writes/reads under `bridge/<browser>/`.
//! JA: inbound `storage_bridge_*`。`bridge/<browser>/` へ jail して読み書きする。

use std::collections::HashMap;
use std::path::PathBuf;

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
    let config_dir = CliConfig::config_dir().map_err(|_| ());
    handle_put_at(
        hub,
        via_remote,
        id,
        from,
        browser,
        transfer_id,
        rel_path,
        seq,
        total,
        data,
        config_dir,
    )
    .await;
}

async fn handle_put_at(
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
    config_dir: Result<PathBuf, ()>,
) {
    let announced = hub.peer_browser(via_remote).await;
    if !browser_matches_announce(announced.as_deref(), &browser) {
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
            let Ok(config_dir) = config_dir else {
                hub.reply_storage_bridge_put(
                    via_remote,
                    id,
                    false,
                    Some("no_config_dir".into()),
                    false,
                )
                .await;
                return;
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
    let config_dir = CliConfig::config_dir().map_err(|_| ());
    handle_get_at(hub, via_remote, id, browser, rel_path, config_dir).await;
}

async fn handle_get_at(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    browser: String,
    rel_path: String,
    config_dir: Result<PathBuf, ()>,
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
    let Ok(config_dir) = config_dir else {
        hub.reply_storage_bridge_get(via_remote, id, false, Some("no_config_dir".into()), 0)
            .await;
        return;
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
    let config_dir = CliConfig::config_dir().map_err(|_| ());
    handle_list_at(hub, via_remote, id, browser, config_dir).await;
}

async fn handle_list_at(
    hub: &BusClient,
    via_remote: &str,
    id: String,
    browser: String,
    config_dir: Result<PathBuf, ()>,
) {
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
    let Ok(config_dir) = config_dir else {
        hub.reply_storage_bridge_list(
            via_remote,
            id,
            false,
            Some("no_config_dir".into()),
            Vec::new(),
        )
        .await;
        return;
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn chunk_round_trip_and_rejects_bad_base64() {
        let encoded = encode_chunk(b"bmxt");
        assert_eq!(decode_chunk(&encoded).expect("decode"), b"bmxt");
        assert!(decode_chunk("").expect("empty").is_empty());
        assert_eq!(decode_chunk("!!!").unwrap_err(), "invalid_chunk");
    }

    #[test]
    fn split_keeps_an_empty_chunk_and_browser_must_match_announce() {
        assert_eq!(split_encoded(""), vec![String::new()]);
        assert!(browser_matches_announce(Some("chrome"), "chrome"));
        assert!(!browser_matches_announce(Some("firefox"), "chrome"));
        assert!(!browser_matches_announce(None, "chrome"));
        assert!(!browser_matches_announce(Some("chrome"), "safari"));
    }

    struct TempDir(std::path::PathBuf);

    impl TempDir {
        fn new(name: &str) -> TempDir {
            let dir = std::env::temp_dir().join(format!("bmxt-sb-{name}-{}", std::process::id()));
            let _ = std::fs::remove_dir_all(&dir);
            std::fs::create_dir_all(&dir).expect("tempdir");
            TempDir(dir)
        }
    }

    impl Drop for TempDir {
        fn drop(&mut self) {
            let _ = std::fs::remove_dir_all(&self.0);
        }
    }

    async fn hub_with_browser(remote: &str, browser: &str) -> BusClient {
        let hub = BusClient::create_hub("self-device".into(), "desk".into(), "family".into()).await;
        hub.remember_browser_for_test(remote, browser).await;
        hub
    }

    #[tokio::test]
    async fn fake_peer_put_get_and_rejects_bad_chunks() {
        let dir = TempDir::new("put");
        let hub = hub_with_browser("peer-chrome", "chrome").await;
        let body = encode_chunk(b"{\"theme\":\"dark\"}");

        handle_put_at(
            &hub,
            "peer-chrome",
            "put-1".into(),
            "from-a".into(),
            "chrome".into(),
            "t1".into(),
            "settings.json".into(),
            0,
            1,
            body,
            Ok(dir.0.clone()),
        )
        .await;
        let stored = read_bridge_file(&dir.0, "chrome", "settings.json")
            .expect("read")
            .expect("written");
        assert_eq!(stored, b"{\"theme\":\"dark\"}");

        handle_put_at(
            &hub,
            "peer-chrome",
            "put-bad".into(),
            "from-a".into(),
            "chrome".into(),
            "t2".into(),
            "settings.json".into(),
            0,
            1,
            "!!!".into(),
            Ok(dir.0.clone()),
        )
        .await;
        let unchanged = read_bridge_file(&dir.0, "chrome", "settings.json")
            .expect("read")
            .expect("still there");
        assert_eq!(unchanged, b"{\"theme\":\"dark\"}");

        handle_put_at(
            &hub,
            "peer-chrome",
            "put-order".into(),
            "from-b".into(),
            "chrome".into(),
            "t3".into(),
            "settings.json".into(),
            1,
            2,
            encode_chunk(b"nope"),
            Ok(dir.0.clone()),
        )
        .await;
        let still = read_bridge_file(&dir.0, "chrome", "settings.json")
            .expect("read")
            .expect("still there");
        assert_eq!(still, b"{\"theme\":\"dark\"}");

        handle_get_at(
            &hub,
            "peer-chrome",
            "get-bad".into(),
            "chrome".into(),
            "../secret".into(),
            Ok(dir.0.clone()),
        )
        .await;
        handle_list_at(
            &hub,
            "peer-firefox",
            "list-mismatch".into(),
            "chrome".into(),
            Ok(dir.0.clone()),
        )
        .await;
        handle_list_at(
            &hub,
            "peer-chrome",
            "list-ok".into(),
            "chrome".into(),
            Ok(dir.0.clone()),
        )
        .await;
        let listed = list_bridge_files(&dir.0, "chrome").expect("list");
        assert!(listed.iter().any(|name| name == "settings.json"));
    }

    #[tokio::test]
    async fn missing_config_dir_does_not_write() {
        let hub = hub_with_browser("peer-chrome", "chrome").await;
        handle_put_at(
            &hub,
            "peer-chrome",
            "put-nodir".into(),
            "from-c".into(),
            "chrome".into(),
            "t4".into(),
            "settings.json".into(),
            0,
            1,
            encode_chunk(b"{}"),
            Err(()),
        )
        .await;
        handle_get_at(
            &hub,
            "peer-chrome",
            "get-nodir".into(),
            "chrome".into(),
            "settings.json".into(),
            Err(()),
        )
        .await;
    }
}
