mod adapter;
mod bookmark_send_payload;
mod bridge_search;
mod bus;
mod command_io;
mod config;
mod connect;
mod daemon;
mod dom_nav_host;
mod door;
mod door_auth;
mod exec_client;
mod file_transfer;
mod handshake;
mod handshake_delivery;
mod hub_label;
mod hub_rpc;
mod mcp;
mod msgs;
mod open_payload;
mod paste;
mod picker;
#[cfg(test)]
mod posix_io_tests;
mod progress;
mod prompt_fx;
mod repl_log;
mod security;
mod setup_page;
mod setup_push;
mod setup_session;
mod setup_wizard;
mod shell;
mod snapshot_file_open;
mod snapshot_open;
mod snapshot_remote;
mod storage_bridge;
mod system_cmd;
mod tui;
mod ui_settings_host;

use std::path::PathBuf;
use std::process::ExitCode;
use std::sync::Arc;

use anyhow::{anyhow, Result};
use clap::{Parser, Subcommand};

use crate::adapter::CliHostAdapter;
use crate::bus::BusClient;
use crate::command_io::{CommandIo, InteractionMode};
use crate::config::CliConfig;
use crate::msgs::t_cli;
use crate::shell::{PromptShell, ReadOutcome};

#[derive(Debug, Parser)]
#[command(
    name = "bmxt",
    about = "BMXt terminal peer (Family WebRTC command bus)",
    subcommand_required = false
)]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Debug, Subcommand)]
enum Commands {
    /// Start the command REPL without a prior handshake (connect later via sync -offer / -accept)
    Repl,
    /// Show device / Family / config path
    Status,
    /// Create local Family membership (if missing) and print invite code
    #[command(name = "sync-setup")]
    SyncSetup,
    /// Join Family from a bmxt-inv2. invite code (password typed on the TTY)
    #[command(name = "sync-pair")]
    SyncPair { invite: String },
    /// Offer role: print bmxt-rtc1. offer, then paste answer
    #[command(name = "sync-offer")]
    SyncOffer {
        #[arg(long, default_value = "pending-peer")]
        to: String,
    },
    /// Answer role: paste offer code, print answer
    #[command(name = "sync-answer")]
    SyncAnswer { offer_code: String },
    /// Interactive connect (offer or answer) then command REPL (same grammar as extension)
    #[command(name = "sync-connect")]
    SyncConnect {
        #[arg(long)]
        offer: bool,
        #[arg(long, default_value = "pending-peer")]
        to: String,
    },
    /// After a live session file… (use sync-connect for MVP)
    #[command(name = "tab-list")]
    TabList {
        #[arg(long)]
        show_url: bool,
        #[arg(long)]
        session: Option<PathBuf>,
    },
    /// Open TUI demo without a live session
    Tui,
    /// One-shot grammar line against a resident `bmxt` / `bmxt repl` (todo §14)
    Exec {
        /// EN: Grammar tokens after `--` (joined with spaces). If empty, read one stdin line.
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        line: Vec<String>,
    },
    /// MCP stdio server (facade over resident POST /v1/exec). Do not use as a second resident.
    /// Every browser change is held on the receiving browser until the user approves it there.
    Mcp {
        /// EN: Removed (§35). Accepted for compatibility; prints a notice and is ignored.
        #[arg(long, hide = true)]
        allow_mutations: bool,
    },
    /// Connection-host daemon (todo §21): `-start` / `-close` (aliases: start/close). Hidden: `run`.
    Daemon {
        /// EN: `-start` | `-close` (or bare start/close). Hidden: `run`.
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
    },
    /// Setup wizard: Family, connection host, browser extension (SAS), settings push, extras.
    Setup {
        /// EN: Answer file (kickstart) — preselects choices and runs unattended after approval.
        #[arg(long)]
        answers: Option<PathBuf>,
    },
    /// Local BMXt process inventory / stop-by-pid: `-list` / `-close <pid>`.
    System {
        /// EN: `-list` | `-close <pid>` (or bare list/close).
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        args: Vec<String>,
    },
}

#[tokio::main]
async fn main() -> Result<ExitCode> {
    let cli = Cli::parse();
    let mut cfg = CliConfig::load_or_create()?;
    if let Err(err) = ui_settings_host::bootstrap_locale() {
        eprintln!("warn: ui settings locale bootstrap failed ({err:#})");
        msgs::set_runtime_locale(msgs::locale_from_env());
    }
    // EN: Commands that use the Family unlock on the terminal first (todo §36). `exec` / `mcp` /
    //     `status` / `system` / `daemon` (handled inside) never ask for the password.
    // JA: Family を使うコマンドは先に端末で解錠する（todo §36）。`exec` / `mcp` / `status` /
    //     `system` / `daemon`（内部で処理）はパスワードを尋ねない。
    let needs_vault = matches!(
        cli.command,
        None | Some(Commands::Repl)
            | Some(Commands::SyncSetup)
            | Some(Commands::SyncPair { .. })
            | Some(Commands::SyncOffer { .. })
            | Some(Commands::SyncAnswer { .. })
            | Some(Commands::SyncConnect { .. })
            | Some(Commands::Setup { .. })
    );
    if needs_vault {
        if let Err(err) = security::vault::prepare_interactive(&mut cfg) {
            eprintln!("{err:#}");
            return Ok(ExitCode::from(bmxt_core::ir::EXIT_MISUSE as u8));
        }
    }
    match cli.command {
        None | Some(Commands::Repl) => {
            command_repl(&mut cfg, None).await?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::Status) => {
            println!("deviceId:    {}", cfg.device_id);
            println!("displayName: {}", cfg.display_name);
            println!("familyId:    {}", cfg.family_id().unwrap_or("(none)"));
            let vault_state = if cfg.has_legacy_plaintext() {
                "legacy (discard pending — start `bmxt` in a terminal)"
            } else if cfg.vault.is_some() {
                "password-sealed (keyGen 2)"
            } else {
                "none (set a password on first `bmxt` start)"
            };
            println!("vault:       {vault_state}");
            println!("config:      {}", CliConfig::config_path()?.display());
            if let Ok(path) = ui_settings_host::settings_json_path() {
                println!("uiSettings:  {}", path.display());
            }
            println!("locale:      {}", msgs::cli_locale());
            println!(
                "handshake:   delivery={} ticketDir={}",
                cfg.handshake_delivery.as_deref().unwrap_or("ask"),
                cfg.handshake_ticket_dir
                    .as_deref()
                    .unwrap_or("(default ~/.config/bmxt)")
            );
            println!("transport:   WebRTC DataChannel (host ICE, bmxt-rtc1.)");
            println!(
                "localhost:   http://127.0.0.1:{}/ (Family-authenticated listener; when Family joined)",
                door::DOOR_PORT
            );
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::SyncSetup) => {
            cfg.ensure_family()?;
            let invite = handshake::print_invite(&cfg)?;
            println!("{}", msgs::t_cli("cmd.cli.handshake.familyReady", &[]));
            handshake_delivery::deliver_outbound_code(&mut cfg, "invite", &invite)?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::SyncPair { invite }) => {
            handshake::apply_invite(&mut cfg, &invite)?;
            println!("Joined Family {}", cfg.family_id().unwrap_or(""));
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::SyncOffer { to }) => {
            let client = connect::connect_as_offer(&mut cfg, to).await?;
            command_repl(&mut cfg, Some(Arc::new(client))).await?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::SyncAnswer { offer_code }) => {
            let client = connect::connect_as_answer(&mut cfg, &offer_code).await?;
            command_repl(&mut cfg, Some(Arc::new(client))).await?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::SyncConnect { offer, to }) => {
            cfg.require_family()?;
            let client = if offer {
                connect::connect_as_offer(&mut cfg, to).await?
            } else {
                connect::connect_as_answer_interactive(&mut cfg).await?
            };
            command_repl(&mut cfg, Some(Arc::new(client))).await?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::TabList { .. }) => Err(anyhow!(
            "tab-list requires a live session — use: bmxt sync-connect --offer, then `tab -list`"
        )),
        Some(Commands::Tui) => {
            tui::run_demo_tui()?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::Exec { line }) => {
            let grammar = exec_client::resolve_exec_line(&line)?;
            exec_client::run_exec(&grammar).await
        }
        Some(Commands::Mcp { allow_mutations }) => {
            // EN: stdout is MCP JSON-RPC only — do not print banners here.
            mcp::run_mcp_stdio(allow_mutations).await?;
            Ok(ExitCode::SUCCESS)
        }
        Some(Commands::Daemon { args }) => {
            let action = daemon::parse_action(&args)?;
            let code = daemon::run_action(&mut cfg, action).await?;
            Ok(ExitCode::from(code))
        }
        Some(Commands::Setup { answers }) => {
            setup_wizard::run(&mut cfg, setup_wizard::SetupArgs { answers }).await
        }
        Some(Commands::System { args }) => {
            let action = system_cmd::parse_action(&args)?;
            let code = system_cmd::run_action(action).await?;
            Ok(ExitCode::from(code))
        }
    }
}

/// EN: Hub boot result — local hub / door owner, or controller attach to daemon.
/// JA: ハブ起動結果 — 自前 hub／door 所有、または daemon へのコントローラ attach。
struct HubBoot {
    hub: Option<Arc<BusClient>>,
    door_listening: bool,
    /// EN: Daemon pid is alive — REPL is a controller front (no local hub).
    /// JA: daemon pid 生存中 — REPL はコントローラ前端（自前 hub なし）。
    daemon_attached: bool,
    /// EN: When `daemon_attached`, whether `POST /v1/exec` door is reachable.
    /// JA: `daemon_attached` 時、`POST /v1/exec` door に到達できるか。
    daemon_door_up: bool,
}

async fn ensure_hub(cfg: &CliConfig, seed: Option<Arc<BusClient>>) -> Result<HubBoot> {
    // EN: When §21 daemon owns the door, REPL must not fight the bind — attach as controller.
    let daemon_owns_door = daemon::is_daemon_process_alive();
    if let Some(hub) = seed {
        // EN: Explicit seeded session (sync-offer/answer/connect) keeps a local hub; still no dual door.
        let door_listening = if daemon_owns_door {
            false
        } else if cfg.family_ready() {
            door::try_spawn_door(
                cfg.for_hub_role(hub_label::HubConnectionRole::DirectCli),
                Arc::clone(&hub),
            )
            .await
        } else {
            false
        };
        return Ok(HubBoot {
            hub: Some(hub),
            door_listening,
            daemon_attached: false,
            daemon_door_up: false,
        });
    }
    if !cfg.family_ready() {
        return Ok(HubBoot {
            hub: None,
            door_listening: false,
            daemon_attached: false,
            daemon_door_up: false,
        });
    }
    if daemon_owns_door {
        let door_up = daemon::door_reachable().await;
        if door_up {
            // EN: Interactive controller — local TUI + peer ops via `/v1/hub/rpc`.
            let hub = Arc::new(BusClient::connect_daemon_proxy().await);
            return Ok(HubBoot {
                hub: Some(hub),
                door_listening: false,
                daemon_attached: true,
                daemon_door_up: true,
            });
        }
        return Ok(HubBoot {
            hub: None,
            door_listening: false,
            daemon_attached: true,
            daemon_door_up: false,
        });
    }
    let (family_id, _) = cfg.require_family()?;
    // EN: Direct CLI door owner — advertise CLI-terminal@… on the hub.
    // JA: CLI 直結の door 所有者。ハブ上では CLI-terminal@… を広告する。
    let hub_cfg = cfg.for_hub_role(hub_label::HubConnectionRole::DirectCli);
    let hub = Arc::new(
        BusClient::create_hub(
            hub_cfg.device_id.clone(),
            hub_cfg.display_name.clone(),
            family_id.to_string(),
        )
        .await,
    );
    let door_listening = door::try_spawn_door(hub_cfg, Arc::clone(&hub)).await;
    Ok(HubBoot {
        hub: Some(hub),
        door_listening,
        daemon_attached: false,
        daemon_door_up: false,
    })
}

/**
 * EN: Print REPL role banner — server / daemon-attach / peer-only must be obvious.
 * JA: REPL 役割バナー — サーバ／daemon attach／peer のみが一目で分かるようにする。
 */
async fn print_startup_banner(
    hub: Option<&Arc<BusClient>>,
    door_listening: bool,
    daemon_attached: bool,
    daemon_door_up: bool,
) {
    let port = door::DOOR_PORT.to_string();
    if daemon_attached {
        if daemon_door_up {
            println!(
                "{}",
                t_cli("cmd.cli.banner.daemonAttached", &[("port", port.as_str())])
            );
            println!("{}", t_cli("cmd.cli.banner.daemonAttachedHint", &[]));
            let has_peers = match hub {
                Some(h) => !h.list_connected().await.is_empty(),
                None => false,
            };
            if has_peers {
                println!("{}", t_cli("cmd.cli.banner.connected", &[]));
                println!("{}", t_cli("cmd.cli.banner.connectedHint", &[]));
            } else {
                println!("{}", t_cli("cmd.cli.banner.editing", &[]));
            }
        } else {
            println!(
                "{}",
                t_cli(
                    "cmd.cli.banner.daemonAttachedDoorDown",
                    &[("port", port.as_str())]
                )
            );
            println!(
                "{}",
                t_cli("cmd.cli.banner.daemonAttachedDoorDownHint", &[])
            );
        }
        return;
    }
    let has_peers = match hub {
        Some(h) => !h.list_connected().await.is_empty(),
        None => false,
    };
    if hub.is_none() {
        println!("{}", t_cli("cmd.cli.banner.noFamily", &[]));
        println!("{}", t_cli("cmd.cli.banner.noFamilyHint", &[]));
        println!("{}", t_cli("cmd.cli.banner.noFamilyNext", &[]));
        println!("{}", t_cli("cmd.cli.banner.editing", &[]));
        return;
    }
    if door_listening {
        println!(
            "{}",
            t_cli("cmd.cli.banner.familyReady", &[("port", port.as_str())])
        );
        println!("{}", t_cli("cmd.cli.banner.familyReadyHint", &[]));
    } else {
        println!("{}", t_cli("cmd.cli.banner.familyReadyPeerOnly", &[]));
        println!(
            "{}",
            t_cli(
                "cmd.cli.banner.familyReadyPeerOnlyHint",
                &[("port", port.as_str())]
            )
        );
    }
    if has_peers {
        println!("{}", t_cli("cmd.cli.banner.connected", &[]));
        println!("{}", t_cli("cmd.cli.banner.connectedHint", &[]));
    } else {
        println!("{}", t_cli("cmd.cli.banner.editing", &[]));
    }
}

/**
 * EN: Parse the REPL `setup` line: `setup` or `setup --answers <file>`. `None` = usage error.
 * JA: REPL の `setup` 行を解釈する（`setup` または `setup --answers <ファイル>`）。`None` は使い方の誤り。
 */
fn is_repl_setup_line(trimmed: &str) -> bool {
    let mut tokens = trimmed.split_whitespace();
    if tokens.next() != Some("setup") {
        return false;
    }
    !matches!(tokens.next(), Some(second) if second.eq_ignore_ascii_case("help"))
}

fn parse_repl_setup_args(trimmed: &str) -> Option<setup_wizard::SetupArgs> {
    let tokens: Vec<&str> = trimmed.split_whitespace().collect();
    match tokens.as_slice() {
        ["setup"] => Some(setup_wizard::SetupArgs { answers: None }),
        ["setup", "--answers", path] => Some(setup_wizard::SetupArgs {
            answers: Some(std::path::PathBuf::from(path)),
        }),
        _ => None,
    }
}

/** EN: Manual clipboard/file handshake lines that need a local WebRTC hub. */
fn is_manual_handshake_line(trimmed: &str) -> bool {
    trimmed == "sync -accept"
        || trimmed == "sync -answer"
        || trimmed == "sync -connect"
        || trimmed == "sync -offer"
        || trimmed.starts_with("sync -offer ")
}

async fn command_repl(cfg: &mut CliConfig, seed: Option<Arc<BusClient>>) -> Result<()> {
    let boot = ensure_hub(cfg, seed).await?;
    let mut hub = boot.hub;
    let mut door_listening = boot.door_listening;
    let mut daemon_attached = boot.daemon_attached;
    let mut daemon_door_up = boot.daemon_door_up;
    print_startup_banner(
        hub.as_ref(),
        door_listening,
        daemon_attached,
        daemon_door_up,
    )
    .await;
    let mut shell = PromptShell::open()?;
    // EN: Async bus/listener logs use ExternalPrinter so BMXt> + caret redraw after each line.
    if let Err(err) = shell.install_repl_log_printer() {
        eprintln!("warn: external printer unavailable ({err:#}); using stderr logs");
    }
    let mut setting_draft: Option<bmxt_ui_settings::UiSettings> = None;
    let mut continuation: Option<String> = None;
    loop {
        // EN: Effective `prompt-fire` from draft (if any) else committed settings.
        let prompt_fire = setting_draft
            .as_ref()
            .map(|s| s.prompt_fire)
            .or_else(|| {
                ui_settings_host::load_committed()
                    .ok()
                    .map(|s| s.prompt_fire)
            })
            .unwrap_or(bmxt_ui_settings::DEFAULT_PROMPT_FIRE);
        shell.set_prompt_fire(prompt_fire);

        // EN: `BMXt>` = Family ready (local hub or daemon controller attach).
        //     `BMXt*>` = not in a Family yet (local setup only).
        // JA: `BMXt>` = Family 準備済み（自前 hub または daemon コントローラ）。`BMXt*>` = 未参加。
        let prompt = match &continuation {
            Some(prefix) => prefix.clone(),
            None => {
                if hub.is_some() || daemon_attached {
                    "BMXt> ".to_string()
                } else {
                    "BMXt*> ".to_string()
                }
            }
        };
        // EN: Prompt loop is sync (crossterm); multi-thread runtime allows blocking here.
        let outcome = tokio::task::block_in_place(|| shell.read_line(&prompt))?;
        let typed = match outcome {
            ReadOutcome::Line(s) => s,
            ReadOutcome::Interrupt => {
                continuation = None;
                println!("^C");
                continue;
            }
            ReadOutcome::Eof => {
                repl_log::uninstall();
                if let Some(h) = hub.take() {
                    h.close_all().await;
                }
                break;
            }
        };
        let full = match &continuation {
            Some(prefix) => format!("{prefix}{typed}"),
            None => typed,
        };
        let trimmed = full.trim();
        if trimmed.is_empty() {
            continuation = None;
            continue;
        }
        if trimmed == "quit" || trimmed == "exit" {
            shell.remember(trimmed);
            repl_log::uninstall();
            // EN: Local hub only — daemon attach must not tear down daemon / browser tunnels.
            if let Some(h) = hub.take() {
                h.close_all().await;
            }
            break;
        }

        // EN: `setup` / `setup --answers <file>` open the wizard in this REPL (the TUI is host-only);
        //     `setup help` falls through to bmxt-core like other `<cmd> help` lines.
        // JA: `setup` / `setup --answers <file>` はこの REPL でウィザードを開く（TUI はホスト専用）。
        //     `setup help` は他の `<cmd> help` と同じく bmxt-core に渡す。
        if is_repl_setup_line(trimmed) {
            shell.remember(trimmed);
            continuation = None;
            let Some(args) = parse_repl_setup_args(trimmed) else {
                eprintln!("{}", t_cli("cmd.setup.usage", &[]));
                continue;
            };
            if hub.is_none() && !daemon_attached {
                if !cfg.family_ready() {
                    if let Err(err) = cfg.ensure_family() {
                        eprintln!("error: {err:#}");
                        continue;
                    }
                    println!("{}", t_cli("cmd.cli.setup.tui.familyCreated", &[]));
                }
                match ensure_hub(cfg, None).await {
                    Ok(boot) => {
                        hub = boot.hub;
                        door_listening = boot.door_listening;
                        daemon_attached = boot.daemon_attached;
                        daemon_door_up = boot.daemon_door_up;
                    }
                    Err(err) => {
                        eprintln!("error: {err:#}");
                        continue;
                    }
                }
            }
            let host = if daemon_attached {
                if !daemon_door_up {
                    eprintln!("{}", t_cli("cmd.cli.setup.tui.errNoDoor", &[]));
                    continue;
                }
                setup_wizard::ReplHost::Resident { daemon: true }
            } else if door_listening && hub.is_some() {
                match hub.as_ref() {
                    Some(h) => setup_wizard::ReplHost::Local(Arc::clone(h)),
                    None => continue,
                }
            } else if daemon::door_reachable().await {
                setup_wizard::ReplHost::Resident { daemon: false }
            } else {
                eprintln!("{}", t_cli("cmd.cli.setup.tui.errNoDoor", &[]));
                continue;
            };
            let result = setup_wizard::run_in_repl(cfg, args, host).await;
            // EN: The wizard handed this REPL's door to a daemon — attach to it as a controller.
            // JA: ウィザードがこの REPL の door を daemon に引き継いだ場合、コントローラとして接続する。
            if door_listening && !door::is_door_listening() && daemon::is_daemon_process_alive() {
                if let Some(h) = hub.take() {
                    h.close_all().await;
                }
                match ensure_hub(cfg, None).await {
                    Ok(boot) => {
                        hub = boot.hub;
                        door_listening = boot.door_listening;
                        daemon_attached = boot.daemon_attached;
                        daemon_door_up = boot.daemon_door_up;
                        print_startup_banner(
                            hub.as_ref(),
                            door_listening,
                            daemon_attached,
                            daemon_door_up,
                        )
                        .await;
                    }
                    Err(err) => eprintln!("error: {err:#}"),
                }
            }
            if let Err(err) = shell.install_repl_log_printer() {
                eprintln!("warn: external printer unavailable ({err:#}); using stderr logs");
            }
            if let Err(err) = result {
                eprintln!("error: {err:#}");
            }
            continue;
        }

        // EN: After sync-setup / sync-pair, stand up the localhost listener hub if missing.
        if hub.is_none()
            && (trimmed.starts_with("sync -setup") || trimmed.starts_with("sync -pair"))
        {
            // fall through to adapter first, then refresh hub below
        }

        // EN: Manual handshake needs a local WebRTC hub — refuse while attached to daemon.
        if is_manual_handshake_line(trimmed) {
            shell.remember(trimmed);
            if daemon_attached {
                eprintln!("{}", t_cli("cmd.cli.attach.handshakeOwnedByDaemon", &[]));
                continuation = None;
                continue;
            }
            if hub.is_none() {
                match ensure_hub(cfg, None).await {
                    Ok(boot) => {
                        if boot.daemon_attached {
                            daemon_attached = true;
                            daemon_door_up = boot.daemon_door_up;
                            eprintln!("{}", t_cli("cmd.cli.attach.handshakeOwnedByDaemon", &[]));
                            continuation = None;
                            continue;
                        }
                        if boot.hub.is_none() {
                            eprintln!("error: join a Family first (sync -setup / sync -pair)");
                            continuation = None;
                            continue;
                        }
                        if boot.door_listening {
                            door_listening = true;
                        }
                        hub = boot.hub;
                    }
                    Err(err) => {
                        eprintln!("error: {err:#}");
                        continuation = None;
                        continue;
                    }
                }
            }
            let Some(h) = hub.as_ref() else {
                continuation = None;
                continue;
            };
            let result = if trimmed == "sync -offer" || trimmed.starts_with("sync -offer ") {
                connect::connect_as_offer_onto(cfg, h.as_ref(), "pending-peer".into()).await
            } else {
                connect::connect_as_answer_interactive_onto(cfg, h.as_ref()).await
            };
            match result {
                Ok(()) => {
                    continuation = None;
                    println!("Connected. Prompt is BMXt> — try `sync -status` / `tab -list`.");
                }
                Err(err) => {
                    eprintln!("error: {err:#}");
                    continuation = None;
                }
            }
            continue;
        }

        let line = match trimmed {
            "ping" => {
                let Some(h) = hub.as_ref() else {
                    eprintln!("error: not connected — open BMXt in a browser, or sync -offer / sync -accept");
                    continuation = None;
                    continue;
                };
                let peers = h.list_connected().await;
                if let Some((id, _)) = peers.first() {
                    format!("sync -ping {id}")
                } else {
                    eprintln!("error: no connected peers (waiting for browser localhost connect?)");
                    continuation = None;
                    continue;
                }
            }
            other => other.to_string(),
        };
        shell.remember(&line);

        // EN: Door-down attach — retry once before refusing Interactive dispatch.
        if daemon_attached && hub.is_none() {
            if !daemon_door_up {
                daemon_door_up = daemon::door_reachable().await;
            }
            if daemon_door_up && hub.is_none() {
                hub = Some(Arc::new(BusClient::connect_daemon_proxy().await));
                print_startup_banner(
                    hub.as_ref(),
                    door_listening,
                    daemon_attached,
                    daemon_door_up,
                )
                .await;
            }
            if hub.is_none() {
                eprintln!("{}", t_cli("cmd.cli.attach.execFailed", &[]));
                continuation = None;
                continue;
            }
        }

        let mut adapter = CliHostAdapter {
            cfg: &mut *cfg,
            client: hub.as_ref().map(|h| h.as_ref()),
            setting_draft: &mut setting_draft,
            mode: InteractionMode::Interactive,
            io: CommandIo::new(),
            read_only: false,
            origin: crate::security::exec_policy::ExecOrigin::Repl,
        };
        match adapter.run_line(&line).await {
            Ok(outcome) => {
                // EN: Keep command I/O in the managed session ring (viewport for prompt-fire).
                shell.push_session_output_lines(
                    outcome
                        .output
                        .stdout
                        .iter()
                        .chain(outcome.output.stderr.iter()),
                );
                // EN: `setting -set prompt-fire …` persists immediately — refresh shell gate now.
                if line.trim().starts_with("setting -set") {
                    let fire = ui_settings_host::load_committed()
                        .map(|s| s.prompt_fire)
                        .unwrap_or(false);
                    shell.set_prompt_fire(fire);
                }
                if let Some(c) = outcome.new_client {
                    // EN: Adapter may still return a fresh hub from older paths — prefer shared.
                    if hub.is_none() && !daemon::is_daemon_process_alive() {
                        let arc = Arc::new(c);
                        if door::try_spawn_door(
                            cfg.for_hub_role(hub_label::HubConnectionRole::DirectCli),
                            Arc::clone(&arc),
                        )
                        .await
                        {
                            door_listening = true;
                        }
                        hub = Some(arc);
                        print_startup_banner(
                            hub.as_ref(),
                            door_listening,
                            daemon_attached,
                            daemon_door_up,
                        )
                        .await;
                        println!("Connected. Prompt is BMXt> — try `sync -status` / `tab -list`.");
                    }
                }
                // EN: Family may have been created by sync -setup / -pair in this line.
                if hub.is_none() && !daemon_attached && cfg.family_ready() {
                    match ensure_hub(cfg, None).await {
                        Ok(boot) => {
                            if boot.daemon_attached {
                                daemon_attached = true;
                                daemon_door_up = boot.daemon_door_up;
                                hub = boot.hub;
                                print_startup_banner(
                                    hub.as_ref(),
                                    false,
                                    daemon_attached,
                                    daemon_door_up,
                                )
                                .await;
                            } else {
                                if boot.door_listening {
                                    door_listening = true;
                                }
                                hub = boot.hub;
                                if hub.is_some() {
                                    print_startup_banner(
                                        hub.as_ref(),
                                        door_listening,
                                        false,
                                        false,
                                    )
                                    .await;
                                }
                            }
                        }
                        Err(err) => eprintln!(
                            "{}",
                            t_cli("cmd.cli.door.bindFailed", &[("error", &format!("{err:#}"))])
                        ),
                    }
                }
                continuation = outcome.prompt_prefix;
            }
            Err(err) => {
                eprintln!("error: {err:#}");
                continuation = None;
            }
        }
    }
    Ok(())
}
