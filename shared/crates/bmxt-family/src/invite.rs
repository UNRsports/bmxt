//! EN: Family invites are `bmxt-inv2.` codes sealed with the user's password (`bmxt-vault`).
//!     This module only re-exports them; the plain-seed `bmxt1.` format is refused everywhere.
//! JA: Family 招待は利用者のパスワードで封印した `bmxt-inv2.`（`bmxt-vault`）。ここでは再公開のみ。
//!     平文 seed の `bmxt1.` はどこでも受け付けない。

pub use bmxt_vault::{
    compact_invite, inspect_invite, open_invite, seal_invite, InvitePlain, INVITE_V2_PREFIX,
    LEGACY_INVITE_PREFIX,
};
