use std::collections::BTreeMap;

use hmac::{Hmac, Mac};
use sha2::Sha256;

use crate::b64;
use crate::error::VaultError;
use crate::generation::FAMILY_KEY_GENERATION;
use crate::kdf::KEY_BYTES;

type HmacSha256 = Hmac<Sha256>;

const DEVICE_ID_MAX_BYTES: usize = 64;
const MAX_GRANT_ENTRIES: usize = 256;
const MAC_BYTES: usize = 32;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GrantScope {
    /// EN: Persistent per-peer read grants (`dom` / `capture`).
    Peer,
    /// EN: Time-limited mutate grants for browser senders.
    Window,
    /// EN: BMXt-gate audit log (canonical text from `bmxt_security::audit`).
    Audit,
    /// EN: Family roster sender kinds (`deviceId` → `browser` | `unknown`), todo §38.F.
    Roster,
}

impl GrantScope {
    pub fn parse(raw: &str) -> Option<Self> {
        match raw {
            "peer" => Some(GrantScope::Peer),
            "window" => Some(GrantScope::Window),
            "audit" => Some(GrantScope::Audit),
            "roster" => Some(GrantScope::Roster),
            _ => None,
        }
    }

    fn label(&self) -> &'static str {
        match self {
            GrantScope::Peer => "peer",
            GrantScope::Window => "window",
            GrantScope::Audit => "audit",
            GrantScope::Roster => "roster",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PeerGrantFlags {
    pub dom: bool,
    pub capture: bool,
}

fn is_canonical_device_id(value: &str) -> bool {
    let len = value.len();
    len > 0 && len <= DEVICE_ID_MAX_BYTES && !value.chars().any(char::is_control)
}

fn header(scope: GrantScope) -> String {
    format!("bmxt-grants|g{}|{}\n", FAMILY_KEY_GENERATION, scope.label())
}

/**
 * EN: Canonical text of the peer grant map: header, then one `id\tdom\tcapture` line per device
 *     in byte order. Device ids with control characters are refused (they could forge a line).
 * JA: 永続許可の正規形。ヘッダの後に端末ごとの `id\tdom\tcapture` 行（バイト順）。
 */
pub fn canonical_peer_grants(
    grants: &BTreeMap<String, PeerGrantFlags>,
) -> Result<String, VaultError> {
    if grants.len() > MAX_GRANT_ENTRIES {
        return Err(VaultError::InvalidGrants);
    }
    let mut out = header(GrantScope::Peer);
    for (device_id, flags) in grants {
        if !is_canonical_device_id(device_id) {
            return Err(VaultError::InvalidGrants);
        }
        out.push_str(device_id);
        out.push('\t');
        out.push(if flags.dom { '1' } else { '0' });
        out.push('\t');
        out.push(if flags.capture { '1' } else { '0' });
        out.push('\n');
    }
    Ok(out)
}

/// EN: Canonical text of the window grant map (`id\t<expiresAtMs>` or `id\tsession`).
pub fn canonical_window_grants(
    grants: &BTreeMap<String, Option<i64>>,
) -> Result<String, VaultError> {
    if grants.len() > MAX_GRANT_ENTRIES {
        return Err(VaultError::InvalidGrants);
    }
    let mut out = header(GrantScope::Window);
    for (device_id, expires_at_ms) in grants {
        if !is_canonical_device_id(device_id) {
            return Err(VaultError::InvalidGrants);
        }
        out.push_str(device_id);
        out.push('\t');
        match expires_at_ms {
            Some(ms) => out.push_str(&ms.to_string()),
            None => out.push_str("session"),
        }
        out.push('\n');
    }
    Ok(out)
}

fn is_sender_kind_token(value: &str) -> bool {
    !value.is_empty() && value.len() <= 16 && value.bytes().all(|b| b.is_ascii_lowercase())
}

/**
 * EN: Canonical text of the roster's sender kinds (`id\tkind`, byte order). Only the kind each
 *     member is treated as is covered; display names are presentation and stay outside the MAC.
 * JA: 名簿の送り主の種類の正規形（`id\tkind`、バイト順）。扱いを決める種類だけを対象とし、
 *     表示名は表示用のため MAC の外に置く。
 */
pub fn canonical_roster(kinds: &BTreeMap<String, String>) -> Result<String, VaultError> {
    if kinds.len() > MAX_GRANT_ENTRIES {
        return Err(VaultError::InvalidGrants);
    }
    let mut out = header(GrantScope::Roster);
    for (device_id, kind) in kinds {
        if !is_canonical_device_id(device_id) || !is_sender_kind_token(kind) {
            return Err(VaultError::InvalidGrants);
        }
        out.push_str(device_id);
        out.push('\t');
        out.push_str(kind);
        out.push('\n');
    }
    Ok(out)
}

/// EN: HMAC-SHA256 over the canonical text with the `grants` sub-key (base64url).
pub fn grants_mac(key: &[u8; KEY_BYTES], canonical: &str) -> Result<String, VaultError> {
    let mut mac = HmacSha256::new_from_slice(&key[..]).map_err(|_| VaultError::InvalidKey)?;
    mac.update(canonical.as_bytes());
    Ok(b64::encode(&mac.finalize().into_bytes()))
}

/// EN: Constant-time verification (`Mac::verify_slice`). Any malformed tag is a mismatch.
pub fn verify_grants_mac(key: &[u8; KEY_BYTES], canonical: &str, mac_b64: &str) -> bool {
    let Some(tag) = b64::decode(mac_b64) else {
        return false;
    };
    if tag.len() != MAC_BYTES {
        return false;
    }
    let Ok(mut mac) = HmacSha256::new_from_slice(&key[..]) else {
        return false;
    };
    mac.update(canonical.as_bytes());
    mac.verify_slice(&tag).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    const KEY: [u8; KEY_BYTES] = [8u8; KEY_BYTES];

    fn peers() -> BTreeMap<String, PeerGrantFlags> {
        let mut map = BTreeMap::new();
        map.insert(
            "zeta".to_string(),
            PeerGrantFlags {
                dom: true,
                capture: false,
            },
        );
        map.insert(
            "alpha".to_string(),
            PeerGrantFlags {
                dom: false,
                capture: true,
            },
        );
        map
    }

    #[test]
    fn canonical_text_is_sorted_and_scoped() {
        assert_eq!(
            canonical_peer_grants(&peers()).expect("canonical"),
            "bmxt-grants|g2|peer\nalpha\t0\t1\nzeta\t1\t0\n"
        );
        let mut window = BTreeMap::new();
        window.insert("b".to_string(), None);
        window.insert("a".to_string(), Some(1_700_000_000_000));
        assert_eq!(
            canonical_window_grants(&window).expect("canonical"),
            "bmxt-grants|g2|window\na\t1700000000000\nb\tsession\n"
        );
    }

    #[test]
    fn mac_detects_any_change() {
        let canonical = canonical_peer_grants(&peers()).expect("canonical");
        let mac = grants_mac(&KEY, &canonical).expect("mac");
        assert!(verify_grants_mac(&KEY, &canonical, &mac));

        let mut changed = peers();
        changed.insert(
            "alpha".to_string(),
            PeerGrantFlags {
                dom: true,
                capture: true,
            },
        );
        let changed_text = canonical_peer_grants(&changed).expect("canonical");
        assert!(!verify_grants_mac(&KEY, &changed_text, &mac));
        assert!(!verify_grants_mac(&[9u8; KEY_BYTES], &canonical, &mac));
        assert!(!verify_grants_mac(&KEY, &canonical, "AAAA"));
        assert!(!verify_grants_mac(&KEY, &canonical, ""));
    }

    #[test]
    fn roster_canonical_rejects_forged_lines() {
        let mut kinds = BTreeMap::new();
        kinds.insert("b".to_string(), "unknown".to_string());
        kinds.insert("a".to_string(), "browser".to_string());
        assert_eq!(
            canonical_roster(&kinds).expect("canonical"),
            "bmxt-grants|g2|roster\na\tbrowser\nb\tunknown\n"
        );
        kinds.insert("c".to_string(), "browser\nz\tbrowser".to_string());
        assert!(canonical_roster(&kinds).is_err());
    }

    #[test]
    fn scopes_do_not_share_macs() {
        let empty_peer = canonical_peer_grants(&BTreeMap::new()).expect("peer");
        let empty_window = canonical_window_grants(&BTreeMap::new()).expect("window");
        let mac = grants_mac(&KEY, &empty_peer).expect("mac");
        assert!(!verify_grants_mac(&KEY, &empty_window, &mac));
    }

    #[test]
    fn control_characters_in_ids_are_refused() {
        let mut forged = BTreeMap::new();
        forged.insert(
            "a\t1\t1\nb".to_string(),
            PeerGrantFlags {
                dom: false,
                capture: false,
            },
        );
        assert_eq!(
            canonical_peer_grants(&forged).unwrap_err(),
            VaultError::InvalidGrants
        );
    }

    #[test]
    fn empty_ids_unknown_scopes_and_oversized_maps_are_refused() {
        assert_eq!(GrantScope::parse("audit"), Some(GrantScope::Audit));
        assert_eq!(GrantScope::parse("roster"), Some(GrantScope::Roster));
        assert!(GrantScope::parse("peer ").is_none());
        let mut empty_id = BTreeMap::new();
        empty_id.insert(String::new(), None);
        assert_eq!(
            canonical_window_grants(&empty_id).unwrap_err(),
            VaultError::InvalidGrants
        );
        let mut too_many = BTreeMap::new();
        for index in 0..=MAX_GRANT_ENTRIES {
            too_many.insert(format!("dev-{index}"), None);
        }
        assert_eq!(
            canonical_window_grants(&too_many).unwrap_err(),
            VaultError::InvalidGrants
        );
        let mut roster = BTreeMap::new();
        roster.insert(String::new(), "browser".to_string());
        assert_eq!(
            canonical_roster(&roster).unwrap_err(),
            VaultError::InvalidGrants
        );
    }
}
