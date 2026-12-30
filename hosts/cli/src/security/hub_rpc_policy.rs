//! EN: Closed classification of `/v1/hub/rpc` methods (layer 1). Unknown methods are refused
//!     before dispatch; peer mutations carry an optional validated `reason` to the receiving
//!     browser, which holds them for human approval exactly like `/v1/exec`.
//! JA: `/v1/hub/rpc` メソッドの閉じた分類（第 1 層）。未知のメソッドはディスパッチ前に拒否。
//!     peer への書き換えは検証済みの任意 `reason` を受信側へ運び、`/v1/exec` と同じく保留される。

use super::reason_ctx::validated_reason;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum HubRpcClass {
    /// EN: Reads of hub / peer state (receiver policy `read`).
    Read,
    /// EN: `dom_list` / `tab_capture` (receiver checks per-peer grants).
    PeerData,
    /// EN: Mutations executed by the receiving extension (held there until approved).
    PeerMutate,
    /// EN: Hub-local controller ops used by an attached REPL (connection / setup session).
    ControllerLocal,
}

/// EN: Every method `dispatch_local` serves. Keep in sync with the match in `hub_rpc.rs`.
pub const HUB_RPC_METHODS: &[(&str, HubRpcClass)] = &[
    ("list_connected", HubRpcClass::Read),
    ("peer_compat_for", HubRpcClass::Read),
    ("is_connected_to", HubRpcClass::Read),
    ("resolve_remote_id", HubRpcClass::Read),
    ("tabs_all", HubRpcClass::Read),
    ("probe_capabilities_on", HubRpcClass::Read),
    ("snapshot_query_on", HubRpcClass::Read),
    ("ping_one", HubRpcClass::Read),
    ("search_query", HubRpcClass::Read),
    ("tabs_changed_poll", HubRpcClass::Read),
    ("setup_status", HubRpcClass::Read),
    ("dom_list_on", HubRpcClass::PeerData),
    ("tab_capture_on", HubRpcClass::PeerData),
    ("tabs_ops_on", HubRpcClass::PeerMutate),
    ("tabs_ops", HubRpcClass::PeerMutate),
    ("open_tabs_on", HubRpcClass::PeerMutate),
    ("open_tabs", HubRpcClass::PeerMutate),
    ("bookmarks_import_on", HubRpcClass::PeerMutate),
    ("bookmarks_ops_on", HubRpcClass::PeerMutate),
    ("bookmarks_ops", HubRpcClass::PeerMutate),
    ("nav_control_on", HubRpcClass::PeerMutate),
    ("snapshot_ops_on", HubRpcClass::PeerMutate),
    ("disconnect_all_peers", HubRpcClass::ControllerLocal),
    ("drop_peer", HubRpcClass::ControllerLocal),
    ("setup_begin", HubRpcClass::ControllerLocal),
    ("setup_approve", HubRpcClass::ControllerLocal),
    ("setup_push_settings", HubRpcClass::ControllerLocal),
    ("setup_cancel", HubRpcClass::ControllerLocal),
];

/// EN: `None` = unknown method (refuse).
pub fn classify(method: &str) -> Option<HubRpcClass> {
    for (name, class) in HUB_RPC_METHODS {
        if *name == method {
            return Some(*class);
        }
    }
    None
}

/**
 * EN: Optional `params.reason` for a peer mutation. Absent / null → `None`; a non-string or a
 *     value failing the shared rules → `Err(token)`.
 * JA: peer 書き換えの任意 `params.reason`。文字列以外や規則違反は `Err(token)`。
 */
pub fn reason_param(params: &serde_json::Value) -> Result<Option<String>, &'static str> {
    match params.get("reason") {
        None | Some(serde_json::Value::Null) => Ok(None),
        Some(serde_json::Value::String(text)) => validated_reason(Some(text.as_str())),
        Some(_) => Err("not_string"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn unknown_methods_are_unclassified() {
        assert_eq!(classify("eval"), None);
        assert_eq!(classify(""), None);
        assert_eq!(classify("TABS_OPS_ON"), None);
    }

    #[test]
    fn mutations_are_classified_as_peer_mutate() {
        for m in [
            "tabs_ops_on",
            "open_tabs_on",
            "bookmarks_import_on",
            "bookmarks_ops_on",
            "nav_control_on",
        ] {
            assert_eq!(classify(m), Some(HubRpcClass::PeerMutate), "{m}");
        }
    }

    #[test]
    fn method_names_are_unique() {
        for (i, (a, _)) in HUB_RPC_METHODS.iter().enumerate() {
            for (b, _) in HUB_RPC_METHODS.iter().skip(i + 1) {
                assert_ne!(a, b);
            }
        }
    }

    #[test]
    fn reason_param_validation() {
        assert_eq!(reason_param(&serde_json::json!({})), Ok(None));
        assert_eq!(
            reason_param(&serde_json::json!({ "reason": null })),
            Ok(None)
        );
        assert_eq!(
            reason_param(&serde_json::json!({ "reason": " open docs " })),
            Ok(Some("open docs".to_string()))
        );
        assert_eq!(
            reason_param(&serde_json::json!({ "reason": 3 })),
            Err("not_string")
        );
        assert_eq!(
            reason_param(&serde_json::json!({ "reason": "a\u{202e}b" })),
            Err("control_char")
        );
    }
}
