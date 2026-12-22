//! EN: Password / confirmation input from the controlling terminal only (todo §36). Never from
//!     arguments, environment variables, the door, MCP, or the REPL prompt line (history).
//! JA: パスワードと確認の入力は制御端末からのみ（todo §36）。引数・環境変数・door・MCP・
//!     REPL のプロンプト行（履歴に残る）からは受け付けない。

use std::io::{self, BufRead, IsTerminal, Write};

use anyhow::{anyhow, Result};
use bmxt_vault::validate_new_password;
use zeroize::Zeroizing;

use crate::msgs::t_cli;

/// EN: Wrong-password retries for one unlock.
pub const UNLOCK_ATTEMPTS: usize = 3;
/// EN: Longest confirmation line read from the terminal (UTF-8 bytes).
const CONFIRM_MAX_BYTES: usize = 192;

/**
 * EN: True when a human can type here (stdin and stderr are terminals).
 * JA: 人が入力できる状態（stdin と stderr が端末）なら true。
 */
pub fn has_tty() -> bool {
    io::stdin().is_terminal() && io::stderr().is_terminal()
}

fn require_tty() -> Result<()> {
    if has_tty() {
        return Ok(());
    }
    Err(anyhow!(t_cli("security.vault.cli.noTty", &[])))
}

/**
 * EN: Read one password without echo (rpassword reads `/dev/tty` on Unix, the console on Windows).
 * JA: エコーなしでパスワードを 1 つ読む（Unix は `/dev/tty`、Windows はコンソール）。
 */
pub fn read_password(prompt_key: &str) -> Result<Zeroizing<String>> {
    require_tty()?;
    let prompt = t_cli(prompt_key, &[]);
    let raw =
        rpassword::prompt_password(prompt).map_err(|e| anyhow!("password input failed: {e}"))?;
    Ok(Zeroizing::new(raw))
}

/**
 * EN: Ask for a new password twice; re-ask on mismatch or a rule violation.
 * JA: 新しいパスワードを 2 回尋ねる。不一致や条件違反なら再入力させる。
 */
pub fn read_new_password() -> Result<Zeroizing<String>> {
    require_tty()?;
    eprintln!("{}", t_cli("security.vault.cli.newPasswordIntro", &[]));
    eprintln!("{}", t_cli("security.vault.agentWarning", &[]));
    for _ in 0..UNLOCK_ATTEMPTS {
        let first = read_password("security.vault.cli.newPasswordPrompt")?;
        if let Err(issue) = validate_new_password(first.as_str()) {
            eprintln!(
                "{}",
                t_cli(&format!("security.vault.password.{}", issue.code()), &[])
            );
            continue;
        }
        let second = read_password("security.vault.cli.newPasswordRepeat")?;
        if first.as_str() != second.as_str() {
            eprintln!("{}", t_cli("security.vault.cli.passwordMismatch", &[]));
            continue;
        }
        return Ok(first);
    }
    Err(anyhow!(t_cli("security.vault.cli.tooManyAttempts", &[])))
}

/**
 * EN: Typed confirmation (`yes`) on the terminal. Anything else is a refusal.
 * JA: 端末での確認入力（`yes`）。それ以外は拒否として扱う。
 */
pub fn confirm_yes(prompt_key: &str) -> Result<bool> {
    require_tty()?;
    eprint!("{}", t_cli(prompt_key, &[]));
    io::stderr().flush()?;
    let mut line = String::new();
    io::stdin().lock().read_line(&mut line)?;
    let answer = bmxt_text::clip_utf8(line.trim(), CONFIRM_MAX_BYTES);
    Ok(answer == "yes")
}
