//! EN: Loopback HTTP listener for Family-authenticated auto-connect (todo §11) + exec (todo §14).
//! JA: Family 認証付き自動接続（todo §11）と exec（todo §14）用 loopback HTTP 待ち受け。

use std::net::SocketAddr;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, OnceLock};

use anyhow::{anyhow, Result};
use axum::extract::{Request, State};
use axum::http::{header, HeaderMap, HeaderValue, Method, StatusCode};
use axum::middleware::{self, Next};
use axum::response::{Html, IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use bmxt_core::ir::EXIT_FAILURE;
use bmxt_family::{seal_json_payload, SealKind};
use bmxt_peer_rtc::PeerSession;
use serde::{Deserialize, Serialize};
use tokio::sync::Notify;
use tower_http::cors::{AllowOrigin, CorsLayer};

use crate::adapter::CliHostAdapter;
use crate::bus::BusClient;
use crate::command_io::{CommandIo, InteractionMode};
use crate::config::CliConfig;
use crate::connect::wait_connected_brief;
use crate::door_auth;
use crate::handshake;
use crate::hub_rpc::{self, HubRpcRequest};
use crate::msgs::t_cli;
use crate::security;
use crate::setup_session::{self, ClaimRequest, SetupRefusal};

/// EN: Fixed loopback port shared with the extension (CONTRACT / todo §11).
pub const DOOR_PORT: u16 = 17653;

/// EN: Extension-facing routes (Family-sealed payloads; CORS for extension origins only).
const PATH_INDEX: &str = "/";
const PATH_HELLO: &str = "/v1/hello";
const PATH_HANDSHAKE_OFFER: &str = "/v1/handshake/offer";
/// EN: Setup routes (todo §33) — exist only while `bmxt setup` is active, else 404.
const PATH_SETUP_PAGE: &str = "/setup";
const PATH_SETUP_JS: &str = "/setup/app.js";
const PATH_SETUP_CSS: &str = "/setup/app.css";
const PATH_SETUP_CLAIM: &str = "/v1/setup/claim";
const PATH_SETUP_CLAIM_POLL: &str = "/v1/setup/claim/{claim_id}";
const MAX_SETUP_CLAIM_BYTES: usize = 4096;
/// EN: CLI-only routes (local bearer token; browser `Origin` rejected).
const PATH_EXEC: &str = "/v1/exec";
const PATH_HUB_RPC: &str = "/v1/hub/rpc";
const PATH_DAEMON_SHUTDOWN: &str = "/v1/daemon/shutdown";

/// EN: Origin schemes allowed by CORS on extension-facing routes.
const EXTENSION_ORIGIN_PREFIXES: [&str; 2] = ["chrome-extension://", "moz-extension://"];

/// EN: True after this process successfully bound the localhost server door.
/// JA: このプロセスが localhost サーバ door の bind に成功したら true。
static DOOR_LISTENING: AtomicBool = AtomicBool::new(false);

/// EN: Stop signal + serve task of this process's door (`release_door`).
/// JA: このプロセスの door の停止通知と serve タスク（`release_door` 用）。
struct DoorHandle {
    stop: Arc<Notify>,
    task: tokio::task::JoinHandle<()>,
}

static DOOR_HANDLE: std::sync::Mutex<Option<DoorHandle>> = std::sync::Mutex::new(None);

const DOOR_RELEASE_WAIT: std::time::Duration = std::time::Duration::from_secs(5);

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

/**
 * EN: Stop serving the door and free `:DOOR_PORT` (REPL → daemon hand-off in `bmxt setup`).
 *     Peer sessions are untouched. Returns false when this process does not own the door or the
 *     server did not stop in time.
 * JA: door の配信を止めて `:DOOR_PORT` を解放する（`bmxt setup` で REPL から daemon へ引き継ぐ）。
 *     peer セッションには触れない。door を所有していない、または時間内に止まらなければ false。
 */
pub async fn release_door() -> bool {
    let handle = {
        let mut guard = DOOR_HANDLE.lock().unwrap_or_else(|e| e.into_inner());
        guard.take()
    };
    let Some(handle) = handle else {
        return false;
    };
    handle.stop.notify_one();
    let stopped = tokio::time::timeout(DOOR_RELEASE_WAIT, handle.task)
        .await
        .is_ok();
    if stopped {
        DOOR_LISTENING.store(false, Ordering::SeqCst);
    }
    stopped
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
  <p>CLI routes (<code>/v1/exec</code>, <code>/v1/hub/rpc</code>, <code>/v1/daemon/shutdown</code>) require the local door token and reject browser requests.</p>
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

/// EN: Door bodies are closed: no password / key field exists or is accepted (todo §36).
/// JA: door の本文は閉じた形。パスワードや鍵の項目は存在せず受け付けない（todo §36）。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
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
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ExecRequest {
    line: String,
    /// EN: Refuse state-changing effects / UI actions / pipe consumers (MCP default).
    #[serde(default)]
    read_only: bool,
    /// EN: Optional agent-supplied reason shown (as untrusted text) on the receiving browser's
    ///     approval prompt. Validated with the shared Rust rules before anything runs.
    #[serde(default)]
    reason: Option<String>,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
struct ExecResponse {
    stdout: Vec<String>,
    stderr: Vec<String>,
    exit_status: i32,
    policy: &'static str,
}

/// EN: Echoed so clients can detect residents that predate `readOnly` / §35 `peer_only`.
fn exec_policy(read_only: bool) -> &'static str {
    security::exec_policy::door_policy_echo(read_only)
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
    let addr = SocketAddr::from(([127, 0, 0, 1], DOOR_PORT));
    let listener = tokio::net::TcpListener::bind(addr)
        .await
        .map_err(|e| anyhow!("localhost listener bind {addr}: {e}"))?;
    // EN: Load/create the token only after owning the port so a losing racer cannot replace it.
    // JA: ポート所有後にのみトークンを読み込み/生成する（競合に負けたプロセスが置き換えないため）。
    let token = match door_auth::load_or_create_door_token() {
        Ok(token) => token,
        Err(err) => {
            let error_text = format!("{err:#}");
            return Err(anyhow!(t_cli(
                "cmd.cli.door.tokenLoadFailed",
                &[("error", error_text.as_str())]
            )));
        }
    };
    let state = DoorState { cfg, hub };
    let app = build_door_router(state, Arc::from(token.as_str()));
    DOOR_LISTENING.store(true, Ordering::SeqCst);
    eprintln!(
        "{}",
        t_cli(
            "cmd.cli.door.listening",
            &[("port", &DOOR_PORT.to_string())]
        )
    );
    let stop = Arc::new(Notify::new());
    let stop_wait = Arc::clone(&stop);
    let task = tokio::spawn(async move {
        let served = axum::serve(listener, app)
            .with_graceful_shutdown(async move { stop_wait.notified().await })
            .await;
        if let Err(err) = served {
            DOOR_LISTENING.store(false, Ordering::SeqCst);
            let error_text = format!("{err}");
            crate::repl_log::line(&t_cli(
                "cmd.cli.door.stopped",
                &[("error", error_text.as_str())],
            ));
        }
    });
    let mut guard = DOOR_HANDLE.lock().unwrap_or_else(|e| e.into_inner());
    *guard = Some(DoorHandle { stop, task });
    Ok(())
}

fn build_door_router(state: DoorState, token: Arc<str>) -> Router {
    let extension_routes = Router::new()
        .route(PATH_INDEX, get(index_html))
        .route(PATH_HELLO, get(hello))
        .route(PATH_HANDSHAKE_OFFER, post(handshake_offer))
        .merge(setup_routes())
        .with_state(state.clone());
    let cli_routes = Router::new()
        .route(PATH_EXEC, post(exec_line))
        .route(PATH_HUB_RPC, post(hub_rpc_line))
        .route(PATH_DAEMON_SHUTDOWN, post(daemon_shutdown))
        .with_state(state);
    assemble_door_router(extension_routes, cli_routes, token)
}

/**
 * EN: `/setup` page + claim API. Page GETs are navigations (no `Origin`); claim calls must come
 *     from the extension background (`chrome-extension://` / `moz-extension://` origin).
 * JA: `/setup` ページと claim API。ページ GET はナビゲーション（`Origin` なし）。claim は拡張の
 *     background（`chrome-extension://` / `moz-extension://`）からのみ受け付ける。
 */
fn setup_routes<S: Clone + Send + Sync + 'static>() -> Router<S> {
    Router::new()
        .route(PATH_SETUP_PAGE, get(setup_page))
        .route(PATH_SETUP_JS, get(setup_page_js))
        .route(PATH_SETUP_CSS, get(setup_page_css))
        .route(PATH_SETUP_CLAIM, post(setup_claim))
        .route(PATH_SETUP_CLAIM_POLL, post(setup_claim_poll))
}

fn setup_not_found() -> Response {
    json_err(StatusCode::NOT_FOUND, "not found".into())
}

fn with_setup_page_headers(mut res: Response, content_type: &'static str) -> Response {
    let headers = res.headers_mut();
    headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(content_type));
    headers.insert(
        header::CONTENT_SECURITY_POLICY,
        HeaderValue::from_static(crate::setup_page::SETUP_PAGE_CSP),
    );
    headers.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    headers.insert(
        header::REFERRER_POLICY,
        HeaderValue::from_static("no-referrer"),
    );
    headers.insert(
        header::X_CONTENT_TYPE_OPTIONS,
        HeaderValue::from_static("nosniff"),
    );
    headers.insert(header::X_FRAME_OPTIONS, HeaderValue::from_static("DENY"));
    res
}

async fn setup_page() -> Response {
    if !setup_session::page_available() {
        return setup_not_found();
    }
    let body = crate::setup_page::render_setup_page();
    with_setup_page_headers(body.into_response(), "text/html; charset=utf-8")
}

async fn setup_page_js() -> Response {
    if !setup_session::page_available() {
        return setup_not_found();
    }
    with_setup_page_headers(
        crate::setup_page::SETUP_PAGE_JS.into_response(),
        "text/javascript; charset=utf-8",
    )
}

async fn setup_page_css() -> Response {
    if !setup_session::page_available() {
        return setup_not_found();
    }
    with_setup_page_headers(
        crate::setup_page::SETUP_PAGE_CSS.into_response(),
        "text/css; charset=utf-8",
    )
}

fn has_extension_origin(headers: &HeaderMap) -> bool {
    match headers.get(header::ORIGIN) {
        Some(origin) => is_extension_origin(origin),
        None => false,
    }
}

fn setup_refusal_response(refusal: SetupRefusal) -> Response {
    let (status, code) = match refusal {
        SetupRefusal::NoSetup => (StatusCode::NOT_FOUND, "unavailable"),
        SetupRefusal::Expired => (StatusCode::GONE, "expired"),
        SetupRefusal::Forbidden => (StatusCode::FORBIDDEN, "forbidden"),
        SetupRefusal::Conflict => (StatusCode::CONFLICT, "conflict"),
        SetupRefusal::Rejected => (StatusCode::FORBIDDEN, "rejected"),
    };
    let mut res = json_err(status, code.into());
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

async fn setup_claim(headers: HeaderMap, body: axum::body::Bytes) -> Response {
    if !setup_session::page_available() {
        return setup_not_found();
    }
    if !has_extension_origin(&headers) {
        return json_err(
            StatusCode::FORBIDDEN,
            t_cli("cmd.cli.door.originForbidden", &[]),
        );
    }
    if body.len() > MAX_SETUP_CLAIM_BYTES {
        return setup_refusal_response(SetupRefusal::Forbidden);
    }
    let request: ClaimRequest = match serde_json::from_slice(&body) {
        Ok(req) => req,
        Err(_) => return setup_refusal_response(SetupRefusal::Forbidden),
    };
    if !bmxt_family::is_well_formed_claim_token(request.claim_token.trim()) {
        return setup_refusal_response(SetupRefusal::Forbidden);
    }
    match setup_session::claim(&request) {
        Ok(accepted) => {
            crate::repl_log::line(&t_cli("cmd.cli.setup.claimReceived", &[]));
            let mut res = (StatusCode::OK, Json(accepted)).into_response();
            res.headers_mut()
                .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
            res
        }
        Err(refusal) => {
            if refusal == SetupRefusal::Conflict {
                crate::repl_log::line(&t_cli("cmd.cli.setup.claimConflict", &[]));
            }
            setup_refusal_response(refusal)
        }
    }
}

async fn setup_claim_poll(
    headers: HeaderMap,
    axum::extract::Path(claim_id): axum::extract::Path<String>,
) -> Response {
    if !setup_session::page_available() {
        return setup_not_found();
    }
    if !has_extension_origin(&headers) {
        return json_err(
            StatusCode::FORBIDDEN,
            t_cli("cmd.cli.door.originForbidden", &[]),
        );
    }
    if !bmxt_family::is_well_formed_opaque_id(&claim_id) {
        return setup_refusal_response(SetupRefusal::Forbidden);
    }
    let mut res = match setup_session::poll_result(&claim_id) {
        Ok(Some(sealed)) => (StatusCode::OK, Json(sealed)).into_response(),
        Ok(None) => (
            StatusCode::ACCEPTED,
            Json(serde_json::json!({ "pending": true })),
        )
            .into_response(),
        Err(refusal) => return setup_refusal_response(refusal),
    };
    res.headers_mut()
        .insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
    res
}

#[derive(Clone)]
struct CliAuthState {
    token: Arc<str>,
}

/**
 * EN: Apply door guards. All routes: loopback `Host` only (DNS rebinding).
 *     Extension routes: CORS for extension origins, web `Origin` → 403.
 *     CLI routes: any `Origin` → 403, missing/wrong bearer token → 401.
 * JA: door のガードを適用。全経路: loopback の `Host` のみ（DNS rebinding 対策）。
 *     拡張経路: 拡張オリジンのみ CORS、Web の `Origin` は 403。
 *     CLI 経路: `Origin` があれば 403、Bearer トークンが無い/不一致なら 401。
 */
fn assemble_door_router(extension_routes: Router, cli_routes: Router, token: Arc<str>) -> Router {
    let extension_cors = CorsLayer::new()
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([header::CONTENT_TYPE])
        .allow_origin(AllowOrigin::predicate(|origin: &HeaderValue, _parts| {
            is_extension_origin(origin)
        }));
    let extension = extension_routes
        .layer(middleware::from_fn(reject_web_origin))
        .layer(extension_cors);
    let cli = cli_routes.layer(middleware::from_fn_with_state(
        CliAuthState { token },
        require_cli_auth,
    ));
    Router::new()
        .merge(extension)
        .merge(cli)
        .layer(middleware::from_fn(require_loopback_host))
}

fn is_extension_origin(origin: &HeaderValue) -> bool {
    let Ok(text) = origin.to_str() else {
        return false;
    };
    let lower = text.to_ascii_lowercase();
    EXTENSION_ORIGIN_PREFIXES
        .iter()
        .any(|prefix| lower.starts_with(prefix) && lower.len() > prefix.len())
}

fn is_allowed_host(headers: &HeaderMap) -> bool {
    let Some(value) = headers.get(header::HOST) else {
        return false;
    };
    let Ok(text) = value.to_str() else {
        return false;
    };
    let host = text.trim().to_ascii_lowercase();
    let ipv4 = format!("127.0.0.1:{DOOR_PORT}");
    let named = format!("localhost:{DOOR_PORT}");
    host == ipv4 || host == named
}

async fn require_loopback_host(request: Request, next: Next) -> Response {
    if !is_allowed_host(request.headers()) {
        return json_err(
            StatusCode::FORBIDDEN,
            t_cli(
                "cmd.cli.door.hostForbidden",
                &[("port", &DOOR_PORT.to_string())],
            ),
        );
    }
    next.run(request).await
}

/**
 * EN: Extension routes — absent / `null` / extension origins pass; `http(s)://` pages are refused.
 * JA: 拡張経路。`Origin` なし・`null`・拡張オリジンは通し、`http(s)://` のページは拒否。
 */
async fn reject_web_origin(request: Request, next: Next) -> Response {
    if let Some(origin) = request.headers().get(header::ORIGIN) {
        let lower = origin.to_str().unwrap_or("").to_ascii_lowercase();
        let is_web_page = lower.starts_with("http://") || lower.starts_with("https://");
        let is_unreadable = origin.to_str().is_err();
        if is_web_page || is_unreadable {
            return json_err(
                StatusCode::FORBIDDEN,
                t_cli("cmd.cli.door.originForbidden", &[]),
            );
        }
    }
    next.run(request).await
}

/**
 * EN: Parse `Authorization: Bearer <token>` (scheme case-insensitive). `None` when absent/malformed.
 * JA: `Authorization: Bearer <token>` を解釈（scheme は大小無視）。無い/不正なら `None`。
 */
fn bearer_token(headers: &HeaderMap) -> Option<String> {
    let value = headers.get(header::AUTHORIZATION)?;
    let text = value.to_str().ok()?;
    let (scheme, credential) = text.trim().split_once(' ')?;
    if !scheme.eq_ignore_ascii_case("bearer") {
        return None;
    }
    let credential = credential.trim();
    if credential.is_empty() {
        return None;
    }
    Some(credential.to_string())
}

async fn require_cli_auth(
    State(auth): State<CliAuthState>,
    request: Request,
    next: Next,
) -> Response {
    if request.headers().contains_key(header::ORIGIN) {
        return json_err(
            StatusCode::FORBIDDEN,
            t_cli("cmd.cli.door.originForbidden", &[]),
        );
    }
    let Some(presented) = bearer_token(request.headers()) else {
        return unauthorized(t_cli("cmd.cli.door.authRequired", &[]));
    };
    if !door_auth::tokens_match(&auth.token, &presented) {
        let path_text = door_auth::door_token_path()
            .map(|p| p.display().to_string())
            .unwrap_or_else(|_| door_auth::DOOR_TOKEN_FILE_NAME.to_string());
        return unauthorized(t_cli(
            "cmd.cli.door.authInvalid",
            &[("path", path_text.as_str())],
        ));
    }
    next.run(request).await
}

fn unauthorized(message: String) -> Response {
    let mut res = json_err(StatusCode::UNAUTHORIZED, message);
    res.headers_mut()
        .insert(header::WWW_AUTHENTICATE, HeaderValue::from_static("Bearer"));
    res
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
            crate::repl_log::line(&format!("sealed offer rejected: {err}"));
            return json_err(
                StatusCode::UNAUTHORIZED,
                format!("sealed offer rejected: {err}"),
            );
        }
    };

    // EN: Replace a stale/zombie session instead of 409 — browser door retry must remesh.
    //     A transient ICE drop keeps the session bound after it leaves `connected`.
    // JA: ゾンビセッションは 409 せず差し替え。ブラウザ door リトライで remesh できるようにする。
    //     ICE の一時断では `connected` から外れてもセッションは残る。
    if state.hub.has_session(&accepted.remote_device_id).await {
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
                hub.attach_peer(
                    session,
                    events,
                    remote_id.clone(),
                    remote_name.clone(),
                    early,
                )
                .await;
                crate::repl_log::line(&format!("connected: {remote_name} ({remote_id})"));
            }
            Err(err) => {
                crate::repl_log::line(&format!("connect failed for {remote_id}: {err}"));
                session.close().await;
            }
        }
    });

    (StatusCode::OK, Json(AnswerResponse { sealed_answer })).into_response()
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
    let response = hub_rpc::dispatch_local(state.hub.as_ref(), &state.cfg, req).await;
    (StatusCode::OK, Json(response)).into_response()
}

/**
 * EN: NonInteractive oneshot — run one grammar line on the resident hub (todo §14).
 * JA: 非対話ワンショット。常駐 hub 上で文法 1 行を実行する（todo §14）。
 */
async fn exec_line(State(state): State<DoorState>, Json(req): Json<ExecRequest>) -> Response {
    let line = req.line.trim();
    if line.is_empty() {
        return json_err(
            StatusCode::BAD_REQUEST,
            t_cli("cmd.cli.exec.emptyLine", &[]),
        );
    }
    if line.len() > MAX_EXEC_LINE_BYTES {
        return json_err(
            StatusCode::BAD_REQUEST,
            t_cli("cmd.cli.exec.lineTooLong", &[]),
        );
    }

    let reason = match security::validated_reason(req.reason.as_deref()) {
        Ok(r) => r,
        Err(token) => {
            return json_err(
                StatusCode::BAD_REQUEST,
                t_cli("security.exec.invalidReason", &[("error", token)]),
            );
        }
    };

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
        read_only: req.read_only,
        origin: security::exec_policy::ExecOrigin::Door,
    };

    let outcome = match security::with_reason(reason, adapter.run_line(line)).await {
        Ok(o) => o,
        Err(err) => {
            return (
                StatusCode::OK,
                Json(ExecResponse {
                    stdout: Vec::new(),
                    stderr: vec![format!("error: {err:#}")],
                    exit_status: EXIT_FAILURE,
                    policy: exec_policy(req.read_only),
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
            policy: exec_policy(req.read_only),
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
    (StatusCode::OK, Json(serde_json::json!({ "ok": true }))).into_response()
}

fn json_err(status: StatusCode, error: String) -> Response {
    let mut res = (status, Json(ErrorBody { error })).into_response();
    res.headers_mut().insert(
        axum::http::header::CONTENT_TYPE,
        HeaderValue::from_static("application/json"),
    );
    res
}

#[cfg(test)]
// EN: `setup_session::test_lock` serializes tests over the process-wide setup session; each test
//     runs on its own current-thread runtime, so holding it across `.await` cannot deadlock.
#[allow(clippy::await_holding_lock)]
mod tests {
    use super::*;
    use axum::body::Body;
    use http_body_util::BodyExt;
    use tower::ServiceExt;

    const TEST_TOKEN: &str = "abcdefghijABCDEFGHIJ0123456789-_abcdefghijk";
    const GOOD_HOST: &str = "127.0.0.1:17653";

    fn stub_router() -> Router {
        let extension_routes = Router::new()
            .route(PATH_INDEX, get(|| async { "index" }))
            .route(PATH_HELLO, get(|| async { "hello" }))
            .route(PATH_HANDSHAKE_OFFER, post(|| async { "offer" }));
        let cli_routes = Router::new()
            .route(PATH_EXEC, post(|| async { "exec" }))
            .route(PATH_HUB_RPC, post(|| async { "rpc" }))
            .route(PATH_DAEMON_SHUTDOWN, post(|| async { "shutdown" }));
        assemble_door_router(extension_routes, cli_routes, Arc::from(TEST_TOKEN))
    }

    fn request(method: Method, path: &str, headers: &[(&str, &str)]) -> Request {
        let mut builder = Request::builder().method(method).uri(path);
        for (name, value) in headers {
            builder = builder.header(*name, *value);
        }
        builder.body(Body::empty()).unwrap()
    }

    async fn send(req: Request) -> Response {
        stub_router().oneshot(req).await.unwrap()
    }

    async fn body_text(res: Response) -> String {
        let bytes = res.into_body().collect().await.unwrap().to_bytes();
        String::from_utf8(bytes.to_vec()).unwrap()
    }

    fn bearer(token: &str) -> String {
        format!("Bearer {token}")
    }

    #[test]
    fn exec_request_read_only_defaults_to_false() {
        let req: ExecRequest = serde_json::from_str(r#"{"line":"help"}"#).unwrap();
        assert!(!req.read_only);
        let req: ExecRequest = serde_json::from_str(r#"{"line":"help","readOnly":true}"#).unwrap();
        assert!(req.read_only);
    }

    #[test]
    fn door_bodies_refuse_password_or_key_fields() {
        for body in [
            r#"{"line":"help","password":"x"}"#,
            r#"{"line":"help","keys":{"vault":"x"}}"#,
            r#"{"line":"help","seedB64":"x"}"#,
        ] {
            assert!(serde_json::from_str::<ExecRequest>(body).is_err(), "{body}");
        }
        assert!(
            serde_json::from_str::<OfferRequest>(r#"{"sealedOffer":"x","password":"y"}"#).is_err()
        );
        assert!(serde_json::from_str::<OfferRequest>(r#"{"sealedOffer":"x"}"#).is_ok());
    }

    #[test]
    fn exec_response_echoes_policy() {
        let body = serde_json::to_value(ExecResponse {
            stdout: vec![],
            stderr: vec![],
            exit_status: 0,
            policy: exec_policy(true),
        })
        .unwrap();
        assert_eq!(body["policy"], "read_only");
        assert_eq!(exec_policy(false), "peer_only");
    }

    #[test]
    fn test_token_has_production_shape() {
        assert!(door_auth::is_valid_token_format(TEST_TOKEN));
    }

    #[tokio::test]
    async fn cli_routes_accept_correct_token() {
        let auth = bearer(TEST_TOKEN);
        for path in [PATH_EXEC, PATH_HUB_RPC, PATH_DAEMON_SHUTDOWN] {
            let res = send(request(
                Method::POST,
                path,
                &[("host", GOOD_HOST), ("authorization", auth.as_str())],
            ))
            .await;
            assert_eq!(res.status(), StatusCode::OK, "{path}");
        }
    }

    #[tokio::test]
    async fn cli_routes_accept_localhost_host_and_lowercase_scheme() {
        let auth = format!("bearer {TEST_TOKEN}");
        let res = send(request(
            Method::POST,
            PATH_EXEC,
            &[
                ("host", "LOCALHOST:17653"),
                ("authorization", auth.as_str()),
            ],
        ))
        .await;
        assert_eq!(res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn cli_routes_reject_missing_token() {
        for path in [PATH_EXEC, PATH_HUB_RPC, PATH_DAEMON_SHUTDOWN] {
            let res = send(request(Method::POST, path, &[("host", GOOD_HOST)])).await;
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{path}");
            assert_eq!(
                res.headers().get(header::WWW_AUTHENTICATE).unwrap(),
                "Bearer"
            );
            let text = body_text(res).await;
            assert!(text.contains("\"error\""), "{text}");
        }
    }

    #[tokio::test]
    async fn cli_routes_reject_wrong_token() {
        let wrong = bearer(&"x".repeat(TEST_TOKEN.len()));
        let short = bearer("abc");
        let basic = format!("Basic {TEST_TOKEN}");
        for auth in [wrong, short, basic] {
            let res = send(request(
                Method::POST,
                PATH_EXEC,
                &[("host", GOOD_HOST), ("authorization", auth.as_str())],
            ))
            .await;
            assert_eq!(res.status(), StatusCode::UNAUTHORIZED, "{auth}");
        }
    }

    #[tokio::test]
    async fn cli_routes_reject_any_origin_even_with_token() {
        let auth = bearer(TEST_TOKEN);
        for origin in [
            "https://example.com",
            "null",
            "chrome-extension://abcdefghijklmnop",
        ] {
            let res = send(request(
                Method::POST,
                PATH_EXEC,
                &[
                    ("host", GOOD_HOST),
                    ("authorization", auth.as_str()),
                    ("origin", origin),
                ],
            ))
            .await;
            assert_eq!(res.status(), StatusCode::FORBIDDEN, "{origin}");
        }
    }

    #[tokio::test]
    async fn cli_routes_preflight_gets_no_cors_grant() {
        let res = send(request(
            Method::OPTIONS,
            PATH_EXEC,
            &[
                ("host", GOOD_HOST),
                ("origin", "https://example.com"),
                ("access-control-request-method", "POST"),
                (
                    "access-control-request-headers",
                    "content-type,authorization",
                ),
            ],
        ))
        .await;
        assert!(res
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none());
        assert_ne!(res.status(), StatusCode::OK);
    }

    #[tokio::test]
    async fn all_routes_reject_foreign_host() {
        let auth = bearer(TEST_TOKEN);
        let cases = [
            (Method::POST, PATH_EXEC),
            (Method::GET, PATH_HELLO),
            (Method::POST, PATH_HANDSHAKE_OFFER),
            (Method::GET, PATH_INDEX),
        ];
        for host in [
            "evil.example:17653",
            "127.0.0.1:80",
            "127.0.0.1",
            "localhost.evil.example:17653",
        ] {
            for (method, path) in cases.iter() {
                let res = send(request(
                    method.clone(),
                    path,
                    &[("host", host), ("authorization", auth.as_str())],
                ))
                .await;
                assert_eq!(res.status(), StatusCode::FORBIDDEN, "{host} {path}");
            }
        }
        let missing_host = send(request(
            Method::POST,
            PATH_EXEC,
            &[("authorization", auth.as_str())],
        ))
        .await;
        assert_eq!(missing_host.status(), StatusCode::FORBIDDEN);
    }

    #[tokio::test]
    async fn extension_origins_reach_hello_and_offer_with_cors() {
        for origin in [
            "chrome-extension://abcdefghijklmnopabcdefghijklmnop",
            "moz-extension://0b1c2d3e-4f50-6172-8394-a5b6c7d8e9f0",
        ] {
            let hello = send(request(
                Method::GET,
                PATH_HELLO,
                &[("host", GOOD_HOST), ("origin", origin)],
            ))
            .await;
            assert_eq!(hello.status(), StatusCode::OK, "{origin}");
            assert_eq!(
                hello
                    .headers()
                    .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                    .unwrap(),
                origin
            );

            let preflight = send(request(
                Method::OPTIONS,
                PATH_HANDSHAKE_OFFER,
                &[
                    ("host", GOOD_HOST),
                    ("origin", origin),
                    ("access-control-request-method", "POST"),
                    ("access-control-request-headers", "content-type"),
                ],
            ))
            .await;
            assert_eq!(preflight.status(), StatusCode::OK, "{origin}");
            assert_eq!(
                preflight
                    .headers()
                    .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                    .unwrap(),
                origin
            );

            let offer = send(request(
                Method::POST,
                PATH_HANDSHAKE_OFFER,
                &[
                    ("host", GOOD_HOST),
                    ("origin", origin),
                    ("content-type", "application/json"),
                ],
            ))
            .await;
            assert_eq!(offer.status(), StatusCode::OK, "{origin}");
            assert_eq!(body_text(offer).await, "offer");
        }
    }

    #[tokio::test]
    async fn hello_without_origin_passes_for_cli_and_e2e() {
        let res = send(request(
            Method::GET,
            PATH_HELLO,
            &[("host", "localhost:17653")],
        ))
        .await;
        assert_eq!(res.status(), StatusCode::OK);
        assert!(res
            .headers()
            .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
            .is_none());
    }

    #[tokio::test]
    async fn extension_routes_reject_web_page_origins() {
        for origin in ["https://example.com", "http://127.0.0.1:17653"] {
            let hello = send(request(
                Method::GET,
                PATH_HELLO,
                &[("host", GOOD_HOST), ("origin", origin)],
            ))
            .await;
            assert_eq!(hello.status(), StatusCode::FORBIDDEN, "{origin}");
            assert!(hello
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none());

            let preflight = send(request(
                Method::OPTIONS,
                PATH_HANDSHAKE_OFFER,
                &[
                    ("host", GOOD_HOST),
                    ("origin", origin),
                    ("access-control-request-method", "POST"),
                ],
            ))
            .await;
            assert!(preflight
                .headers()
                .get(header::ACCESS_CONTROL_ALLOW_ORIGIN)
                .is_none());
        }
    }

    #[test]
    fn extension_origin_predicate() {
        assert!(is_extension_origin(&HeaderValue::from_static(
            "chrome-extension://abc"
        )));
        assert!(is_extension_origin(&HeaderValue::from_static(
            "moz-extension://abc"
        )));
        assert!(!is_extension_origin(&HeaderValue::from_static(
            "chrome-extension://"
        )));
        assert!(!is_extension_origin(&HeaderValue::from_static(
            "https://chrome-extension.example"
        )));
        assert!(!is_extension_origin(&HeaderValue::from_static("null")));
    }

    fn setup_router() -> Router {
        let extension_routes: Router = Router::new().merge(setup_routes());
        assemble_door_router(extension_routes, Router::new(), Arc::from(TEST_TOKEN))
    }

    async fn send_setup(req: Request) -> Response {
        setup_router().oneshot(req).await.unwrap()
    }

    fn claim_body(token: &str) -> String {
        let ext = bmxt_family::SetupEphemeral::generate();
        serde_json::json!({
            "claimToken": token,
            "extPublicB64": ext.public_b64(),
            "extVersion": "0.97.0",
            "features": ["setup_session"],
            "browser": "chrome",
        })
        .to_string()
    }

    fn post_json(path: &str, headers: &[(&str, &str)], body: String) -> Request {
        let mut builder = Request::builder()
            .method(Method::POST)
            .uri(path)
            .header("content-type", "application/json");
        for (name, value) in headers {
            builder = builder.header(*name, *value);
        }
        builder.body(Body::from(body)).unwrap()
    }

    #[tokio::test]
    async fn setup_routes_absent_without_session() {
        let _serial = setup_session::test_lock();
        setup_session::cancel();
        for path in [PATH_SETUP_PAGE, PATH_SETUP_JS, PATH_SETUP_CSS] {
            let res = send_setup(request(Method::GET, path, &[("host", GOOD_HOST)])).await;
            assert_eq!(res.status(), StatusCode::NOT_FOUND, "{path}");
        }
        let res = send_setup(post_json(
            PATH_SETUP_CLAIM,
            &[("host", GOOD_HOST), ("origin", "chrome-extension://abc")],
            claim_body("x"),
        ))
        .await;
        assert_eq!(res.status(), StatusCode::NOT_FOUND);
    }

    #[tokio::test]
    async fn setup_page_served_with_hardening_headers() {
        let _serial = setup_session::test_lock();
        setup_session::begin().expect("begin");
        let res = send_setup(request(
            Method::GET,
            PATH_SETUP_PAGE,
            &[("host", GOOD_HOST)],
        ))
        .await;
        assert_eq!(res.status(), StatusCode::OK);
        let headers = res.headers();
        assert_eq!(
            headers.get(header::CONTENT_SECURITY_POLICY).unwrap(),
            crate::setup_page::SETUP_PAGE_CSP
        );
        assert_eq!(headers.get(header::CACHE_CONTROL).unwrap(), "no-store");
        assert_eq!(headers.get(header::REFERRER_POLICY).unwrap(), "no-referrer");
        assert_eq!(headers.get(header::X_FRAME_OPTIONS).unwrap(), "DENY");
        let html = body_text(res).await;
        assert!(html.contains("data-bmxt-section=\"sas\""));

        let web = send_setup(request(
            Method::GET,
            PATH_SETUP_PAGE,
            &[("host", GOOD_HOST), ("origin", "https://evil.example")],
        ))
        .await;
        assert_eq!(web.status(), StatusCode::FORBIDDEN);
        let rebinding = send_setup(request(
            Method::GET,
            PATH_SETUP_PAGE,
            &[("host", "evil.example:17653")],
        ))
        .await;
        assert_eq!(rebinding.status(), StatusCode::FORBIDDEN);
        setup_session::cancel();
    }

    #[tokio::test]
    async fn setup_claim_requires_extension_origin_and_reports_rejection() {
        let _serial = setup_session::test_lock();
        let info = setup_session::begin().expect("begin");
        let token = info.url.split_once("#c=").unwrap().1.to_string();

        let no_origin = send_setup(post_json(
            PATH_SETUP_CLAIM,
            &[("host", GOOD_HOST)],
            claim_body(&token),
        ))
        .await;
        assert_eq!(no_origin.status(), StatusCode::FORBIDDEN);

        let ext_headers = [("host", GOOD_HOST), ("origin", "chrome-extension://abc")];
        let bad = send_setup(post_json(
            PATH_SETUP_CLAIM,
            &ext_headers,
            claim_body("short"),
        ))
        .await;
        assert_eq!(bad.status(), StatusCode::FORBIDDEN);

        let ok = send_setup(post_json(
            PATH_SETUP_CLAIM,
            &ext_headers,
            claim_body(&token),
        ))
        .await;
        assert_eq!(ok.status(), StatusCode::OK);
        let accepted: serde_json::Value = serde_json::from_str(&body_text(ok).await).unwrap();
        let claim_id = accepted["claimId"].as_str().unwrap().to_string();
        assert!(accepted["daemonPublicB64"].as_str().is_some());

        let poll_path = format!("/v1/setup/claim/{claim_id}");
        let pending = send_setup(request(Method::POST, &poll_path, &ext_headers)).await;
        assert_eq!(pending.status(), StatusCode::ACCEPTED);

        setup_session::approve(&setup_session::test_cfg(false), false).expect("reject");
        let rejected = send_setup(request(Method::POST, &poll_path, &ext_headers)).await;
        assert_eq!(rejected.status(), StatusCode::FORBIDDEN);
        assert!(body_text(rejected).await.contains("rejected"));

        let replay = send_setup(post_json(
            PATH_SETUP_CLAIM,
            &ext_headers,
            claim_body(&token),
        ))
        .await;
        assert_eq!(replay.status(), StatusCode::CONFLICT);
        setup_session::cancel();
    }
}
