//! EN: Time bounds typed on the command line (`history -delete-range --from/--to`), read in Rust
//!     so the host only receives epoch milliseconds (todo §38.K-6).
//! JA: コマンド行で入力する時刻（`history -delete-range --from/--to`）を Rust で読み、ホストには
//!     エポックミリ秒だけを渡す（todo §38.K-6）。

const MAX_BOUND_BYTES: usize = 192;
const MS_PER_MINUTE: i64 = 60_000;
const MS_PER_DAY: i64 = 86_400_000;

fn digits(raw: &str) -> Option<i64> {
    if raw.is_empty() || !raw.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    raw.parse::<i64>().ok()
}

fn is_leap(year: i64) -> bool {
    (year % 4 == 0 && year % 100 != 0) || year % 400 == 0
}

fn days_in_month(year: i64, month: i64) -> i64 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ => {
            if is_leap(year) {
                29
            } else {
                28
            }
        }
    }
}

/** EN: Days since 1970-01-01 for a proleptic Gregorian date (Howard Hinnant's days_from_civil). */
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let y = if month <= 2 { year - 1 } else { year };
    let era = y.div_euclid(400);
    let yoe = y - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

fn parse_date(raw: &str) -> Option<i64> {
    let parts: Vec<&str> = raw.split('-').collect();
    if parts.len() != 3 || parts[0].len() != 4 || parts[1].len() != 2 || parts[2].len() != 2 {
        return None;
    }
    let year = digits(parts[0])?;
    let month = digits(parts[1])?;
    let day = digits(parts[2])?;
    if !(1970..=9999).contains(&year) || !(1..=12).contains(&month) {
        return None;
    }
    if day < 1 || day > days_in_month(year, month) {
        return None;
    }
    Some(days_from_civil(year, month, day) * MS_PER_DAY)
}

/** EN: `HH:MM[:SS[.fff]]` → ms into the day. */
fn parse_clock(raw: &str) -> Option<i64> {
    let (hms, fraction) = match raw.split_once('.') {
        Some((hms, fraction)) => (hms, Some(fraction)),
        None => (raw, None),
    };
    let parts: Vec<&str> = hms.split(':').collect();
    if parts.len() < 2 || parts.len() > 3 || parts.iter().any(|p| p.len() != 2) {
        return None;
    }
    let hour = digits(parts[0])?;
    let minute = digits(parts[1])?;
    let second = match parts.get(2) {
        Some(raw) => digits(raw)?,
        None => 0,
    };
    if hour > 23 || minute > 59 || second > 59 {
        return None;
    }
    let mut millis = 0;
    if let Some(fraction) = fraction {
        if parts.len() != 3 || fraction.is_empty() || fraction.len() > 3 {
            return None;
        }
        let padded = format!("{fraction:0<3}");
        millis = digits(&padded)?;
    }
    Some(((hour * 60 + minute) * 60 + second) * 1000 + millis)
}

/** EN: `Z` or `±HH:MM` → offset ms east of UTC. */
fn parse_offset(raw: &str) -> Option<i64> {
    if raw == "Z" {
        return Some(0);
    }
    let sign = match raw.chars().next()? {
        '+' => 1,
        '-' => -1,
        _ => return None,
    };
    let (hours, minutes) = raw[1..].split_once(':')?;
    if hours.len() != 2 || minutes.len() != 2 {
        return None;
    }
    let hours = digits(hours)?;
    let minutes = digits(minutes)?;
    if hours > 23 || minutes > 59 {
        return None;
    }
    Some(sign * (hours * 60 + minutes) * MS_PER_MINUTE)
}

/** EN: Epoch ms from digits, `YYYY-MM-DD` (UTC) or `YYYY-MM-DDTHH:MM[:SS[.fff]]` + `Z` / `±HH:MM` (no offset: refused; the core has no time zone). */
pub fn parse_time_bound_ms(raw: &str) -> Option<u64> {
    let trimmed = raw.trim();
    if trimmed.is_empty() || trimmed.len() > MAX_BOUND_BYTES {
        return None;
    }
    if let Some(ms) = digits(trimmed) {
        return u64::try_from(ms).ok();
    }
    let total = match trimmed.split_once('T') {
        None => parse_date(trimmed)?,
        Some((date, rest)) => {
            let split_at = rest.find(['Z', '+', '-'])?;
            let (clock, offset) = rest.split_at(split_at);
            parse_date(date)? + parse_clock(clock)? - parse_offset(offset)?
        }
    };
    u64::try_from(total).ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_epoch_digits_and_utc_dates() {
        assert_eq!(parse_time_bound_ms("0"), Some(0));
        assert_eq!(
            parse_time_bound_ms(" 1768478400000 "),
            Some(1_768_478_400_000)
        );
        assert_eq!(parse_time_bound_ms("1970-01-01"), Some(0));
        assert_eq!(parse_time_bound_ms("2026-01-15"), Some(1_768_435_200_000));
        assert_eq!(parse_time_bound_ms("2024-02-29"), Some(1_709_164_800_000));
    }

    #[test]
    fn reads_date_times_with_offsets() {
        assert_eq!(
            parse_time_bound_ms("2026-01-15T12:00:00Z"),
            Some(1_768_478_400_000)
        );
        assert_eq!(
            parse_time_bound_ms("2026-01-15T21:00+09:00"),
            Some(1_768_478_400_000)
        );
        assert_eq!(
            parse_time_bound_ms("2026-01-15T12:00:00.5Z"),
            Some(1_768_478_400_500)
        );
        assert_eq!(
            parse_time_bound_ms("2026-01-15T07:00:00-05:00"),
            Some(1_768_478_400_000)
        );
    }

    #[test]
    fn refuses_ambiguous_or_invalid_bounds() {
        for raw in [
            "",
            "2026-01-15T12:00",
            "2025-02-29",
            "2026-13-01",
            "2026-01-15T24:00Z",
            "2026-01-15T12:00:00.1234Z",
            "2026-01-15T12:00+9:00",
            "1969-12-31",
            "1970-01-01T00:00+01:00",
            "yesterday",
            "-5",
        ] {
            assert_eq!(parse_time_bound_ms(raw), None, "{raw}");
        }
    }
}
