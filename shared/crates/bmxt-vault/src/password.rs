/// EN: Minimum length of a new password, in Unicode scalar values.
pub const PASSWORD_MIN_CHARS: usize = 10;
/// EN: Upper bound so a pasted blob cannot make the KDF input unbounded.
pub const PASSWORD_MAX_CHARS: usize = 256;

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
    if count > PASSWORD_MAX_CHARS {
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
        let long = "a".repeat(PASSWORD_MAX_CHARS + 1);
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
}
