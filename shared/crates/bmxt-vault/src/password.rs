/// EN: Minimum length of a new password, in Unicode scalar values. A strength rule, not a size
///     limit, so it stays in characters: four kanji must not pass as "12 bytes".
/// JA: 新しいパスワードの最小長（Unicode スカラー値の数）。サイズの上限ではなく強度の規則なので
///     文字数のまま。漢字 4 文字を「12 バイト」として通さない。
pub const PASSWORD_MIN_CHARS: usize = 10;
/// EN: Upper bound in UTF-8 bytes so a pasted blob cannot make the KDF input unbounded.
/// JA: 貼り付けで KDF の入力が際限なく大きくならないための上限（UTF-8 バイト）。
pub const PASSWORD_MAX_BYTES: usize = 768;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum PasswordIssue {
    TooShort,
    TooLong,
    ControlChar,
}

impl PasswordIssue {
    pub fn code(&self) -> &'static str {
        match self {
            PasswordIssue::TooShort => "password_too_short",
            PasswordIssue::TooLong => "password_too_long",
            PasswordIssue::ControlChar => "password_control_char",
        }
    }
}

/**
 * EN: Rules for setting / changing the password (unlock attempts are not checked here).
 * JA: パスワードの新規設定・変更時の条件（解錠時の入力はここでは検査しない）。
 */
pub fn validate_new_password(password: &str) -> Result<(), PasswordIssue> {
    let mut count: usize = 0;
    for ch in password.chars() {
        if ch.is_control() {
            return Err(PasswordIssue::ControlChar);
        }
        count += 1;
    }
    if count < PASSWORD_MIN_CHARS {
        return Err(PasswordIssue::TooShort);
    }
    if password.len() > PASSWORD_MAX_BYTES {
        return Err(PasswordIssue::TooLong);
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_ten_chars_and_multibyte() {
        assert_eq!(validate_new_password("0123456789"), Ok(()));
        assert_eq!(validate_new_password("パスワードは十文字以上"), Ok(()));
    }

    #[test]
    fn rejects_short_long_and_control() {
        assert_eq!(
            validate_new_password("123456789"),
            Err(PasswordIssue::TooShort)
        );
        assert_eq!(validate_new_password(""), Err(PasswordIssue::TooShort));
        let long = "a".repeat(PASSWORD_MAX_BYTES + 1);
        assert_eq!(validate_new_password(&long), Err(PasswordIssue::TooLong));
        assert_eq!(
            validate_new_password("0123456789\n"),
            Err(PasswordIssue::ControlChar)
        );
        assert_eq!(
            validate_new_password("01234\u{7f}56789"),
            Err(PasswordIssue::ControlChar)
        );
    }

    #[test]
    fn max_is_counted_in_utf8_bytes() {
        let at_limit = "あ".repeat(PASSWORD_MAX_BYTES / 3);
        assert_eq!(validate_new_password(&at_limit), Ok(()));
        let over = "あ".repeat(PASSWORD_MAX_BYTES / 3 + 1);
        assert_eq!(validate_new_password(&over), Err(PasswordIssue::TooLong));
    }
}
