//! EN: CLI-side security layer (todo §35, layer 1 — early refusal and guidance only).
//! The receiving browser extension is the final judge; nothing here can approve a mutation.
//! JA: CLI 側のセキュリティ層（§35 第 1 層 · 早期拒否と案内のみ）。最終判定は受信側の拡張。

pub mod exec_policy;
pub mod hold_view;
pub mod hub_rpc_policy;
pub mod legacy_purge;
pub mod password_tty;
pub mod reason_ctx;
pub mod send_policy;
pub mod untrusted_fence;
pub mod vault;

pub(crate) use crate::door_auth;
pub use reason_ctx::{current_reason, validated_reason, with_reason};
