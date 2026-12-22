//! EN: The CLI password typed on a real terminal (todo §39.F). `bmxt` reads passwords only from the
//!     controlling terminal, so these tests run it inside a pseudo-terminal: create (too short →
//!     mismatch → set), too many wrong passwords, and — when `BMXT_E2E_CLI_PTY_DOOR=1` and the door
//!     :17653 is free — unlock → `daemon -start` hands the keys to the daemon, which serves the door.
//!     The typed password must never appear on the screen, in `config.json` or in `daemon.log`.
//! JA: 実際の端末で入力する CLI のパスワード（todo §39.F）。`bmxt` はパスワードを制御端末からしか
//!     読まないため、疑似端末の中で動かす: 作成（短すぎ → 不一致 → 設定）、誤りの回数上限、
//!     `BMXT_E2E_CLI_PTY_DOOR=1` かつ door :17653 が空いているときは解錠 → `daemon -start` が鍵を
//!     daemon に渡し、daemon が door を開くこと。入力したパスワードは画面 · `config.json` ·
//!     `daemon.log` に出てはならない。
#![cfg(unix)]

use std::io::{Read, Write};
use std::net::TcpStream;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::mpsc;
use std::thread;
use std::time::{Duration, Instant};

use portable_pty::{native_pty_system, Child, CommandBuilder, MasterPty, PtySize};

const BMXT_BIN: &str = env!("CARGO_BIN_EXE_bmxt");
const SECURITY_JSON: &str =
    include_str!("../../../shared/lib/features/setting/i18n/namespaces/security.json");
const CMD_JSON: &str =
    include_str!("../../../shared/lib/features/setting/i18n/namespaces/cmd.json");

const GOOD_PASSWORD: &str = "pty correct horse 7Q";
const TOO_SHORT_PASSWORD: &str = "kq7Zx";
const MISMATCH_PASSWORD: &str = "pty other repeat 9W";
const WRONG_PASSWORD: &str = "pty not the password 4K";

const DOOR_ADDR: &str = "127.0.0.1:17653";
const PROMPT_TIMEOUT: Duration = Duration::from_secs(60);
/// EN: rpassword prints the prompt before it turns echo off; typing in that gap would echo.
const ECHO_OFF_SETTLE: Duration = Duration::from_millis(300);

/// EN: English text of an i18n key, cut before the first `{placeholder}`.
fn en_text(namespace_json: &str, key: &str) -> String {
    let value: serde_json::Value = serde_json::from_str(namespace_json).expect("i18n json");
    let text = value
        .get(key)
        .and_then(|entry| entry.get("en"))
        .and_then(|en| en.as_str())
        .unwrap_or_else(|| panic!("missing i18n key {key}"));
    match text.find('{') {
        Some(index) => text[..index].to_string(),
        None => text.to_string(),
    }
}

fn security(key: &str) -> String {
    en_text(SECURITY_JSON, key)
}

fn fresh_home(name: &str) -> PathBuf {
    let dir = Path::new(env!("CARGO_TARGET_TMPDIR"))
        .join(format!("pty-password-{name}-{}", std::process::id()));
    if dir.exists() {
        std::fs::remove_dir_all(&dir).expect("clear old home");
    }
    std::fs::create_dir_all(dir.join(".config")).expect("create home");
    dir
}

fn config_dir(home: &Path) -> PathBuf {
    home.join(".config").join("bmxt")
}

/// EN: Plain (non-terminal) `bmxt` run under the isolated HOME.
fn run_plain(home: &Path, args: &[&str]) -> std::process::Output {
    Command::new(BMXT_BIN)
        .args(args)
        .env("HOME", home)
        .env("XDG_CONFIG_HOME", home.join(".config"))
        .env("LC_ALL", "C.UTF-8")
        .env("LANG", "C.UTF-8")
        .env_remove("LC_MESSAGES")
        .output()
        .expect("run bmxt")
}

struct PtyRun {
    child: Box<dyn Child + Send + Sync>,
    writer: Box<dyn Write + Send>,
    chunks: mpsc::Receiver<Vec<u8>>,
    output: String,
    consumed: usize,
    _master: Box<dyn MasterPty + Send>,
}

impl PtyRun {
    fn spawn(home: &Path, args: &[&str]) -> PtyRun {
        let pair = native_pty_system()
            .openpty(PtySize {
                rows: 40,
                cols: 200,
                pixel_width: 0,
                pixel_height: 0,
            })
            .expect("open pty");
        let mut command = CommandBuilder::new(BMXT_BIN);
        command.args(args);
        command.cwd(home);
        command.env("HOME", home);
        command.env("XDG_CONFIG_HOME", home.join(".config"));
        command.env("LC_ALL", "C.UTF-8");
        command.env("LANG", "C.UTF-8");
        command.env_remove("LC_MESSAGES");
        let child = pair.slave.spawn_command(command).expect("spawn bmxt");
        drop(pair.slave);
        let mut reader = pair.master.try_clone_reader().expect("pty reader");
        let writer = pair.master.take_writer().expect("pty writer");
        let (sender, chunks) = mpsc::channel();
        thread::spawn(move || {
            let mut buffer = [0u8; 4096];
            loop {
                match reader.read(&mut buffer) {
                    Ok(0) | Err(_) => break,
                    Ok(count) => {
                        if sender.send(buffer[..count].to_vec()).is_err() {
                            break;
                        }
                    }
                }
            }
        });
        PtyRun {
            child,
            writer,
            chunks,
            output: String::new(),
            consumed: 0,
            _master: pair.master,
        }
    }

    fn pump(&mut self, wait: Duration) {
        if let Ok(chunk) = self.chunks.recv_timeout(wait) {
            self.output.push_str(&String::from_utf8_lossy(&chunk));
        }
    }

    /// EN: Wait until `needle` appears after the previous match.
    fn expect(&mut self, needle: &str) {
        let deadline = Instant::now() + PROMPT_TIMEOUT;
        loop {
            if let Some(found) = self.output[self.consumed..].find(needle) {
                self.consumed += found + needle.len();
                return;
            }
            if Instant::now() >= deadline {
                panic!(
                    "timed out waiting for {needle:?}; output so far:\n{}",
                    self.output
                );
            }
            self.pump(Duration::from_millis(100));
        }
    }

    /// EN: Answer a password prompt once echo is off.
    fn type_secret(&mut self, prompt: &str, secret: &str) {
        self.expect(prompt);
        thread::sleep(ECHO_OFF_SETTLE);
        self.writer
            .write_all(format!("{secret}\r").as_bytes())
            .expect("type into pty");
        self.writer.flush().expect("flush pty");
    }

    fn wait_exit(&mut self) -> u32 {
        let deadline = Instant::now() + PROMPT_TIMEOUT;
        loop {
            if let Some(status) = self.child.try_wait().expect("wait bmxt") {
                // EN: Collect what is still buffered so the echo checks see everything.
                self.pump(Duration::from_millis(200));
                while let Ok(chunk) = self.chunks.try_recv() {
                    self.output.push_str(&String::from_utf8_lossy(&chunk));
                }
                return status.exit_code();
            }
            if Instant::now() >= deadline {
                let _ = self.child.kill();
                panic!("bmxt did not exit; output so far:\n{}", self.output);
            }
            self.pump(Duration::from_millis(100));
        }
    }

    fn assert_never_shown(&self, secrets: &[&str]) {
        for secret in secrets {
            assert!(
                !self.output.contains(secret),
                "the password {secret:?} was echoed:\n{}",
                self.output
            );
        }
    }
}

fn assert_file_lacks(path: &Path, secrets: &[&str]) {
    let Ok(text) = std::fs::read_to_string(path) else {
        return;
    };
    for secret in secrets {
        assert!(
            !text.contains(secret),
            "{} contains the password {secret:?}",
            path.display()
        );
    }
}

/**
 * EN: First start in an empty HOME: `sync-setup` asks for a new password (too short → mismatch →
 *     set), creates the Family and prints the invite. Returns the HOME with a sealed vault.
 * JA: 空の HOME での初回起動: `sync-setup` が新しいパスワードを尋ね（短すぎ → 不一致 → 設定）、
 *     Family を作成して招待を表示する。封印済みの金庫を持つ HOME を返す。
 */
fn create_vault_home(name: &str) -> PathBuf {
    let home = fresh_home(name);
    let status = run_plain(&home, &["status"]);
    assert!(status.status.success(), "bmxt status failed: {status:?}");
    // EN: Print the invite as a code instead of asking how to deliver it.
    let config_path = config_dir(&home).join("config.json");
    let raw = std::fs::read_to_string(&config_path).expect("read config");
    let mut config: serde_json::Value = serde_json::from_str(&raw).expect("config json");
    config["handshakeDelivery"] = serde_json::Value::String("code".to_string());
    std::fs::write(
        &config_path,
        serde_json::to_string_pretty(&config).expect("json"),
    )
    .expect("write config");

    let new_prompt = security("security.vault.cli.newPasswordPrompt");
    let repeat_prompt = security("security.vault.cli.newPasswordRepeat");
    let mut run = PtyRun::spawn(&home, &["sync-setup"]);
    run.expect(&security("security.vault.cli.newPasswordIntro"));
    run.type_secret(&new_prompt, TOO_SHORT_PASSWORD);
    run.expect(&security("security.vault.password.password_too_short"));
    run.type_secret(&new_prompt, GOOD_PASSWORD);
    run.type_secret(&repeat_prompt, MISMATCH_PASSWORD);
    run.expect(&security("security.vault.cli.passwordMismatch"));
    run.type_secret(&new_prompt, GOOD_PASSWORD);
    run.type_secret(&repeat_prompt, GOOD_PASSWORD);
    run.expect(&security("security.vault.cli.created"));
    run.expect(&en_text(CMD_JSON, "cmd.cli.handshake.familyReady"));
    let code = run.wait_exit();
    assert_eq!(code, 0, "sync-setup failed:\n{}", run.output);
    let secrets = [GOOD_PASSWORD, TOO_SHORT_PASSWORD, MISMATCH_PASSWORD];
    run.assert_never_shown(&secrets);
    assert_file_lacks(&config_path, &secrets);
    let sealed = std::fs::read_to_string(&config_path).expect("read config");
    assert!(
        sealed.contains("\"vault\""),
        "config has no vault: {sealed}"
    );
    home
}

#[test]
fn first_start_sets_the_password_after_re_asking() {
    let home = create_vault_home("create");
    let status = run_plain(&home, &["status"]);
    let text = String::from_utf8_lossy(&status.stdout);
    assert!(text.contains("password-sealed"), "status: {text}");
}

#[test]
fn too_many_wrong_passwords_stop_without_opening_the_key() {
    let home = create_vault_home("attempts");
    let prompt = security("security.vault.cli.unlockPrompt");
    let wrong = security("security.vault.wrongPassword");
    let mut run = PtyRun::spawn(&home, &["daemon", "-start"]);
    run.type_secret(&prompt, WRONG_PASSWORD);
    run.expect(&wrong);
    run.type_secret(&prompt, WRONG_PASSWORD);
    run.expect(&wrong);
    run.type_secret(&prompt, WRONG_PASSWORD);
    run.expect(&wrong);
    run.expect(&security("security.vault.cli.tooManyAttempts"));
    let code = run.wait_exit();
    assert_eq!(code, bmxt_core::ir::EXIT_MISUSE as u32, "{}", run.output);
    run.assert_never_shown(&[WRONG_PASSWORD]);
    assert!(
        !config_dir(&home).join("daemon.pid").exists(),
        "no daemon may start with a locked key"
    );
}

fn door_reachable() -> bool {
    TcpStream::connect_timeout(
        &DOOR_ADDR.parse().expect("addr"),
        Duration::from_millis(300),
    )
    .is_ok()
}

/// EN: Closes the daemon even when an assertion fails.
struct DaemonGuard {
    home: PathBuf,
}

impl Drop for DaemonGuard {
    fn drop(&mut self) {
        let _ = run_plain(&self.home, &["daemon", "-close"]);
    }
}

#[test]
fn unlock_on_the_terminal_hands_the_keys_to_the_daemon() {
    if std::env::var("BMXT_E2E_CLI_PTY_DOOR").as_deref() != Ok("1") {
        eprintln!("skip: set BMXT_E2E_CLI_PTY_DOOR=1 (needs a free door {DOOR_ADDR})");
        return;
    }
    assert!(
        !door_reachable(),
        "door {DOOR_ADDR} is in use — stop the local bmxt daemon / REPL first"
    );
    let home = create_vault_home("daemon");
    let guard = DaemonGuard { home: home.clone() };
    let prompt = security("security.vault.cli.unlockPrompt");
    let mut run = PtyRun::spawn(&home, &["daemon", "-start"]);
    run.type_secret(&prompt, WRONG_PASSWORD);
    run.expect(&security("security.vault.wrongPassword"));
    run.type_secret(&prompt, GOOD_PASSWORD);
    run.expect(&en_text(CMD_JSON, "cmd.cli.daemon.started"));
    let code = run.wait_exit();
    assert_eq!(code, 0, "daemon -start failed:\n{}", run.output);
    // EN: `daemon run` refuses to serve without an unlocked Family, so an answering door means the
    //     keys typed here reached the daemon over its stdin pipe and opened the sealed vault.
    // JA: `daemon run` は解錠済みの Family がないと door を開かないため、door が応答すれば、ここで
    //     入力した鍵が stdin パイプで daemon に届き、封印された金庫を開けたことになる。
    assert!(door_reachable(), "the daemon does not serve the door");
    let secrets = [GOOD_PASSWORD, WRONG_PASSWORD];
    run.assert_never_shown(&secrets);
    assert_file_lacks(&config_dir(&home).join("config.json"), &secrets);
    assert_file_lacks(&config_dir(&home).join("daemon.log"), &secrets);
    drop(guard);
    let deadline = Instant::now() + Duration::from_secs(15);
    while door_reachable() && Instant::now() < deadline {
        thread::sleep(Duration::from_millis(200));
    }
    assert!(!door_reachable(), "daemon -close left the door open");
}
