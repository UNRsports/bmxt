//! EN: Loopback hub RPC — REPL controller talks to daemon-owned `BusClient` (todo §21).
//! JA: loopback hub RPC。REPL コントローラが daemon 所有 `BusClient` と話す（todo §21）。

use std::time::Duration;

use anyhow::{anyhow, Context, Result};
use bmxt_sync_wire::{
    BookmarkImportItem, SyncBookmarksOp, SyncNavControlOp, SyncRemoteSearchHit, SyncRemoteTabRow,
    SyncSnapshotOp, SyncSnapshotQueryOp, SyncTabsOp,
};
use serde::{Deserialize, Serialize};

use crate::bus::{PeerTaggedSearchHit, SnapshotReply, TabsChangedNotice};
use crate::door::DOOR_PORT;
use crate::msgs::t_cli;
use crate::security::{self, hub_rpc_policy};

/// EN: Longer than a held change can take: hold TTL (60 s) + picker pause (300 s) + reply margin.
const HUB_RPC_TIMEOUT: Duration = Duration::from_secs(420);
const MAX_RPC_BYTES: usize = 2_000_000;
/// EN: A whole snapshot reply (`SNAPSHOT_QUERY_MAX_BYTES`) with JSON escaping.
const MAX_RPC_RESPONSE_BYTES: usize = 6_000_000;

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubRpcRequest {
    pub method: String,
    #[serde(default)]
    pub params: serde_json::Value,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HubRpcResponse {
    pub ok: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub result: Option<serde_json::Value>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct PeerNameRow {
    device_id: String,
    display_name: String,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TabsBundleRow {
    device_id: String,
    display_name: String,
    rows: Vec<SyncRemoteTabRow>,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TaggedHitRow {
    peer_device_id: String,
    peer_display_name: String,
    hit: SyncRemoteSearchHit,
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TabsChangedPoll {
    epoch: u64,
    notices: Vec<TabsChangedNoticeDto>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct TabsChangedNoticeDto {
    from: String,
    first: String,
}

impl From<TabsChangedNoticeDto> for TabsChangedNotice {
    fn from(value: TabsChangedNoticeDto) -> Self {
        Self {
            from: value.from,
            first: value.first,
        }
    }
}

/**
 * EN: POST `/v1/hub/rpc` on the resident door; return parsed JSON result.
 * JA: 常駐 door へ POST `/v1/hub/rpc` し JSON result を返す。
 */
pub async fn call(method: &str, params: serde_json::Value) -> Result<serde_json::Value> {
    let body = HubRpcRequest {
        method: method.to_string(),
        params,
    };
    let raw = post_hub_rpc(&body).await?;
    if !raw.ok {
        return Err(anyhow!(raw
            .error
            .unwrap_or_else(|| format!("hub rpc {method} failed"))));
    }
    Ok(raw.result.unwrap_or(serde_json::Value::Null))
}

pub async fn list_connected() -> Result<Vec<(String, String)>> {
    let result = call("list_connected", serde_json::json!({})).await?;
    let rows: Vec<PeerNameRow> = serde_json::from_value(result).context("list_connected decode")?;
    Ok(rows
        .into_iter()
        .map(|r| (r.device_id, r.display_name))
        .collect())
}

#[derive(Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CompatAdvertRow {
    wire_protocol: Option<u32>,
    product_version: Option<String>,
    features: Option<Vec<String>>,
}

/** EN: §29 peer compat advert remembered on the daemon hub. */
pub async fn peer_compat_for(
    remote_device_id: &str,
) -> Result<Option<bmxt_sync_wire::CompatAdvert>> {
    let result = call(
        "peer_compat_for",
        serde_json::json!({ "remoteDeviceId": remote_device_id }),
    )
    .await?;
    if result.is_null() {
        return Ok(None);
    }
    let row: CompatAdvertRow = serde_json::from_value(result).context("peer_compat_for decode")?;
    Ok(Some(bmxt_sync_wire::CompatAdvert {
        wire_protocol: row.wire_protocol,
        product_version: row.product_version,
        features: row.features,
    }))
}

/** EN: Tear down all daemon hub peers; keep door listener (`setting sync off`). */
pub async fn disconnect_all_peers() -> Result<usize> {
    let result = call("disconnect_all_peers", serde_json::json!({})).await?;
    Ok(result.as_u64().unwrap_or(0) as usize)
}

pub async fn is_connected_to(remote_device_id: &str) -> Result<bool> {
    let result = call(
        "is_connected_to",
        serde_json::json!({ "remoteDeviceId": remote_device_id }),
    )
    .await?;
    Ok(result.as_bool().unwrap_or(false))
}

/** EN: Drop one daemon hub peer (door re-handshake replace). */
pub async fn drop_peer(remote_device_id: &str) -> Result<()> {
    let _ = call(
        "drop_peer",
        serde_json::json!({ "remoteDeviceId": remote_device_id }),
    )
    .await?;
    Ok(())
}

pub async fn resolve_remote_id(needle: &str) -> Result<String> {
    let result = call("resolve_remote_id", serde_json::json!({ "needle": needle })).await?;
    result
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| anyhow!("resolve_remote_id: bad result"))
}

pub async fn tabs_all(
    from: &str,
    show_url: bool,
) -> Result<Vec<(String, String, Vec<SyncRemoteTabRow>)>> {
    let result = call(
        "tabs_all",
        serde_json::json!({ "from": from, "showUrl": show_url }),
    )
    .await?;
    let rows: Vec<TabsBundleRow> = serde_json::from_value(result).context("tabs_all decode")?;
    Ok(rows
        .into_iter()
        .map(|r| (r.device_id, r.display_name, r.rows))
        .collect())
}

pub async fn tabs_ops_on(from: &str, remote: &str, op: SyncTabsOp) -> Result<()> {
    let _ = call(
        "tabs_ops_on",
        serde_json::json!({ "from": from, "remote": remote, "op": op }),
    )
    .await?;
    Ok(())
}

pub async fn tabs_ops(from: &str, op: SyncTabsOp) -> Result<()> {
    let _ = call("tabs_ops", serde_json::json!({ "from": from, "op": op })).await?;
    Ok(())
}

pub async fn open_tabs_on(
    from: &str,
    remote_id: &str,
    urls: Vec<String>,
    group_title: Option<String>,
    window_id: Option<i64>,
) -> Result<(Vec<String>, Option<String>)> {
    let result = call(
        "open_tabs_on",
        serde_json::json!({
            "from": from,
            "remote": remote_id,
            "urls": urls,
            "groupTitle": group_title,
            "windowId": window_id,
        }),
    )
    .await?;
    #[derive(Deserialize)]
    #[serde(rename_all = "camelCase")]
    struct OpenResult {
        opened_urls: Vec<String>,
        detail: Option<String>,
    }
    let parsed: OpenResult = serde_json::from_value(result).context("open_tabs_on decode")?;
    Ok((parsed.opened_urls, parsed.detail))
}

pub async fn open_tabs(
    from: &str,
    urls: Vec<String>,
    window_id: Option<i64>,
) -> Result<Vec<String>> {
    let result = call(
        "open_tabs",
        serde_json::json!({ "from": from, "urls": urls, "windowId": window_id }),
    )
    .await?;
    serde_json::from_value(result).context("open_tabs decode")
}

pub async fn bookmarks_import_on(
    from: &str,
    remote: &str,
    parent_id: Option<String>,
    items: Vec<BookmarkImportItem>,
) -> Result<u32> {
    let result = call(
        "bookmarks_import_on",
        serde_json::json!({
            "from": from,
            "remote": remote,
            "parentId": parent_id,
            "items": items,
        }),
    )
    .await?;
    Ok(result.as_u64().unwrap_or(0) as u32)
}

pub async fn bookmarks_ops_on(from: &str, remote: &str, op: SyncBookmarksOp) -> Result<()> {
    let _ = call(
        "bookmarks_ops_on",
        serde_json::json!({ "from": from, "remote": remote, "op": op }),
    )
    .await?;
    Ok(())
}

pub async fn bookmarks_ops(from: &str, op: SyncBookmarksOp) -> Result<()> {
    let _ = call(
        "bookmarks_ops",
        serde_json::json!({ "from": from, "op": op }),
    )
    .await?;
    Ok(())
}

pub async fn snapshot_query_on(
    from: &str,
    remote: &str,
    op: SyncSnapshotQueryOp,
    locale: &str,
) -> Result<SnapshotReply> {
    let result = call(
        "snapshot_query_on",
        serde_json::json!({ "from": from, "remote": remote, "op": op, "locale": locale }),
    )
    .await?;
    serde_json::from_value(result).context("snapshot_query_on decode")
}

pub async fn snapshot_ops_on(
    from: &str,
    remote: &str,
    op: SyncSnapshotOp,
    locale: &str,
) -> Result<SnapshotReply> {
    let result = call(
        "snapshot_ops_on",
        serde_json::json!({ "from": from, "remote": remote, "op": op, "locale": locale }),
    )
    .await?;
    serde_json::from_value(result).context("snapshot_ops_on decode")
}

pub async fn probe_capabilities_on(from: &str, remote: &str, locale: &str) -> Result<Vec<String>> {
    let result = call(
        "probe_capabilities_on",
        serde_json::json!({ "from": from, "remote": remote, "locale": locale }),
    )
    .await?;
    serde_json::from_value(result).context("probe_capabilities_on decode")
}

pub async fn dom_list_on(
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
    let result = call(
        "dom_list_on",
        serde_json::json!({
            "from": from,
            "remote": remote,
            "tabId": tab_id,
            "scope": scope,
            "flavor": flavor,
            "showTag": show_tag,
            "pattern": pattern,
            "scrollScan": scroll_scan,
            "scrollStepVh": scroll_step_vh,
            "scrollMax": scroll_max,
            "scrollStable": scroll_stable,
            "paths": paths,
        }),
    )
    .await?;
    serde_json::from_value(result).context("dom_list_on decode")
}

pub async fn tab_capture_on(
    from: &str,
    remote: &str,
    tab_id: i64,
    quality: u32,
) -> Result<(String, String, String)> {
    let result = call(
        "tab_capture_on",
        serde_json::json!({
            "from": from,
            "remote": remote,
            "tabId": tab_id,
            "quality": quality,
        }),
    )
    .await?;
    #[derive(serde::Deserialize)]
    struct TabCaptureHubResult {
        mime: String,
        data: String,
        #[serde(default)]
        inventory: String,
    }
    let decoded: TabCaptureHubResult =
        serde_json::from_value(result).context("tab_capture_on decode")?;
    Ok((decoded.mime, decoded.data, decoded.inventory))
}

pub async fn nav_control_on(
    from: &str,
    remote: &str,
    tab_id: i64,
    op: SyncNavControlOp,
) -> Result<Option<String>> {
    let result = call(
        "nav_control_on",
        serde_json::json!({
            "from": from,
            "remote": remote,
            "tabId": tab_id,
            "op": op,
        }),
    )
    .await?;
    Ok(result.as_str().map(str::to_string))
}

pub async fn ping_one(from: &str, remote_id: &str) -> Result<bmxt_sync_wire::SyncBusCommand> {
    let result = call(
        "ping_one",
        serde_json::json!({ "from": from, "remote": remote_id }),
    )
    .await?;
    serde_json::from_value(result).context("ping_one decode")
}

pub async fn search_query(
    from: &str,
    dispatch_line: String,
    remote_filter: Option<Vec<String>>,
) -> Result<Vec<PeerTaggedSearchHit>> {
    // EN: Omit null `remoteFilter` — hub dispatch treats missing as "all peers".
    //     Sending JSON null used to decode as Vec and fail ("null, expected a sequence").
    // JA: `remoteFilter` の null は送らない（欠落＝全 peer）。null を Vec と読むと失敗していた。
    let mut params = serde_json::json!({
        "from": from,
        "dispatchLine": dispatch_line,
    });
    if let Some(filter) = remote_filter {
        params["remoteFilter"] = serde_json::to_value(filter)?;
    }
    let result = call("search_query", params).await?;
    let rows: Vec<TaggedHitRow> = serde_json::from_value(result).context("search_query decode")?;
    Ok(rows
        .into_iter()
        .map(|r| PeerTaggedSearchHit {
            peer_device_id: r.peer_device_id,
            peer_display_name: r.peer_display_name,
            hit: r.hit,
        })
        .collect())
}

pub async fn tabs_changed_poll(since_epoch: u64) -> Result<(u64, Vec<TabsChangedNotice>)> {
    let result = call(
        "tabs_changed_poll",
        serde_json::json!({ "sinceEpoch": since_epoch }),
    )
    .await?;
    let parsed: TabsChangedPoll =
        serde_json::from_value(result).context("tabs_changed_poll decode")?;
    Ok((
        parsed.epoch,
        parsed.notices.into_iter().map(Into::into).collect(),
    ))
}

/**
 * EN: Dispatch one hub RPC against a local (non-proxy) `BusClient`. `owner_cfg` is the door
 *     owner's in-memory config: the vault on disk stays locked, only this copy holds the keys.
 * JA: 本地（非 proxy）`BusClient` へ hub RPC をディスパッチする。`owner_cfg` は door 所有者の
 *     メモリ上の設定（ディスク上の金庫はロックされたままで、鍵はこの複製だけが持つ）。
 */
pub async fn dispatch_local(
    hub: &crate::bus::BusClient,
    owner_cfg: &crate::config::CliConfig,
    req: HubRpcRequest,
) -> HubRpcResponse {
    if req.method.len() > 64 {
        return HubRpcResponse {
            ok: false,
            result: None,
            error: Some("method too long".into()),
        };
    }
    let Some(class) = hub_rpc_policy::classify(&req.method) else {
        return HubRpcResponse {
            ok: false,
            result: None,
            error: Some(t_cli(
                "security.hubRpc.unknownMethod",
                &[("method", req.method.as_str())],
            )),
        };
    };
    let reason = if class == hub_rpc_policy::HubRpcClass::PeerMutate {
        match hub_rpc_policy::reason_param(&req.params) {
            Ok(r) => r,
            Err(token) => {
                return HubRpcResponse {
                    ok: false,
                    result: None,
                    error: Some(t_cli("security.exec.invalidReason", &[("error", token)])),
                };
            }
        }
    } else {
        None
    };
    let dispatched = security::with_reason(
        reason,
        dispatch_local_inner(hub, owner_cfg, &req.method, req.params),
    )
    .await;
    match dispatched {
        Ok(result) => HubRpcResponse {
            ok: true,
            result: Some(result),
            error: None,
        },
        Err(err) => HubRpcResponse {
            ok: false,
            result: None,
            error: Some(format!("{err:#}")),
        },
    }
}

async fn dispatch_local_inner(
    hub: &crate::bus::BusClient,
    owner_cfg: &crate::config::CliConfig,
    method: &str,
    params: serde_json::Value,
) -> Result<serde_json::Value> {
    // EN: Refuse if this hub is itself a proxy (must not recurse).
    if hub.is_daemon_proxy() {
        return Err(anyhow!("hub rpc refused on proxy client"));
    }
    match method {
        "list_connected" => {
            let peers = hub.list_connected().await;
            let rows: Vec<PeerNameRow> = peers
                .into_iter()
                .map(|(device_id, display_name)| PeerNameRow {
                    device_id,
                    display_name,
                })
                .collect();
            Ok(serde_json::to_value(rows)?)
        }
        "peer_compat_for" => {
            let remote = params
                .get("remoteDeviceId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            match hub.peer_compat_for(remote).await {
                Some(advert) => Ok(serde_json::to_value(CompatAdvertRow {
                    wire_protocol: advert.wire_protocol,
                    product_version: advert.product_version,
                    features: advert.features,
                })?),
                None => Ok(serde_json::Value::Null),
            }
        }
        "disconnect_all_peers" => {
            let closed = hub.disconnect_all_peers().await;
            Ok(serde_json::json!(closed))
        }
        "is_connected_to" => {
            let remote = params
                .get("remoteDeviceId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            Ok(serde_json::json!(hub.is_connected_to(remote).await))
        }
        "drop_peer" => {
            let remote = params
                .get("remoteDeviceId")
                .and_then(|v| v.as_str())
                .unwrap_or("");
            hub.drop_peer(remote).await;
            Ok(serde_json::Value::Null)
        }
        "resolve_remote_id" => {
            let needle = params.get("needle").and_then(|v| v.as_str()).unwrap_or("");
            Ok(serde_json::json!(hub.resolve_remote_id(needle).await?))
        }
        "tabs_all" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let show_url = params
                .get("showUrl")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let bundles = hub.tabs_all(from, show_url).await?;
            let rows: Vec<TabsBundleRow> = bundles
                .into_iter()
                .map(|(device_id, display_name, rows)| TabsBundleRow {
                    device_id,
                    display_name,
                    rows,
                })
                .collect();
            Ok(serde_json::to_value(rows)?)
        }
        "tabs_ops_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let op: SyncTabsOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            hub.tabs_ops_on(from, remote, op).await?;
            Ok(serde_json::Value::Null)
        }
        "tabs_ops" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let op: SyncTabsOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            hub.tabs_ops(from, op).await?;
            Ok(serde_json::Value::Null)
        }
        "open_tabs_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let urls: Vec<String> = serde_json::from_value(
                params
                    .get("urls")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!([])),
            )?;
            let group_title = params
                .get("groupTitle")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let window_id = params.get("windowId").and_then(|v| v.as_i64());
            let (opened_urls, detail) = hub
                .open_tabs_on(from, remote, urls, group_title, window_id)
                .await?;
            Ok(serde_json::json!({ "openedUrls": opened_urls, "detail": detail }))
        }
        "open_tabs" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let urls: Vec<String> = serde_json::from_value(
                params
                    .get("urls")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!([])),
            )?;
            let window_id = params.get("windowId").and_then(|v| v.as_i64());
            let opened = hub.open_tabs(from, urls, window_id).await?;
            Ok(serde_json::to_value(opened)?)
        }
        "bookmarks_import_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let parent_id = params
                .get("parentId")
                .and_then(|v| v.as_str())
                .map(str::to_string);
            let items: Vec<BookmarkImportItem> = serde_json::from_value(
                params
                    .get("items")
                    .cloned()
                    .unwrap_or_else(|| serde_json::json!([])),
            )?;
            let created = hub
                .bookmarks_import_on(from, remote, parent_id, items)
                .await?;
            Ok(serde_json::json!(created))
        }
        "bookmarks_ops_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let op: SyncBookmarksOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            hub.bookmarks_ops_on(from, remote, op).await?;
            Ok(serde_json::Value::Null)
        }
        "bookmarks_ops" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let op: SyncBookmarksOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            hub.bookmarks_ops(from, op).await?;
            Ok(serde_json::Value::Null)
        }
        "snapshot_query_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let locale = params
                .get("locale")
                .and_then(|v| v.as_str())
                .unwrap_or("en");
            let op: SyncSnapshotQueryOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            op.validate().map_err(|e| anyhow!("{e:?}"))?;
            let reply = hub.snapshot_query_on(from, remote, op, locale).await?;
            Ok(serde_json::to_value(reply)?)
        }
        "snapshot_ops_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let locale = params
                .get("locale")
                .and_then(|v| v.as_str())
                .unwrap_or("en");
            let op: SyncSnapshotOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            op.validate().map_err(|e| anyhow!("{e:?}"))?;
            let reply = hub.snapshot_ops_on(from, remote, op, locale).await?;
            Ok(serde_json::to_value(reply)?)
        }
        "probe_capabilities_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let locale = params
                .get("locale")
                .and_then(|v| v.as_str())
                .unwrap_or("en");
            let lines = hub.probe_capabilities_on(from, remote, locale).await?;
            Ok(serde_json::to_value(lines)?)
        }
        "dom_list_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let tab_id = params.get("tabId").and_then(|v| v.as_i64()).unwrap_or(0);
            let scope = params.get("scope").and_then(|v| v.as_str()).unwrap_or("");
            let flavor = params.get("flavor").and_then(|v| v.as_str()).unwrap_or("");
            let show_tag = params
                .get("showTag")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let pattern = params.get("pattern").and_then(|v| v.as_str()).unwrap_or("");
            let scroll_scan = params
                .get("scrollScan")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let scroll_step_vh = params
                .get("scrollStepVh")
                .and_then(|v| v.as_u64())
                .and_then(|n| u32::try_from(n).ok());
            let scroll_max = params
                .get("scrollMax")
                .and_then(|v| v.as_u64())
                .and_then(|n| u32::try_from(n).ok());
            let scroll_stable = params
                .get("scrollStable")
                .and_then(|v| v.as_u64())
                .and_then(|n| u32::try_from(n).ok());
            let paths = params
                .get("paths")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let lines = hub
                .dom_list_on(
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
                .await?;
            Ok(serde_json::to_value(lines)?)
        }
        "tab_capture_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let tab_id = params.get("tabId").and_then(|v| v.as_i64()).unwrap_or(0);
            let quality = params
                .get("quality")
                .and_then(|v| v.as_u64())
                .and_then(|n| u32::try_from(n).ok())
                .unwrap_or(60);
            let (mime, data, inventory) = hub.tab_capture_on(from, remote, tab_id, quality).await?;
            Ok(serde_json::json!({
                "mime": mime,
                "data": data,
                "inventory": inventory,
            }))
        }
        "nav_control_on" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let tab_id = params.get("tabId").and_then(|v| v.as_i64()).unwrap_or(0);
            let op: SyncNavControlOp = serde_json::from_value(
                params.get("op").cloned().unwrap_or(serde_json::Value::Null),
            )?;
            let detail = hub.nav_control_on(from, remote, tab_id, op).await?;
            Ok(serde_json::to_value(detail)?)
        }
        "ping_one" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let ack = hub.ping_one(from, remote).await?;
            Ok(serde_json::to_value(ack)?)
        }
        "search_query" => {
            let from = params.get("from").and_then(|v| v.as_str()).unwrap_or("");
            let dispatch_line = params
                .get("dispatchLine")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .to_string();
            // EN: Missing or JSON null → all connected peers (`None`).
            //     Do not `from_value::<Vec<_>>(Null)` (that is the "null, expected a sequence" bug).
            // JA: 欠落／JSON null は全接続 peer（`None`）。
            //     `Vec` へ null を読むと「null, expected a sequence」になる。
            let remote_filter: Option<Vec<String>> = match params.get("remoteFilter") {
                None | Some(serde_json::Value::Null) => None,
                Some(value) => Some(serde_json::from_value(value.clone())?),
            };
            let hits = hub
                .search_query_with_progress(from, dispatch_line, remote_filter, |_| {})
                .await?;
            let rows: Vec<TaggedHitRow> = hits
                .into_iter()
                .map(|h| TaggedHitRow {
                    peer_device_id: h.peer_device_id,
                    peer_display_name: h.peer_display_name,
                    hit: h.hit,
                })
                .collect();
            Ok(serde_json::to_value(rows)?)
        }
        "tabs_changed_poll" => {
            let since = params
                .get("sinceEpoch")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let (epoch, notices) = hub.tabs_changed_poll(since).await;
            let dto: Vec<TabsChangedNoticeDto> = notices
                .into_iter()
                .map(|n| TabsChangedNoticeDto {
                    from: n.from,
                    first: n.first,
                })
                .collect();
            Ok(serde_json::to_value(TabsChangedPoll {
                epoch,
                notices: dto,
            })?)
        }
        "setup_begin" => {
            if !crate::door::is_door_listening() {
                return Err(anyhow!("setup requires the resident door owner"));
            }
            let info = crate::setup_session::begin()?;
            Ok(serde_json::to_value(info)?)
        }
        "setup_status" => Ok(serde_json::to_value(crate::setup_session::status())?),
        "setup_approve" => {
            let Some(accept) = params.get("accept").and_then(|v| v.as_bool()) else {
                return Err(anyhow!("setup_approve requires boolean accept"));
            };
            // EN: Identity and display name come from disk (the door copy carries a role prefix);
            //     the unlocked keys only exist in the owner's memory.
            let mut cfg = crate::config::CliConfig::load_or_create()?;
            if cfg.device_id != owner_cfg.device_id {
                return Err(anyhow!("setup_approve: door owner identity mismatch"));
            }
            cfg.unlocked = owner_cfg.unlocked.clone();
            crate::setup_session::approve(&cfg, accept)?;
            Ok(serde_json::to_value(crate::setup_session::status())?)
        }
        "setup_push_settings" => {
            let remote = params.get("remote").and_then(|v| v.as_str()).unwrap_or("");
            let include_images = params
                .get("includeImages")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let report = crate::setup_push::push_settings(hub, remote, include_images).await?;
            Ok(serde_json::to_value(report)?)
        }
        "setup_cancel" => {
            crate::setup_session::cancel();
            Ok(serde_json::Value::Null)
        }
        other => Err(anyhow!("unknown hub rpc method: {other}")),
    }
}

async fn post_hub_rpc(body: &HubRpcRequest) -> Result<HubRpcResponse> {
    post_hub_rpc_at(&format!("127.0.0.1:{DOOR_PORT}"), body).await
}

/** EN: POST one hub RPC to `addr`. Production uses the fixed door; tests point this at a fake door. */
async fn post_hub_rpc_at(addr: &str, body: &HubRpcRequest) -> Result<HubRpcResponse> {
    use tokio::io::{AsyncReadExt, AsyncWriteExt};
    use tokio::net::TcpStream;

    let payload = serde_json::to_vec(body)?;
    if payload.len() > MAX_RPC_BYTES {
        return Err(anyhow!("hub rpc request too large"));
    }
    let mut stream = tokio::time::timeout(HUB_RPC_TIMEOUT, TcpStream::connect(addr))
        .await
        .map_err(|_| anyhow!("connect timeout to resident door"))?
        .context("connect to resident door")?;

    let authorization = crate::door_auth::authorization_header_line();
    let request = format!(
        "POST /v1/hub/rpc HTTP/1.1\r\nHost: {addr}\r\n{authorization}Content-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n",
        payload.len()
    );
    stream.write_all(request.as_bytes()).await?;
    stream.write_all(&payload).await?;
    stream.flush().await?;

    let mut raw = Vec::new();
    tokio::time::timeout(HUB_RPC_TIMEOUT, stream.read_to_end(&mut raw))
        .await
        .map_err(|_| anyhow!("read timeout from resident door"))?
        .context("read hub rpc response")?;

    parse_hub_rpc_http(&raw)
}

/** EN: Turn a resident HTTP reply into the hub RPC body, or the error the caller should show. */
fn parse_hub_rpc_http(raw: &[u8]) -> Result<HubRpcResponse> {
    let text = String::from_utf8_lossy(raw);
    let Some((_, header_body)) = text.split_once("\r\n\r\n") else {
        return Err(anyhow!("invalid HTTP response from resident"));
    };
    let status_line = text.lines().next().unwrap_or("");
    if !status_line.contains(" 200 ") && !status_line.ends_with(" 200") {
        if let Ok(err_body) = serde_json::from_str::<serde_json::Value>(header_body.trim()) {
            if let Some(msg) = err_body.get("error").and_then(|v| v.as_str()) {
                return Err(anyhow!("{msg}"));
            }
        }
        return Err(anyhow!("resident hub rpc HTTP {status_line}"));
    }
    let body_trim = header_body.trim();
    if body_trim.len() > MAX_RPC_RESPONSE_BYTES {
        return Err(anyhow!("hub rpc response too large"));
    }
    serde_json::from_str(body_trim).context("parse hub rpc JSON response")
}

#[cfg(test)]
mod tests {
    use super::HubRpcRequest;
    use crate::security::hub_rpc_policy::{classify, HUB_RPC_METHODS};

    /// EN: Every arm served by `dispatch_local_inner` must be classified, and vice versa.
    #[test]
    fn dispatch_arms_match_policy_table() {
        let source = include_str!("hub_rpc.rs");
        let start = source
            .find("async fn dispatch_local_inner(")
            .expect("dispatch fn");
        let end = start + source[start..].find("other => Err(").expect("fallback arm");
        let body = &source[start..end];
        let mut served: Vec<&str> = Vec::new();
        for line in body.lines() {
            let trimmed = line.trim();
            if let Some(rest) = trimmed.strip_prefix('"') {
                if let Some((name, tail)) = rest.split_once('"') {
                    if tail.trim_start().starts_with("=>") {
                        served.push(name);
                    }
                }
            }
        }
        assert!(!served.is_empty());
        for name in &served {
            assert!(
                classify(name).is_some(),
                "unclassified hub rpc method {name}"
            );
        }
        for (name, _) in HUB_RPC_METHODS {
            assert!(served.contains(name), "classified but not served: {name}");
        }
    }

    #[test]
    fn parse_rejects_truncated_and_error_replies() {
        let truncated = super::parse_hub_rpc_http(b"HTTP/1.1 200 OK\r\n");
        assert!(truncated.is_err());
        let denied = super::parse_hub_rpc_http(b"HTTP/1.1 403 Forbidden\r\n\r\n{\"error\":\"no\"}");
        assert!(denied.unwrap_err().to_string().contains("no"));
        let ok = super::parse_hub_rpc_http(b"HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"result\":null}")
            .expect("parsed");
        assert!(ok.ok);
    }

    async fn serve_once(response: &'static [u8]) -> String {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
            .await
            .expect("bind fake door");
        let addr = listener.local_addr().expect("addr").to_string();
        tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.expect("accept");
            let mut buf = vec![0u8; 8192];
            let _ = tokio::io::AsyncReadExt::read(&mut socket, &mut buf).await;
            let _ = tokio::io::AsyncWriteExt::write_all(&mut socket, response).await;
        });
        addr
    }

    fn block_on<T>(future: impl std::future::Future<Output = T>) -> T {
        tokio::runtime::Builder::new_current_thread()
            .enable_all()
            .build()
            .expect("runtime")
            .block_on(future)
    }

    #[test]
    fn fake_door_returns_hub_body_and_maps_refusal() {
        let body = HubRpcRequest {
            method: "sync_status".into(),
            params: serde_json::json!({}),
        };
        let ok = block_on(async {
            let addr =
                serve_once(b"HTTP/1.1 200 OK\r\n\r\n{\"ok\":true,\"result\":{\"peers\":[]}}").await;
            super::post_hub_rpc_at(&addr, &body).await
        })
        .expect("ok");
        assert!(ok.ok);

        let denied = block_on(async {
            let addr = serve_once(b"HTTP/1.1 403 Forbidden\r\n\r\n{\"error\":\"no\"}").await;
            super::post_hub_rpc_at(&addr, &body).await
        });
        assert!(denied.unwrap_err().to_string().contains("no"));
    }

    #[test]
    fn fake_door_unreachable_is_an_error() {
        let addr = block_on(async {
            let listener = tokio::net::TcpListener::bind("127.0.0.1:0")
                .await
                .expect("bind");
            let addr = listener.local_addr().expect("addr").to_string();
            drop(listener);
            addr
        });
        let body = HubRpcRequest {
            method: "sync_status".into(),
            params: serde_json::json!({}),
        };
        let err = block_on(super::post_hub_rpc_at(&addr, &body)).expect_err("closed");
        assert!(err.to_string().contains("resident door"));
    }
}
