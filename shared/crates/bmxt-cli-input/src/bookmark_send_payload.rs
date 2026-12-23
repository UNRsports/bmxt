//! EN: Shim — the `bookmark -send` / SyncBookmarkSend payload parser lives in
//!     `bmxt_core::send_payload`.
//! JA: シム。`bookmark -send` / SyncBookmarkSend の payload の解釈は `bmxt_core::send_payload` にある。

pub use bmxt_core::send_payload::{parse_bookmark_send_payload, ParsedBookmarkSendPayload};
