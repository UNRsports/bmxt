const INVISIBLE_FORMAT_CHARS: &[char] = &[
    '\u{FEFF}', '\u{200B}', '\u{200E}', '\u{200F}', '\u{202A}', '\u{202B}', '\u{202C}', '\u{202D}',
    '\u{202E}', '\u{2066}', '\u{2067}', '\u{2068}', '\u{2069}',
];

/// Strip invisible directional / format chars (same unicode set as TS).
pub fn strip_invisible_format_chars(s: &str) -> String {
    s.chars()
        .filter(|c| !INVISIBLE_FORMAT_CHARS.contains(c))
        .collect()
}

/// EN: One shell-style word: `raw` keeps quote chars; `value` has them removed.
/// JA: シェル風の 1 語。`raw` はクォート文字を保持し、`value` は除去済み。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ShellWord {
    pub raw: String,
    pub value: String,
}

/// EN: Characters that a backslash escapes outside quotes (`\'`, `\"`, `\\`, `\ `).
/// JA: クォート外でバックスラッシュがエスケープする文字。
fn is_escapable_outside_quotes(c: char) -> bool {
    c == '\'' || c == '"' || c == '\\' || c.is_whitespace()
}

fn find_single_quote_end(chars: &[char], start: usize) -> Option<usize> {
    let mut i = start;
    while i < chars.len() {
        if chars[i] == '\'' {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn find_double_quote_end(chars: &[char], start: usize) -> Option<usize> {
    let mut i = start;
    while i < chars.len() {
        if chars[i] == '\\' && i + 1 < chars.len() {
            i += 2;
            continue;
        }
        if chars[i] == '"' {
            return Some(i);
        }
        i += 1;
    }
    None
}

/**
 * EN: Split on whitespace outside quotes (POSIX-inspired subset).
 *     `'…'` is literal; `"…"` honors `\"` / `\\`; outside quotes `\` escapes `'` `"` `\` and whitespace.
 *     An unclosed quote is kept as a literal character.
 * JA: クォート外の空白で分割する（POSIX 風の部分集合）。
 *     `'…'` はリテラル、`"…"` は `\"` / `\\` を解釈、クォート外の `\` は `'` `"` `\` 空白をエスケープ。
 *     閉じていないクォートは文字どおり扱う。
 */
pub fn split_shell_words(line: &str) -> Vec<ShellWord> {
    let chars: Vec<char> = line.chars().collect();
    let mut words: Vec<ShellWord> = Vec::new();
    let mut raw = String::new();
    let mut value = String::new();
    let mut in_word = false;
    let mut i = 0usize;

    while i < chars.len() {
        let c = chars[i];
        if c.is_whitespace() {
            if in_word {
                words.push(ShellWord {
                    raw: std::mem::take(&mut raw),
                    value: std::mem::take(&mut value),
                });
                in_word = false;
            }
            i += 1;
            continue;
        }
        in_word = true;

        if c == '\'' {
            if let Some(end) = find_single_quote_end(&chars, i + 1) {
                raw.extend(&chars[i..=end]);
                value.extend(&chars[i + 1..end]);
                i = end + 1;
                continue;
            }
            raw.push(c);
            value.push(c);
            i += 1;
            continue;
        }

        if c == '"' {
            if let Some(end) = find_double_quote_end(&chars, i + 1) {
                raw.extend(&chars[i..=end]);
                let mut j = i + 1;
                while j < end {
                    let inner = chars[j];
                    if inner == '\\' && j + 1 < end && (chars[j + 1] == '"' || chars[j + 1] == '\\')
                    {
                        value.push(chars[j + 1]);
                        j += 2;
                        continue;
                    }
                    value.push(inner);
                    j += 1;
                }
                i = end + 1;
                continue;
            }
            raw.push(c);
            value.push(c);
            i += 1;
            continue;
        }

        if c == '\\' && i + 1 < chars.len() && is_escapable_outside_quotes(chars[i + 1]) {
            raw.push(c);
            raw.push(chars[i + 1]);
            value.push(chars[i + 1]);
            i += 2;
            continue;
        }

        raw.push(c);
        value.push(c);
        i += 1;
    }

    if in_word {
        words.push(ShellWord { raw, value });
    }
    words
}

/**
 * EN: Command tokens for dispatch. Quoted spans stay in one token, but quote chars are kept
 *     (downstream re-parsers see the same text). Use `unquote_token` where a value is consumed.
 * JA: dispatch 用トークン。クォート内の空白では分割しないが、クォート文字は保持する
 *     （下流の再パーサは従来と同じ文字列を見る）。値として使う箇所で `unquote_token` を使う。
 */
pub fn tokenize(line: &str) -> Vec<String> {
    split_shell_words(line.trim())
        .into_iter()
        .map(|w| strip_invisible_format_chars(&w.raw))
        .filter(|s| !s.is_empty())
        .collect()
}

/// EN: Remove shell quoting from one token (`'仕事'` → `仕事`, `'it'\''s'` → `it's`).
/// JA: 1 トークンのシェルクォートを外す。
pub fn unquote_token(token: &str) -> String {
    unquote_words(token)
}

/// EN: Unquote each word of a (possibly multi-token) value and rejoin with one space.
/// JA: 複数トークンの値を語ごとにクォート除去し、半角スペース 1 つで連結する。
pub fn unquote_words(text: &str) -> String {
    split_shell_words(text)
        .into_iter()
        .map(|w| w.value)
        .collect::<Vec<_>>()
        .join(" ")
}

/// EN: Quote a value for a command line / payload (mirrors picker `shellQuote`).
/// JA: コマンド行・payload 用に値をクォートする（picker の `shellQuote` 相当）。
pub fn quote_word(value: &str) -> String {
    let safe = !value.is_empty()
        && value
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || "_./:?&=%+#@~-".contains(c));
    if safe {
        return value.to_string();
    }
    format!("'{}'", value.replace('\'', "'\\''"))
}

/**
 * EN: Strip one matching pair of surrounding `'…'` / `"…"` (legacy titles saved with quotes).
 * JA: 前後の対になった `'…'` / `"…"` を 1 組だけ除去する（クォート付きで保存された旧タイトル用）。
 */
pub fn strip_wrapping_quotes(text: &str) -> String {
    let trimmed = text.trim();
    let chars: Vec<char> = trimmed.chars().collect();
    if chars.len() >= 2 {
        let first = chars[0];
        let last = chars[chars.len() - 1];
        if (first == '\'' && last == '\'') || (first == '"' && last == '"') {
            let inner: String = chars[1..chars.len() - 1].iter().collect();
            return inner.trim().to_string();
        }
    }
    trimmed.to_string()
}

/**
 * EN: Accept http(s) URL tokens only. Control characters (C0 / DEL / C1) are rejected rather than
 *     left to URL parsers, which silently drop tab / newline and percent-encode the rest.
 * JA: http(s) URL トークンのみ受理。制御文字（C0 / DEL / C1）は URL パーサ任せにせず拒否する
 *     （URL パーサはタブ・改行を黙って除去し、他は % エンコードしてしまうため）。
 */
pub fn parse_http_url_candidate(inner: &str) -> Option<String> {
    let t = inner.trim();
    if t.is_empty() || t.contains(char::is_whitespace) || t.contains(char::is_control) {
        return None;
    }
    let lower = t.to_ascii_lowercase();
    if !lower.starts_with("http://") && !lower.starts_with("https://") {
        return None;
    }
    Some(t.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn tokenize_splits_whitespace() {
        assert_eq!(tokenize("  tab  -list  "), vec!["tab", "-list"]);
    }

    #[test]
    fn tokenize_keeps_quoted_span_as_one_raw_token() {
        assert_eq!(
            tokenize("group rename 5 'My  Work'"),
            vec!["group", "rename", "5", "'My  Work'"]
        );
        assert_eq!(
            tokenize(r#"search -list "foo bar""#),
            vec!["search", "-list", r#""foo bar""#]
        );
    }

    #[test]
    fn tokenize_keeps_unclosed_quote_literal() {
        assert_eq!(
            tokenize("window rename 1 don't"),
            vec!["window", "rename", "1", "don't"]
        );
    }

    #[test]
    fn unquote_token_removes_quotes() {
        assert_eq!(unquote_token("'仕事'"), "仕事");
        assert_eq!(unquote_token("'My  Work'"), "My  Work");
        assert_eq!(unquote_token(r#""a \"b\" c""#), r#"a "b" c"#);
        assert_eq!(unquote_token("'it'\\''s'"), "it's");
        assert_eq!(unquote_token("plain"), "plain");
        assert_eq!(unquote_token("don't"), "don't");
        assert_eq!(unquote_token(r"C:\path"), r"C:\path");
    }

    #[test]
    fn quote_word_round_trips_through_unquote() {
        for value in [
            "仕事",
            "My Work",
            "it's",
            "a\"b",
            "Work",
            "https://a.example/?q=1",
        ] {
            let quoted = quote_word(value);
            let tokens = tokenize(&quoted);
            assert_eq!(tokens.len(), 1, "{quoted}");
            assert_eq!(unquote_token(&tokens[0]), value);
        }
        assert_eq!(quote_word("Work"), "Work");
        assert_eq!(quote_word("仕事"), "'仕事'");
    }

    #[test]
    fn strip_wrapping_quotes_only_strips_matching_pair() {
        assert_eq!(strip_wrapping_quotes("'仕事'"), "仕事");
        assert_eq!(strip_wrapping_quotes("\"仕事\""), "仕事");
        assert_eq!(strip_wrapping_quotes("'仕事\""), "'仕事\"");
        assert_eq!(strip_wrapping_quotes("don't"), "don't");
        assert_eq!(strip_wrapping_quotes("'"), "'");
    }

    #[test]
    fn strip_invisible_format_chars_removes_bom() {
        assert_eq!(strip_invisible_format_chars("\u{FEFF}tab"), "tab");
    }

    #[test]
    fn parse_http_url_candidate_accepts_https() {
        assert_eq!(
            parse_http_url_candidate("https://example.com"),
            Some("https://example.com".to_string())
        );
    }

    #[test]
    fn parse_http_url_candidate_rejects_control_chars() {
        assert_eq!(parse_http_url_candidate("http:///\u{1b}"), None);
        assert_eq!(parse_http_url_candidate("https://a\0.example/"), None);
        assert_eq!(parse_http_url_candidate("https://a.example/\u{7f}"), None);
        assert_eq!(parse_http_url_candidate("https://a.example/\u{85}x"), None);
        assert_eq!(parse_http_url_candidate("https://a.example/\u{9b}"), None);
        assert_eq!(
            parse_http_url_candidate("https://例え.example/パス?q=%1B"),
            Some("https://例え.example/パス?q=%1B".to_string())
        );
    }

    #[test]
    fn parse_http_url_candidate_rejects_non_http() {
        assert_eq!(parse_http_url_candidate("ftp://x"), None);
    }
}
