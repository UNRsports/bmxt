//! EN: BMXt-gate audit log (todo §38.C). One record per gate decision or human action: time,
//!     sender device, request type, verdict, whether approval (`!!!>`) was active, and a closed
//!     reason token. Only tokens are accepted — never request content (URLs, typed text, DOM) —
//!     and nothing localized, so the stored form is the same in every UI language. The host keeps
//!     the log under a MAC (`bmxt-vault`, scope `audit`) over `canonical_audit`.
//! JA: BMXt-gate の監査記録（todo §38.C）。判定や人の操作ごとに 1 件（時刻 · 送り主の端末 · 要求の
//!     種別 · 判定 · 承認中か · 理由の記号）。受け付けるのは記号だけで、要求の中身（URL · 入力文字列 ·
//!     DOM）や訳語は入らない。保存側は `canonical_audit` に MAC（`bmxt-vault` · scope `audit`）を付ける。

use serde::{Deserialize, Serialize};

use crate::policy::{classify, is_passive_op, InboundMeta, Verdict};
use crate::PolicyClass;

/// EN: Newest records kept (older ones are dropped first).
pub const AUDIT_MAX_RECORDS: usize = 500;
/// EN: Records older than this are dropped (30 days).
pub const AUDIT_MAX_AGE_MS: i64 = 30 * 24 * 60 * 60 * 1000;

const DEVICE_ID_MAX_CHARS: usize = 64;
const KIND_MAX_CHARS: usize = 32;
const REASON_MAX_CHARS: usize = 64;
const CANONICAL_HEADER: &str = "bmxt-audit|v1\n";

/// EN: Closed set of outcomes recorded by BMXt-gate.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AuditVerdict {
    /// EN: Inbound request allowed by policy.
    Allow,
    /// EN: Inbound request held for a human click.
    Hold,
    /// EN: Inbound request denied by policy.
    Deny,
    /// EN: Held request approved by a human.
    Approve,
    /// EN: Held request refused by a human.
    Refuse,
    /// EN: Held request expired without a click.
    Expire,
    /// EN: Hold queue full or reason invalid; nothing was held.
    Reject,
    /// EN: `sync -allow` applied.
    Grant,
    /// EN: `sync -deny` applied.
    Revoke,
    /// EN: A human action that needed approval was refused by BMXt-gate.
    Blocked,
    /// EN: The stored log failed its MAC; earlier records were discarded.
    Tamper,
}

impl AuditVerdict {
    pub fn token(self) -> &'static str {
        match self {
            Self::Allow => "allow",
            Self::Hold => "hold",
            Self::Deny => "deny",
            Self::Approve => "approve",
            Self::Refuse => "refuse",
            Self::Expire => "expire",
            Self::Reject => "reject",
            Self::Grant => "grant",
            Self::Revoke => "revoke",
            Self::Blocked => "blocked",
            Self::Tamper => "tamper",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct AuditRecord {
    pub at_ms: i64,
    pub from: String,
    pub kind: String,
    pub verdict: AuditVerdict,
    pub approval: bool,
    pub reason: Option<String>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AuditError {
    InvalidRecord,
    TooManyRecords,
}

fn is_device_id(value: &str) -> bool {
    let len = value.chars().count();
    len > 0
        && len <= DEVICE_ID_MAX_CHARS
        && !value.chars().any(char::is_control)
        && !value.contains('\t')
}

/// EN: Request type / action token: `[a-z0-9_]{1,32}`.
fn is_kind(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= KIND_MAX_CHARS
        && value
            .bytes()
            .all(|b| b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_')
}

/// EN: Reason token: `[a-z0-9_:,]{1,64}`. No `/`, `.`, spaces or upper case, so a URL or free
///     text cannot be stored as a reason.
fn is_reason(value: &str) -> bool {
    !value.is_empty()
        && value.len() <= REASON_MAX_CHARS
        && value.bytes().all(|b| {
            b.is_ascii_lowercase() || b.is_ascii_digit() || b == b'_' || b == b':' || b == b','
        })
}

pub fn validate_record(record: &AuditRecord) -> Result<(), AuditError> {
    if record.at_ms <= 0 || !is_device_id(&record.from) || !is_kind(&record.kind) {
        return Err(AuditError::InvalidRecord);
    }
    if let Some(reason) = &record.reason {
        if !is_reason(reason) {
            return Err(AuditError::InvalidRecord);
        }
    }
    Ok(())
}

/**
 * EN: Whether a receiver verdict belongs in the audit log. Holds and denies always do; an allow
 *     only when it used a permission (DOM / capture read, or a non-passive mutate). Replies,
 *     reads, setup traffic and passive navigation (heartbeats) are left out so they cannot push
 *     meaningful records past the cap.
 * JA: 受信の判定を監査記録に残すか。保留と拒否は必ず残す。許可は権限を使ったとき（DOM · 画面の取得、
 *     受け身でない書き換え）だけ。応答 · 読み取り · セットアップ · 受け身の操作（heartbeat）は残さない。
 */
pub fn audit_worthy(meta: &InboundMeta, verdict: Verdict) -> bool {
    match verdict {
        Verdict::Hold | Verdict::Deny(_) => true,
        Verdict::Allow => match classify(&meta.command_type) {
            Some(PolicyClass::Dom) | Some(PolicyClass::Capture) => true,
            Some(PolicyClass::Mutate) => {
                !is_passive_op(&meta.command_type, meta.op_kind.as_deref())
            }
            _ => false,
        },
    }
}

/// EN: Drop records older than `AUDIT_MAX_AGE_MS`, then keep the newest `AUDIT_MAX_RECORDS`.
///     Order is preserved (oldest first).
pub fn trim(records: &mut Vec<AuditRecord>, now_ms: i64) {
    let cutoff = now_ms.saturating_sub(AUDIT_MAX_AGE_MS);
    records.retain(|r| r.at_ms > cutoff);
    if records.len() > AUDIT_MAX_RECORDS {
        let excess = records.len() - AUDIT_MAX_RECORDS;
        records.drain(0..excess);
    }
}

/// EN: Validate, append, and trim. An invalid record — the new one or one already in the log —
///     leaves the log unchanged, so an invalid stored record is never carried forward.
/// JA: 検証して追加し、上限で切る。新しい記録か既存の記録のどれかが不正なら記録は変えない
///     （不正な既存記録を引き継がない）。
pub fn append(
    records: &mut Vec<AuditRecord>,
    record: AuditRecord,
    now_ms: i64,
) -> Result<(), AuditError> {
    for existing in records.iter() {
        validate_record(existing)?;
    }
    validate_record(&record)?;
    records.push(record);
    trim(records, now_ms);
    Ok(())
}

/**
 * EN: Canonical text for the MAC: header, then one tab-separated line per record in stored order
 *     (`at\tfrom\tkind\tverdict\tapproval\treason`, `-` when no reason). Every field is validated
 *     first, so no field can contain a tab or newline and forge a line.
 * JA: MAC 用の正規形。ヘッダの後に記録ごとのタブ区切り 1 行（保存順）。各項目は先に検証するので、
 *     タブや改行で行を偽造できない。
 */
pub fn canonical_audit(records: &[AuditRecord]) -> Result<String, AuditError> {
    if records.len() > AUDIT_MAX_RECORDS {
        return Err(AuditError::TooManyRecords);
    }
    let mut out = String::from(CANONICAL_HEADER);
    for record in records {
        validate_record(record)?;
        out.push_str(&record.at_ms.to_string());
        out.push('\t');
        out.push_str(&record.from);
        out.push('\t');
        out.push_str(&record.kind);
        out.push('\t');
        out.push_str(record.verdict.token());
        out.push('\t');
        out.push(if record.approval { '1' } else { '0' });
        out.push('\t');
        match &record.reason {
            Some(reason) => out.push_str(reason),
            None => out.push('-'),
        }
        out.push('\n');
    }
    Ok(out)
}

/// EN: `canonical_audit` over a JSON array of records (as stored by the host).
pub fn canonical_audit_json(records_json: &str) -> Result<String, AuditError> {
    let records: Vec<AuditRecord> =
        serde_json::from_str(records_json).map_err(|_| AuditError::InvalidRecord)?;
    canonical_audit(&records)
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_700_000_000_000;

    fn record(at_ms: i64, verdict: AuditVerdict) -> AuditRecord {
        AuditRecord {
            at_ms,
            from: "dev-a".to_string(),
            kind: "open_tabs".to_string(),
            verdict,
            approval: false,
            reason: None,
        }
    }

    #[test]
    fn rejects_content_and_free_text() {
        let mut url = record(NOW, AuditVerdict::Deny);
        url.reason = Some("https://evil.example/".to_string());
        assert_eq!(validate_record(&url), Err(AuditError::InvalidRecord));
        let mut text = record(NOW, AuditVerdict::Hold);
        text.reason = Some("Open docs".to_string());
        assert_eq!(validate_record(&text), Err(AuditError::InvalidRecord));
        let mut kind = record(NOW, AuditVerdict::Allow);
        kind.kind = "open_tabs\tforged".to_string();
        assert_eq!(validate_record(&kind), Err(AuditError::InvalidRecord));
        let mut from = record(NOW, AuditVerdict::Allow);
        from.from = "a\nb".to_string();
        assert_eq!(validate_record(&from), Err(AuditError::InvalidRecord));
        let mut ok = record(NOW, AuditVerdict::Deny);
        ok.reason = Some("peer_grant_denied:dom".to_string());
        assert_eq!(validate_record(&ok), Ok(()));
    }

    #[test]
    fn append_caps_count_and_age() {
        let mut log = Vec::new();
        append(
            &mut log,
            record(NOW - AUDIT_MAX_AGE_MS - 1, AuditVerdict::Allow),
            NOW - AUDIT_MAX_AGE_MS,
        )
        .expect("append");
        for i in 0..(AUDIT_MAX_RECORDS as i64 + 10) {
            append(&mut log, record(NOW + i, AuditVerdict::Allow), NOW + i).expect("append");
        }
        assert_eq!(log.len(), AUDIT_MAX_RECORDS);
        assert_eq!(log.first().map(|r| r.at_ms), Some(NOW + 10));
        let mut old = vec![record(NOW, AuditVerdict::Hold)];
        trim(&mut old, NOW + AUDIT_MAX_AGE_MS);
        assert!(old.is_empty());
    }

    #[test]
    fn audit_worthy_skips_routine_allows() {
        use crate::policy::{DenyReason, SenderKind};
        let meta = |t: &str, op: Option<&str>| InboundMeta {
            command_type: t.to_string(),
            from: "dev-a".to_string(),
            sender_kind: SenderKind::Browser,
            op_kind: op.map(str::to_string),
        };
        assert!(!audit_worthy(&meta("ping", None), Verdict::Allow));
        assert!(!audit_worthy(&meta("tabs_list", None), Verdict::Allow));
        assert!(!audit_worthy(&meta("ack", None), Verdict::Allow));
        assert!(!audit_worthy(
            &meta("nav_control", Some("heartbeat")),
            Verdict::Allow
        ));
        assert!(audit_worthy(&meta("open_tabs", None), Verdict::Allow));
        assert!(audit_worthy(&meta("dom_list", None), Verdict::Allow));
        assert!(audit_worthy(&meta("tabs_list", None), Verdict::Hold));
        assert!(audit_worthy(
            &meta("ping", None),
            Verdict::Deny(DenyReason::InvalidInput)
        ));
    }

    #[test]
    fn invalid_append_leaves_log_unchanged() {
        let mut log = vec![record(NOW, AuditVerdict::Allow)];
        let mut bad = record(NOW, AuditVerdict::Deny);
        bad.kind = String::new();
        assert_eq!(append(&mut log, bad, NOW), Err(AuditError::InvalidRecord));
        assert_eq!(log.len(), 1);
    }

    #[test]
    fn canonical_text_is_stable() {
        let mut a = record(NOW, AuditVerdict::Approve);
        a.approval = true;
        a.reason = Some("grant:min15".to_string());
        let b = record(NOW + 1, AuditVerdict::Expire);
        assert_eq!(
            canonical_audit(&[a, b]).expect("canonical"),
            "bmxt-audit|v1\n1700000000000\tdev-a\topen_tabs\tapprove\t1\tgrant:min15\n\
             1700000000001\tdev-a\topen_tabs\texpire\t0\t-\n"
        );
        assert_eq!(
            canonical_audit_json(
                r#"[{"atMs":1,"from":"d","kind":"k","verdict":"root","approval":false,"reason":null}]"#
            ),
            Err(AuditError::InvalidRecord)
        );
    }
}
