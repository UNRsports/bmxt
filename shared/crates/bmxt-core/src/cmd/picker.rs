use crate::ir::{msg_key, msg_param, msgs, DispatchBundle};

const USAGE_KEYS: &[&str] = &[
    "cmd.picker.usage.line1",
    "cmd.picker.usage.line2",
    "cmd.picker.usage.line3",
    "cmd.picker.usage.line4",
];

/// EN: Bare `picker` prints usage. Prefix `picker <list>` is abolished — use `<list> | picker`.
pub fn run(args: &[String]) -> DispatchBundle {
    if args.len() <= 1 {
        return msgs(USAGE_KEYS.iter().map(|k| msg_key(k)).collect());
    }
    let line = args.iter().skip(1).cloned().collect::<Vec<_>>().join(" ");
    if line.trim().is_empty() {
        return msgs(USAGE_KEYS.iter().map(|k| msg_key(k)).collect());
    }
    msgs(vec![msg_param(
        "cmd.picker.error.usePipe",
        "segment",
        line.trim(),
    )])
}
