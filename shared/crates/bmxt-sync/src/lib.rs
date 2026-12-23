//! EN: Sync decisions for BMXt (todo §38.K): the `sync -setup` / `sync -connect` dialogue state
//!     machine and reading pasted codes / ticket files (step 4); sync service and Family mesh
//!     decisions shared with the CLI hub (step 5, `mesh` · `service` · `decide`). Pure and
//!     sans-IO; the host runs the requested calls (sync service, clipboard, files, password
//!     sub-dialogue, WebRTC) and feeds results back.
//! JA: BMXt の同期の判断（todo §38.K）。`sync -setup` / `sync -connect` の対話の状態機械と、
//!     貼り付けたコード · チケットファイルの読み取り。純粋で I/O を持たない。ホストが要求された
//!     呼び出し（同期サービス · クリップボード · ファイル · パスワードの子対話）を実行し、結果を戻す。

#![forbid(unsafe_code)]

pub mod codes;
pub mod decide;
pub mod dialogue;
pub mod json_api;
pub mod mesh;
pub mod service;

#[cfg(test)]
mod decide_tests;
#[cfg(test)]
mod dialogue_tests;
