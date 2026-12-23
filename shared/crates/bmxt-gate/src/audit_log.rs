//! EN: Audit writes within one step. Records are appended in order and written once, MAC'd under
//!     the grants key. While locked nothing is written. A tampered log restarts with one `tamper`
//!     record before the new ones.
//! JA: 1 回の処理の中の監査記録の書き込み。順に追記し、最後に grants 鍵で MAC を付けて 1 回書く。
//!     ロック中は書かない。改ざんされた記録は `tamper` 1 件から始め直す。

use serde_json::{json, Value};

use bmxt_security::audit::append;
use bmxt_security::{AuditRecord, AuditVerdict};

use crate::effect::{Effect, Slot};
use crate::mac::{self, Scope};
use crate::snapshot::{tamper_record, AuditLoad, Context};

const AUDIT_DOC_VERSION: i64 = 1;

pub struct AuditWriter {
    key: Option<String>,
    records: Vec<AuditRecord>,
    approval: bool,
    now_ms: i64,
    dirty: bool,
}

pub fn audit_doc(key: &str, records: &[AuditRecord]) -> Option<Value> {
    let list = serde_json::to_value(records).ok()?;
    let mac = mac::mac_of(key, Scope::Audit, &list)?;
    Some(json!({ "version": AUDIT_DOC_VERSION, "records": list, "mac": mac }))
}

impl AuditWriter {
    pub fn new(ctx: &Context) -> AuditWriter {
        let records = match &ctx.audit {
            AuditLoad::Ok(list) => list.clone(),
            AuditLoad::Tampered => vec![tamper_record(ctx.now_ms)],
            AuditLoad::Locked => Vec::new(),
        };
        AuditWriter {
            key: ctx.grants_key().map(str::to_string),
            records,
            approval: ctx.approval_active(),
            now_ms: ctx.now_ms,
            dirty: false,
        }
    }

    /// EN: Invalid records (free text, oversized ids) are refused and leave the log unchanged.
    pub fn record(&mut self, from: &str, kind: &str, verdict: AuditVerdict, reason: Option<&str>) {
        if self.key.is_none() {
            return;
        }
        let record = AuditRecord {
            at_ms: self.now_ms,
            from: from.to_string(),
            kind: kind.to_string(),
            verdict,
            approval: self.approval,
            reason: reason.map(str::to_string),
        };
        if append(&mut self.records, record, self.now_ms).is_ok() {
            self.dirty = true;
        }
    }

    pub fn finish(self, effects: &mut Vec<Effect>) {
        if !self.dirty {
            return;
        }
        let Some(key) = self.key.as_deref() else {
            return;
        };
        if let Some(doc) = audit_doc(key, &self.records) {
            effects.push(Effect::Store {
                slot: Slot::Audit,
                value: Some(doc),
            });
        }
    }
}
