//! EN: BMXt-gate (todo §38.E–H). All security decisions of the receiving browser live here:
//!     interpreting raw stored state (vault, grants, roster, audit), classifying inbound
//!     messages, the hold-and-approve state machine, and the messages the gate sends. The host
//!     (TypeScript) only reads storage, executes the returned effects and renders views.
//!     Pure: no I/O, no clock (callers pass `now_ms`), randomness passed in, no `unsafe`.
//! JA: BMXt-gate（todo §38.E–H）。受信ブラウザのセキュリティ判断はすべてここにある。保存値（金庫 ·
//!     許可 · 名簿 · 監査）の解釈 · 受信メッセージの分類 · 保留と承認の状態機械 · gate が送るメッセージ。
//!     ホスト（TypeScript）は保存値を読み、返された効果を実行し、表示するだけ。
//!     入出力 · 時計を持たない純粋ロジック（時刻と乱数は呼び出し側が渡す）。`unsafe` なし。

#![forbid(unsafe_code)]

pub mod activity;
pub mod activity_level;
pub mod audit_log;
pub mod effect;
pub mod gate;
pub mod hold_prompt;
pub mod ids;
pub mod json_api;
pub mod mac;
pub mod messages;
pub mod ops;
pub mod roster;
pub mod snapshot;
pub mod summary;

pub use effect::{Effect, Slot};
pub use gate::{step, GateEvent, GateState, HeldRecord, StepResult};
pub use snapshot::{Context, Snapshot};

#[cfg(test)]
mod tests;
