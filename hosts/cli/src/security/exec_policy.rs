//! EN: Layer-1 policy for grammar lines arriving through the resident door (`/v1/exec`, MCP).
//!     Peer-scoped writes pass (the receiving extension holds them for human approval);
//!     local-scoped writes change this CLI's own state and are always refused from the door.
//! JA: 常駐 door 経由（`/v1/exec` · MCP）の文法行に対する第 1 層ポリシー。peer 宛の書き換えは
//!     通す（受信側の拡張が人の承認まで保留する）。local の書き換えは CLI 自身の状態を変えるため
//!     door からは常に拒否する。

use bmxt_core::ir::{Access, Scope};

/// EN: Where the grammar line came from.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExecOrigin {
    /// EN: Typed by the user in the Interactive REPL / TUI.
    Repl,
    /// EN: `/v1/exec` (`bmxt exec`, `bmxt mcp`, any loopback client holding the door token).
    Door,
}

/// EN: Why a write was refused before anything was applied.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExecRefusal {
    /// EN: The caller asked for a read-only run.
    ReadOnly,
    /// EN: Local-scope write from the door.
    LocalScope,
}

/// EN: Echoed `policy` values on `/v1/exec` responses.
pub const EXEC_POLICY_READ_ONLY: &str = "read_only";
pub const EXEC_POLICY_PEER_ONLY: &str = "peer_only";

/// EN: Policy echo for a door response.
pub fn door_policy_echo(read_only: bool) -> &'static str {
    if read_only {
        EXEC_POLICY_READ_ONLY
    } else {
        EXEC_POLICY_PEER_ONLY
    }
}

/**
 * EN: Decide one effect / UI action. `scope` is `None` only for reads (codegen guarantees it is
 *     present for every write); a write without scope is treated as local (fail closed).
 * JA: effect / UI アクション 1 件を判定する。`scope` が無い write は local 扱い（安全側）。
 */
pub fn refusal_for(
    origin: ExecOrigin,
    read_only: bool,
    access: Access,
    scope: Option<Scope>,
) -> Option<ExecRefusal> {
    if access != Access::Write {
        return None;
    }
    if read_only {
        return Some(ExecRefusal::ReadOnly);
    }
    if origin == ExecOrigin::Repl {
        return None;
    }
    match scope {
        Some(Scope::Peer) => None,
        Some(Scope::Local) | None => Some(ExecRefusal::LocalScope),
    }
}

/// EN: i18n key + `kind` placeholder for the refusal line.
pub fn refusal_message_key(refusal: ExecRefusal) -> &'static str {
    match refusal {
        ExecRefusal::ReadOnly => "cmd.cli.exec.readOnlyRefused",
        ExecRefusal::LocalScope => "security.exec.localRefused",
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_always_pass() {
        for origin in [ExecOrigin::Repl, ExecOrigin::Door] {
            for read_only in [true, false] {
                assert_eq!(refusal_for(origin, read_only, Access::Read, None), None);
            }
        }
    }

    #[test]
    fn read_only_refuses_every_write() {
        for scope in [Some(Scope::Peer), Some(Scope::Local), None] {
            assert_eq!(
                refusal_for(ExecOrigin::Door, true, Access::Write, scope),
                Some(ExecRefusal::ReadOnly)
            );
        }
    }

    #[test]
    fn door_passes_peer_and_refuses_local() {
        assert_eq!(
            refusal_for(ExecOrigin::Door, false, Access::Write, Some(Scope::Peer)),
            None
        );
        assert_eq!(
            refusal_for(ExecOrigin::Door, false, Access::Write, Some(Scope::Local)),
            Some(ExecRefusal::LocalScope)
        );
        assert_eq!(
            refusal_for(ExecOrigin::Door, false, Access::Write, None),
            Some(ExecRefusal::LocalScope)
        );
    }

    #[test]
    fn repl_runs_local_writes() {
        assert_eq!(
            refusal_for(ExecOrigin::Repl, false, Access::Write, Some(Scope::Local)),
            None
        );
    }

    #[test]
    fn door_echo_never_claims_full() {
        assert_eq!(door_policy_echo(true), "read_only");
        assert_eq!(door_policy_echo(false), "peer_only");
    }
}
