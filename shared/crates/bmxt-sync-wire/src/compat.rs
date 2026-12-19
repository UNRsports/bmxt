//! EN: Pure CLI↔extension compat evaluation (§29).
//! JA: CLI↔拡張互換の純関数評価（§29）。

use crate::{BMXT_CAPABILITIES, BMXT_COMPAT_FEATURES, BMXT_WIRE_PROTOCOL};

/// EN: Peer advertisement (nulls = legacy / omitted).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompatAdvert {
    pub wire_protocol: Option<u32>,
    pub product_version: Option<String>,
    pub features: Option<Vec<String>>,
}

/// EN: Evaluation result — `continue_connection` is always true (warn-only).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CompatVerdict {
    pub ok: bool,
    pub continue_connection: bool,
    pub wire_mismatch: bool,
    pub missing_features: Vec<String>,
    pub legacy_peer: bool,
    pub peer_wire_protocol: Option<u32>,
    pub peer_product_version: Option<String>,
}

fn feature_allowlisted(token: &str) -> bool {
    BMXT_COMPAT_FEATURES.iter().any(|f| *f == token)
}

/**
 * EN: Drop unknown tokens; unique + sorted.
 * JA: 未知トークンを落とし、一意ソートする。
 */
pub fn normalize_peer_features(raw: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in raw {
        let token = item.trim();
        if token.is_empty() || token.len() > 64 {
            continue;
        }
        if !feature_allowlisted(token) {
            continue;
        }
        if out.iter().any(|f| f == token) {
            continue;
        }
        out.push(token.to_string());
    }
    out.sort();
    out
}

/**
 * EN: Drop unknown capability tokens; unique + sorted (same rules as features).
 * JA: 未知の能力トークンを落とし、一意ソートする（features と同じ規則）。
 */
pub fn normalize_peer_capabilities(raw: &[String]) -> Vec<String> {
    let mut out: Vec<String> = Vec::new();
    for item in raw {
        let token = item.trim();
        if token.is_empty() || token.len() > 64 {
            continue;
        }
        if !BMXT_CAPABILITIES.iter().any(|c| *c == token) {
            continue;
        }
        if out.iter().any(|c| c == token) {
            continue;
        }
        out.push(token.to_string());
    }
    out.sort();
    out
}

/**
 * EN: Evaluate peer advert against this build.
 * JA: 本ビルドに対して peer 広告を評価する。
 */
pub fn evaluate_compat(peer: &CompatAdvert) -> CompatVerdict {
    let legacy_peer = peer.wire_protocol.is_none() && peer.features.is_none();
    let wire_mismatch = match peer.wire_protocol {
        Some(w) => w != BMXT_WIRE_PROTOCOL,
        None => false,
    };

    let mut missing_features: Vec<String> = Vec::new();
    if let Some(ref features) = peer.features {
        let peer_set: std::collections::HashSet<&str> =
            features.iter().map(|s| s.as_str()).collect();
        for feature in BMXT_COMPAT_FEATURES {
            if !peer_set.contains(feature) {
                missing_features.push((*feature).to_string());
            }
        }
    }

    let ok = !legacy_peer && !wire_mismatch && missing_features.is_empty();

    CompatVerdict {
        ok,
        continue_connection: true,
        wire_mismatch,
        missing_features,
        legacy_peer,
        peer_wire_protocol: peer.wire_protocol,
        peer_product_version: peer.product_version.clone(),
    }
}

/// EN: Local advert for door hello / peer_announce.
pub fn local_compat_advert(product_version: &str) -> CompatAdvert {
    let version = product_version.trim();
    CompatAdvert {
        wire_protocol: Some(BMXT_WIRE_PROTOCOL),
        product_version: if version.is_empty() {
            None
        } else {
            Some(version.to_string())
        },
        features: Some(
            BMXT_COMPAT_FEATURES
                .iter()
                .map(|s| (*s).to_string())
                .collect(),
        ),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ok_when_matching() {
        let peer = local_compat_advert("0.9.0");
        let v = evaluate_compat(&peer);
        assert!(v.ok);
        assert!(v.continue_connection);
        assert!(!v.wire_mismatch);
        assert!(v.missing_features.is_empty());
        assert!(!v.legacy_peer);
    }

    #[test]
    fn wire_mismatch_warns_but_continues() {
        let peer = CompatAdvert {
            wire_protocol: Some(999),
            product_version: Some("x".into()),
            features: Some(
                BMXT_COMPAT_FEATURES
                    .iter()
                    .map(|s| (*s).to_string())
                    .collect(),
            ),
        };
        let v = evaluate_compat(&peer);
        assert!(!v.ok);
        assert!(v.wire_mismatch);
        assert!(v.continue_connection);
    }

    #[test]
    fn missing_feature_listed() {
        let mut features: Vec<String> = BMXT_COMPAT_FEATURES
            .iter()
            .map(|s| (*s).to_string())
            .collect();
        features.retain(|f| f != "dom_list");
        let peer = CompatAdvert {
            wire_protocol: Some(BMXT_WIRE_PROTOCOL),
            product_version: Some("x".into()),
            features: Some(features),
        };
        let v = evaluate_compat(&peer);
        assert!(!v.ok);
        assert_eq!(v.missing_features, vec!["dom_list".to_string()]);
        assert!(v.continue_connection);
    }

    #[test]
    fn legacy_peer_soft_warn() {
        let peer = CompatAdvert {
            wire_protocol: None,
            product_version: None,
            features: None,
        };
        let v = evaluate_compat(&peer);
        assert!(!v.ok);
        assert!(v.legacy_peer);
        assert!(v.continue_connection);
    }

    #[test]
    fn unknown_feature_tokens_dropped() {
        let normalized = normalize_peer_features(&[
            "dom_list".into(),
            "future_token_xyz".into(),
            "dom_list".into(),
        ]);
        assert_eq!(normalized, vec!["dom_list".to_string()]);
    }
}
