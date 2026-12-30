//! EN: Sender-side text for §35 outcomes (held / denied / expired / refused). The receiver sends
//!     closed detail tokens; this maps them to EN/JA guidance shown in the REPL, `bmxt exec`
//!     stderr and MCP tool results. Unknown details are returned unchanged by callers.
//! JA: §35 の結果（保留 · 拒否 · 時間切れ · 拒否）を送信側の案内文にする。受信側の閉じた detail
//!     トークンを EN/JA の案内へ対応付ける。

use bmxt_sync_wire::SyncBusCommand;

use crate::msgs::t_cli;

/// EN: i18n key for a receiver detail token, if it is a §35 token.
pub fn guidance_key(detail: &str) -> Option<&'static str> {
    match detail.trim() {
        "hold_denied" => Some("security.sender.holdDenied"),
        "hold_expired" => Some("security.sender.holdExpired"),
        "hold_rejected" => Some("security.sender.holdRejected"),
        "security_invalid_reason" => Some("security.sender.invalidReason"),
        "peer_grant_denied:dom" => Some("security.sender.peerGrantDenied.dom"),
        "peer_grant_denied:capture" => Some("security.sender.peerGrantDenied.capture"),
        "security_unknown_request" | "security_invalid_request" => {
            Some("security.sender.unknownRequest")
        }
        _ => None,
    }
}

/// EN: Guidance line for `detail` from `device`, or `None` for non-§35 details.
#[cfg(test)]
pub fn guidance_text(detail: &str, device: &str) -> Option<String> {
    guidance_text_with_local(detail, device, "")
}

/// EN: Same as `guidance_text`, and fills `{localDevice}` with this CLI's device id.
pub fn guidance_text_with_local(detail: &str, device: &str, local_device: &str) -> Option<String> {
    let local = if local_device.trim().is_empty() {
        "?"
    } else {
        local_device.trim()
    };
    guidance_key(detail).map(|key| t_cli(key, &[("device", device), ("localDevice", local)]))
}

/// EN: Refusal line when the peer extension does not advertise per-change approval.
pub fn peer_outdated_text(device: &str) -> String {
    t_cli("security.sender.peerOutdated", &[("device", device)])
}

/// EN: Line shown when the receiver reported the request as held.
pub fn held_text(device: &str) -> String {
    t_cli("security.sender.held", &[("device", device)])
}

/// EN: `Some(detail)` when `resp` is an `ok:false` result carrying a §35 detail token.
pub fn security_failure_detail(resp: &SyncBusCommand) -> Option<String> {
    let value = serde_json::to_value(resp).ok()?;
    if value.get("ok").and_then(|v| v.as_bool()) != Some(false) {
        return None;
    }
    let detail = value.get("detail")?.as_str()?;
    guidance_key(detail)?;
    Some(detail.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn maps_every_receiver_token() {
        for token in [
            "hold_denied",
            "hold_expired",
            "hold_rejected",
            "security_invalid_reason",
            "peer_grant_denied:dom",
            "peer_grant_denied:capture",
            "security_unknown_request",
            "security_invalid_request",
        ] {
            assert!(guidance_key(token).is_some(), "{token}");
        }
        assert_eq!(guidance_key("tab not found"), None);
    }

    #[test]
    fn guidance_mentions_device() {
        let text = guidance_text("hold_denied", "laptop").unwrap();
        assert!(text.contains("laptop"));
    }

    #[test]
    fn grant_guidance_names_this_device() {
        let text = guidance_text_with_local("peer_grant_denied:dom", "laptop", "cli-desk").unwrap();
        assert!(text.contains("laptop"));
        assert!(text.contains("cli-desk"));
        assert!(!text.contains("{localDevice}"));
    }

    #[test]
    fn detects_security_failure_in_result() {
        let resp = SyncBusCommand::TabsOpsResult {
            id: "r".into(),
            reply_to: "t".into(),
            from: "peer".into(),
            ok: false,
            detail: Some("hold_expired".into()),
        };
        assert_eq!(
            security_failure_detail(&resp).as_deref(),
            Some("hold_expired")
        );
        let plain = SyncBusCommand::TabsOpsResult {
            id: "r".into(),
            reply_to: "t".into(),
            from: "peer".into(),
            ok: false,
            detail: Some("tab missing".into()),
        };
        assert_eq!(security_failure_detail(&plain), None);
    }
}
