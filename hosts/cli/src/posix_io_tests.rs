//! EN: CLI-side BMXt POSIX Profile / NonInteractive sink checks (no WebRTC).
//! JA: CLI 側 Profile / NonInteractive シンク検証（WebRTC なし）。

#[cfg(test)]
mod tests {
    use bmxt_core::ir::{EXIT_FAILURE, EXIT_MISUSE, EXIT_NOT_FOUND, EXIT_SUCCESS};
    use bmxt_core::pipe_consumer::classify_pipe_consumer;
    use bmxt_core::run_line;

    use crate::adapter::CliHostAdapter;
    use crate::command_io::{CommandIo, InteractionMode};
    use crate::config::CliConfig;
    use crate::msgs::t_cli;
    use crate::security::exec_policy::ExecOrigin;

    fn test_cfg() -> CliConfig {
        CliConfig::new_identity("test-device".into(), "terminal@test".into())
    }

    fn noninteractive_adapter<'a>(
        cfg: &'a mut CliConfig,
        draft: &'a mut Option<bmxt_ui_settings::UiSettings>,
    ) -> CliHostAdapter<'a> {
        CliHostAdapter {
            cfg,
            client: None,
            setting_draft: draft,
            mode: InteractionMode::NonInteractive,
            io: CommandIo::new(),
            read_only: false,
            origin: ExecOrigin::Door,
        }
    }

    fn read_only_adapter<'a>(
        cfg: &'a mut CliConfig,
        draft: &'a mut Option<bmxt_ui_settings::UiSettings>,
    ) -> CliHostAdapter<'a> {
        let mut adapter = noninteractive_adapter(cfg, draft);
        adapter.read_only = true;
        adapter
    }

    #[test]
    fn command_io_routes_by_exit() {
        let mut io = CommandIo::new();
        io.lines_for_exit(["tab row"], EXIT_SUCCESS);
        io.lines_for_exit(["usage: x"], EXIT_MISUSE);
        let out = io.into_output(EXIT_MISUSE);
        assert_eq!(out.stdout, vec!["tab row"]);
        assert_eq!(out.stderr, vec!["usage: x"]);
        assert_eq!(out.exit_status, EXIT_MISUSE);
    }

    #[test]
    fn unknown_command_plan_exit_is_127_without_stdout_pollution() {
        let bundle = run_line("definitely-not-a-bmxt-command");
        let status = bundle.exit_status();
        assert_eq!(status, EXIT_NOT_FOUND);
        let mut io = CommandIo::new();
        match bundle {
            bmxt_core::DispatchBundle::Msgs { msgs, .. } => {
                let lines: Vec<_> = msgs.iter().map(|m| m.key.clone()).collect();
                io.lines_for_exit(lines, status);
            }
            bmxt_core::DispatchBundle::Lines { lines, .. } => {
                io.lines_for_exit(lines, status);
            }
            other => panic!("unexpected: {other:?}"),
        }
        let out = io.into_output(status);
        assert!(out.stdout.is_empty(), "failure must not pollute stdout");
        assert!(!out.stderr.is_empty());
        assert_eq!(out.exit_status, EXIT_NOT_FOUND);
    }

    #[test]
    fn profile_exit_table() {
        assert_eq!(EXIT_SUCCESS, 0);
        assert_eq!(EXIT_MISUSE, 2);
        assert_eq!(EXIT_NOT_FOUND, 127);
    }

    #[test]
    fn interaction_mode_gates_ui() {
        assert!(InteractionMode::Interactive.allows_interactive_ui());
        assert!(!InteractionMode::NonInteractive.allows_interactive_ui());
    }

    #[test]
    fn unknown_pipe_consumer_is_none() {
        assert!(classify_pipe_consumer("not-a-real-consumer").is_none());
        assert!(classify_pipe_consumer("picker").is_some());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn noninteractive_refuses_picker_pipe() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("setting -list | picker")
            .await
            .expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_MISUSE);
        assert!(
            outcome.output.stdout.is_empty(),
            "picker refusal must not pollute stdout: {:?}",
            outcome.output.stdout
        );
        assert!(
            !outcome.output.stderr.is_empty(),
            "expected stderr diagnostic"
        );
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn noninteractive_refuses_sync_setup() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        // EN: From the door the local-scope refusal fires first; check the mode gate on its own.
        adapter.origin = ExecOrigin::Repl;
        let outcome = adapter.run_line("sync -setup").await.expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_MISUSE);
        assert!(!outcome.output.stderr.is_empty());
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn unknown_pipe_consumer_is_misuse_on_stderr() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("tab -list | not-a-real-consumer")
            .await
            .expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_MISUSE);
        assert!(outcome.output.stdout.is_empty());
        assert!(
            outcome
                .output
                .stderr
                .iter()
                .any(|l| l.contains("unknown pipe consumer")),
            "stderr={:?}",
            outcome.output.stderr
        );
    }

    /// EN: Message text before the `{kind}` placeholder (locale-independent assertion).
    fn refusal_prefix(key: &str) -> String {
        let marker = "\u{1}";
        let full = t_cli(key, &[("kind", marker)]);
        full.split(marker).next().unwrap_or("").to_string()
    }

    fn assert_read_only_refusal(outcome: &crate::adapter::RunOutcome) {
        assert_eq!(outcome.exit_status, EXIT_FAILURE);
        assert!(
            outcome
                .output
                .stderr
                .iter()
                .any(|l| l.starts_with(&refusal_prefix("cmd.cli.exec.readOnlyRefused"))),
            "stderr={:?}",
            outcome.output.stderr
        );
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn read_only_refuses_write_effect() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = read_only_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("https://example.com/")
            .await
            .expect("run_line");
        assert_read_only_refusal(&outcome);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn read_only_refuses_pipe_consumer() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = read_only_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("tab -list | close")
            .await
            .expect("run_line");
        assert_read_only_refusal(&outcome);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn read_only_allows_read_and_refuses_later_write_in_compound() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = read_only_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("help ; https://example.com/")
            .await
            .expect("run_line");
        assert!(!outcome.output.stdout.is_empty(), "help still runs");
        assert_read_only_refusal(&outcome);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn read_only_allows_help() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = read_only_adapter(&mut cfg, &mut draft);
        let outcome = adapter.run_line("help").await.expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_SUCCESS);
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn help_success_stays_on_stdout() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        let outcome = adapter.run_line("help").await.expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_SUCCESS);
        assert!(
            !outcome.output.stdout.is_empty(),
            "help should print to stdout"
        );
        assert!(
            outcome.output.stderr.is_empty(),
            "help success must not use stderr: {:?}",
            outcome.output.stderr
        );
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn door_refuses_local_scope_write() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("setting -set theme dark")
            .await
            .expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_FAILURE);
        assert!(
            outcome
                .output
                .stderr
                .iter()
                .any(|l| l.starts_with(&refusal_prefix("security.exec.localRefused"))),
            "stderr={:?}",
            outcome.output.stderr
        );
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn door_refuses_sync_setname() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        let outcome = adapter
            .run_line("sync -setname agent")
            .await
            .expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_FAILURE);
        assert_eq!(cfg.display_name, "terminal@test");
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn repl_sync_allow_points_to_the_receiving_browser() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        adapter.origin = ExecOrigin::Repl;
        let outcome = adapter
            .run_line("sync -allow dev-1 --dom")
            .await
            .expect("run_line");
        assert_eq!(outcome.exit_status, EXIT_MISUSE);
        let hint = t_cli("security.grant.cliHint", &[]);
        assert!(outcome.output.stderr.iter().any(|l| l == &hint));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn log_export_is_only_for_the_extension() {
        let mut cfg = test_cfg();
        let mut draft = None;
        let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
        let refused = adapter
            .run_line("setting -log-export")
            .await
            .expect("run_line");
        assert_eq!(refused.exit_status, EXIT_FAILURE);
        let prefix = refusal_prefix("security.exec.localRefused");
        assert!(refused.output.stderr.iter().any(|l| l.starts_with(&prefix)));
        adapter.origin = ExecOrigin::Repl;
        let guided = adapter
            .run_line("setting -log-export")
            .await
            .expect("run_line");
        assert_eq!(guided.exit_status, EXIT_MISUSE);
        let hint = t_cli("cmd.cli.setting.logExportHint", &[]);
        assert!(guided.output.stderr.iter().any(|l| l == &hint));
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn door_passes_snapshot_commands_to_the_bus() {
        for line in [
            "snapshot -save 3",
            "snapshot -save 3 --device d1",
            "snapshot -watch 3 --device d1",
            "snapshot -unwatch 3 --device d1",
            "snapshot -watch-list --device d1",
            "snapshot -read --path a.md --device d1",
            "snapshot -rule-candidates 3 --device d1",
            "snapshot -rule-preview 3 --include 'main [role=log]' --device d1",
            "snapshot -rule-set --scope path --url https://example.com/app --include 'main [role=log]' --device d1",
            "snapshot -rule-list --device d1",
            "snapshot -rule-delete --id r1 --device d1",
        ] {
            let mut cfg = test_cfg();
            let mut draft = None;
            let mut adapter = noninteractive_adapter(&mut cfg, &mut draft);
            let err = adapter
                .run_line(line)
                .await
                .err()
                .unwrap_or_else(|| panic!("{line}: expected the bus lookup"));
            assert!(err.to_string().starts_with("not connected"), "{line}: {err}");
        }
    }

    #[tokio::test(flavor = "multi_thread")]
    async fn read_only_refuses_snapshot_changes() {
        for line in ["snapshot -save 3", "snapshot -watch 3 --device d1"] {
            let mut cfg = test_cfg();
            let mut draft = None;
            let mut adapter = read_only_adapter(&mut cfg, &mut draft);
            let outcome = adapter.run_line(line).await.expect("run_line");
            assert_read_only_refusal(&outcome);
        }
    }
}
