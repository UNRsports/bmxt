//! EN: Shim — the `tab -send` / SyncOpen payload parser lives in `bmxt_core::send_payload`.
//! JA: シム。`tab -send` / SyncOpen の payload の解釈は `bmxt_core::send_payload` にある。

pub use bmxt_core::send_payload::{parse_open_payload, ParsedOpenPayload};
