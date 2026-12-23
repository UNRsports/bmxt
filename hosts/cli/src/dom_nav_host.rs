//! EN: CLI Interactive `dom -wizard` and `nav -enter` key-forward loop.
//! JA: CLI Interactive の `dom -wizard` と `nav -enter` キー転送。
//!
//! EN: Peer `dom -list --device/--tab/--scroll-scan` is shared bmxt-core grammar.
//!     Wizard only assembles that line and re-enters `run_line`.
//! JA: peer の `dom -list --device/--tab/--scroll-scan` は共有 bmxt-core 文法。
//!     wizard はその行を組み立てて `run_line` に再入場するだけ。

use std::time::{Duration, Instant};

use anyhow::Result;
use bmxt_sync_wire::{
    CompatAdvert, SyncNavControlOp, SyncRemoteTabRow, NAV_HEARTBEAT_MS, NAV_LEASE_DEFAULT_MS,
    NAV_NO_LEASE_DETAIL,
};
use crossterm::event::{self, Event, KeyCode, KeyEventKind, KeyModifiers};
use crossterm::terminal::{disable_raw_mode, enable_raw_mode};

use crate::bus::BusClient;
use crate::msgs::t_cli;
use crate::picker::{self, PeerTabRow};

pub struct DomCapturePlan {
    pub remote_id: String,
    pub tab_id: i64,
    pub scope: String,
    pub flavor: String,
    pub show_tag: bool,
    pub pattern: String,
    /** EN: Lazy-load observe (scroll + fingerprint stable). */
    pub scroll_scan: bool,
    pub scroll_step_vh: Option<u32>,
    pub scroll_max: Option<u32>,
    pub scroll_stable: Option<u32>,
}

/**
 * EN: True when the line is CLI-owned `dom -wizard` (exact second token).
 * JA: CLI 専用 `dom -wizard`（第二トークン一致）かどうか。
 */
pub fn is_cli_dom_wizard_line(line: &str) -> bool {
    let parts: Vec<&str> = line.split_whitespace().collect();
    parts.len() == 2
        && parts[0].eq_ignore_ascii_case("dom")
        && parts[1].eq_ignore_ascii_case("-wizard")
}

/**
 * EN: Build shared-grammar `dom -list --device … --tab …` from a wizard plan.
 * JA: wizard 計画から共有文法の `dom -list --device … --tab …` を組み立てる。
 */
pub fn format_dom_list_command_line(plan: &DomCapturePlan) -> String {
    let mut parts = vec![
        "dom".to_string(),
        "-list".to_string(),
        "--device".to_string(),
        plan.remote_id.clone(),
        "--tab".to_string(),
        plan.tab_id.to_string(),
    ];
    if plan.scope == "viewport" {
        parts.push("--viewport".to_string());
    }
    parts.push(plan.flavor.clone());
    if plan.show_tag {
        // EN: Core keeps `--tag` only with `--with`.
        // JA: コアは `--with` 付きのときだけ `--tag` を残す。
        parts.push("--with".to_string());
        parts.push("--tag".to_string());
    }
    if plan.scroll_scan {
        parts.push("--scroll-scan".to_string());
        if let Some(n) = plan.scroll_step_vh {
            parts.push("--scroll-step-vh".to_string());
            parts.push(n.to_string());
        }
        if let Some(n) = plan.scroll_max {
            parts.push("--scroll-max".to_string());
            parts.push(n.to_string());
        }
        if let Some(n) = plan.scroll_stable {
            parts.push("--scroll-stable".to_string());
            parts.push(n.to_string());
        }
    }
    if !plan.pattern.is_empty() {
        parts.push(plan.pattern.clone());
    }
    parts.join(" ")
}

fn peer_tab_rows_for(
    bundles: Vec<(String, String, Vec<SyncRemoteTabRow>)>,
    remote_id: &str,
) -> Vec<PeerTabRow> {
    let mut out = Vec::new();
    for (id, name, rows) in bundles {
        if id != remote_id {
            continue;
        }
        let peer_label = if name.is_empty() {
            id.clone()
        } else {
            name.clone()
        };
        out.push(PeerTabRow {
            peer_device_id: id.clone(),
            peer_display_name: peer_label.clone(),
            row: SyncRemoteTabRow::Window {
                window_id: -1,
                title: format!("── {peer_label} ──"),
                focused: false,
            },
        });
        for row in rows {
            out.push(PeerTabRow {
                peer_device_id: id.clone(),
                peer_display_name: peer_label.clone(),
                row,
            });
        }
    }
    out
}

/**
 * EN: Interactive source pick for `dom -wizard` (ratatui pickers).
 *     Scope is always `document` (full-page tree). Viewport/`--with` is easy to
 *     pick by mistake in a 4-step wizard and often returns empty on complex pages;
 *     use `dom -list --device … --tab … --viewport` for that path.
 * JA: `dom -wizard` の選択（peer → tab → flavor）。scope は常に `document`。
 *     viewport/`--with` は誤選択しやすく空になりがちなので oneshot の `--viewport` へ。
 */
pub async fn run_dom_wizard(client: &BusClient, self_device_id: &str) -> Result<DomCapturePlan> {
    let peers = client.list_connected().await;
    let remote_id = tokio::task::block_in_place(|| picker::pick_peer(&peers))?;

    let bundles = client.tabs_all(self_device_id, true).await?;
    let rows = peer_tab_rows_for(bundles, &remote_id);
    let tab = tokio::task::block_in_place(|| picker::pick_tab_once(rows))?;

    let flavor = tokio::task::block_in_place(|| {
        picker::pick_labeled_once(
            &t_cli("cmd.cli.dom.pickFlavor", &[]),
            &[
                ("--html".into(), "--html".into()),
                ("--react".into(), "--react".into()),
            ],
        )
    })?;

    Ok(DomCapturePlan {
        remote_id,
        tab_id: tab.tab_id,
        scope: "document".to_string(),
        flavor,
        show_tag: false,
        pattern: String::new(),
        scroll_scan: false,
        scroll_step_vh: None,
        scroll_max: None,
        scroll_stable: None,
    })
}

/**
 * EN: CLI free-move steps (px). Plain arrows use pixel move — spatial step=1 feels stuck
 *     without the extension HUD. Shift+arrow is avoided: many terminals steal it for scrollback.
 * JA: CLI の自由移動 px。素の矢印はピクセル移動（空間 step=1 は CLI ではほぼ動かない）。
 *     Shift+矢印は端末のスクロール横取りが多いため使わない。
 */
const NAV_ARROW_STEP_PX: i64 = 24;
const NAV_ARROW_STEP_FAST_PX: i64 = 72;

/**
 * EN: Pick peer + tab via ratatui, start overlay, drive cursor with arrows until q/Esc.
 *     Does not focus the peer browser window — keys stay in this terminal (raw mode).
 * JA: peer+tab を ratatui で選択 → overlay start → 矢印でカーソル操作 → q/Esc。
 *     peer ブラウザへフォーカスしない（キーは本端末の raw mode で消費）。
 */
pub async fn run_nav_enter_session(client: &BusClient, self_device_id: &str) -> Result<()> {
    let peers = client.list_connected().await;
    let remote_id = tokio::task::block_in_place(|| picker::pick_peer(&peers))?;

    let bundles = client.tabs_all(self_device_id, true).await?;
    let rows = peer_tab_rows_for(bundles, &remote_id);
    let tab = tokio::task::block_in_place(|| picker::pick_tab_once(rows))?;
    let tab_id = tab.tab_id;

    let advert = client.peer_compat_for(&remote_id).await;
    let mut lease = peer_supports_lease(advert.as_ref());
    client
        .nav_control_on(self_device_id, &remote_id, tab_id, start_op(lease))
        .await?;
    eprintln!("{}", t_cli("cmd.cli.nav.sessionHelp", &[]));

    // EN: Collect last RPC error; never eprintln inside raw mode (corrupts the TTY).
    let (loop_result, last_err) = tokio::task::block_in_place(|| {
        let mut last_err: Option<String> = None;
        let mut last_sent = Instant::now();
        let heartbeat_every = Duration::from_millis(NAV_HEARTBEAT_MS);
        enable_raw_mode()?;
        let result = (|| -> Result<()> {
            loop {
                if lease && last_sent.elapsed() >= heartbeat_every {
                    let handle = tokio::runtime::Handle::current();
                    let sent = handle.block_on(client.nav_control_on(
                        self_device_id,
                        &remote_id,
                        tab_id,
                        SyncNavControlOp::Heartbeat,
                    ));
                    last_sent = Instant::now();
                    if let Err(err) = sent {
                        // EN: no_lease = the receiver already expired it; the next op re-arms.
                        if is_no_lease(&err) {
                            lease = false;
                        } else {
                            last_err = Some(format!("{err:#}"));
                        }
                    }
                }
                if !event::poll(Duration::from_millis(200))? {
                    continue;
                }
                let Event::Key(key) = event::read()? else {
                    continue;
                };
                if key.kind != KeyEventKind::Press {
                    continue;
                }
                if key.code == KeyCode::Char('q')
                    || (key.code == KeyCode::Esc && key.modifiers.is_empty())
                {
                    return Ok(());
                }
                let Some(op) = key_to_nav_op(&key.code, key.modifiers) else {
                    // EN: Printable / other keys ignored until CLI typing mode exists.
                    continue;
                };
                let handle = tokio::runtime::Handle::current();
                let sent = handle.block_on(client.nav_control_on(
                    self_device_id,
                    &remote_id,
                    tab_id,
                    op.clone(),
                ));
                last_sent = Instant::now();
                let Err(err) = sent else {
                    continue;
                };
                if !is_no_lease(&err) {
                    last_err = Some(format!("{err:#}"));
                    continue;
                }
                // EN: The receiver ran nothing (§6.2): re-arm with a lease once, then re-send.
                //     A no_lease reply proves the peer understands leases even if its advert
                //     has not arrived yet.
                // JA: 受信側は何も実行していない（§6.2）。一度だけリース付きで張り直して再送する。
                //     no_lease が返った時点で、申告が未着でも相手はリースを理解している。
                let rearmed = handle.block_on(client.nav_control_on(
                    self_device_id,
                    &remote_id,
                    tab_id,
                    start_op(true),
                ));
                if let Err(err) = rearmed {
                    last_err = Some(format!("{err:#}"));
                    continue;
                }
                lease = true;
                let retried =
                    handle.block_on(client.nav_control_on(self_device_id, &remote_id, tab_id, op));
                last_sent = Instant::now();
                if let Err(err) = retried {
                    last_err = Some(format!("{err:#}"));
                }
            }
        })();
        disable_raw_mode()?;
        Ok::<_, anyhow::Error>((result, last_err))
    })?;

    let _ = client
        .nav_control_on(self_device_id, &remote_id, tab_id, SyncNavControlOp::Stop)
        .await;
    if let Some(detail) = last_err {
        eprintln!("nav: {detail}");
    }
    loop_result
}

/** EN: Peer advertised `nav_lease` (it understands `start.leaseMs` and `heartbeat`). */
fn peer_supports_lease(advert: Option<&CompatAdvert>) -> bool {
    let Some(advert) = advert else {
        return false;
    };
    let Some(features) = advert.features.as_ref() else {
        return false;
    };
    features.iter().any(|f| f == "nav_lease")
}

fn start_op(lease: bool) -> SyncNavControlOp {
    SyncNavControlOp::Start {
        use_center: true,
        lease_ms: if lease {
            Some(NAV_LEASE_DEFAULT_MS)
        } else {
            None
        },
    }
}

/** EN: The receiver refused an overlay op because no lease was active (detail `no_lease`). */
fn is_no_lease(err: &anyhow::Error) -> bool {
    err.root_cause().to_string() == NAV_NO_LEASE_DETAIL
}

/**
 * EN: Map CLI keys to overlay ops. Arrows = pixel free-move (not spatial step=1).
 *     Alt+arrow = larger step. Never use Shift (terminal scrollback). Never `Key`/`forwardKey`.
 * JA: 矢印=ピクセル自由移動（空間 step=1 ではない）。Alt+矢印=大ステップ。
 *     Shift は使わない（端末スクロール）。`Key`/`forwardKey` には送らない。
 */
fn key_to_nav_op(code: &KeyCode, modifiers: KeyModifiers) -> Option<SyncNavControlOp> {
    if matches!(code, KeyCode::Enter) {
        return Some(SyncNavControlOp::Click);
    }
    let step = if modifiers.contains(KeyModifiers::ALT) {
        NAV_ARROW_STEP_FAST_PX
    } else {
        NAV_ARROW_STEP_PX
    };
    let (dx, dy) = match code {
        KeyCode::Left => (-step, 0),
        KeyCode::Right => (step, 0),
        KeyCode::Up => (0, -step),
        KeyCode::Down => (0, step),
        _ => return None,
    };
    Some(SyncNavControlOp::Move {
        dx,
        dy,
        free_move: true,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn format_scroll_scan_line() {
        let plan = DomCapturePlan {
            remote_id: "abc123".into(),
            tab_id: 9,
            scope: "document".into(),
            flavor: "--html".into(),
            show_tag: false,
            pattern: String::new(),
            scroll_scan: true,
            scroll_step_vh: Some(80),
            scroll_max: Some(4),
            scroll_stable: Some(2),
        };
        assert_eq!(
            format_dom_list_command_line(&plan),
            "dom -list --device abc123 --tab 9 --html --scroll-scan --scroll-step-vh 80 --scroll-max 4 --scroll-stable 2"
        );
    }

    #[test]
    fn format_viewport_flavor() {
        let plan = DomCapturePlan {
            remote_id: "peer1".into(),
            tab_id: 3,
            scope: "viewport".into(),
            flavor: "--react".into(),
            show_tag: false,
            pattern: String::new(),
            scroll_scan: false,
            scroll_step_vh: None,
            scroll_max: None,
            scroll_stable: None,
        };
        assert_eq!(
            format_dom_list_command_line(&plan),
            "dom -list --device peer1 --tab 3 --viewport --react"
        );
    }

    #[test]
    fn arrows_map_to_pixel_free_move() {
        let op = key_to_nav_op(&KeyCode::Left, KeyModifiers::NONE).expect("left");
        assert!(matches!(
            op,
            SyncNavControlOp::Move {
                dx: -24,
                dy: 0,
                free_move: true
            }
        ));
        let op = key_to_nav_op(&KeyCode::Up, KeyModifiers::ALT).expect("up");
        assert!(matches!(
            op,
            SyncNavControlOp::Move {
                dx: 0,
                dy: -72,
                free_move: true
            }
        ));
    }

    #[test]
    fn lease_follows_the_peer_advert() {
        assert!(!peer_supports_lease(None));
        let legacy = CompatAdvert {
            wire_protocol: Some(1),
            product_version: None,
            features: None,
        };
        assert!(!peer_supports_lease(Some(&legacy)));
        let leased = CompatAdvert {
            wire_protocol: Some(1),
            product_version: None,
            features: Some(vec!["nav_control".into(), "nav_lease".into()]),
        };
        assert!(peer_supports_lease(Some(&leased)));
        assert!(matches!(
            start_op(true),
            SyncNavControlOp::Start {
                use_center: true,
                lease_ms: Some(NAV_LEASE_DEFAULT_MS)
            }
        ));
        assert!(matches!(
            start_op(false),
            SyncNavControlOp::Start {
                use_center: true,
                lease_ms: None
            }
        ));
    }

    #[test]
    fn no_lease_is_recognised_only_by_its_exact_detail() {
        assert!(is_no_lease(&anyhow::anyhow!("no_lease")));
        assert!(!is_no_lease(&anyhow::anyhow!("remote_nav_disabled")));
        assert!(!is_no_lease(&anyhow::anyhow!("no_lease_extra")));
    }

    #[test]
    fn controller_lease_constants_match_the_spec() {
        assert_eq!(NAV_LEASE_DEFAULT_MS, 15_000);
        assert_eq!(NAV_HEARTBEAT_MS * 3, u64::from(NAV_LEASE_DEFAULT_MS));
        assert!(bmxt_sync_wire::BMXT_COMPAT_FEATURES.contains(&"nav_lease_ctl"));
    }

    #[test]
    fn enter_maps_to_click() {
        let op = key_to_nav_op(&KeyCode::Enter, KeyModifiers::NONE).expect("enter");
        assert!(matches!(op, SyncNavControlOp::Click));
    }

    #[test]
    fn printable_ignored() {
        assert!(key_to_nav_op(&KeyCode::Char('a'), KeyModifiers::NONE).is_none());
    }
}
