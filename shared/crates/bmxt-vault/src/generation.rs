use crate::error::VaultError;

/// EN: Current Family key generation (1 = plain-text seeds before §36; 2 = password vault).
///     Raise it whenever keys must be re-created (KDF change, new scheme, forced re-join).
/// JA: 現在の Family 鍵の世代（1 = §36 以前の平文 seed · 2 = パスワード vault）。
pub const FAMILY_KEY_GENERATION: u32 = 2;

/// EN: Generation assumed for records that carry no `keyGen` (written before §36).
pub const LEGACY_KEY_GENERATION: u32 = 1;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum GenerationCmp {
    /// EN: Older than this build — discard and re-join.
    Older,
    Same,
    /// EN: Newer than this build — update BMXt.
    Newer,
}

impl GenerationCmp {
    pub fn as_str(&self) -> &'static str {
        match self {
            GenerationCmp::Older => "older",
            GenerationCmp::Same => "same",
            GenerationCmp::Newer => "newer",
        }
    }
}

pub fn compare_generation(found: u32) -> GenerationCmp {
    if found < FAMILY_KEY_GENERATION {
        return GenerationCmp::Older;
    }
    if found > FAMILY_KEY_GENERATION {
        return GenerationCmp::Newer;
    }
    GenerationCmp::Same
}

/// EN: Gate run before any decryption: only the current generation proceeds.
pub fn require_current_generation(found: u32) -> Result<(), VaultError> {
    match compare_generation(found) {
        GenerationCmp::Same => Ok(()),
        GenerationCmp::Older => Err(VaultError::OlderGeneration { found }),
        GenerationCmp::Newer => Err(VaultError::NewerGeneration { found }),
    }
}

/**
 * EN: Read `keyGen` from a stored JSON record without decrypting it. A JSON object without
 *     `keyGen` is a legacy record (generation 1). `None` = not a JSON object / bad `keyGen`.
 * JA: 保存済み JSON から復号せずに `keyGen` を読む。`keyGen` の無いオブジェクトは旧方式（世代 1）。
 */
pub fn key_generation_of(record_json: &str) -> Option<u32> {
    let value: serde_json::Value = serde_json::from_str(record_json).ok()?;
    let object = value.as_object()?;
    match object.get("keyGen") {
        None => Some(LEGACY_KEY_GENERATION),
        Some(raw) => {
            let number = raw.as_u64()?;
            u32::try_from(number).ok()
        }
    }
}

/// EN: HKDF `info` for one sub-key of the current generation (`bmxt-family/g2/<label>`).
pub fn hkdf_info(label: &str) -> String {
    format!("bmxt-family/g{FAMILY_KEY_GENERATION}/{label}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn compares_against_current_generation() {
        assert_eq!(compare_generation(1), GenerationCmp::Older);
        assert_eq!(
            compare_generation(FAMILY_KEY_GENERATION),
            GenerationCmp::Same
        );
        assert_eq!(compare_generation(3), GenerationCmp::Newer);
        assert_eq!(
            require_current_generation(1),
            Err(VaultError::OlderGeneration { found: 1 })
        );
        assert_eq!(
            require_current_generation(9),
            Err(VaultError::NewerGeneration { found: 9 })
        );
    }

    #[test]
    fn reads_generation_without_decrypting() {
        assert_eq!(key_generation_of(r#"{"keyGen":2,"ct":"x"}"#), Some(2));
        assert_eq!(
            key_generation_of(r#"{"familyId":"a","seedB64":"b"}"#),
            Some(1)
        );
        assert_eq!(key_generation_of(r#"{"keyGen":"2"}"#), None);
        assert_eq!(key_generation_of(r#"{"keyGen":-1}"#), None);
        assert_eq!(key_generation_of(r#"{"keyGen":4294967296}"#), None);
        assert_eq!(key_generation_of("[]"), None);
        assert_eq!(key_generation_of("not json"), None);
    }

    #[test]
    fn info_names_the_generation() {
        assert_eq!(hkdf_info("vault"), "bmxt-family/g2/vault");
    }
}
