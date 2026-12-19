//! EN: Pure (I/O-free) parsers for BMXt CLI inputs, split out of `hosts/cli` so fuzz harnesses
//!     can call them without linking the CLI runtime.
//! JA: BMXt CLI 入力の純関数パーサ（I/O なし）。ファズハーネスが CLI 実行系を
//!     リンクせずに呼べるよう `hosts/cli` から切り出したもの。

pub mod bookmark_send_payload;
pub mod handshake_delivery;
pub mod open_payload;
pub mod setup_answers;
