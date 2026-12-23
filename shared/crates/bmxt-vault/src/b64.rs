use base64::engine::general_purpose::URL_SAFE_NO_PAD;
use base64::Engine;

pub fn encode(bytes: &[u8]) -> String {
    URL_SAFE_NO_PAD.encode(bytes)
}

/// EN: Unpadded base64url only; `None` for empty input or any other alphabet.
pub fn decode(raw: &str) -> Option<Vec<u8>> {
    if raw.is_empty() {
        return None;
    }
    URL_SAFE_NO_PAD.decode(raw.as_bytes()).ok()
}

/// EN: Decode into a fixed-size array (`None` when the length differs).
pub fn decode_array<const N: usize>(raw: &str) -> Option<[u8; N]> {
    let bytes = decode(raw)?;
    if bytes.len() != N {
        return None;
    }
    let mut out = [0u8; N];
    out.copy_from_slice(&bytes);
    Some(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trip_and_rejects_padding_or_std_alphabet() {
        assert_eq!(decode(&encode(b"abc?")), Some(b"abc?".to_vec()));
        assert_eq!(decode(""), None);
        assert_eq!(decode("YWJjPw=="), None);
        assert_eq!(decode("+/+/"), None);
        assert_eq!(decode_array::<2>("AAA"), Some([0, 0]));
        assert_eq!(decode_array::<3>("AAA"), None);
    }
}
