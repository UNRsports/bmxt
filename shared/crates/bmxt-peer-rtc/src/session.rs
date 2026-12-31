use std::sync::Arc;

use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use bmxt_sync_wire::{SyncBusCommand, DATA_CHANNEL_LABEL, WIRE_SOFT_CAP_BYTES};
use rand::RngCore;
use serde_json::{json, Value};
use thiserror::Error;
use tokio::sync::{mpsc, Mutex};
use webrtc::api::interceptor_registry::register_default_interceptors;
use webrtc::api::media_engine::MediaEngine;
use webrtc::api::setting_engine::SettingEngine;
use webrtc::api::APIBuilder;
use webrtc::data_channel::data_channel_init::RTCDataChannelInit;
use webrtc::data_channel::data_channel_state::RTCDataChannelState;
use webrtc::data_channel::RTCDataChannel;
use webrtc::ice_transport::ice_candidate::RTCIceCandidateInit;
use webrtc::interceptor::registry::Registry;
use webrtc::peer_connection::configuration::RTCConfiguration;
use webrtc::peer_connection::sdp::session_description::RTCSessionDescription;
use webrtc::peer_connection::RTCPeerConnection;
use webrtc::Error as WebrtcError;

pub type SessionId = String;

#[derive(Debug, Error)]
pub enum PeerRtcError {
    #[error("webrtc: {0}")]
    Webrtc(String),
    #[error("channel not open")]
    ChannelClosed,
    #[error("wire: {0}")]
    Wire(#[from] bmxt_sync_wire::WireError),
    #[error("json: {0}")]
    Json(#[from] serde_json::Error),
}

impl From<WebrtcError> for PeerRtcError {
    fn from(value: WebrtcError) -> Self {
        PeerRtcError::Webrtc(value.to_string())
    }
}

#[derive(Debug, Clone)]
pub struct LocalDescriptionBundle {
    pub sdp: String,
    pub ice: Vec<String>,
}

#[derive(Debug, Clone)]
pub enum PeerSessionEvent {
    ConnectionState(String),
    IceConnectionState(String),
    DataChannelOpen,
    Command(SyncBusCommand),
}

pub struct PeerSession {
    pub session_id: SessionId,
    pub remote_device_id: String,
    pc: Arc<RTCPeerConnection>,
    channel: Arc<Mutex<Option<Arc<RTCDataChannel>>>>,
    collected_ice: Arc<Mutex<Vec<String>>>,
    events: mpsc::UnboundedSender<PeerSessionEvent>,
}

fn new_session_id() -> String {
    let mut bytes = [0u8; 12];
    rand::thread_rng().fill_bytes(&mut bytes);
    URL_SAFE_NO_PAD.encode(bytes)
}

/** EN: Browser peers expect a non-empty sdpMid (usually `"0"` for the data m-line). */
fn normalize_ice_candidate_json(raw: &str) -> String {
    let Ok(mut value) = serde_json::from_str::<Value>(raw) else {
        return raw.to_string();
    };
    let Some(obj) = value.as_object_mut() else {
        return raw.to_string();
    };
    let mid_empty = match obj.get("sdpMid") {
        None => true,
        Some(Value::Null) => true,
        Some(Value::String(s)) => s.is_empty(),
        Some(_) => false,
    };
    if mid_empty {
        obj.insert("sdpMid".to_string(), json!("0"));
    }
    serde_json::to_string(&value).unwrap_or_else(|_| raw.to_string())
}

fn sdp_has_candidates(sdp: &str) -> bool {
    sdp.lines().any(|line| line.starts_with("a=candidate:"))
}

async fn build_peer_connection() -> Result<Arc<RTCPeerConnection>, PeerRtcError> {
    let mut media = MediaEngine::default();
    media.register_default_codecs()?;
    let mut registry = Registry::new();
    registry = register_default_interceptors(registry, &mut media)?;
    let mut setting_engine = SettingEngine::default();
    // EN: Same-PC Family door pairing can use 127.0.0.1 when a LAN address is missing
    //     or unreachable from the browser process.
    setting_engine.set_include_loopback_candidate(true);
    let api = APIBuilder::new()
        .with_media_engine(media)
        .with_interceptor_registry(registry)
        .with_setting_engine(setting_engine)
        .build();
    // EN: Host ICE only — empty iceServers (matches extension RTC_CONFIG).
    let config = RTCConfiguration {
        ice_servers: vec![],
        ..Default::default()
    };
    let pc = api.new_peer_connection(config).await?;
    Ok(Arc::new(pc))
}

impl PeerSession {
    pub async fn create(
        remote_device_id: String,
        session_id: Option<String>,
    ) -> Result<(Self, mpsc::UnboundedReceiver<PeerSessionEvent>), PeerRtcError> {
        let (tx, rx) = mpsc::unbounded_channel();
        let pc = build_peer_connection().await?;
        let session_id = session_id.unwrap_or_else(new_session_id);
        let collected_ice = Arc::new(Mutex::new(Vec::new()));
        let channel = Arc::new(Mutex::new(None));

        {
            let ice_buf = Arc::clone(&collected_ice);
            pc.on_ice_candidate(Box::new(move |candidate| {
                let ice_buf = Arc::clone(&ice_buf);
                Box::pin(async move {
                    if let Some(c) = candidate {
                        if let Ok(json) = c.to_json() {
                            if let Ok(text) = serde_json::to_string(&json) {
                                let normalized = normalize_ice_candidate_json(&text);
                                ice_buf.lock().await.push(normalized);
                            }
                        }
                    }
                })
            }));
        }

        {
            let events = tx.clone();
            pc.on_peer_connection_state_change(Box::new(move |state| {
                let events = events.clone();
                Box::pin(async move {
                    let _ = events.send(PeerSessionEvent::ConnectionState(state.to_string()));
                })
            }));
        }

        {
            let events = tx.clone();
            pc.on_ice_connection_state_change(Box::new(move |state| {
                let events = events.clone();
                Box::pin(async move {
                    let _ = events.send(PeerSessionEvent::IceConnectionState(state.to_string()));
                })
            }));
        }

        {
            let channel_slot = Arc::clone(&channel);
            let events = tx.clone();
            pc.on_data_channel(Box::new(move |dc| {
                let channel_slot = Arc::clone(&channel_slot);
                let events = events.clone();
                Box::pin(async move {
                    bind_channel(dc, channel_slot, events).await;
                })
            }));
        }

        Ok((
            Self {
                session_id,
                remote_device_id,
                pc,
                channel,
                collected_ice,
                events: tx,
            },
            rx,
        ))
    }

    async fn local_bundle(&self) -> LocalDescriptionBundle {
        let sdp = self
            .pc
            .local_description()
            .await
            .map(|d| d.sdp)
            .unwrap_or_default();
        let ice = self.collected_ice.lock().await.clone();
        LocalDescriptionBundle { sdp, ice }
    }

    pub async fn create_offer(&self) -> Result<LocalDescriptionBundle, PeerRtcError> {
        let dc = self
            .pc
            .create_data_channel(
                DATA_CHANNEL_LABEL,
                Some(RTCDataChannelInit {
                    ordered: Some(true),
                    ..Default::default()
                }),
            )
            .await?;
        bind_channel(dc, Arc::clone(&self.channel), self.events.clone()).await;
        let offer = self.pc.create_offer(None).await?;
        self.pc.set_local_description(offer).await?;
        self.wait_ice_gathering().await?;
        Ok(self.local_bundle().await)
    }

    pub async fn accept_offer(
        &self,
        sdp: &str,
        remote_ice: &[String],
    ) -> Result<LocalDescriptionBundle, PeerRtcError> {
        // EN: Firefox advertises host ICE as `*.local`. Rewrite those names to this
        //     host's IPs before set_remote_description; the native stack otherwise
        //     needs multicast mDNS, which is missing on some CI networks.
        let (sdp, remote_ice) = crate::ice_mdns::expand_inbound_mdns(sdp, remote_ice);
        let offer = RTCSessionDescription::offer(sdp.clone())?;
        self.pc.set_remote_description(offer).await?;
        self.apply_remote_ice(&sdp, &remote_ice).await?;
        let answer = self.pc.create_answer(None).await?;
        self.pc.set_local_description(answer).await?;
        self.wait_ice_gathering().await?;
        Ok(self.local_bundle().await)
    }

    pub async fn apply_answer(&self, sdp: &str, remote_ice: &[String]) -> Result<(), PeerRtcError> {
        let (sdp, remote_ice) = crate::ice_mdns::expand_inbound_mdns(sdp, remote_ice);
        let answer = RTCSessionDescription::answer(sdp.clone())?;
        self.pc.set_remote_description(answer).await?;
        self.apply_remote_ice(&sdp, &remote_ice).await?;
        Ok(())
    }

    async fn apply_remote_ice(&self, sdp: &str, remote_ice: &[String]) -> Result<(), PeerRtcError> {
        // EN: After ICE gathering, SDP already embeds a=candidate lines (non-trickle).
        //     Re-adding the same candidates via addIceCandidate can fail the native stack.
        if sdp_has_candidates(sdp) {
            return Ok(());
        }
        for candidate_json in remote_ice {
            let normalized = normalize_ice_candidate_json(candidate_json);
            if let Err(err) = self.add_ice_candidate(&normalized).await {
                eprintln!("warn: skip ICE candidate: {err}");
            }
        }
        Ok(())
    }

    async fn add_ice_candidate(&self, candidate_json: &str) -> Result<(), PeerRtcError> {
        let init: RTCIceCandidateInit = serde_json::from_str(candidate_json)?;
        self.pc.add_ice_candidate(init).await?;
        Ok(())
    }

    async fn wait_ice_gathering(&self) -> Result<(), PeerRtcError> {
        let mut rx = self.pc.gathering_complete_promise().await;
        match tokio::time::timeout(std::time::Duration::from_secs(15), rx.recv()).await {
            Ok(_) => Ok(()),
            Err(_) => Err(PeerRtcError::Webrtc("ICE gathering timed out".to_string())),
        }
    }

    pub async fn data_channel_is_open(&self) -> bool {
        let guard = self.channel.lock().await;
        match guard.as_ref() {
            Some(dc) => dc.ready_state() == RTCDataChannelState::Open,
            None => false,
        }
    }

    /// EN: Bytes queued on the DataChannel, or `None` when it is not open.
    pub async fn buffered_amount(&self) -> Option<usize> {
        let guard = self.channel.lock().await;
        match guard.as_ref() {
            Some(dc) if dc.ready_state() == RTCDataChannelState::Open => {
                Some(dc.buffered_amount().await)
            }
            _ => None,
        }
    }

    pub async fn send_command(&self, command: &SyncBusCommand) -> Result<(), PeerRtcError> {
        let text = command.to_text()?;
        if text.len() > WIRE_SOFT_CAP_BYTES {
            return Err(PeerRtcError::Wire(bmxt_sync_wire::WireError::TooLarge));
        }
        // EN: Brief wait — ICE can report connected before SCTP/DataChannel is open.
        let deadline = tokio::time::Instant::now() + std::time::Duration::from_secs(10);
        loop {
            {
                let guard = self.channel.lock().await;
                if let Some(dc) = guard.as_ref() {
                    if dc.ready_state() == RTCDataChannelState::Open {
                        dc.send_text(text).await?;
                        return Ok(());
                    }
                }
            }
            if tokio::time::Instant::now() >= deadline {
                return Err(PeerRtcError::ChannelClosed);
            }
            tokio::time::sleep(std::time::Duration::from_millis(50)).await;
        }
    }

    pub async fn close(&self) {
        let _ = self.pc.close().await;
    }

    /// EN: Transient ICE disconnect — restart without tearing the session down (browser parity).
    /// JA: ICE の一時断ではセッションを壊さず restart する（ブラウザと同じ）。
    pub async fn restart_ice(&self) -> Result<(), PeerRtcError> {
        self.pc.restart_ice().await?;
        Ok(())
    }
}

async fn bind_channel(
    dc: Arc<RTCDataChannel>,
    slot: Arc<Mutex<Option<Arc<RTCDataChannel>>>>,
    events: mpsc::UnboundedSender<PeerSessionEvent>,
) {
    {
        let mut guard = slot.lock().await;
        *guard = Some(Arc::clone(&dc));
    }
    {
        let events = events.clone();
        dc.on_open(Box::new(move || {
            let events = events.clone();
            Box::pin(async move {
                let _ = events.send(PeerSessionEvent::DataChannelOpen);
            })
        }));
    }
    // EN: If open already fired before on_open was registered, emit now.
    if dc.ready_state() == RTCDataChannelState::Open {
        let _ = events.send(PeerSessionEvent::DataChannelOpen);
    }
    dc.on_message(Box::new(move |msg| {
        let events = events.clone();
        Box::pin(async move {
            let text = if msg.is_string {
                String::from_utf8_lossy(&msg.data).to_string()
            } else {
                match String::from_utf8(msg.data.to_vec()) {
                    Ok(s) => s,
                    Err(_) => return,
                }
            };
            match SyncBusCommand::parse_text(&text) {
                Ok(cmd) => {
                    let _ = events.send(PeerSessionEvent::Command(cmd));
                }
                Err(err) if err.is_unknown_type() => {
                    log::debug!("bmxt-wire: ignoring {err}");
                }
                Err(err) => {
                    log::warn!("bmxt-wire: dropping invalid inbound message: {err}");
                }
            }
        })
    }));
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use std::time::Duration;

    const PING: &str = r#"{"type":"ping","id":"p1","from":"device-a","at":1}"#;

    fn mid_of(json_text: &str) -> Value {
        let value: Value = serde_json::from_str(json_text).expect("json");
        value.get("sdpMid").cloned().unwrap_or(Value::Null)
    }

    #[test]
    fn ice_candidate_without_mid_gets_data_mline_zero() {
        let missing = normalize_ice_candidate_json(
            r#"{"candidate":"candidate:1 1 udp 1 127.0.0.1 9 typ host"}"#,
        );
        assert_eq!(mid_of(&missing), json!("0"));
        let null_mid = normalize_ice_candidate_json(r#"{"candidate":"c","sdpMid":null}"#);
        assert_eq!(mid_of(&null_mid), json!("0"));
        let empty_mid = normalize_ice_candidate_json(r#"{"candidate":"c","sdpMid":""}"#);
        assert_eq!(mid_of(&empty_mid), json!("0"));
    }

    #[test]
    fn ice_candidate_with_mid_is_kept() {
        let kept = normalize_ice_candidate_json(r#"{"candidate":"c","sdpMid":"data"}"#);
        assert_eq!(mid_of(&kept), json!("data"));
        let numeric = normalize_ice_candidate_json(r#"{"candidate":"c","sdpMid":1}"#);
        assert_eq!(mid_of(&numeric), json!(1));
    }

    #[test]
    fn ice_candidate_that_is_not_an_object_passes_through() {
        assert_eq!(normalize_ice_candidate_json("not json"), "not json");
        assert_eq!(normalize_ice_candidate_json("[1,2]"), "[1,2]");
        assert_eq!(normalize_ice_candidate_json(""), "");
    }

    #[test]
    fn sdp_candidate_lines_are_detected() {
        assert!(sdp_has_candidates(
            "v=0\r\na=candidate:1 1 udp 1 127.0.0.1 9 typ host\r\n"
        ));
        assert!(!sdp_has_candidates("v=0\r\na=ice-ufrag:x\r\n"));
        assert!(!sdp_has_candidates(" a=candidate:indented"));
    }

    #[test]
    fn session_ids_are_url_safe_and_unique() {
        let first = new_session_id();
        let second = new_session_id();
        assert_eq!(first.len(), 16);
        assert!(first
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_'));
        assert_ne!(first, second);
    }

    async fn wait_open(rx: &mut mpsc::UnboundedReceiver<PeerSessionEvent>) {
        loop {
            match rx.recv().await {
                Some(PeerSessionEvent::DataChannelOpen) => return,
                Some(_) => continue,
                None => panic!("event channel closed before DataChannel opened"),
            }
        }
    }

    async fn next_command(rx: &mut mpsc::UnboundedReceiver<PeerSessionEvent>) -> SyncBusCommand {
        loop {
            match rx.recv().await {
                Some(PeerSessionEvent::Command(cmd)) => return cmd,
                Some(_) => continue,
                None => panic!("event channel closed before a command arrived"),
            }
        }
    }

    /// EN: Two native sessions in one process over host ICE (no network beyond local interfaces).
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_sessions_exchange_a_wire_command() {
        let run = async {
            let (offerer, mut offerer_rx) = PeerSession::create("device-b".into(), None)
                .await
                .expect("offerer");
            let (answerer, mut answerer_rx) = PeerSession::create("device-a".into(), None)
                .await
                .expect("answerer");

            let offer = offerer.create_offer().await.expect("offer");
            let answer = answerer
                .accept_offer(&offer.sdp, &offer.ice)
                .await
                .expect("answer");
            offerer
                .apply_answer(&answer.sdp, &answer.ice)
                .await
                .expect("apply answer");

            wait_open(&mut offerer_rx).await;
            wait_open(&mut answerer_rx).await;
            assert!(offerer.data_channel_is_open().await);

            let ping = SyncBusCommand::parse_text(PING).expect("ping");
            offerer.send_command(&ping).await.expect("send");
            let received = next_command(&mut answerer_rx).await;
            assert_eq!(received, ping);

            offerer.close().await;
            answerer.close().await;
        };
        tokio::time::timeout(Duration::from_secs(30), run)
            .await
            .expect("loopback exchange timed out");
    }

    fn rewrite_ip_hosts_to_mdns_candidate(candidate: &str) -> String {
        let (prefix, body) = match candidate.strip_prefix("candidate:") {
            Some(stripped) => ("candidate:", stripped),
            None => ("", candidate),
        };
        let mut tokens: Vec<String> = body.split_whitespace().map(str::to_string).collect();
        if tokens.len() >= 8 && tokens[6] == "typ" && tokens[4].parse::<std::net::IpAddr>().is_ok()
        {
            tokens[4] = "bmxtpeer.local".to_string();
        }
        format!("{prefix}{}", tokens.join(" "))
    }

    fn rewrite_bundle_hosts_to_mdns(bundle: &LocalDescriptionBundle) -> LocalDescriptionBundle {
        let mut sdp_lines: Vec<String> = Vec::new();
        for line in bundle.sdp.lines() {
            if let Some(rest) = line.strip_prefix("a=candidate:") {
                sdp_lines.push(format!(
                    "a=candidate:{}",
                    rewrite_ip_hosts_to_mdns_candidate(rest)
                ));
            } else {
                sdp_lines.push(line.to_string());
            }
        }
        let ice = bundle
            .ice
            .iter()
            .map(|raw| {
                let Ok(mut value) = serde_json::from_str::<Value>(raw) else {
                    return raw.clone();
                };
                if let Some(obj) = value.as_object_mut() {
                    if let Some(Value::String(candidate)) = obj.get("candidate").cloned() {
                        obj.insert(
                            "candidate".to_string(),
                            Value::String(rewrite_ip_hosts_to_mdns_candidate(&candidate)),
                        );
                    }
                }
                serde_json::to_string(&value).unwrap_or_else(|_| raw.clone())
            })
            .collect();
        LocalDescriptionBundle {
            sdp: sdp_lines.join("\r\n"),
            ice,
        }
    }

    /// EN: Firefox-style offer: uppercase UDP, unique `.local` names, TCP active.
    ///     Pairing succeeds only when inbound mDNS names are rewritten to local IPs.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_sessions_connect_when_offer_is_firefox_like_mdns() {
        let run = async {
            let (offerer, mut offerer_rx) = PeerSession::create("device-b".into(), None)
                .await
                .expect("offerer");
            let (answerer, mut answerer_rx) = PeerSession::create("device-a".into(), None)
                .await
                .expect("answerer");

            let offer = offerer.create_offer().await.expect("offer");
            let firefox_offer = rewrite_bundle_hosts_to_firefox_mdns(&offer);
            assert!(
                firefox_offer.sdp.contains(".local"),
                "firefox rewrite produced no mDNS host: {}",
                firefox_offer.sdp
            );
            assert!(
                firefox_offer.sdp.contains(" UDP "),
                "firefox rewrite kept no uppercase UDP: {}",
                firefox_offer.sdp
            );
            let answer = answerer
                .accept_offer(&firefox_offer.sdp, &firefox_offer.ice)
                .await
                .expect("answer");
            offerer
                .apply_answer(&answer.sdp, &answer.ice)
                .await
                .expect("apply answer");

            wait_open(&mut offerer_rx).await;
            wait_open(&mut answerer_rx).await;

            offerer.close().await;
            answerer.close().await;
        };
        tokio::time::timeout(Duration::from_secs(30), run)
            .await
            .expect("firefox-like mdns loopback timed out");
    }

    fn rewrite_bundle_hosts_to_firefox_mdns(
        bundle: &LocalDescriptionBundle,
    ) -> LocalDescriptionBundle {
        let mut udp_index = 0;
        let mut sdp_lines: Vec<String> = Vec::new();
        for line in bundle.sdp.lines() {
            if let Some(rest) = line.strip_prefix("a=candidate:") {
                sdp_lines.push(format!(
                    "a={}",
                    rewrite_ip_hosts_to_firefox_mdns_candidate(rest, &mut udp_index)
                ));
            } else {
                sdp_lines.push(line.to_string());
            }
        }
        let ice = bundle
            .ice
            .iter()
            .map(|raw| {
                let Ok(mut value) = serde_json::from_str::<Value>(raw) else {
                    return raw.clone();
                };
                if let Some(obj) = value.as_object_mut() {
                    if let Some(Value::String(candidate)) = obj.get("candidate").cloned() {
                        obj.insert(
                            "candidate".to_string(),
                            Value::String(rewrite_ip_hosts_to_firefox_mdns_candidate(
                                &candidate,
                                &mut udp_index,
                            )),
                        );
                    }
                }
                serde_json::to_string(&value).unwrap_or_else(|_| raw.clone())
            })
            .collect();
        LocalDescriptionBundle {
            sdp: sdp_lines.join("\r\n"),
            ice,
        }
    }

    fn rewrite_ip_hosts_to_firefox_mdns_candidate(candidate: &str, udp_index: &mut u32) -> String {
        let (prefix, body) = match candidate.strip_prefix("candidate:") {
            Some(stripped) => ("candidate:", stripped),
            None => ("", candidate),
        };
        let mut tokens: Vec<String> = body.split_whitespace().map(str::to_string).collect();
        if tokens.len() >= 8 && tokens[6] == "typ" && tokens[4].parse::<std::net::IpAddr>().is_ok()
        {
            tokens[2] = tokens[2].to_ascii_uppercase();
            tokens[4] = format!("ff{:02x}.local", *udp_index);
            *udp_index += 1;
        }
        format!("{prefix}{}", tokens.join(" "))
    }

    /// EN: Same loopback path after rewriting offer IPs to `*.local` (Firefox host ICE).
    ///     Pairing succeeds only when inbound mDNS names are expanded to local IPs.
    #[tokio::test(flavor = "multi_thread", worker_threads = 2)]
    async fn loopback_sessions_connect_when_offer_hosts_are_mdns_names() {
        let run = async {
            let (offerer, mut offerer_rx) = PeerSession::create("device-b".into(), None)
                .await
                .expect("offerer");
            let (answerer, mut answerer_rx) = PeerSession::create("device-a".into(), None)
                .await
                .expect("answerer");

            let offer = offerer.create_offer().await.expect("offer");
            let mdns_offer = rewrite_bundle_hosts_to_mdns(&offer);
            assert!(
                mdns_offer.sdp.contains(".local")
                    || mdns_offer.ice.iter().any(|c| c.contains(".local")),
                "offer rewrite produced no mDNS host: sdp={} ice={:?}",
                mdns_offer.sdp,
                mdns_offer.ice
            );
            let answer = answerer
                .accept_offer(&mdns_offer.sdp, &mdns_offer.ice)
                .await
                .expect("answer");
            offerer
                .apply_answer(&answer.sdp, &answer.ice)
                .await
                .expect("apply answer");

            wait_open(&mut offerer_rx).await;
            wait_open(&mut answerer_rx).await;

            let ping = SyncBusCommand::parse_text(PING).expect("ping");
            offerer.send_command(&ping).await.expect("send");
            let received = next_command(&mut answerer_rx).await;
            assert_eq!(received, ping);

            offerer.close().await;
            answerer.close().await;
        };
        tokio::time::timeout(Duration::from_secs(30), run)
            .await
            .expect("mdns-rewritten loopback timed out");
    }

    #[tokio::test(start_paused = true)]
    async fn send_without_an_open_channel_fails_after_the_grace() {
        let (session, _rx) = PeerSession::create("device-b".into(), None)
            .await
            .expect("session");
        let ping = SyncBusCommand::parse_text(PING).expect("ping");
        let err = session.send_command(&ping).await.unwrap_err();
        assert!(matches!(err, PeerRtcError::ChannelClosed));
        session.close().await;
    }
}
