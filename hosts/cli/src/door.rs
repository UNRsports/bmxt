//! EN: Loopback HTTP listener for Family-authenticated auto-connect (todo §11) + exec (todo §14).
//! JA: Family 認証付き自動接続（todo §11）と exec（todo §14）用 loopback HTTP 待ち受け。

use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

use anyhow::{anyhow, Result};
use axum::extract::State;
use axum::http::{HeaderValue, Method, StatusCode};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use bmxt_core::ir::EXIT_FAILURE;
use bmxt_family::{seal_json_payload, SealKind};
use bmxt_peer_rtc::PeerSession;
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;
use tower_http::cors::{Any, CorsLayer};

use crate::adapter::CliHostAdapter;
use crate::bus::BusClient;
use crate::command_io::{CommandIo, InteractionMode};
use crate::config::CliConfig;
use crate::connect::wait_connected_brief;
use crate::handshake;
use crate::hub_rpc::{self, HubRpcRequest};
use crate::msgs::t_cli;

/// EN: Fixed loopback port shared with the extension (CONTRACT / todo §11).
pub const DOOR_PORT: u16 = 17653;

/// EN: True after this process successfully bound the localhost server door.
/// JA: このプロセスが localhost サーバ door の bind に成功したら true。
static DOOR_LISTENING: AtomicBool = AtomicBool::new(false);

/// EN: Set by `bmxt daemon run` so `POST /v1/daemon/shutdown` can stop the host (OS-neutral).
/// JA: `bmxt daemon run` がセット。`POST /v1/daemon/shutdown` で OS 非依存に停止できる。
static DAEMON_SHUTDOWN: OnceLock<Arc<Notify>> = OnceLock::new();

/**
 * EN: Whether this process currently owns the server door (`:DOOR_PORT`).
 * JA: このプロセスがサーバ door（`:DOOR_PORT`）を所有しているか。
 */
pub fn is_door_listening() -> bool {
    DOOR_LISTENING.load(Ordering::SeqCst)
}

/**
 * EN: Enable loopback shutdown for this process (daemon run). Returns the wait handle.
 * JA: このプロセス向け loopback 停止を有効化（daemon run）。待機ハンドルを返す。
 */
pub fn enable_daemon_shutdown() -> Arc<Notify> {
    let notify = Arc::new(Notify::new());
    match DAEMON_SHUTDOWN.set(Arc::clone(&notify)) {
        Ok(()) => notify,
        Err(_) => Arc::clone(
            DAEMON_SHUTDOWN
                .get()
                .expect("daemon shutdown notify installed"),
        ),
    }
}

/**
 * EN: True when this process accepts `POST /v1/daemon/shutdown`.
 * JA: このプロセスが `POST /v1/daemon/shutdown` を受け付けるか。
 */
pub fn daemon_shutdown_enabled() -> bool {
    DAEMON_SHUTDOWN.get().is_some()
}

fn request_daemon_shutdown() {
    if let Some(notify) = DAEMON_SHUTDOWN.get() {
        notify.notify_waiters();
    }
}

const DOOR_HELLO_TTL_MS: i64 = 60_000;
const DOOR_HTML: &str = r#"<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>BMXt localhost listener</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.45; }
    code { background: #f2f2f2; padding: 0.1em 0.35em; }
  </style>
</head>
<body>
  <h1>BMXt localhost listener</h1>
  <p>Family-authenticated connection endpoint for the BMXt extension (loopback only).</p>
  <p>Open the BMXt prompt window in each browser; Family-authenticated auto-reconnect uses this listener.</p>
  <p>Manual clipboard / file connection setup remains available as fallback.</p>
  <p><code>GET /v1/hello</code> · <code>POST /v1/handshake/offer</code> · <code>POST /v1/exec</code> · <code>POST /v1/hub/rpc</code> · <code>POST /v1/daemon/shutdown</code> (daemon only)</p>
</body>
</html>"#;

const MAX_EXEC_LINE_BYTES: usize = 200_000;

#[derive(Clone)]
struct DoorState {
    cfg: CliConfig,
    hub: Arc<BusClient>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct DoorHelloBody {
    v: u32,
    kind: &'static str,
    family_id: String,
    device_id: String,
    display_name: String,
    port: u16,
    /// EN: §29 wire protocol (independent of hello body schema `v`).
    wire_protocol: u32,
    /// EN: CLI product semver (diagnostics only).
    cli_version: String,
    /// EN: Closed feature vocabulary this CLI build advertises.
    features: Vec<&'static str>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct HelloResponse {
    envelope: bmxt_family::SealedEnvelope,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct OfferRequest {
    sealed_offer: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct AnswerResponse {
    sealed_answer: String,
}

#[derive(Debug, Serialize)]
struct ErrorBody {
    error: String,
}

#[derive(Debug, Deserialize)]
struct ExecRequest {
    line: String,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExecResponse {
    stdout: Vec<String>,
    stderr: Vec<String>,
    exit_status: i32,
}

/**
 * EN: Try to become the localhost server. On bind failure, log peer-only mode (no panic).
 * JA: localhost サーバ化を試行。bind 失敗時は peer のみモードをログ（パニックしない）。
 * @returns true if this process owns the door after the call
 */
pub async fn try_spawn_door(cfg: CliConfig, hub: Arc<BusClient>) -> bool {
    if is_door_listening() {
        return true;
    }
    match spawn_door(cfg, hub).await {
        Ok(()) => true,
        Err(err) => {
            let error_text = format!("{err:#}");
            eprintln!(
                "{}",
                t_cli("cmd.cli.door.bindFailed", &[("error", error_text.as_str())])
            );
            eprintln!(
                "{}",
                t_cli(
                    "cmd.cli.door.peerOnlyMode",
                    &[("port", &DOOR_PORT.to_string())]
                )
            );
            false
        }
    }
}

/**
 * EN: Bind 127.0.0.1 only and serve the localhost listener (does not block the REPL).
 * JA: 127.0.0.1 のみ bind し localhost 待ち受けを serve（REPL はブロックしない）。
 */
async fn spawn_door(cfg: CliConfig, hub: Arc<BusClient>) -> Result<()> {
    cfg.require_family()?;
    let state = DoorState { cfg, hub };
    let cors = CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers(Any)
        .allow_origin(Any);
    let app = Router::new()
        .route("/", get(index_html))
        .route("/v1/hello", get(hello))
        .route("/v1/handshake/offer", post(handshake_offer))
        .route("/v1/exec", post(exec_line))
        .route("/v1/hub/rpc", post(hub_rpc_line))
        .route("/v1/daemon/shutdown", post(daemon_shutdown))
        .layer(cors)
        .with_state(state);
    let addr = SocketAddr::from(([127, 0, 0, 1], DOOR_PORT));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| anyhow!("localhost listener bind {addr}: {e}"))?;
    DOOR_LISTENING.store(true, Ordering::SeqCst);
    eprintln!(
        "{}",
        t_cli(
            "cmd.cli.door.listening",
            &[("port", &DOOR_PORT.to_string())]
        )
    );
    tokio::spawn(async move {
        if let Err(err) = axum::serve(listener, app).await {
            DOOR_LISTENING.store(false, Ordering::SeqCst);
            let error_text = format!("{err}");
            crate::repl_log::line(&t_cli(
                "cmd.cli.door.stopped",
                &[("error", error_text.as_str())],
            ));
        }
    });
    Ok(())
}

async fn index_html() -> Html<&'static str> {
    Html(DOOR_HTML)
}

async fn hello(State(state): State<DoorState>) -> Response {
    let (family_id, seed_b64) = match state.cfg.require_family() {
        Ok(pair) => pair,
        Err(err) => {
            return json_err(StatusCode::SERVICE_UNAVAILABLE, err.to_string());
        }
    };
    let body = DoorHelloBody {
        v: 1,
        kind: "localhost-door",
        family_id: family_id.to_string(),
        device_id: state.cfg.device_id.clone(),
        display_name: state.cfg.display_name.clone(),
        port: DOOR_PORT,
        wire_protocol: bmxt_sync_wire::BMXT_WIRE_PROTOCOL,
        cli_version: env!("CARGO_PKG_VERSION").to_string(),
        features: bmxt_sync_wire::BMXT_COMPAT_FEATURES.to_vec(),
    };
    let now = chrono::Utc::now().timestamp_millis();
    let envelope = match seal_json_payload(
        family_id,
        seed_b64,
        &state.cfg.device_id,
        "*",
        SealKind::Signal,
        &body,
        DOOR_HELLO_TTL_MS,
        now,
    ) {
        Ok(env) => env,
        Err(err) => return json_err(StatusCode::INTERNAL_SERVER_ERROR, err.to_string()),
    };
    (StatusCode::OK, Json(HelloResponse { envelope })).into_response()
}

async fn handshake_offer(
    State(state): State<DoorState>,
    Json(req): Json<OfferRequest>,
) -> Response {
    let sealed_offer = req.sealed_offer.trim();
    if sealed_offer.is_empty() || sealed_offer.len() > 200_000 {
        return json_err(StatusCode::BAD_REQUEST, "invalid sealedOffer".into());
    }
    if let Err(err) = state.cfg.require_family() {
        return json_err(StatusCode::SERVICE_UNAVAILABLE, err.to_string());
    }

    let (session, mut events) = match PeerSession::create("door-peer".into(), None).await {
        Ok(pair) => pair,
        Err(err) => {
            return json_err(StatusCode::INTERNAL_SERVER_ERROR, format!("session: {err}"));
        }
    };
    let accepted = match handshake::accept_offer_code(&state.cfg, &session, sealed_offer).await {
        Ok(a) => a,
        Err(err) => {
            session.close().await;
            // EN: Wrong Family seed / garbage → extension must ignore this door.
            return json_err(StatusCode::UNAUTHORIZED, format!("sealed offer rejected: {err}"));
        }
    };

    // EN: Replace a stale/zombie session instead of 409 — browser door retry must remesh.
    // JA: ゾンビセッションは 409 せず差し替え。ブラウザ door リトライで remesh できるようにする。
    if state
        .hub
        .is_connected_to(&accepted.remote_device_id)
        .await
    {
        crate::repl_log::line(&format!(
            "door: replacing prior session for {}",
            accepted.remote_device_id
        ));
        state.hub.drop_peer(&accepted.remote_device_id).await;
    }

    // EN: Return the sealed answer first so the browser can apply it; attach after DC opens.
    let sealed_answer = accepted.answer_code.clone();
    let remote_id = accepted.remote_device_id.clone();
    let remote_name = accepted.remote_display_name.clone();
    let hub = Arc::clone(&state.hub);
    tokio::spawn(async move {
        match wait_connected_brief(&session, &mut events, 45).await {
            Ok(early) => {
                hub.attach_peer(session, events, remote_id.clone(), remote_name.clone(), early)
                    .await;
                crate::repl_log::line(&format!(
                    "connected: {remote_name} ({remote_id})"
                ));
            }
            Err(err) => {
                crate::repl_log::line(&format!(
                    "connect failed for {remote_id}: {err}"
                ));
                session.close().await;
            }
        }
    });

    (
        StatusCode::OK,
        Json(AnswerResponse {
            sealed_answer,
        }),
    )
        .into_response()
}

/**
 * EN: Controller hub RPC — local `BusClient` ops for attached Interactive REPL (todo §21).
 * JA: コントローラ hub RPC。attach した Interactive REPL 向け本地 `BusClient` 操作（todo §21）。
 */
async fn hub_rpc_line(State(state): State<DoorState>, Json(req): Json<HubRpcRequest>) -> Response {
    let method = req.method.trim();
    if method.is_empty() || method.len() > 64 {
        return json_err(StatusCode::BAD_REQUEST, "invalid hub rpc method".into());
    }
    let response = hub_rpc::dispatch_local(state.hub.as_ref(), req).await;
    (StatusCode::OK, Json(response)).into_response()
}

/**
 * EN: NonInteractive oneshot — run one grammar line on the resident hub (todo §14).
 * JA: 非対話ワンショット。常駐 hub 上で文法 1 行を実行する（todo §14）。
 */
async fn exec_line(State(state): State<DoorState>, Json(req): Json<ExecRequest>) -> Response {
    let line = req.line.trim();
    if line.is_empty() {
        return json_err(StatusCode::BAD_REQUEST, t_cli("cmd.cli.exec.emptyLine", &[]));
    }
    if line.len() > MAX_EXEC_LINE_BYTES {
        return json_err(StatusCode::BAD_REQUEST, t_cli("cmd.cli.exec.lineTooLong", &[]));
    }

    let mut cfg = match CliConfig::load_or_create() {
        Ok(c) => c,
        Err(err) => {
            return json_err(
                StatusCode::INTERNAL_SERVER_ERROR,
                format!("load config: {err}"),
            );
        }
    };
    let mut setting_draft = None;
    let mut adapter = CliHostAdapter {
        cfg: &mut cfg,
        client: Some(state.hub.as_ref()),
        setting_draft: &mut setting_draft,
        mode: InteractionMode::NonInteractive,
        io: CommandIo::new(),
    };

    let outcome = match adapter.run_line(line).await {
        Ok(o) => o,
        Err(err) => {
            return (
                StatusCode::OK,
                Json(ExecResponse {
                    stdout: Vec::new(),
                    stderr: vec![format!("error: {err:#}")],
                    exit_status: EXIT_FAILURE,
                }),
            )
                .into_response();
        }
    };

    (
        StatusCode::OK,
        Json(ExecResponse {
            stdout: outcome.output.stdout,
            stderr: outcome.output.stderr,
            exit_status: outcome.exit_status,
        }),
    )
        .into_response()
}

/**
 * EN: Graceful daemon stop over loopback (todo §21). 404 when REPL owns the door.
 * JA: loopback 経由の graceful daemon 停止（todo §21）。REPL 所有時は 404。
 */
async fn daemon_shutdown() -> Response {
    if !daemon_shutdown_enabled() {
        return json_err(
            StatusCode::NOT_FOUND,
            "daemon shutdown is only available on `bmxt daemon run`".into(),
        );
    }
    request_daemon_shutdown();
    (
        StatusCode::OK,
        Json(serde_json::json!({ "ok": true })),
    )
        .into_response()
}

fn json_err(status: StatusCode, error: String) -> Response {
    let mut res = (status, Json(ErrorBody { error })).into_response();
    res.headers_mut().insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    res
}
