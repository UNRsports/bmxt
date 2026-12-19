//! EN: Handshake delivery token (`code` / `file`) for outbound sync tickets.
//! JA: sync 送信チケットの配送方法トークン（`code` / `file`）。

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum HandshakeDelivery {
    Code,
    File,
}

pub fn parse_delivery_token(raw: &str) -> Option<HandshakeDelivery> {
    match raw.trim().to_ascii_lowercase().as_str() {
        "code" | "c" | "1" => Some(HandshakeDelivery::Code),
        "file" | "f" | "2" => Some(HandshakeDelivery::File),
        _ => None,
    }
}

pub fn delivery_token(mode: HandshakeDelivery) -> &'static str {
    match mode {
        HandshakeDelivery::Code => "code",
        HandshakeDelivery::File => "file",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokens_round_trip() {
        for mode in [HandshakeDelivery::Code, HandshakeDelivery::File] {
            assert_eq!(parse_delivery_token(delivery_token(mode)), Some(mode));
        }
        assert_eq!(parse_delivery_token(" F "), Some(HandshakeDelivery::File));
        assert_eq!(parse_delivery_token("ask"), None);
    }
}
