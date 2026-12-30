//! EN: Firefox host ICE uses `*.local` mDNS names. The native stack resolves those
//!     names only through multicast DNS. Same-PC Family mesh can still pair when
//!     multicast is unavailable by adding copies of each mDNS candidate that use
//!     this host's unicast addresses. Original `.local` lines stay so mDNS still
//!     works when multicast is available.

use std::net::{IpAddr, Ipv4Addr, Ipv6Addr};

use serde_json::Value;

/// EN: Expand inbound SDP and ICE JSON so `.local` host candidates also list local IPs.
pub(crate) fn expand_inbound_mdns(sdp: &str, ice: &[String]) -> (String, Vec<String>) {
    let ips = local_unicast_ips();
    if ips.is_empty() {
        return (sdp.to_string(), ice.to_vec());
    }
    (
        expand_sdp_mdns_hosts(sdp, &ips),
        expand_ice_list_mdns_hosts(ice, &ips),
    )
}

fn local_unicast_ips() -> Vec<IpAddr> {
    let Ok(ifaces) = if_addrs::get_if_addrs() else {
        return Vec::new();
    };
    let mut ips = Vec::new();
    for iface in ifaces {
        let ip = iface.ip();
        if !is_usable_unicast(ip) {
            continue;
        }
        if !ips.contains(&ip) {
            ips.push(ip);
        }
    }
    ips.sort_by_key(unicast_sort_key);
    ips
}

fn unicast_sort_key(ip: &IpAddr) -> u8 {
    match ip {
        IpAddr::V4(v4) if v4.is_loopback() => 0,
        IpAddr::V6(v6) if v6.is_loopback() => 1,
        IpAddr::V4(_) => 2,
        IpAddr::V6(_) => 3,
    }
}

fn is_usable_unicast(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => is_usable_ipv4(v4),
        IpAddr::V6(v6) => is_usable_ipv6(v6),
    }
}

fn is_usable_ipv4(ip: Ipv4Addr) -> bool {
    if ip.is_unspecified() || ip.is_multicast() || ip.is_broadcast() {
        return false;
    }
    let octets = ip.octets();
    // EN: 169.254.0.0/16 — skip IPv4 link-local; ICE pairing needs a reachable unicast.
    if octets[0] == 169 && octets[1] == 254 {
        return false;
    }
    true
}

fn is_usable_ipv6(ip: Ipv6Addr) -> bool {
    if ip.is_unspecified() || ip.is_multicast() {
        return false;
    }
    let octets = ip.octets();
    // EN: fe80::/10 — skip IPv6 link-local; webrtc-ice needs a zone id we do not have here.
    if octets[0] == 0xfe && (octets[1] & 0xc0) == 0x80 {
        return false;
    }
    true
}

fn expand_sdp_mdns_hosts(sdp: &str, ips: &[IpAddr]) -> String {
    let newline = if sdp.contains("\r\n") { "\r\n" } else { "\n" };
    let had_trailing_newline = sdp.ends_with('\n');
    let mut out_lines: Vec<String> = Vec::new();
    for line in sdp.lines() {
        if line.starts_with("a=candidate:") {
            out_lines.extend(expand_candidate_line(line, ips));
        } else {
            out_lines.push(line.to_string());
        }
    }
    let mut joined = out_lines.join(newline);
    if had_trailing_newline {
        joined.push_str(newline);
    }
    joined
}

fn expand_ice_list_mdns_hosts(ice: &[String], ips: &[IpAddr]) -> Vec<String> {
    let mut out = Vec::new();
    for raw in ice {
        out.extend(expand_ice_json_mdns_hosts(raw, ips));
    }
    out
}

fn expand_ice_json_mdns_hosts(raw: &str, ips: &[IpAddr]) -> Vec<String> {
    let Ok(value) = serde_json::from_str::<Value>(raw) else {
        return vec![raw.to_string()];
    };
    let Some(obj) = value.as_object() else {
        return vec![raw.to_string()];
    };
    let Some(Value::String(candidate)) = obj.get("candidate") else {
        return vec![raw.to_string()];
    };
    let expanded = expand_candidate_line(candidate, ips);
    if expanded.len() == 1 {
        return vec![raw.to_string()];
    }
    let mut out = Vec::new();
    for next_candidate in expanded {
        let mut cloned = value.clone();
        if let Some(map) = cloned.as_object_mut() {
            map.insert("candidate".to_string(), Value::String(next_candidate));
        }
        match serde_json::to_string(&cloned) {
            Ok(text) => out.push(text),
            Err(_) => return vec![raw.to_string()],
        }
    }
    out
}

fn expand_candidate_line(raw: &str, ips: &[IpAddr]) -> Vec<String> {
    let Some(parsed) = parse_candidate_line(raw) else {
        return vec![raw.to_string()];
    };
    if !is_mdns_hostname(&parsed.tokens[4]) {
        return vec![raw.to_string()];
    }
    let mut out = vec![raw.to_string()];
    for ip in ips {
        let mut tokens = parsed.tokens.clone();
        tokens[4] = ip.to_string();
        out.push(format_candidate_line(
            parsed.attr_prefix,
            parsed.cand_prefix,
            &tokens,
        ));
    }
    out
}

struct ParsedCandidateLine {
    attr_prefix: &'static str,
    cand_prefix: &'static str,
    tokens: Vec<String>,
}

fn parse_candidate_line(raw: &str) -> Option<ParsedCandidateLine> {
    let (attr_prefix, rest) = match raw.strip_prefix("a=") {
        Some(stripped) => ("a=", stripped),
        None => ("", raw),
    };
    let (cand_prefix, body) = match rest.strip_prefix("candidate:") {
        Some(stripped) => ("candidate:", stripped),
        None => ("", rest),
    };
    let tokens: Vec<String> = body.split_whitespace().map(str::to_string).collect();
    if tokens.len() < 8 {
        return None;
    }
    if tokens[6] != "typ" {
        return None;
    }
    Some(ParsedCandidateLine {
        attr_prefix,
        cand_prefix,
        tokens,
    })
}

fn format_candidate_line(attr_prefix: &str, cand_prefix: &str, tokens: &[String]) -> String {
    format!("{attr_prefix}{cand_prefix}{}", tokens.join(" "))
}

fn is_mdns_hostname(host: &str) -> bool {
    if host.parse::<IpAddr>().is_ok() {
        return false;
    }
    host.to_ascii_lowercase().ends_with(".local")
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;
    use serde_json::json;

    fn sample_ips() -> Vec<IpAddr> {
        vec![
            IpAddr::V4(Ipv4Addr::new(127, 0, 0, 1)),
            IpAddr::V4(Ipv4Addr::new(10, 0, 0, 8)),
        ]
    }

    #[test]
    fn mdns_hostname_is_detected() {
        assert!(is_mdns_hostname("abcd-ef.local"));
        assert!(is_mdns_hostname("ABCD.LOCAL"));
        assert!(!is_mdns_hostname("127.0.0.1"));
        assert!(!is_mdns_hostname("example.com"));
        assert!(!is_mdns_hostname("local"));
    }

    #[test]
    fn sdp_mdns_candidate_keeps_original_and_adds_local_ips() {
        let sdp = "v=0\r\na=candidate:1 1 udp 1 abcd.local 9 typ host\r\na=ice-ufrag:x\r\n";
        let expanded = expand_sdp_mdns_hosts(sdp, &sample_ips());
        assert!(expanded.contains("a=candidate:1 1 udp 1 abcd.local 9 typ host"));
        assert!(expanded.contains("a=candidate:1 1 udp 1 127.0.0.1 9 typ host"));
        assert!(expanded.contains("a=candidate:1 1 udp 1 10.0.0.8 9 typ host"));
        assert!(expanded.contains("a=ice-ufrag:x"));
        assert!(expanded.ends_with("\r\n"));
    }

    #[test]
    fn sdp_ip_candidate_is_unchanged() {
        let sdp = "v=0\na=candidate:1 1 udp 1 192.168.1.4 9 typ host\n";
        assert_eq!(expand_sdp_mdns_hosts(sdp, &sample_ips()), sdp);
    }

    #[test]
    fn ice_json_mdns_candidate_expands() {
        let raw = r#"{"candidate":"candidate:1 1 udp 1 abcd.local 9 typ host","sdpMid":"0"}"#;
        let expanded = expand_ice_json_mdns_hosts(raw, &sample_ips());
        assert_eq!(expanded.len(), 3);
        assert_eq!(expanded[0], raw);
        let second: Value = serde_json::from_str(&expanded[1]).expect("json");
        assert_eq!(
            second.get("candidate"),
            Some(&json!("candidate:1 1 udp 1 127.0.0.1 9 typ host"))
        );
        assert_eq!(second.get("sdpMid"), Some(&json!("0")));
    }

    #[test]
    fn ice_json_that_is_not_an_object_passes_through() {
        assert_eq!(
            expand_ice_json_mdns_hosts("not json", &sample_ips()),
            vec!["not json".to_string()]
        );
    }

    #[test]
    fn local_unicast_ips_include_loopback_on_this_host() {
        let ips = local_unicast_ips();
        assert!(
            ips.iter().any(IpAddr::is_loopback),
            "expected a loopback address among {ips:?}"
        );
    }
}
