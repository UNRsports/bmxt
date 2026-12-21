use serde::{Deserialize, Serialize};

// EN: Re-export for wasm / host callers (not all used inside this module).
#[allow(unused_imports)]
pub use crate::ir::{EXIT_FAILURE, EXIT_MISUSE, EXIT_NOT_FOUND, EXIT_SUCCESS};

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ParseSegmentError {
    UnclosedQuote,
    DanglingOperator,
    EmptySegment,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ParsePipeSegmentsResult {
    Ok { ok: bool, segments: Vec<String> },
    Err { ok: bool, error: ParseSegmentError },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct ParseCompoundSegmentsOk {
    pub ok: bool,
    pub segments: Vec<String>,
    pub operators: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum ParseCompoundSegmentsResult {
    Ok(ParseCompoundSegmentsOk),
    Err { ok: bool, error: ParseSegmentError },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct CompoundPlanOk {
    pub ok: bool,
    pub pipes: Vec<Vec<String>>,
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub operators: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CompoundPlanResult {
    Ok(CompoundPlanOk),
    Err { ok: bool, error: ParseSegmentError },
}

pub fn is_exit_success(exit_status: i32) -> bool {
    exit_status == EXIT_SUCCESS
}

pub fn compound_should_stop(exit_status: i32) -> bool {
    !is_exit_success(exit_status)
}

pub fn should_run_after_operator(operator: &str, prior_exit_status: i32) -> bool {
    match operator {
        "&&" => is_exit_success(prior_exit_status),
        "||" => !is_exit_success(prior_exit_status),
        ";" => true,
        _ => true,
    }
}

/// EN: Outside quotes, `\'` `\"` `\\` are escapes (kept verbatim for the command tokenizer).
/// JA: クォート外の `\'` `\"` `\\` はエスケープ（コマンドのトークナイザ用にそのまま残す）。
fn is_quote_or_backslash(c: char) -> bool {
    c == '\'' || c == '"' || c == '\\'
}

fn read_single_quoted(line: &str, start: usize) -> Option<usize> {
    let chars: Vec<char> = line.chars().collect();
    let mut i = start + 1;
    while i < chars.len() {
        if chars[i] == '\'' {
            return Some(i);
        }
        i += 1;
    }
    None
}

fn read_double_quoted(line: &str, start: usize) -> Option<usize> {
    let chars: Vec<char> = line.chars().collect();
    let mut i = start + 1;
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

/// EN: `read_*_quoted` returns a Unicode scalar index; never byte-slice with it.
/// JA: `read_*_quoted` は Unicode スカラー索引を返す。バイトスライスに使わないこと。
fn take_chars_inclusive(line: &str, end_char_inclusive: usize) -> String {
    line.chars().take(end_char_inclusive + 1).collect()
}

fn char_at(line: &str, i: usize) -> Option<char> {
    line.chars().nth(i)
}

fn match_compound_operator(line: &str, i: usize) -> Option<(&'static str, usize)> {
    let ch = char_at(line, i)?;
    if ch == '&' && char_at(line, i + 1) == Some('&') {
        return Some(("&&", 2));
    }
    if ch == '|' && char_at(line, i + 1) == Some('|') {
        return Some(("||", 2));
    }
    if ch == ';' {
        return Some((";", 1));
    }
    None
}

pub fn parse_pipe_segments(line: &str) -> ParsePipeSegmentsResult {
    let mut segments: Vec<String> = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = line.chars().collect();
    let n = chars.len();
    let mut i = 0usize;

    while i < n {
        let ch = chars[i];
        if ch == '\'' {
            let slice: String = chars[i..].iter().collect();
            let Some(end) = read_single_quoted(&slice, 0) else {
                return ParsePipeSegmentsResult::Err {
                    ok: false,
                    error: ParseSegmentError::UnclosedQuote,
                };
            };
            current.push_str(&take_chars_inclusive(&slice, end));
            i += end + 1;
            continue;
        }
        if ch == '"' {
            let slice: String = chars[i..].iter().collect();
            let Some(end) = read_double_quoted(&slice, 0) else {
                return ParsePipeSegmentsResult::Err {
                    ok: false,
                    error: ParseSegmentError::UnclosedQuote,
                };
            };
            current.push_str(&take_chars_inclusive(&slice, end));
            i += end + 1;
            continue;
        }
        if ch == '\\' && i + 1 < n && chars[i + 1] == '|' {
            current.push('|');
            i += 2;
            continue;
        }
        if ch == '\\' && i + 1 < n && is_quote_or_backslash(chars[i + 1]) {
            current.push(ch);
            current.push(chars[i + 1]);
            i += 2;
            continue;
        }
        if ch == '|' {
            let stage = current.trim().to_string();
            if stage.is_empty() {
                return ParsePipeSegmentsResult::Err {
                    ok: false,
                    error: ParseSegmentError::EmptySegment,
                };
            }
            segments.push(stage);
            current.clear();
            i += 1;
            continue;
        }
        current.push(ch);
        i += 1;
    }

    let tail = current.trim().to_string();
    if tail.is_empty() {
        if !segments.is_empty() {
            return ParsePipeSegmentsResult::Err {
                ok: false,
                error: ParseSegmentError::DanglingOperator,
            };
        }
        return ParsePipeSegmentsResult::Err {
            ok: false,
            error: ParseSegmentError::EmptySegment,
        };
    }
    segments.push(tail);

    if segments.is_empty() {
        return ParsePipeSegmentsResult::Err {
            ok: false,
            error: ParseSegmentError::EmptySegment,
        };
    }

    ParsePipeSegmentsResult::Ok { ok: true, segments }
}

pub fn parse_compound_segments(line: &str) -> ParseCompoundSegmentsResult {
    let mut segments: Vec<String> = Vec::new();
    let mut operators: Vec<String> = Vec::new();
    let mut current = String::new();
    let chars: Vec<char> = line.chars().collect();
    let n = chars.len();
    let mut i = 0usize;

    while i < n {
        let ch = chars[i];
        if ch == '\'' {
            let slice: String = chars[i..].iter().collect();
            let Some(end) = read_single_quoted(&slice, 0) else {
                return ParseCompoundSegmentsResult::Err {
                    ok: false,
                    error: ParseSegmentError::UnclosedQuote,
                };
            };
            current.push_str(&take_chars_inclusive(&slice, end));
            i += end + 1;
            continue;
        }
        if ch == '"' {
            let slice: String = chars[i..].iter().collect();
            let Some(end) = read_double_quoted(&slice, 0) else {
                return ParseCompoundSegmentsResult::Err {
                    ok: false,
                    error: ParseSegmentError::UnclosedQuote,
                };
            };
            current.push_str(&take_chars_inclusive(&slice, end));
            i += end + 1;
            continue;
        }
        if ch == '\\' && i + 2 < n && chars[i + 1] == '&' && chars[i + 2] == '&' {
            current.push_str("&&");
            i += 3;
            continue;
        }
        if ch == '\\' && i + 2 < n && chars[i + 1] == '|' && chars[i + 2] == '|' {
            current.push_str("||");
            i += 3;
            continue;
        }
        if ch == '\\' && i + 1 < n && chars[i + 1] == ';' {
            current.push(';');
            i += 2;
            continue;
        }
        if ch == '\\' && i + 1 < n && is_quote_or_backslash(chars[i + 1]) {
            current.push(ch);
            current.push(chars[i + 1]);
            i += 2;
            continue;
        }

        let slice: String = chars[i..].iter().collect();
        if let Some((op, len)) = match_compound_operator(&slice, 0) {
            let seg = current.trim().to_string();
            if seg.is_empty() {
                return ParseCompoundSegmentsResult::Err {
                    ok: false,
                    error: ParseSegmentError::EmptySegment,
                };
            }
            segments.push(seg);
            operators.push(op.to_string());
            current.clear();
            i += len;
            continue;
        }

        current.push(ch);
        i += 1;
    }

    let tail = current.trim().to_string();
    if tail.is_empty() {
        if !segments.is_empty() {
            return ParseCompoundSegmentsResult::Err {
                ok: false,
                error: ParseSegmentError::DanglingOperator,
            };
        }
        return ParseCompoundSegmentsResult::Err {
            ok: false,
            error: ParseSegmentError::EmptySegment,
        };
    }
    segments.push(tail);

    if segments.is_empty() {
        return ParseCompoundSegmentsResult::Err {
            ok: false,
            error: ParseSegmentError::EmptySegment,
        };
    }

    ParseCompoundSegmentsResult::Ok(ParseCompoundSegmentsOk {
        ok: true,
        segments,
        operators,
    })
}

pub fn plan_compound_line(line: &str) -> CompoundPlanResult {
    match parse_compound_segments(line) {
        ParseCompoundSegmentsResult::Err { error, .. } => {
            CompoundPlanResult::Err { ok: false, error }
        }
        ParseCompoundSegmentsResult::Ok(parsed) => {
            let mut pipes: Vec<Vec<String>> = Vec::new();
            for segment in parsed.segments {
                match parse_pipe_segments(&segment) {
                    ParsePipeSegmentsResult::Ok { segments, .. } => pipes.push(segments),
                    ParsePipeSegmentsResult::Err { error, .. } => {
                        return CompoundPlanResult::Err { ok: false, error };
                    }
                }
            }
            CompoundPlanResult::Ok(CompoundPlanOk {
                ok: true,
                pipes,
                operators: parsed.operators,
            })
        }
    }
}

pub fn parse_pipe_segments_json(line: &str) -> String {
    serde_json::to_string(&parse_pipe_segments(line))
        .unwrap_or_else(|e| format!(r#"{{"ok":false,"error":"serialize:{}"}}"#, e))
}

pub fn parse_compound_segments_json(line: &str) -> String {
    serde_json::to_string(&parse_compound_segments(line))
        .unwrap_or_else(|e| format!(r#"{{"ok":false,"error":"serialize:{}"}}"#, e))
}

pub fn plan_compound_line_json(line: &str) -> String {
    serde_json::to_string(&plan_compound_line(line))
        .unwrap_or_else(|e| format!(r#"{{"ok":false,"error":"serialize:{}"}}"#, e))
}

/// EN: Properties shared by the Kani proofs and the unit tests (todo §39.D).
/// JA: Kani の証明と単体テストが共有する性質（todo §39.D）。
#[cfg(any(kani, test))]
fn assert_operator_properties(operator: &str, status: i32) {
    let runs = should_run_after_operator(operator, status);
    match operator {
        "&&" => assert!(runs == (status == EXIT_SUCCESS)),
        "||" => assert!(runs == (status != EXIT_SUCCESS)),
        _ => assert!(runs),
    }
    assert!(compound_should_stop(status) == (status != EXIT_SUCCESS));
}

/// EN: Alphabet of the bounded parser proof: every character the compound parser treats specially.
#[cfg(any(kani, test))]
const PARSER_PROOF_ALPHABET: [char; 8] = ['a', ' ', '&', '|', ';', '\'', '"', '\\'];

#[cfg(any(kani, test))]
fn assert_compound_parse_properties(line: &str) {
    if let ParseCompoundSegmentsResult::Ok(parsed) = parse_compound_segments(line) {
        assert!(parsed.segments.len() == parsed.operators.len() + 1);
        for segment in &parsed.segments {
            assert!(!segment.trim().is_empty());
        }
    }
}

#[cfg(kani)]
mod proofs {
    use super::*;

    #[kani::proof]
    fn operators_follow_the_exit_status() {
        let status: i32 = kani::any();
        let pick: u8 = kani::any();
        let operator = match pick % 4 {
            0 => "&&",
            1 => "||",
            2 => ";",
            _ => "?",
        };
        assert_operator_properties(operator, status);
    }

    /// EN: Every line of up to 4 characters from the special alphabet parses without panicking.
    #[kani::proof]
    #[kani::unwind(8)]
    fn compound_parser_never_panics_on_short_lines() {
        let len: usize = kani::any();
        kani::assume(len <= 4);
        let mut line = String::new();
        for _ in 0..len {
            let pick: usize = kani::any();
            kani::assume(pick < PARSER_PROOF_ALPHABET.len());
            line.push(PARSER_PROOF_ALPHABET[pick]);
        }
        assert_compound_parse_properties(&line);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn kani_shared_properties_hold_exhaustively_on_short_lines() {
        for status in [i32::MIN, -1, 0, 1, 2, 127, i32::MAX] {
            for operator in ["&&", "||", ";", "?"] {
                assert_operator_properties(operator, status);
            }
        }
        let alphabet = PARSER_PROOF_ALPHABET;
        let mut lines = vec![String::new()];
        for _ in 0..4 {
            let mut longer = Vec::new();
            for line in &lines {
                for ch in alphabet {
                    let mut next = line.clone();
                    next.push(ch);
                    longer.push(next);
                }
            }
            for line in &longer {
                assert_compound_parse_properties(line);
            }
            lines = longer;
        }
    }

    #[test]
    fn parse_pipe_splits_outside_quotes() {
        match parse_pipe_segments("tab -list | close") {
            ParsePipeSegmentsResult::Ok { segments, .. } => {
                assert_eq!(segments, vec!["tab -list", "close"]);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn parse_compound_records_operators() {
        match parse_compound_segments("tab -list || clear") {
            ParseCompoundSegmentsResult::Ok(parsed) => {
                assert_eq!(parsed.segments, vec!["tab -list", "clear"]);
                assert_eq!(parsed.operators, vec!["||"]);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn parse_compound_keeps_cjk_inside_single_quotes() {
        match parse_compound_segments("tab -list && echo 'リスト'") {
            ParseCompoundSegmentsResult::Ok(parsed) => {
                assert_eq!(parsed.segments, vec!["tab -list", "echo 'リスト'"]);
                assert_eq!(parsed.operators, vec!["&&"]);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn parse_pipe_keeps_cjk_inside_double_quotes() {
        match parse_pipe_segments(r#"echo "日本語" | picker"#) {
            ParsePipeSegmentsResult::Ok { segments, .. } => {
                assert_eq!(segments, vec![r#"echo "日本語""#, "picker"]);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn parse_compound_accepts_shell_quote_escaped_apostrophe() {
        match parse_compound_segments("group rename 5 'it'\\''s' && tab -list") {
            ParseCompoundSegmentsResult::Ok(parsed) => {
                assert_eq!(
                    parsed.segments,
                    vec!["group rename 5 'it'\\''s'", "tab -list"]
                );
            }
            other => panic!("{other:?}"),
        }
        match parse_pipe_segments("#t:1 | group new --title 'it'\\''s'") {
            ParsePipeSegmentsResult::Ok { segments, .. } => {
                assert_eq!(segments, vec!["#t:1", "group new --title 'it'\\''s'"]);
            }
            other => panic!("{other:?}"),
        }
    }

    #[test]
    fn should_run_after_and_only_on_success() {
        assert!(should_run_after_operator("&&", EXIT_SUCCESS));
        assert!(!should_run_after_operator("&&", EXIT_FAILURE));
    }

    /// EN: Property tests (todo §39.B1). JA: プロパティテスト（todo §39.B1）。
    mod properties {
        use proptest::prelude::*;

        use super::super::*;

        fn word() -> impl Strategy<Value = String> {
            proptest::collection::vec(
                prop_oneof![
                    proptest::char::range('a', 'z'),
                    proptest::char::range('0', '9'),
                    Just('-')
                ],
                1..8,
            )
            .prop_map(|chars| chars.into_iter().collect::<String>())
        }

        fn segment() -> impl Strategy<Value = String> {
            proptest::collection::vec(word(), 1..4).prop_map(|words| words.join(" "))
        }

        fn operator() -> impl Strategy<Value = &'static str> {
            prop_oneof![Just("&&"), Just("||"), Just(";")]
        }

        proptest! {
            #![proptest_config(ProptestConfig::with_cases(512))]

            #[test]
            fn after_an_exit_status_exactly_one_of_and_or_runs(status in any::<i32>()) {
                let and_runs = should_run_after_operator("&&", status);
                let or_runs = should_run_after_operator("||", status);
                prop_assert_eq!(and_runs, status == EXIT_SUCCESS);
                prop_assert_eq!(or_runs, status != EXIT_SUCCESS);
                prop_assert!(should_run_after_operator(";", status));
                prop_assert_eq!(compound_should_stop(status), !and_runs);
            }

            #[test]
            fn plain_segments_joined_by_operators_parse_back(
                first in segment(),
                rest in proptest::collection::vec((operator(), segment()), 0..5)
            ) {
                let mut line = first.clone();
                let mut segments = vec![first];
                let mut operators: Vec<String> = Vec::new();
                for (op, seg) in rest {
                    line.push(' ');
                    line.push_str(op);
                    line.push(' ');
                    line.push_str(&seg);
                    operators.push(op.to_string());
                    segments.push(seg);
                }
                match parse_compound_segments(&line) {
                    ParseCompoundSegmentsResult::Ok(parsed) => {
                        prop_assert_eq!(parsed.segments, segments);
                        prop_assert_eq!(parsed.operators, operators);
                    }
                    other => prop_assert!(false, "{line:?} → {other:?}"),
                }
            }

            #[test]
            fn operators_inside_single_quotes_never_split(
                head in segment(),
                inner_left in word(),
                op in operator(),
                inner_right in word()
            ) {
                let line = format!("{head} '{inner_left} {op} {inner_right}'");
                match parse_compound_segments(&line) {
                    ParseCompoundSegmentsResult::Ok(parsed) => {
                        prop_assert_eq!(parsed.segments, vec![line.clone()]);
                        prop_assert!(parsed.operators.is_empty());
                    }
                    other => prop_assert!(false, "{line:?} → {other:?}"),
                }
            }

            #[test]
            fn any_line_parses_to_a_consistent_plan_or_an_error(
                chars in proptest::collection::vec(
                    prop_oneof![
                        3 => proptest::sample::select(vec![' ', '&', '|', ';', '\'', '"', '\\', 'a', 'b']),
                        1 => any::<char>()
                    ],
                    0..60
                )
            ) {
                let line: String = chars.into_iter().collect();
                match parse_compound_segments(&line) {
                    ParseCompoundSegmentsResult::Ok(parsed) => {
                        prop_assert_eq!(parsed.segments.len(), parsed.operators.len() + 1);
                        prop_assert!(parsed.segments.iter().all(|s| !s.trim().is_empty()));
                        prop_assert!(parsed.segments.iter().all(|s| s.trim() == s));
                        if let CompoundPlanResult::Ok(plan) = plan_compound_line(&line) {
                            prop_assert_eq!(plan.pipes.len(), parsed.segments.len());
                            prop_assert_eq!(plan.operators, parsed.operators);
                        }
                    }
                    ParseCompoundSegmentsResult::Err { ok, .. } => prop_assert!(!ok),
                }
            }
        }
    }
}
