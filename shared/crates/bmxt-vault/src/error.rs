use std::fmt;

use crate::password::PasswordIssue;

/**
 * EN: Every vault failure. `code()` is the stable token shared with TS and the CLI messages.
 * JA: vault の失敗の全種類。`code()` は TS と CLI の文言が使う安定トークン。
 */
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum VaultError {
    /// EN: Malformed stored vault document.
    InvalidDocument,
    /// EN: KDF algorithm / parameters / salt out of the accepted range.
    InvalidKdf,
    /// EN: Malformed key bundle (wrong length / encoding).
    InvalidKey,
    /// EN: Malformed Family id or seed.
    InvalidFamily,
    /// EN: Malformed `bmxt-inv2.` invite.
    InvalidInvite,
    /// EN: `bmxt1.` invite (plain seed; no longer accepted).
    LegacyInvite,
    /// EN: Data from an older key generation (discard and re-join).
    OlderGeneration { found: u32 },
    /// EN: Data from a newer key generation (update BMXt).
    NewerGeneration { found: u32 },
    /// EN: Wrong password, or tampered / corrupted ciphertext.
    Crypto,
    /// EN: Rejected new password.
    Password(PasswordIssue),
    /// EN: Grant map that cannot be put in canonical form.
    InvalidGrants,
}

impl VaultError {
    pub fn code(&self) -> &'static str {
        match self {
            VaultError::InvalidDocument => "invalid_document",
            VaultError::InvalidKdf => "invalid_kdf",
            VaultError::InvalidKey => "invalid_key",
            VaultError::InvalidFamily => "invalid_family",
            VaultError::InvalidInvite => "invalid_invite",
            VaultError::LegacyInvite => "legacy_invite",
            VaultError::OlderGeneration { .. } => "older_generation",
            VaultError::NewerGeneration { .. } => "newer_generation",
            VaultError::Crypto => "crypto",
            VaultError::Password(issue) => issue.code(),
            VaultError::InvalidGrants => "invalid_grants",
        }
    }
}

impl fmt::Display for VaultError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            VaultError::InvalidDocument => write!(f, "invalid vault document"),
            VaultError::InvalidKdf => write!(f, "invalid or unsupported key-derivation parameters"),
            VaultError::InvalidKey => write!(f, "invalid key material"),
            VaultError::InvalidFamily => write!(f, "invalid Family id or seed"),
            VaultError::InvalidInvite => write!(f, "invalid invite code (expected bmxt-inv2.)"),
            VaultError::LegacyInvite => write!(
                f,
                "bmxt1. invites are no longer accepted — ask for a new bmxt-inv2. invite"
            ),
            VaultError::OlderGeneration { found } => write!(
                f,
                "key generation {found} is older than this BMXt — discard it and re-join the Family"
            ),
            VaultError::NewerGeneration { found } => write!(
                f,
                "key generation {found} is newer than this BMXt — update BMXt"
            ),
            VaultError::Crypto => write!(f, "wrong password, or the data was altered"),
            VaultError::Password(issue) => write!(f, "password rejected ({})", issue.code()),
            VaultError::InvalidGrants => write!(f, "invalid grant list"),
        }
    }
}

impl std::error::Error for VaultError {}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::password::PasswordIssue;

    #[test]
    fn every_vault_error_has_a_stable_code_and_message() {
        let cases = [
            (VaultError::InvalidDocument, "invalid_document"),
            (VaultError::InvalidKdf, "invalid_kdf"),
            (VaultError::InvalidKey, "invalid_key"),
            (VaultError::InvalidFamily, "invalid_family"),
            (VaultError::InvalidInvite, "invalid_invite"),
            (VaultError::LegacyInvite, "legacy_invite"),
            (VaultError::OlderGeneration { found: 1 }, "older_generation"),
            (VaultError::NewerGeneration { found: 3 }, "newer_generation"),
            (VaultError::Crypto, "crypto"),
            (
                VaultError::Password(PasswordIssue::TooShort),
                "password_too_short",
            ),
            (VaultError::InvalidGrants, "invalid_grants"),
        ];
        for (err, code) in cases {
            assert_eq!(err.code(), code);
            assert!(!err.to_string().is_empty());
        }
        assert!(VaultError::OlderGeneration { found: 1 }
            .to_string()
            .contains('1'));
        assert!(VaultError::NewerGeneration { found: 3 }
            .to_string()
            .contains('3'));
        assert_eq!(
            VaultError::Password(PasswordIssue::TooLong).code(),
            "password_too_long"
        );
        assert_eq!(
            VaultError::Password(PasswordIssue::ControlChar).code(),
            "password_control_char"
        );
    }
}
