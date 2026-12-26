//! EN: Closed capture-mode table for `snapshot -watch` (todo §42).
//! JA: `snapshot -watch` の取得手法の閉集合と判定表（todo §42）。

use serde::Deserialize;

pub const CAPTURE_FULL_DOCUMENT: &str = "full-document";
pub const CAPTURE_VIEWPORT_STITCH: &str = "viewport-stitch";

#[derive(Debug, Deserialize)]
struct SnapshotWatchFacts {
    #[serde(default)]
    probe_ok: bool,
    #[serde(default)]
    full_text_bytes: u32,
    #[serde(default)]
    viewport_text_bytes: u32,
    #[serde(default)]
    scroll_height: u32,
    #[serde(default)]
    client_height: u32,
    #[serde(default)]
    inner_scroller: bool,
    #[serde(default)]
    virtualized_hint: bool,
    #[serde(default)]
    full_contains_viewport: bool,
    #[serde(default)]
    previous_mode: String,
    #[serde(default)]
    lines_disappeared: bool,
    #[serde(default)]
    restore_full_ready: bool,
}

fn page_fits_viewport(facts: &SnapshotWatchFacts) -> bool {
    facts.scroll_height <= facts.client_height.saturating_add(8)
}

fn classify_fresh(facts: &SnapshotWatchFacts) -> &'static str {
    if !facts.probe_ok || facts.full_text_bytes == 0 || facts.viewport_text_bytes == 0 {
        return CAPTURE_VIEWPORT_STITCH;
    }
    if facts.virtualized_hint {
        return CAPTURE_VIEWPORT_STITCH;
    }
    if !facts.full_contains_viewport {
        return CAPTURE_VIEWPORT_STITCH;
    }
    if facts.inner_scroller && !page_fits_viewport(facts) {
        return CAPTURE_VIEWPORT_STITCH;
    }
    CAPTURE_FULL_DOCUMENT
}

/// EN: Decide capture mode from measured page facts. Unknown stays viewport-stitch.
/// JA: 計測したページ事実から取得手法を決める。証明できないときは viewport-stitch。
pub fn classify_snapshot_watch(facts_json: &str) -> String {
    let facts: SnapshotWatchFacts = match serde_json::from_str(facts_json) {
        Ok(value) => value,
        Err(_) => {
            return format!(r#"{{"mode":"{CAPTURE_VIEWPORT_STITCH}"}}"#);
        }
    };
    let fresh = classify_fresh(&facts);
    let previous = facts.previous_mode.as_str();
    let mode = if facts.lines_disappeared {
        CAPTURE_VIEWPORT_STITCH
    } else if previous == CAPTURE_VIEWPORT_STITCH && fresh == CAPTURE_FULL_DOCUMENT {
        if facts.restore_full_ready {
            CAPTURE_FULL_DOCUMENT
        } else {
            CAPTURE_VIEWPORT_STITCH
        }
    } else {
        fresh
    };
    format!(r#"{{"mode":"{mode}"}}"#)
}

pub fn is_capture_mode(mode: &str) -> bool {
    mode == CAPTURE_FULL_DOCUMENT || mode == CAPTURE_VIEWPORT_STITCH
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mode_of(json: &str) -> String {
        let raw = classify_snapshot_watch(json);
        let value: serde_json::Value = serde_json::from_str(&raw).expect("json");
        value["mode"].as_str().unwrap_or("").to_string()
    }

    #[test]
    fn full_document_when_window_page_is_complete() {
        let mode = mode_of(
            r#"{
              "probe_ok": true,
              "full_text_bytes": 4000,
              "viewport_text_bytes": 800,
              "scroll_height": 4000,
              "client_height": 800,
              "inner_scroller": false,
              "virtualized_hint": false,
              "full_contains_viewport": true
            }"#,
        );
        assert_eq!(mode, CAPTURE_FULL_DOCUMENT);
    }

    #[test]
    fn viewport_when_virtualized() {
        let mode = mode_of(
            r#"{
              "probe_ok": true,
              "full_text_bytes": 900,
              "viewport_text_bytes": 900,
              "scroll_height": 8000,
              "client_height": 800,
              "inner_scroller": true,
              "virtualized_hint": true,
              "full_contains_viewport": true
            }"#,
        );
        assert_eq!(mode, CAPTURE_VIEWPORT_STITCH);
    }

    #[test]
    fn unknown_probe_is_viewport() {
        let mode = mode_of(r#"{ "probe_ok": false }"#);
        assert_eq!(mode, CAPTURE_VIEWPORT_STITCH);
    }

    #[test]
    fn inner_scroller_without_proof_is_viewport() {
        let mode = mode_of(
            r#"{
              "probe_ok": true,
              "full_text_bytes": 5000,
              "viewport_text_bytes": 700,
              "scroll_height": 5000,
              "client_height": 700,
              "inner_scroller": true,
              "virtualized_hint": false,
              "full_contains_viewport": true
            }"#,
        );
        assert_eq!(mode, CAPTURE_VIEWPORT_STITCH);
    }

    #[test]
    fn viewport_stays_until_full_restore_is_confirmed() {
        let mode = mode_of(
            r#"{
              "probe_ok": true,
              "full_text_bytes": 4000,
              "viewport_text_bytes": 800,
              "scroll_height": 4000,
              "client_height": 800,
              "inner_scroller": false,
              "virtualized_hint": false,
              "full_contains_viewport": true,
              "previous_mode": "viewport-stitch",
              "restore_full_ready": false
            }"#,
        );
        assert_eq!(mode, CAPTURE_VIEWPORT_STITCH);
    }

    #[test]
    fn viewport_returns_to_full_after_restore_is_confirmed() {
        let mode = mode_of(
            r#"{
              "probe_ok": true,
              "full_text_bytes": 4000,
              "viewport_text_bytes": 800,
              "scroll_height": 4000,
              "client_height": 800,
              "inner_scroller": false,
              "virtualized_hint": false,
              "full_contains_viewport": true,
              "previous_mode": "viewport-stitch",
              "restore_full_ready": true
            }"#,
        );
        assert_eq!(mode, CAPTURE_FULL_DOCUMENT);
    }

    #[test]
    fn disappeared_lines_force_viewport() {
        let mode = mode_of(
            r#"{
              "probe_ok": true,
              "full_text_bytes": 4000,
              "viewport_text_bytes": 800,
              "scroll_height": 4000,
              "client_height": 800,
              "inner_scroller": false,
              "virtualized_hint": false,
              "full_contains_viewport": true,
              "previous_mode": "full-document",
              "lines_disappeared": true
            }"#,
        );
        assert_eq!(mode, CAPTURE_VIEWPORT_STITCH);
    }
}
