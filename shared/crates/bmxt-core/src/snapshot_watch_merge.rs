//! EN: Git-like line merge for `snapshot -watch` (todo §43).
//! JA: `snapshot -watch` の git 風行マージ（todo §43）。

use serde::Deserialize;

pub const SNAPSHOT_WATCH_GAP_LINE: &str = "<!-- bmxt watch gap -->";

const MAX_DP_CELLS: usize = 2_000_000;

#[derive(Debug, Deserialize)]
struct MergeInput {
    #[serde(default)]
    archive: String,
    #[serde(default)]
    previous: String,
    #[serde(default)]
    current: String,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum DiffOp {
    Equal { prev: usize, curr: usize },
    Delete { prev: usize },
    Insert { curr: usize },
}

pub fn split_snapshot_watch_lines(text: &str) -> Vec<String> {
    if text.is_empty() {
        return Vec::new();
    }
    text.replace("\r\n", "\n")
        .split('\n')
        .map(|line| line.trim_end().to_string())
        .collect()
}

fn join_lines(lines: &[String]) -> String {
    lines.join("\n")
}

fn lines_equal(left: &[String], right: &[String]) -> bool {
    left == right
}

fn find_contiguous(haystack: &[String], needle: &[String], near: usize) -> Option<usize> {
    if needle.is_empty() {
        return Some(near.min(haystack.len()));
    }
    if needle.len() > haystack.len() {
        return None;
    }
    let last = haystack.len() - needle.len();
    let mut best: Option<usize> = None;
    let mut best_dist = usize::MAX;
    for start in 0..=last {
        if haystack[start..start + needle.len()] == *needle {
            let dist = start.abs_diff(near);
            if dist < best_dist {
                best = Some(start);
                best_dist = dist;
            }
        }
    }
    best
}

fn lcs_pairs(left: &[String], right: &[String]) -> Vec<(usize, usize)> {
    let n = left.len();
    let m = right.len();
    if n == 0 || m == 0 {
        return Vec::new();
    }
    if n.saturating_mul(m) > MAX_DP_CELLS {
        return unique_anchor_pairs(left, right);
    }
    let mut dp = vec![vec![0u32; m + 1]; n + 1];
    for i in 0..n {
        for j in 0..m {
            if left[i] == right[j] {
                dp[i + 1][j + 1] = dp[i][j] + 1;
            } else {
                dp[i + 1][j + 1] = dp[i + 1][j].max(dp[i][j + 1]);
            }
        }
    }
    let mut pairs = Vec::new();
    let mut i = n;
    let mut j = m;
    while i > 0 && j > 0 {
        if left[i - 1] == right[j - 1] {
            pairs.push((i - 1, j - 1));
            i -= 1;
            j -= 1;
        } else if dp[i - 1][j] >= dp[i][j - 1] {
            i -= 1;
        } else {
            j -= 1;
        }
    }
    pairs.reverse();
    pairs
}

fn unique_anchor_pairs(left: &[String], right: &[String]) -> Vec<(usize, usize)> {
    let mut left_count = std::collections::HashMap::<&str, usize>::new();
    let mut right_count = std::collections::HashMap::<&str, usize>::new();
    for line in left {
        *left_count.entry(line.as_str()).or_insert(0) += 1;
    }
    for line in right {
        *right_count.entry(line.as_str()).or_insert(0) += 1;
    }
    let mut right_unique = std::collections::HashMap::<&str, usize>::new();
    for (index, line) in right.iter().enumerate() {
        if right_count.get(line.as_str()) == Some(&1) {
            right_unique.insert(line.as_str(), index);
        }
    }
    let mut pairs = Vec::new();
    let mut last_right = 0usize;
    for (index, line) in left.iter().enumerate() {
        if left_count.get(line.as_str()) != Some(&1) {
            continue;
        }
        if let Some(&right_index) = right_unique.get(line.as_str()) {
            if pairs.is_empty() || right_index >= last_right {
                pairs.push((index, right_index));
                last_right = right_index;
            }
        }
    }
    pairs
}

fn diff_ops(previous: &[String], current: &[String]) -> Vec<DiffOp> {
    let pairs = lcs_pairs(previous, current);
    let mut ops = Vec::new();
    let mut prev_i = 0usize;
    let mut curr_i = 0usize;
    for (prev_match, curr_match) in pairs {
        while prev_i < prev_match {
            ops.push(DiffOp::Delete { prev: prev_i });
            prev_i += 1;
        }
        while curr_i < curr_match {
            ops.push(DiffOp::Insert { curr: curr_i });
            curr_i += 1;
        }
        ops.push(DiffOp::Equal {
            prev: prev_match,
            curr: curr_match,
        });
        prev_i = prev_match + 1;
        curr_i = curr_match + 1;
    }
    while prev_i < previous.len() {
        ops.push(DiffOp::Delete { prev: prev_i });
        prev_i += 1;
    }
    while curr_i < current.len() {
        ops.push(DiffOp::Insert { curr: curr_i });
        curr_i += 1;
    }
    ops
}

fn previous_to_archive_index(archive: &[String], previous: &[String]) -> Vec<Option<usize>> {
    let pairs = lcs_pairs(archive, previous);
    let mut mapped = vec![None; previous.len()];
    for (archive_index, previous_index) in pairs {
        mapped[previous_index] = Some(archive_index);
    }
    mapped
}

fn archive_cursor_for_prev(
    mapped: &[Option<usize>],
    prev_index: usize,
    archive_len: usize,
) -> usize {
    if prev_index == 0 {
        return mapped.first().copied().flatten().unwrap_or(0);
    }
    if let Some(mapped_index) = mapped.get(prev_index).copied().flatten() {
        return mapped_index;
    }
    let mut look = prev_index;
    while look > 0 {
        look -= 1;
        if let Some(mapped_index) = mapped[look] {
            return mapped_index + 1;
        }
    }
    archive_len
}

fn contains_any_line(haystack: &[String], needles: &[String]) -> bool {
    needles
        .iter()
        .any(|line| haystack.iter().any(|item| item == line))
}

fn insert_lines(archive: &mut Vec<String>, at: usize, lines: &[String]) {
    let index = at.min(archive.len());
    for (offset, line) in lines.iter().enumerate() {
        archive.insert(index + offset, line.clone());
    }
}

fn replace_grown_line(archive: &mut [String], previous_line: &str, current_line: &str) -> bool {
    if previous_line.len() < 8 {
        return false;
    }
    if !current_line.starts_with(previous_line) {
        return false;
    }
    for line in archive.iter_mut() {
        if line == previous_line {
            *line = current_line.to_string();
            return true;
        }
    }
    false
}

fn apply_replace(
    archive: &mut Vec<String>,
    previous_hunk: &[String],
    current_hunk: &[String],
    near: usize,
) {
    if previous_hunk == current_hunk {
        return;
    }
    if let Some(start) = find_contiguous(archive, previous_hunk, near) {
        archive.splice(
            start..start + previous_hunk.len(),
            current_hunk.iter().cloned(),
        );
        return;
    }
    if find_contiguous(archive, current_hunk, near).is_some() {
        return;
    }
    if previous_hunk.len() == 1
        && current_hunk.len() == 1
        && replace_grown_line(archive, &previous_hunk[0], &current_hunk[0])
    {
        return;
    }
    insert_lines(archive, near, current_hunk);
}

fn apply_insert(archive: &mut Vec<String>, current_hunk: &[String], at: usize) {
    if current_hunk.is_empty() {
        return;
    }
    if find_contiguous(archive, current_hunk, at).is_some() {
        return;
    }
    insert_lines(archive, at, current_hunk);
}

fn merge_lines(archive: &[String], previous: &[String], current: &[String]) -> Vec<String> {
    if current.is_empty() {
        return archive.to_vec();
    }
    if archive.is_empty() {
        return current.to_vec();
    }
    if lines_equal(previous, current) {
        return archive.to_vec();
    }
    if previous.is_empty() {
        return merge_window_without_previous(archive, current);
    }
    if lcs_pairs(previous, current).is_empty() && lcs_pairs(archive, current).is_empty() {
        let mut out = archive.to_vec();
        if out.last().map(|line| line.as_str()) != Some(SNAPSHOT_WATCH_GAP_LINE) {
            out.push(SNAPSHOT_WATCH_GAP_LINE.to_string());
        }
        out.extend(current.iter().cloned());
        return out;
    }

    let mapped = previous_to_archive_index(archive, previous);
    let ops = diff_ops(previous, current);
    let mut next = archive.to_vec();
    let mut index = 0usize;
    while index < ops.len() {
        match ops[index] {
            DiffOp::Equal { .. } => {
                index += 1;
            }
            DiffOp::Delete { prev } => {
                let mut prev_hunk = Vec::new();
                while index < ops.len() {
                    match ops[index] {
                        DiffOp::Delete { prev } => {
                            prev_hunk.push(previous[prev].clone());
                            index += 1;
                        }
                        _ => break,
                    }
                }
                let mut curr_hunk = Vec::new();
                while index < ops.len() {
                    match ops[index] {
                        DiffOp::Insert { curr } => {
                            curr_hunk.push(current[curr].clone());
                            index += 1;
                        }
                        _ => break,
                    }
                }
                let near = archive_cursor_for_prev(&mapped, prev, next.len());
                if curr_hunk.is_empty() {
                    continue;
                }
                apply_replace(&mut next, &prev_hunk, &curr_hunk, near);
            }
            DiffOp::Insert { curr } => {
                let mut curr_hunk = Vec::new();
                let first_curr = curr;
                while index < ops.len() {
                    match ops[index] {
                        DiffOp::Insert { curr } => {
                            curr_hunk.push(current[curr].clone());
                            index += 1;
                        }
                        _ => break,
                    }
                }
                let prev_before = if first_curr == 0 {
                    0
                } else {
                    let mut found = 0usize;
                    for op in ops.iter().take(index) {
                        if let DiffOp::Equal { prev, curr } = op {
                            if *curr < first_curr {
                                found = *prev + 1;
                            }
                        }
                    }
                    found
                };
                let near = archive_cursor_for_prev(&mapped, prev_before, next.len());
                apply_insert(&mut next, &curr_hunk, near);
            }
        }
    }
    next
}

fn merge_window_without_previous(archive: &[String], current: &[String]) -> Vec<String> {
    if find_contiguous(archive, current, 0).is_some() {
        return archive.to_vec();
    }
    let pairs = lcs_pairs(archive, current);
    if pairs.is_empty() {
        let mut out = archive.to_vec();
        out.push(SNAPSHOT_WATCH_GAP_LINE.to_string());
        out.extend(current.iter().cloned());
        return out;
    }
    let mut next = archive.to_vec();
    let mut curr_i = 0usize;
    let mut archive_cursor = 0usize;
    for (archive_index, current_index) in pairs {
        if current_index > curr_i {
            let hunk = &current[curr_i..current_index];
            if !contains_any_line(&next, hunk)
                || find_contiguous(&next, hunk, archive_cursor).is_none()
            {
                apply_insert(&mut next, hunk, archive_index.max(archive_cursor));
            }
        }
        curr_i = current_index + 1;
        archive_cursor = archive_index + 1;
    }
    if curr_i < current.len() {
        let at = next.len();
        apply_insert(&mut next, &current[curr_i..], at);
    }
    next
}

/// EN: Merge the latest full-page text into the URL archive without shrinking it.
/// JA: 最新の全文を、アーカイブを縮めずに統合する。
pub fn merge_snapshot_watch_text(archive: &str, previous: &str, current: &str) -> String {
    let archive_lines = split_snapshot_watch_lines(archive);
    let previous_lines = split_snapshot_watch_lines(previous);
    let current_lines = split_snapshot_watch_lines(current);
    join_lines(&merge_lines(
        &archive_lines,
        &previous_lines,
        &current_lines,
    ))
}

pub fn merge_snapshot_watch_json(payload_json: &str) -> String {
    let parsed: MergeInput = match serde_json::from_str(payload_json) {
        Ok(value) => value,
        Err(_) => {
            return String::new();
        }
    };
    merge_snapshot_watch_text(&parsed.archive, &parsed.previous, &parsed.current)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn appends_after_downward_scroll() {
        let merged = merge_snapshot_watch_text(
            "alpha\nbravo\ncharlie",
            "alpha\nbravo\ncharlie",
            "bravo\ncharlie\ndelta",
        );
        assert_eq!(merged, "alpha\nbravo\ncharlie\ndelta");
    }

    #[test]
    fn prepends_when_scrolling_up() {
        let merged =
            merge_snapshot_watch_text("charlie\ndelta", "charlie\ndelta", "alpha\nbravo\ncharlie");
        assert_eq!(merged, "alpha\nbravo\ncharlie\ndelta");
    }

    #[test]
    fn inserts_in_the_middle_from_context() {
        let merged = merge_snapshot_watch_text(
            "alpha\nbravo\ndelta",
            "alpha\nbravo\ndelta",
            "alpha\nbravo\ncharlie\ndelta",
        );
        assert_eq!(merged, "alpha\nbravo\ncharlie\ndelta");
    }

    #[test]
    fn replaces_a_streaming_last_line() {
        let merged = merge_snapshot_watch_text(
            "user asks\npartial reply",
            "user asks\npartial reply",
            "user asks\npartial reply grows",
        );
        assert_eq!(merged, "user asks\npartial reply grows");
    }

    #[test]
    fn keeps_lines_that_left_the_dom() {
        let merged = merge_snapshot_watch_text(
            "msg1\nmsg2\nmsg3\nmsg4",
            "msg1\nmsg2\nmsg3\nmsg4",
            "msg3\nmsg4\nmsg5",
        );
        assert_eq!(merged, "msg1\nmsg2\nmsg3\nmsg4\nmsg5");
    }

    #[test]
    fn inserts_gap_when_there_is_no_overlap() {
        let merged = merge_snapshot_watch_text("alpha\nbravo", "alpha\nbravo", "zulu\nyankee");
        assert_eq!(
            merged,
            format!("alpha\nbravo\n{SNAPSHOT_WATCH_GAP_LINE}\nzulu\nyankee")
        );
    }

    #[test]
    fn identical_current_leaves_archive() {
        let merged =
            merge_snapshot_watch_text("alpha\nbravo\ncharlie", "bravo\ncharlie", "bravo\ncharlie");
        assert_eq!(merged, "alpha\nbravo\ncharlie");
    }

    #[test]
    fn empty_archive_takes_current() {
        let merged = merge_snapshot_watch_text("", "", "hello\nworld");
        assert_eq!(merged, "hello\nworld");
    }
}
