//! EN: Time helpers shared by the vault operations and BMXt-gate. The host passes `now` in
//!     milliseconds; ISO strings are formatted here so the host never builds stored timestamps.
//! JA: 金庫の操作と BMXt-gate が共有する時刻の補助。ホストは `now`（ミリ秒）を渡すだけで、
//!     保存する時刻の文字列はここで作る。

/// EN: Last millisecond of year 9999; later times do not fit the 4-digit ISO form.
pub const MAX_ISO_MS: i64 = 253_402_300_799_999;
const MAX_NOW_MS: f64 = 9.0e15;

/// EN: JS `Date.prototype.toISOString()` for whole milliseconds in years 1970–9999.
pub fn iso_from_ms(ms: i64) -> Option<String> {
    if !(0..=MAX_ISO_MS).contains(&ms) {
        return None;
    }
    let secs = ms.div_euclid(1000);
    let millis = ms.rem_euclid(1000);
    let days = secs.div_euclid(86_400);
    let time_of_day = secs.rem_euclid(86_400);
    let hour = time_of_day / 3600;
    let minute = (time_of_day % 3600) / 60;
    let second = time_of_day % 60;
    let (year, month, day) = civil_from_days(days);
    Some(format!(
        "{year:04}-{month:02}-{day:02}T{hour:02}:{minute:02}:{second:02}.{millis:03}Z"
    ))
}

/// EN: Howard Hinnant's `civil_from_days` (days since 1970-01-01, proleptic Gregorian, UTC).
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = if z >= 0 { z } else { z - 146_096 } / 146_097;
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// EN: `Date.now()` from JS: a whole, positive number of milliseconds; anything else is refused.
pub fn now_from_js(now_ms: f64) -> Option<i64> {
    if !now_ms.is_finite() || !(1.0..=MAX_NOW_MS).contains(&now_ms) || now_ms.fract() != 0.0 {
        return None;
    }
    Some(now_ms as i64)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_matches_js_date() {
        assert_eq!(iso_from_ms(0).as_deref(), Some("1970-01-01T00:00:00.000Z"));
        assert_eq!(
            iso_from_ms(1_700_000_000_123).as_deref(),
            Some("2023-11-14T22:13:20.123Z")
        );
        assert_eq!(
            iso_from_ms(951_782_400_000).as_deref(),
            Some("2000-02-29T00:00:00.000Z")
        );
        assert_eq!(
            iso_from_ms(MAX_ISO_MS).as_deref(),
            Some("9999-12-31T23:59:59.999Z")
        );
        assert_eq!(iso_from_ms(MAX_ISO_MS + 1), None);
        assert_eq!(iso_from_ms(-1), None);
    }

    #[test]
    fn now_must_be_a_whole_positive_millisecond() {
        assert_eq!(now_from_js(1_700_000_000_000.0), Some(1_700_000_000_000));
        assert_eq!(now_from_js(0.0), None);
        assert_eq!(now_from_js(1.5), None);
        assert_eq!(now_from_js(f64::NAN), None);
        assert_eq!(now_from_js(1.0e16), None);
    }
}
