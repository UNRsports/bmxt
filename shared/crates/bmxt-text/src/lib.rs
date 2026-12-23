//! EN: UTF-8 length helpers. Every BMXt length limit is counted in UTF-8 bytes (todo §40), which
//!     in Rust is `str::len`. These helpers cut only on character boundaries, so the result is
//!     always a valid `&str` (the TS mirror is `shared/lib/features/format/utf8-text.ts`).
//! JA: UTF-8 の長さの共通部品。BMXt の長さの上限はすべて UTF-8 バイト（Rust では `str::len`）で
//!     数える（todo §40）。文字の境目でだけ切るので、結果は常に正しい `&str`
//!     （TS 側は `shared/lib/features/format/utf8-text.ts`）。

const ELLIPSIS: &str = "…";

/// EN: Largest UTF-8 encoding of one character; `split_utf8` needs at least this much room.
pub const MAX_CHAR_BYTES: usize = 4;

/// EN: `split_utf8` was asked for pieces smaller than one character can be.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PieceTooSmall;

impl std::fmt::Display for PieceTooSmall {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        write!(f, "split_utf8: max_bytes must be at least {MAX_CHAR_BYTES}")
    }
}

impl std::error::Error for PieceTooSmall {}

/// EN: Longest prefix of `text` that fits in `max_bytes`, cut on a character boundary.
/// JA: `max_bytes` に収まる最長の先頭部分（文字の境目で切る）。
pub fn clip_utf8(text: &str, max_bytes: usize) -> &str {
    if text.len() <= max_bytes {
        return text;
    }
    let mut end = max_bytes;
    while end > 0 && !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

/// EN: Like `clip_utf8`, but a clipped result ends with "…" and still fits in `max_bytes`.
/// JA: `clip_utf8` と同じだが、切った場合は末尾を「…」にし、それを含めて `max_bytes` に収める。
pub fn clip_utf8_with_ellipsis(text: &str, max_bytes: usize) -> String {
    if text.len() <= max_bytes {
        return text.to_string();
    }
    if max_bytes < ELLIPSIS.len() {
        return clip_utf8(text, max_bytes).to_string();
    }
    let mut out = clip_utf8(text, max_bytes - ELLIPSIS.len()).to_string();
    out.push_str(ELLIPSIS);
    out
}

/// EN: Split `text` into pieces of at most `max_bytes` each, cut on character boundaries.
///     Empty text gives no pieces.
/// JA: `text` を各 `max_bytes` 以下に分割する（文字の境目で切る）。空文字列は 0 個。
pub fn split_utf8(text: &str, max_bytes: usize) -> Result<Vec<&str>, PieceTooSmall> {
    if max_bytes < MAX_CHAR_BYTES {
        return Err(PieceTooSmall);
    }
    let mut pieces = Vec::new();
    let mut start = 0usize;
    for (index, ch) in text.char_indices() {
        let end = index + ch.len_utf8();
        if end - start > max_bytes {
            pieces.push(&text[start..index]);
            start = index;
        }
    }
    if start < text.len() {
        pieces.push(&text[start..]);
    }
    Ok(pieces)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn clip_never_cuts_inside_a_character() {
        assert_eq!(clip_utf8("abc", 3), "abc");
        assert_eq!(clip_utf8("abc", 2), "ab");
        assert_eq!(clip_utf8("日本語", 7), "日本");
        assert_eq!(clip_utf8("日本語", 6), "日本");
        assert_eq!(clip_utf8("日本語", 2), "");
        assert_eq!(clip_utf8("a🍣b", 4), "a");
        assert_eq!(clip_utf8("a🍣b", 5), "a🍣");
    }

    #[test]
    fn ellipsis_fits_in_the_budget() {
        assert_eq!(clip_utf8_with_ellipsis("abcdef", 6), "abcdef");
        let clipped = clip_utf8_with_ellipsis("abcdefgh", 6);
        assert_eq!(clipped, "abc…");
        assert!(clipped.len() <= 6);
        assert_eq!(clip_utf8_with_ellipsis("日本語", 8), "日…");
        assert_eq!(clip_utf8_with_ellipsis("abcdef", 2), "ab");
    }

    #[test]
    fn split_keeps_characters_whole_and_round_trips() {
        assert_eq!(split_utf8("", 4), Ok(vec![]));
        assert_eq!(split_utf8("abcdefg", 3), Err(PieceTooSmall));
        let text = "ab日本🍣語xyz";
        for max in 4..=text.len() + 1 {
            let pieces = split_utf8(text, max).expect("max >= 4");
            assert_eq!(pieces.concat(), text);
            for piece in &pieces {
                assert!(!piece.is_empty());
                assert!(piece.len() <= max);
            }
        }
    }
}
